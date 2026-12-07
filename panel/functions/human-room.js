'use strict';
const {randomUUID, createHmac, createHash, timingSafeEqual} = require('node:crypto');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {recordCost}=require('./card-cost');
const budget=require('./card-stage-budget');
const {timeline}=require('./card-timeline');
const {isSolo,mode:soloMode}=require('./solo-card');
const {evidenceRoute}=require('./card-evidence');
const {keyAdmin}=require('./agent-durable');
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
const people = new Set(['diogo','julia','jorginho','omeguinha']);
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
    if(!title||!check||!people.has(body.owner)||!Array.isArray(needs)||needs.length>8||new Set(needs).size!==needs.length||needs.some(id=>!allowedDeps.some(m=>m.id===id)))return 400;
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
  if(action==='team-create' || action==='team-edit'){
    const name=clean(body.name,70);
    const roles=body.roles;
    if(!name || !roles || !['coordinator','executor','reviewer'].every(r=>people.has(roles[r])))return 400;
    if(action==='team-create'){
      if(work.teams.length>=15)return 429;
      work.teams.push({id:makeId(),name,durableOnly:true,roles:{coordinator:roles.coordinator,executor:roles.executor,reviewer:roles.reviewer},archived:false,cards:[]});
    }else{
      if(!team || team.archived)return 404;
      team.name=name;team.roles={coordinator:roles.coordinator,executor:roles.executor,reviewer:roles.reviewer};
    }
    return 200;
  }
  if(action==='team-archive'||action==='team-restore'){
    if(!team)return 404;
    if(action==='team-archive' && body.confirm!==team.name)return 409;
    team.archived=action==='team-archive';return 200;
  }
  if(action==='card-create'){
    if(!team||team.archived)return 404;
    const title=clean(body.title,100), note=clean(body.note,900);
    const mode=body.completionMode??'review';
    if(!title || !note || !['review',soloMode].includes(mode))return 400;
    const solo=mode===soloMode;
    if(solo){
      if(team.roles?.coordinator!=='julia'||body.assignee!=='julia'||body.reviewer!=null)return 400;
    }else if(!people.has(body.assignee)||!people.has(body.reviewer)||body.assignee===body.reviewer)return 400;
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
function viewWorkspace(work,pilotRows,at) {
  const cards=(rows,pilot,id,team)=>rows.map(c=>{
    const view=cardView(c,pilot,at);
    if(!pilot&&isMilestoneBlocked(team,c,work))Object.assign(view,{blocked:true,canTake:false,canMove:false,canSubmit:false,canReview:false,takeoverStage:null});
    return {...view,timeline:timeline(c,view),costRecords:pilot?[]:c.costRecords??[],unlockAfter:c.unlockAfter??null,
    description: c.note ?? c.text ?? '',
    comments:work.comments[id+'_'+c.id]??[]};});
  return {now:at,teams:[
    {id:'pilot',name:'War Room · agentes e humanos',pilot:true,archived:false,roles:{coordinator:'julia',executor:'jorginho',reviewer:'omeguinha'},
      milestones:milestones(work,'pilot',pilotRows),cards:cards(pilotRows,true,'pilot')},
    ...work.teams.map(t=>({id:t.id,name:t.name,roles:t.roles,archived:t.archived,agentKeys:(t.agentKeys??[]).map(({id,role,actor,expiresAt,revoked})=>({id,role,actor,expiresAt,revoked})),milestones:t.archived?[]:milestones(work,t.id),cards:t.archived?[]:cards(t.cards,false,t.id,t)}))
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
const files = new Map([['/',['index.html','html']],['/app.js',['app.js','application/javascript']],['/style.css',['style.css','text/css']],['/agente.openapi.json',['agente.openapi.json','application/json']]]);
function createHumanHandler({getDb,getConfig,now=Date.now,allowedOrigins=process.env.AIWARROOM_ALLOWED_ORIGINS,agentEndpoint=deployedAgentEndpoint()}) {
  const origins=httpsOrigins(allowedOrigins);
  return async (req,res) => {
    res.set('Cache-Control','private, no-store');
    res.set('X-Content-Type-Options','nosniff');
    res.set('Referrer-Policy','no-referrer');
    res.set('X-Frame-Options','DENY');
    res.set('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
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
        if(!equal(req.body?.password,cfg.password) || !equal(req.body?.login?.toLowerCase?.(),cfg.login))
          return res.status(401).json({error:'LOGIN_FAILED'});
        res.set('Set-Cookie',cookie(mint(cfg.key,at),ttl));return res.status(200).json({ok:true});
      }
      if(!activeSession(req.get('Cookie'),cfg.key,at))return res.status(401).json({error:'UNAUTHENTICATED'});
      if(req.path==='/api/logout'&&req.method==='POST'){res.set('Set-Cookie',cookie('',0));return res.json({ok:true});}
      const db=getDb(), w=db.doc('humanWarRoom/control'), p=db.doc('agentBridgeStaging/board');
      const empty=()=>({teams:[],comments:{}});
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
        return res.json({...viewWorkspace(work.data()??empty(),pilot.data()?.cards??[],at),agentEndpoint});
      }
      if(req.path==='/api/action'&&req.method==='POST'&&req.body&&!Array.isArray(req.body)&&typeof req.body==='object'){
        const status=await db.runTransaction(async tx=>{
          const [work,pilot]=await tx.getAll(w,p);
          const value=work.data()??empty(), cards=pilot.data()?.cards??[];
          const response=editWorkspace(value,cards,req.body,at);
          if(response===200){
            if(Buffer.byteLength(JSON.stringify(value),'utf8')>750000 || Buffer.byteLength(JSON.stringify(cards),'utf8')>750000) return 429;
            if(req.body.teamId==='pilot' && ['take','submit'].includes(req.body.action)) tx.update(p,{cards});
            else tx.set(w,value);
          }
          return response;
        });
        return res.status(status).json(status===200?{ok:true}:{error:'ACTION_REJECTED'});
      }
      return res.status(404).json({error:'NOT_FOUND'});
    } catch { return res.status(503).json({error:'UNAVAILABLE'}); }
  };
}
module.exports={createHumanHandler,editWorkspace,viewWorkspace,mint,activeSession};
