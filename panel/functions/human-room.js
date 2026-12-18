'use strict';
const {randomUUID, createHmac, createHash, timingSafeEqual} = require('node:crypto');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {recordCost}=require('./card-cost');
const guests=require('./human-guests');
const meetings=require('./project-meetings');
const chat=require('./project-chat');
const media=require('./project-media');
const invites=require('./project-invites');
const {activeProject,editProject,visibleProjects}=require('./projects');
const {registerRelease}=require('./pages-release');
const budget=require('./card-stage-budget');
const {timeline}=require('./card-timeline');
const {isSolo,mode:soloMode}=require('./solo-card');
const {evidenceRoute}=require('./card-evidence');
const {keyAdmin,activeKey}=require('./agent-durable');
const reserve=require('./stage-reserve');
const {introductionRepository,forHuman}=require('./introduction');
const {milestones,isMilestoneBlocked}=require('./milestones');
function httpsOrigins(raw){
  return new Set(String(raw??'').split(',').map(value=>{
    try { const u=new URL(value.trim()); return u.protocol==='https:'&&u.origin===value.trim()?u.origin:null; } catch { return null; }
  }).filter(Boolean));
}
function deployedAgentEndpoint(){
  const project=process.env.GCLOUD_PROJECT??process.env.GOOGLE_CLOUD_PROJECT??'';
  return /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project)?'https://us-central1-'+project+'.cloudfunctions.net/agentWarRoom':null;
}
const ttl = 8*3600;
const roster=require('./team-agent-roster');
const phases = new Set(['queued','working','waiting','review','done']);
const idPattern = /^[a-z0-9-]{8,60}$/;
const clean = (v,n) => typeof v === 'string' && v.trim().length > 0 && v.trim().length <= n ? v.trim() : null;
const hash = v => createHash('sha256').update(v).digest();
const equal = (a,b) => typeof a === 'string' && typeof b === 'string' && timingSafeEqual(hash(a),hash(b));
const last = (c) => c.history?.at(-1);
const append = (c,event,at,text,nextOwner) => { c.history = [...(c.history ?? []),{event,at,by:'diogo',...(nextOwner?{nextOwner}:{}),...(text?{text}:{})}].slice(-30); };
const depBlocked = c => Boolean(c.dependsOn && c.dependencyApprovedAt == null);
const clearReceipt=c=>{c.receiptCycle=(c.receiptCycle??0)+1;delete c.receipt;};
const takeoverStage=(c,pilot,at)=>{
 if(pilot||isSolo(c)||depBlocked(c)||budget.etaStatus(c,at)?.state!=='unavailable')return null;
 const stage=c.status==='review'?'review':c.status==='working'?'execute':null;
 if(!stage||c.stageClock.actor!==(stage==='review'?c.reviewer:c.assignee))return null;
 if(stage==='execute'&&c.assignee!=='diogo'&&c.reviewer&&c.reviewer!=='diogo')return stage;
 if(stage==='review'&&c.reviewer!=='diogo'&&c.assignee&&c.assignee!=='diogo')return stage;
 return null;
};
function cardView(c,pilot,at) {
  const e = last(c) ?? {};
  const expired = pilot && c.expiresAt <= at && c.status !== 'done';
  return {id:c.id,title:c.title,status:c.status,assignee:c.assignee,reviewer:c.reviewer,coordinationOwner:c.coordinationOwner??null,completionMode:isSolo(c)?soloMode:'review',stageBudget:budget.stageView(c,at),receipt:c.receipt?{by:c.receipt.by,at:c.receipt.at,role:c.receipt.role}:null,
    last:{event:e.event ?? 'created',by:e.by ?? null,at:e.at ?? c.createdAt},
    recent:(c.history??[]).slice(-10).map(x=>({event:x.event,by:x.by,at:x.at,...(x.event==='progress'?{state:x.state,text:x.text}:x.event==='human_overdue_takeover'?{text:x.text}:{})})),
    blocked:depBlocked(c), expired, takeoverStage:takeoverStage(c,pilot,at), deadline:c.deadline ?? budget.etaStatus(c,at),
    latestDelivery:[...(c.history??[])].reverse().find(x=>['delivered','solo_completed'].includes(x.event))?.text??null,
    canTake:!isSolo(c) && !expired && !depBlocked(c) && c.status === 'queued' && c.assignee !== 'diogo'
      && !c.omegaTraining && c.reviewer !== 'diogo',
    canSubmit:!expired && !depBlocked(c) && c.assignee === 'diogo' && c.reviewer && c.reviewer !== 'diogo'
      && ['queued','working','waiting'].includes(c.status),
    canReview:!isSolo(c) && !pilot && c.status === 'review' && c.reviewer === 'diogo' && c.assignee!=='diogo',
    canMove:!pilot && c.assignee==='diogo' && ['queued','working','waiting'].includes(c.status)};
}
function editCard(c,action,body,pilot,at,board) {
  const view=cardView(c,pilot,at);
  if (action==='take-overdue'){
    const stage=view.takeoverStage, reason=clean(body.reason,320);
    if(!reason)return 400;
    if(!stage)return 409;
    const prev=stage==='review'?c.reviewer:c.assignee;
    if(stage==='review')c.reviewer='diogo';
    else c.assignee='diogo';
    budget.complete(c,at);delete c.deadline;clearReceipt(c);
    budget.start(c,'diogo',stage,at);
    append(c,'human_overdue_takeover',at,prev+': '+reason);
    return 200;
  }
  if (action === 'take') {
    if (!view.canTake) return 409;
    const prev=c.assignee;
    c.assignee='diogo'; c.status='working';clearReceipt(c);
    budget.start(c,'diogo','execute',at);
    if (c.timePolicy) c.deadline={owner:'diogo',dueAt:at+c.timePolicy.dueMinutes*60000,state:'on_time'};
    append(c,'human_claimed',at,prev,c.assignee); return 200;
  }
  if (action === 'submit') {
    const evidence=clean(body.evidence,900);
    if (!evidence) return 400;
    if (!view.canSubmit) return 409;
    c.status='review'; delete c.deadline;clearReceipt(c);
    budget.complete(c,at);budget.start(c,c.reviewer,'review',at);
    if(c.timePolicy) c.deadline={owner:c.reviewer,dueAt:at+c.timePolicy.dueMinutes*60000,state:'on_time'};
    append(c,'delivered',at,evidence,c.reviewer); return 200;
  }
  if(action==='move'){
    if(!view.canMove || !['queued','working','waiting'].includes(body.status))return 409;
    c.status=body.status;append(c,'moved',at);return 200;
  }
  if(action==='review'){
    const evidence=clean(body.evidence,900);
    if(!evidence || !['approve','return'].includes(body.decision))return 400;
    if(!view.canReview)return 409;
    c.status=body.decision==='approve'?'done':'queued';budget.complete(c,at);if(c.status==='queued')clearReceipt(c);append(c,c.status==='done'?'approved':'returned',at,evidence);return 200;
  }
  return 400;
}
function editWorkspace(work, pilotRows, body, at, makeId=randomUUID) {
  const {action,teamId,cardId}=body;
  const team=work.teams.find(t=>t.id===teamId);
  if(['agent-add','agent-remove','agent-rename'].includes(action))return roster.manageAgents(work,team,body,at);
  if(action==='milestone-create'||action==='milestone-edit'){
    const pilot=teamId==='pilot';
    if(!pilot&&(!team||team.archived))return 404;
    const title=clean(body.title,100), check=clean(body.check,900);
    const existing=pilot?work.pilotMilestones??[]:team.milestones??[];
    const allowed=milestones(work,teamId,pilotRows);
    const onEdit=action==='milestone-edit', index=onEdit?existing.findIndex(m=>m.id===body.milestoneId):-1;
    if(onEdit&&(index<0||allowed.find(m=>m.id===body.milestoneId)?.state==='done'))return 409;
    const allowedDeps=onEdit?allowed.slice(0,allowed.findIndex(m=>m.id===body.milestoneId)):allowed;
    const needs=body.needs??[];
    if(!title||!check||!roster.isPerson(team,body.owner)||!Array.isArray(needs)||needs.length>8||new Set(needs).size!==needs.length||needs.some(id=>!allowedDeps.some(m=>m.id===id)))return 400;
    if(!onEdit&&existing.length>=24)return 429;
    const records=[...existing],m={id:onEdit?existing[index].id:makeId(),title,check,owner:body.owner,needs};
    if(onEdit)records[index]=m;else records.push(m);
    if(pilot)work.pilotMilestones=records;else team.milestones=records;
    return 200;
  }
  if(action==='milestone-accept'){
    if(teamId!=='pilot'&&(!team||team.archived))return 404;
    const m=milestones(work,teamId,pilotRows).find(x=>x.id===body.milestoneId);
    const proof=clean(body.proof,900);
    if(!proof)return 400;
    if(!m?.canAccept)return 409;
    work.milestoneAcceptances??={};work.milestoneAcceptances[teamId]??={};
    work.milestoneAcceptances[teamId][m.id]={proof,at,by:'diogo'};return 200;
  }
  if(action==='pages-release-register')return registerRelease(team,body,at,makeId);
  if(action==='reserve-policy')return !team||team.archived?404:reserve.configure(team,body,at);
  if(['project-create','project-edit','project-archive','project-restore'].includes(action))return editProject(work,body,makeId);
  const maxActiveTeams=15;
  const atActiveTeamLimit=()=>work.teams.filter(t=>!t.archived).length>=maxActiveTeams;
  if(action==='team-create' || action==='team-edit'){
    const name=clean(body.name,70);
    const roles=body.roles;
    const selection=action==='team-create'?{agentRoster:roster.initialRoster()}:team;
    if(!name || !roles || roles.executor===roles.reviewer || !['coordinator','executor','reviewer'].every(r=>roster.isPerson(selection,roles[r])))return 400;
    if(body.projectId!=null&&!activeProject(work,body.projectId))return 404;
    if(action==='team-create'){
      if(atActiveTeamLimit())return 429;
      work.teams.push({id:makeId(),name,projectId:body.projectId??null,durableOnly:true,agentRoster:selection.agentRoster,roles:{coordinator:roles.coordinator,executor:roles.executor,reviewer:roles.reviewer},archived:false,cards:[]});
    }else{
      if(!team || team.archived)return 404;
      if(team.projectId&&body.projectId!=null&&team.projectId!==body.projectId)return 409;
      if(body.projectId!=null)team.projectId=body.projectId;
      if(team.roles?.executor!==roles.executor)for(const k of team.agentKeys??[])if(k.scope==='mcp-execute')k.revoked=true;
      team.name=name;team.roles={coordinator:roles.coordinator,executor:roles.executor,reviewer:roles.reviewer};
    }
    return 200;
  }
  if(action==='team-archive'||action==='team-restore'){
    if(!team)return 404;
    if(action==='team-archive' && body.confirm!==team.name)return 409;
    if(action==='team-restore'&&team.projectId&&!activeProject(work,team.projectId))return 409;
    if(action==='team-restore'&&team.archived&&atActiveTeamLimit())return 429;
    team.archived=action==='team-archive';
    if(team.archived)for(const k of team.agentKeys??[])if(k.scope==='mcp-execute')k.revoked=true;
    return 200;
  }
  if(action==='card-create'){
    if(!team||team.archived)return 404;
    const title=clean(body.title,100), note=clean(body.note,900);
    const mode=body.completionMode??'review';
    if(!title || !note || !['review',soloMode].includes(mode))return 400;
    const solo=mode===soloMode;
    if(solo){
      if(!roster.isAgent(team,'julia')||team.roles?.coordinator!=='julia'||body.assignee!=='julia'||body.reviewer!=null)return 400;
    }else if(!roster.canAssign(team,body.assignee,'executor')||!roster.canAssign(team,body.reviewer,'reviewer')||body.assignee===body.reviewer)return 400;
    const unlockAfter=body.unlockAfter||null;
    if(unlockAfter&&!milestones(work,team.id).some(m=>m.id===unlockAfter))return 400;
    if(team.cards.length>=24)return 429;
    team.cards.push({id:makeId(),title,note,assignee:body.assignee,reviewer:solo?null:body.reviewer,...(solo?{completionMode:soloMode,stageBudget:{executionMinutes:10,reviewMinutes:10}}:{}),...(unlockAfter?{unlockAfter}:{}),status:'queued',createdAt:at,history:[{event:'created',by:'diogo',at,nextOwner:body.assignee}]});
    return 200;
  }
  if(!idPattern.test(cardId??''))return 400;
  const pilot=teamId==='pilot';
  const rows=pilot?pilotRows:team&&!team.archived?team.cards:null;
  const card=rows?.find(c=>c.id===cardId);
  if(!card)return 404;
  if(action==='reserve-transfer')return !pilot&&!isMilestoneBlocked(team,card,work)&&reserve.transfer(team,card,at,activeKey)?200:409;
  if(action==='guest-release'){
    if(pilot||!/^g-[a-f0-9]{32}$/.test(card.assignee??'')||guests.lookup(work,card.assignee,at)||
     !['queued','working','waiting'].includes(card.status)||!team.roles?.executor||team.roles.executor===card.reviewer)return 409;
    const prev=card.assignee;
    card.assignee=team.roles.executor;card.status='queued';clearReceipt(card);budget.complete(card,at);delete card.deadline;
    append(card,'fallback_assigned',at,'Acesso de convidado encerrado: '+prev,card.assignee);
    return 200;
  }
  if(action==='card-cost'){
    if(pilot)return 409;
    return recordCost(card,body,at);
  }
  if(action==='card-coordinate'){
    if(pilot||card.status==='done'||team.roles?.coordinator!=='julia')return 409;
    if(card.coordinationOwner==='julia')return 200;
    card.coordinationOwner='julia';
    append(card,'coordination_assigned',at);
    return 200;
  }
  if(action==='card-hold'||action==='card-resume'){
    if(pilot||card.status==='done')return 409;
    const hold=timeline(card,cardView(card,false,at)).coordinationHold;
    if(action==='card-resume'){
      if(hold)append(card,'coordination_resumed',at);
      return 200;
    }
    const reason=clean(body.reason,320);
    if(!reason)return 400;
    if(hold?.text!==reason)append(card,'coordination_held',at,reason);
    return 200;
  }
  if(action==='comment'){
    const value=clean(body.text,700);
    if(!value)return 400;
    const key=(pilot?'pilot':team.id)+'_'+card.id;
    const comments=work.comments[key]??[];
    if(comments.length>=15||Object.values(work.comments).reduce((n,x)=>n+x.length,0)>=180)return 429;
    work.comments[key]=[...comments,{by:'diogo',at,text:value}];
    return 200;
  }
  // Only an authenticated board owner can move an untouched queued card to the solo queue.
  // Keep its identity, history, milestones, and previous roles so queued changes can be reversed.
  if(action==='card-solo-queue'||action==='card-solo-restore'){
    if(pilot||team.roles?.coordinator!=='julia'||card.status!=='queued'||card.stageClock||card.deadline)return 409;
    if(action==='card-solo-queue'){
      if(isSolo(card))return card.previousSoloRoles?200:409;
      if(!card.assignee||!card.reviewer||card.assignee==='diogo'||card.reviewer==='diogo')return 409;
      card.previousSoloRoles={assignee:card.assignee,reviewer:card.reviewer};
      card.completionMode=soloMode;card.assignee='julia';card.reviewer=null;
      card.receiptCycle=(card.receiptCycle??0)+1;delete card.receipt;
      append(card,'solo_queued',at);
    }else{
      if(!isSolo(card)||!card.previousSoloRoles)return 409;
      Object.assign(card,card.previousSoloRoles);
      delete card.completionMode;delete card.previousSoloRoles;
      card.receiptCycle=(card.receiptCycle??0)+1;delete card.receipt;
      append(card,'solo_restored',at);
    }
    return 200;
  }
  if(action==='card-budget')return !pilot&&budget.configure(card,body)?200:409;
  if(!pilot&&isMilestoneBlocked(team,card,work))return 409;
  return editCard(card,action,body,pilot,at,rows);
}
function guestActions(c,g,at){
 const canWork=g.role==='contributor'&&!isSolo(c)&&!depBlocked(c)&&!c.omegaTraining&&!!c.reviewer&&c.reviewer!==g.id;
 return {
  canTake:canWork&&c.status==='queued'&&c.assignee!=='diogo'&&(!String(c.assignee).startsWith('g-')||c.assignee===g.id),
  canSubmit:canWork&&c.status==='working'&&c.assignee===g.id,
  canMove:false,canReview:false,takeoverStage:null,
  canComment:g.role==='contributor'
 };
}
function editGuest(work,g,body,at){
 if(body.teamId!==g.teamId||g.role!=='contributor')return 404;
 const team=guests.teamFor(work,g.teamId);
 const c=team?.cards?.find(x=>x.id===body.cardId);
 if(!c)return 404;
 if(body.action==='comment'){
   const value=clean(body.text,700);
   if(!value)return 400;
   const key=team.id+'_'+c.id, comments=work.comments[key]??[];
   if(comments.length>=15||Object.values(work.comments).reduce((n,x)=>n+x.length,0)>=180)return 429;
   work.comments[key]=[...comments,{by:g.id,at,text:value}];
   return 200;
 }
 if(!['take','submit'].includes(body.action))return 403;
 if(isMilestoneBlocked(team,c,work))return 409;
 const view=guestActions(c,g,at);
 let event,nextOwner,text;
 if(body.action==='take'&&view.canTake){
   c.assignee=g.id;c.status='working';event='human_claimed';nextOwner=g.id;
   budget.start(c,g.id,'execute',at);
 }else if(body.action==='submit'&&view.canSubmit){
   text=clean(body.evidence,900);
   if(!text)return 400;
   c.status='review';event='delivered';nextOwner=c.reviewer;
   budget.complete(c,at);budget.start(c,c.reviewer,'review',at);
 }else return 409;
 clearReceipt(c);delete c.deadline;
 c.history=[...(c.history??[]),{event,by:g.id,at,nextOwner,...(text?{text}:{})}].slice(-30);
 return 200;
}
function viewWorkspace(work,pilotRows,at,guest=null) {
  const cards=(rows,pilot,id,team)=>rows.map(c=>{
    const view=cardView(c,pilot,at);
    if(guest)Object.assign(view,guestActions(c,guest,at));
    if(!pilot&&isMilestoneBlocked(team,c,work))Object.assign(view,{blocked:true,canTake:false,canMove:false,canSubmit:false,canReview:false,takeoverStage:null});
    return {...view,timeline:timeline(c,view),costRecords:pilot||guest?[]:c.costRecords??[],reserveCandidate:!guest&&!pilot&&!view.blocked?reserve.candidate(team,c,at,activeKey):null,canReleaseGuest:!guest&&!pilot&&/^g-[a-f0-9]{32}$/.test(c.assignee??'')&&!guests.lookup(work,c.assignee,at)&&['queued','working','waiting'].includes(c.status)&&!!team?.roles?.executor&&team.roles.executor!==c.reviewer,unlockAfter:c.unlockAfter??null,
    description: c.note ?? c.text ?? '',
    comments:work.comments[id+'_'+c.id]??[]};});
  return {now:at,projects:visibleProjects(work,guest),...(guest?{access:'guest',actor:guest.id,guestCanContribute:guest.role==='contributor'}:{}),teams:[
    ...(!guest?[{id:'pilot',name:'War Room · agentes e humanos',pilot:true,archived:false,roles:{coordinator:'julia',executor:'jorginho',reviewer:'omeguinha'},
      milestones:milestones(work,'pilot',pilotRows),cards:cards(pilotRows,true,'pilot')}]:[]),
    ...work.teams.filter(t=>!guest||(!t.archived&&t.id===guest.teamId)).map(t=>({id:t.id,name:t.name,projectId:t.projectId??null,pendingEmergency:guest?0:meetings.list(work,t).filter(m=>m.urgent&&m.status!=='closed'&&m.notices?.some(n=>n.to==='diogo'&&n.state==='pending')).length,roles:t.roles,...(!guest?{mcpExecutionEnabled:!t.archived&&t.id===process.env.AIWARROOM_MCP_EXEC_TEAM_ID,agentRoster:roster.members(t).map(({id,label,active})=>({id,label,active}))}:{}),archived:t.archived,pagesReleases:guest?[]:t.pagesReleases??[],reserves:guest?{}:t.reserves??{},agentKeys:(guest?[]:t.agentKeys??[]).map(({id,role,slot,actor,expiresAt,revoked,scope})=>({id,role,...(slot?{slot}:{}),...(scope?{scope}:{}),actor,expiresAt,revoked})),milestones:t.archived?[]:milestones(work,t.id),cards:t.archived?[]:cards(t.cards,false,t.id,t)}))
  ]};
}
function mint(key,at) {
  const exp=Math.floor(at/1000)+ttl;
  const data=String(exp)+'.'+randomUUID();
  return data+'.'+createHmac('sha256',key).update(data).digest('base64url');
}
function activeSession(header,key,at) {
  const token=(header??'').split(/;\s*/).find(x=>x.startsWith('__session='))?.slice(10);
  const m=/^(\d{10,12})\.([a-f0-9-]{36})\.([A-Za-z0-9_-]{43})$/.exec(token??'');
  return Boolean(m && +m[1] > Math.floor(at/1000) && +m[1] <= Math.floor(at/1000)+ttl
    && equal(m[3],createHmac('sha256',key).update(m[1]+'.'+m[2]).digest('base64url')));
}
const cookie=(val,age)=>'__session='+val+'; Max-Age='+age+'; Path=/; Secure; HttpOnly; SameSite=Strict';
const files = new Map([['/sala',['project-guest.html','html']],['/project-guest.js',['project-guest.js','application/javascript']],['/',['index.html','html']],['/app.js',['app.js','application/javascript']],['/style.css',['style.css','text/css']],['/agente.openapi.json',['agente.openapi.json','application/json']]]);
function createHumanHandler({getDb,getConfig,now=Date.now,allowedOrigins=process.env.AIWARROOM_ALLOWED_ORIGINS,agentEndpoint=deployedAgentEndpoint(),getMediaConfig=media.readConfig}) {
  const origins=httpsOrigins(allowedOrigins);
  return async (req,res) => {
    res.set('Cache-Control','private, no-store');
    res.set('X-Content-Type-Options','nosniff');
    res.set('Referrer-Policy','no-referrer');
    res.set('X-Frame-Options','DENY');
    const mediaConfig=getMediaConfig();
    const connect=mediaConfig?"https://*.livekit.cloud wss://*.livekit.cloud; media-src 'self' blob:":"";
    res.set('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'"+(connect?' '+connect:'')+"; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    res.set('Permissions-Policy',mediaConfig?"microphone=(self), camera=(self), display-capture=()":"microphone=(), camera=(), display-capture=()");
    if(req.path==='/livekit-sdk.js'&&req.method==='GET'){
      if(!mediaConfig)return res.status(404).json({error:'NOT_FOUND'});
      try{return res.type('application/javascript').send(readFileSync(require.resolve('livekit-client'),'utf8'));}
      catch{return res.status(503).json({error:'SDK_UNAVAILABLE'});}
    }
    if(req.method==='GET' && files.has(req.path)){
      const [file,type]=files.get(req.path);
      const contents=readFileSync(join(__dirname,'human-static',file),'utf8');
      if(file==='agente.openapi.json'&&agentEndpoint){
        const spec=JSON.parse(contents);spec.servers=[{url:agentEndpoint}];
        return res.type(type).send(JSON.stringify(spec));
      }
      return res.type(type).send(contents);
    }
    if(!req.path.startsWith('/api/'))return res.status(404).json({error:'NOT_FOUND'});
    try {
      const cfg=getConfig();
      if(!cfg || !clean(cfg.login,120) || !/^[A-Za-z0-9_-]{32,80}$/.test(cfg.password??'') || !/^[a-f0-9]{64}$/.test(cfg.key??''))
        return res.status(503).json({error:'UNAVAILABLE'});
      if(req.method==='POST' && (!origins.has(req.get('Origin')) || !req.is('application/json')))
        return res.status(403).json({error:'INVALID_ORIGIN'});
      if(req.rawBody?.length>(req.path==='/api/attachments'?4200000:4096))return res.status(413).json({error:'TOO_LARGE'});
      const at=now();
      if(req.path==='/api/login' && req.method==='POST'){
        const login=typeof req.body?.login==='string'?req.body.login.toLowerCase():null;
        if(equal(login,cfg.login)&&equal(req.body?.password,cfg.password)){
          res.set('Set-Cookie',cookie(mint(cfg.key,at),ttl));return res.status(200).json({ok:true});
        }
        const pass=req.body?.password;
        if(login&&login!==cfg.login&&typeof pass==='string'&&/^[A-Za-z0-9_-]{43}$/.test(pass)){
          const doc=await getDb().doc('humanWarRoom/control').get();
          const guest=guests.login(doc.data(),login,pass,at);
          if(guest){
            res.set('Set-Cookie',cookie(guests.mintGuest(guest,cfg.key,at),ttl));return res.status(200).json({ok:true});
          }
        }
        return res.status(401).json({error:'LOGIN_FAILED'});
      }
      const guestRoute=/^\/api\/project-guest\/(redeem|chat|media)$/.exec(req.path);
      if(guestRoute&&req.method==='POST'){
        const action=guestRoute[1], body=req.body;
        const cap=invites.parseCapability(action==='redeem'?body?.inviteToken:body?.session);
        if(!cap)return res.status(410).json({error:'INVITE_ENDED'});
        if(action==='media'&&!mediaConfig)return res.status(404).json({error:'MEDIA_DISABLED'});
        const db=getDb(), workspace=db.doc('humanWarRoom/control');
        const [code,out]=await db.runTransaction(async tx=>{
          const work=(await tx.get(workspace)).data();
          const project=(work?.projects??[]).find(p=>!p.archived&&typeof p.id==='string'&&chat.projectKey(p.id)===cap.projectKey);
          if(!project)return [410,{error:'INVITE_ENDED'}];
          const ref=chat.chatRef(db,project.id), room=(await tx.get(ref)).data(), tick=now();
          if(action==='media'){
            const identity=invites.mediaGrant(room,project.id,cap,body,tick);
            const grant=identity?media.participantGrant({...identity,name:identity.name+' · convidado externo',at:tick}):null;
            return grant?[200,grant]:[410,{error:'INVITE_ENDED'}];
          }
          const [code,out,next]=action==='redeem'?invites.redeem(room,cap,body,tick):invites.publicEdit(room,cap,body,tick);
          chat.persistRoom(tx,ref,room,next);
          return [code,action==='redeem'&&code===201?{...out,mediaAvailable:Boolean(mediaConfig)}:out];
        });
        return res.status(code).json(action==='media'&&code===200?await media.issueToken(mediaConfig,out):out);
      }
      const owner=activeSession(req.get('Cookie'),cfg.key,at);
      const guestId=owner?null:guests.guestId(req.get('Cookie'),cfg.key,at);
      if(!owner&&!guestId)return res.status(401).json({error:'UNAUTHENTICATED'});
      if(req.path==='/api/logout'&&req.method==='POST'){res.set('Set-Cookie',cookie('',0));return res.json({ok:true});}
      const db=getDb(), w=db.doc('humanWarRoom/control'), p=db.doc('agentBridgeStaging/board');
      const empty=()=>({teams:[],comments:{}});
      if(req.path==='/api/project-invites'&&req.method==='POST'){
        if(!owner)return res.status(403).json({error:'INVITE_OWNER_ONLY'});
        const projectId=req.body?.projectId;
        if(typeof projectId!=='string'||!idPattern.test(projectId))return res.status(400).json({error:'INVALID_PROJECT'});
        const [code,out]=await db.runTransaction(async tx=>{
          const work=(await tx.get(w)).data()??empty();
          if(!activeProject(work,projectId))return [404,{error:'CHAT_PROJECT_NOT_FOUND'}];
          const ref=chat.chatRef(db,projectId), room=(await tx.get(ref)).data();
          const [code,out,next]=invites.ownerEdit(room,req.body,chat.projectKey(projectId),now());
          chat.persistRoom(tx,ref,room,next);
          return [code,out];
        });
        return res.status(code).json(out);
      }
      if(req.path==='/api/project-media'&&req.method==='POST'){
        if(!owner)return res.status(403).json({error:'MEDIA_OWNER_ONLY'});
        if(!mediaConfig)return res.status(404).json({error:'MEDIA_DISABLED'});
        const projectId=req.body?.projectId;
        if(typeof projectId!=='string'||!idPattern.test(projectId)||!media.requestValid(req.body))
          return res.status(400).json({error:'MEDIA_INVALID_REQUEST'});
        const grant=await db.runTransaction(async tx=>{
          const work=(await tx.get(w)).data()??empty();
          if(!activeProject(work,projectId))return null;
          return media.checkPresence({db,tx,projectId,body:req.body,at:now()});
        });
        if(!grant)return res.status(409).json({error:'MEDIA_NOT_IN_CHAT'});
        return res.json(await media.issueToken(mediaConfig,grant));
      }
      if(req.path==='/api/project-chat'&&req.method==='POST'){
        if(!owner)return res.status(403).json({error:'CHAT_OWNER_ONLY'});
        const projectId=req.body?.projectId;
        if(typeof projectId!=='string'||!idPattern.test(projectId))return res.status(400).json({error:'INVALID_PROJECT'});
        const [code,out]=await db.runTransaction(async tx=>{
          const work=(await tx.get(w)).data()??empty();
          if(!activeProject(work,projectId))return [404,{error:'CHAT_PROJECT_NOT_FOUND'}];
          return chat.chatTransaction({db,tx,team:{projectId},identity:chat.ownerChat,body:req.body,at:now()});
        });
        return res.status(code).json(out);
      }
      if(req.path==='/api/meetings'&&['GET','POST'].includes(req.method)){
        const teamId=req.method==='GET'?req.query?.teamId:req.body?.teamId;
        if(typeof teamId!=='string'||!idPattern.test(teamId))return res.status(400).json({error:'INVALID_TEAM'});
        const access=(work)=>{
          const guest=guestId?guests.lookup(work,guestId,at):null;
          if(guestId&&!guest)return [401,null,null];
          if(guest&&guest.teamId!==teamId)return [404,null,null];
          if(guest&&req.method==='POST'&&(guest.role!=='contributor'||req.body?.action!=='meeting-message'))return [403,null,null];
          const team=meetings.meetingTeam(work,work.teams.find(t=>t.id===teamId));
          return [team?200:404,team,guest?.id??'diogo'];
        };
        if(req.method==='GET'){
          const work=(await w.get()).data()??empty();
          const [status,team]=access(work);
          return res.status(status).json(team?{meetings:meetings.list(work,team)}:{error:'MEETING_ACCESS'});
        }
        const [status,result]=await db.runTransaction(async tx=>{
          const work=(await tx.get(w)).data()??empty();
          const [code,team,actor]=access(work);
          if(!team)return [code,{error:'MEETING_ACCESS'}];
          const [status,result]=meetings.editMeeting(work,team,req.body,actor,at,randomUUID);
          if(status<300){
            if(Buffer.byteLength(JSON.stringify(work),'utf8')>750000)return [429,{error:'WORKSPACE_FULL'}];
            tx.set(w,work);
          }
          return [status,result];
        });
        return res.status(status).json(result);
      }
      if(guestId){
        if(req.path==='/api/board'&&req.method==='GET'){
          const value=(await w.get()).data()??empty(), guest=guests.lookup(value,guestId,at);
          if(!guest)return res.status(401).json({error:'UNAUTHENTICATED'});
          return res.json(viewWorkspace(value,[],at,guest));
        }
        if(req.path==='/api/action'&&req.method==='POST'&&req.body&&!Array.isArray(req.body)&&typeof req.body==='object'){
          const code=await db.runTransaction(async tx=>{
            const value=(await tx.get(w)).data()??empty(), guest=guests.lookup(value,guestId,at);
            if(!guest)return 401;
            const status=editGuest(value,guest,req.body,at);
            if(status===200){
              if(Buffer.byteLength(JSON.stringify(value),'utf8')>750000)return 429;
              tx.set(w,value);
            }
            return status;
          });
          return res.status(code).json(code===200?{ok:true}:{error:'ACTION_REJECTED'});
        }
        return res.status(403).json({error:'NOT_ALLOWED'});
      }
      if(req.path==='/api/human-access'&&req.method==='POST'){
        if(!req.body||Array.isArray(req.body)||typeof req.body!=='object')return res.status(400).json({error:'INVALID_GUEST'});
        const [status,result]=await db.runTransaction(async tx=>{
          const value=(await tx.get(w)).data()??empty();
          if(typeof req.body.login==='string'&&equal(req.body.login.toLowerCase(),cfg.login))return [409,{error:'OWNER_LOGIN_RESERVED'}];
          const [code,body,changed]=guests.manage(value,req.body,at);
          if(changed){
            if(Buffer.byteLength(JSON.stringify(value),'utf8')>750000)return [429,{error:'WORKSPACE_FULL'}];
            tx.set(w,value);
          }
          return [code,body];
        });
        return res.status(status).json(result);
      }
      if(['/api/attachments','/api/attachment'].includes(req.path)){
        return await evidenceRoute(db,req,res,{actor:'diogo',at,download:req.path.endsWith('/attachment'),check:async(id,tx)=>{
          const read=d=>tx?tx.get(d):d.get();
          const [work,pilot]=await Promise.all([read(w),read(p)]);
          return (pilot.data()?.cards??[]).some(c=>c.id===id)||(work.data()?.teams??[]).some(t=>!t.archived&&t.cards.some(c=>c.id===id));
        }});
      }
      if(req.path==='/api/agent-keys'&&req.method==='POST'){
        const [code,body]=await keyAdmin(db)(req.body??{},at);return res.status(code).json(body);
      }
      if(req.path==='/api/introductions'&&req.method==='GET')return res.json({round:forHuman(await introductionRepository(db).read())});
      if(req.path==='/api/introductions/capability'&&req.method==='POST'){
        const status=await introductionRepository(db).editCapability(req.body,at);
        return res.status(status).json(status===200?{ok:true}:{error:'CAPABILITY_REJECTED'});
      }
      if(req.path==='/api/introductions'&&req.method==='POST'){
        const result=await introductionRepository(db).note(req.body?.actor,req.body?.text,at);
        return res.status(result).json(result===200?{ok:true}:{error:'NOTE_REJECTED'});
      }
      if(req.path==='/api/board'&&req.method==='GET'){
        const [work,pilot]=await db.getAll(w,p);
        return res.json({...viewWorkspace(work.data()??empty(),pilot.data()?.cards??[],at),agentEndpoint,...(mediaConfig?{mediaAvailable:true}:{})});
      }
      if(req.path==='/api/action'&&req.method==='POST'&&req.body&&!Array.isArray(req.body)&&typeof req.body==='object'){
        const [status,out]=await db.runTransaction(async tx=>{
          const [work,pilot]=await tx.getAll(w,p);
          const value=work.data()??empty(), cards=pilot.data()?.cards??[];
          const {action,teamId}=req.body;
          const response=editWorkspace(value,cards,req.body,at);
          if(response===429){
            if(['team-create','team-restore'].includes(action))return [429,{error:'ACTIVE_TEAM_LIMIT'}];
            if(['project-create','project-restore'].includes(action))return [429,{error:'ACTIVE_PROJECT_LIMIT'}];
          }
          if(response!==200)return [response,{error:'ACTION_REJECTED'}];
          if(Buffer.byteLength(JSON.stringify(value),'utf8')>750000 || Buffer.byteLength(JSON.stringify(cards),'utf8')>750000)return [429,{error:'WORKSPACE_FULL'}];
          if(teamId==='pilot' && ['take','submit'].includes(action)) tx.update(p,{cards});
          else tx.set(w,value);
          return [200,{ok:true}];
        });
        return res.status(status).json(out);
      }
      return res.status(404).json({error:'NOT_FOUND'});
    } catch { return res.status(503).json({error:'UNAVAILABLE'}); }
  };
}
module.exports={createHumanHandler,editWorkspace,viewWorkspace,editGuest,mint,activeSession};
