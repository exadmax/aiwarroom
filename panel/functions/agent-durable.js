'use strict';
const {randomBytes,randomUUID,createHash}=require('node:crypto');
const {isMilestoneBlocked}=require('./milestones');
const stageBudget=require('./card-stage-budget');
const {isSolo,outsideWorkHours}=require('./solo-card');
const {evidenceRoute}=require('./card-evidence');
const {applyProgress}=require('./card-progress');
const meetings=require('./project-meetings');
const saltless=token=>createHash('sha256').update(token).digest('hex');
const keySyntax=/^[a-f0-9]{64}$/;
const uuid=/^[a-f0-9-]{36}$/;
const roles=new Set(['executor','reviewer','solo']);
const sourceRole=slot=>slot==='reserve-executor'?'executor':slot==='reserve-reviewer'?'reviewer':slot;
const actorFor=(team,slot)=>slot==='reserve-executor'?team.reserves?.execute?.actor:slot==='reserve-reviewer'?team.reserves?.review?.actor:slot==='solo'?(team.roles?.coordinator==='julia'?'julia':null):team.roles?.[slot];
const {isAgent}=require('./team-agent-roster');
const chat=require('./project-chat');
const age=90*86400000;
function startStage(card,actor,stage,at){
 if(!actor)return;
 card.stageBudget??={executionMinutes:10,reviewMinutes:10};
 stageBudget.start(card,actor,stage,at);
}
function registration(team,slot,at){
 const role=sourceRole(slot);
 if(!team||team.archived||!roles.has(role)||!isAgent(team,actorFor(team,slot)))return null;
 const token=randomBytes(32).toString('hex');
 return {token,key:{id:randomUUID(),teamId:team.id,role,...(slot!==role?{slot}:{}),actor:actorFor(team,slot),createdAt:at,expiresAt:at+age,revoked:false},hash:saltless(token)};
}
function activeKey(key,team,at){
 return Boolean(key&&team&&!team.archived&&!key.revoked&&roles.has(key.role)&&isAgent(team,key.actor)&&!(team.agentKeys??[]).some(k=>k.id===key.id&&k.revoked)&&key.teamId===team.id
   &&sourceRole(key.slot??key.role)===key.role&&actorFor(team,key.slot??key.role)===key.actor&&Number.isFinite(key.expiresAt)&&key.expiresAt>at);
}
function cardScope(team,work,key){
 return team.cards.filter(c=>!isMilestoneBlocked(team,c,work)&&(isSolo(c)
   ? key.role==='solo'&&key.actor==='julia'&&c.assignee==='julia'&&c.reviewer==null
   : key.role==='executor'?c.assignee===key.actor:key.role==='reviewer'&&c.reviewer===key.actor&&c.assignee!==key.actor));
}
const phase=(c,k)=>['executor','solo'].includes(k.role)?['queued','working'].includes(c.status):c.status==='review';
const receiptId=(c,k)=>saltless(JSON.stringify([c.id,k.role,k.actor,c.receiptCycle??0]));
const projection=(c,at,k)=>({id:c.id,title:c.title,text:c.note,status:c.status,assignee:c.assignee,reviewer:c.reviewer,completionMode:isSolo(c)?'solo':'review',
 ...(k?{receiptId:receiptId(c,k),receivedAt:c.receipt?.id===receiptId(c,k)?c.receipt.at:null}:{}),
 deadline:stageBudget.etaStatus(c,at),
 progress:[...(c.history??[])].reverse().find(e=>e.event==='progress')??null,
 ...(c.status==='review'?{delivery:[...(c.history??[])].reverse().find(e=>e.event==='delivered')?.text??null}:{})});
function eligibleCards(team,work,key,at=Date.now()){
 if(key.role==='solo'&&!outsideWorkHours(at))return [];
 return cardScope(team,work,key).filter(c=>phase(c,key)).map(c=>projection(c,at,key));
}
function moveCards(team,work,key,mode,args,at){
 const row=cardScope(team,work,key).find(c=>c.id===args.id);
 if(!row)return [404,{error:'NOT_FOUND'}];
 const c=row;
 if(isSolo(c)&&!outsideWorkHours(at))return [409,{error:'SOLO_OUTSIDE_HOURS_ONLY'}];
 if(mode==='ack'){
   if(!phase(c,key))return [409,{error:'WRONG_PHASE'}];
   const id=receiptId(c,key);
   if(args.receiptId!==id)return [409,{error:'STALE_RECEIPT'}];
   if(c.receipt?.id===id)return [200,{receivedAt:c.receipt.at,duplicate:true},false];
   c.receipt={id,by:key.actor,at,role:key.role};
   c.history=[...(c.history??[]),{event:'received',by:key.actor,at,nextOwner:key.actor}].slice(-30);
   return [200,{receivedAt:at},true];
 }
 if(mode==='eta'){
   if(!phase(c,key))return [409,{error:'WRONG_PHASE'}];
   return stageBudget.submitEta(c,key.actor,args.etaMinutes,at);
 }
 if(mode==='finish-solo'){
   if(!isSolo(c)||key.role!=='solo'||c.status!=='working')return [409,{error:'WRONG_PHASE'}];
   const fields=['result','validation','evidence'];
   const details=Object.fromEntries(fields.map(f=>[f,typeof args[f]==='string'?args[f].trim():'']));
   if(fields.some(f=>!details[f]||details[f].length>650))return [400,{error:'INVALID_SOLO_EVIDENCE'}];
   const text='Resultado: '+details.result+'\nValidação: '+details.validation+'\nEvidência: '+details.evidence;
   c.status='done';delete c.deadline;stageBudget.complete(c,at);
   c.history=[...(c.history??[]),{by:key.actor,at,event:'solo_completed',text}].slice(-30);
   return [200,{card:projection(c,at)},true];
 }
 if(mode==='progress'){
   if(isSolo(c)&&!phase(c,key)||key.role==='executor'&&c.status==='review'||key.role==='reviewer'&&c.status!=='review')return [409,{error:'WRONG_PHASE'}];
   const [code,res,changed]=applyProgress([{c,pilot:false,blocked:false}],args,{id:key.actor},at);
   if(changed&&['executor','solo'].includes(key.role)&&args.state==='working')startStage(c,key.actor,'execute',at);
   if(changed)stageBudget.trackConnection(c,key.actor,args.state,args.waitReason,at);
   return [code,res,Boolean(changed)];
 }
 if(!phase(c,key))return [409,{error:'WRONG_PHASE'}];
 let event,text;
 if(mode==='claim'&&['executor','solo'].includes(key.role)){
   if(c.status==='working')return [200,{card:projection(c,at)},false];
   c.status='working';event='claimed';startStage(c,key.actor,'execute',at);
 }else if(mode==='replies'&&key.role==='executor'){
   text=typeof args.text==='string'?args.text.trim():'';
   if(!text||text.length>900)return [400,{error:'INVALID_REPLY'}];
   c.status='review';c.receiptCycle=(c.receiptCycle??0)+1;delete c.receipt;event='delivered';stageBudget.complete(c,at);startStage(c,c.reviewer,'review',at);
 }else if(mode==='review'&&key.role==='reviewer'){
   text=typeof args.text==='string'?args.text.trim():'';
   if(!text||text.length>900||!['approve','return'].includes(args.decision))return [400,{error:'INVALID_REVIEW'}];
   c.status=args.decision==='approve'?'done':'queued';if(c.status==='queued'){c.receiptCycle=(c.receiptCycle??0)+1;delete c.receipt;}event=c.status==='done'?'approved':'returned';stageBudget.complete(c,at);
 }else return [403,{error:'WRONG_ROLE'}];
 c.history=[...(c.history??[]),{by:key.actor,at,event,...(['claimed','delivered','returned'].includes(event)?{nextOwner:(event==='delivered'?c.reviewer:c.assignee)??null}:{}),...(text?{text}:{})}].slice(-30);
 return [200,{card:projection(c,at)},true];
}
const {agentMcp}=require('./agent-mcp');
function inboxProjection(team,work,key,at){
 const cards=eligibleCards(team,work,key,at);
 return {team:{id:team.id,name:team.name,...(team.projectId?{projectId:team.projectId}:{})},agent:key.actor,role:key.role,message:cards[0]??null,cards};
}
const executeTeam=()=>process.env.AIWARROOM_MCP_EXEC_TEAM_ID;
function isMcpExecutor(key,teamId){
 return Boolean(teamId&&key?.scope==='mcp-execute'&&key.teamId===teamId&&key.role==='executor'&&!key.slot);
}
function registeredMcpExecutor(key,team){
 return team?.agentKeys?.some(k=>k.id===key.id&&k.scope==='mcp-execute'&&k.actor===key.actor&&!k.revoked)===true;
}
function mcpTransition(team,work,key,mode,args,at){
 const c=cardScope(team,work,key).find(c=>c.id===args.id);
 if(!c)return [404,{error:'NOT_FOUND'}];
 if(mode==='replies'&&c.status==='review'&&args.receiptId===receiptId({...c,receiptCycle:c.receiptCycle-1},key)){
   const last=c.history?.at(-1);
   if(last?.event==='delivered'&&last.by===key.actor&&last.text===args.text.trim())return [200,{card:projection(c,at)},false];
 }
 if(!phase(c,key))return [409,{error:'WRONG_PHASE'}];
 if(args.receiptId!==receiptId(c,key))return [409,{error:'STALE_RECEIPT'}];
 if(mode==='replies'&&(c.status!=='working'||!c.reviewer||c.reviewer===key.actor))return [409,{error:'REVIEW_HANDOFF_REQUIRED'}];
 return moveCards(team,work,key,mode,args,at);
}
function createDurableHandler({getDb,now=Date.now,mcpExecuteTeam=executeTeam}){
 return async(req,res)=>{
   res.set('Cache-Control','private, no-store');
   res.set('X-Content-Type-Options','nosniff');
   if(['/mcp','/mcp-execution'].includes(req.path))return agentMcp(req,res,async token=>{
     const db=getDb(),at=now();
     const key=(await db.doc('warRoomAgentKeys/'+saltless(token)).get()).data();
     const canExecute=isMcpExecutor(key,mcpExecuteTeam());
     if(req.path==='/mcp-execution'?!canExecute:key?.scope!=='mcp-read')return null;
     const work=(await db.doc('humanWarRoom/control').get()).data();
     const team=work?.teams?.find(t=>t.id===key.teamId);
     return activeKey(key,team,at)&&(!canExecute||registeredMcpExecutor(key,team))?{inbox:inboxProjection(team,work,key,at),canExecute}:null;
   },async(token,mode,args)=>{
     const db=getDb(),ref=db.doc('warRoomAgentKeys/'+saltless(token)),workRef=db.doc('humanWarRoom/control');
     return db.runTransaction(async tx=>{
       const at=now(),key=(await tx.get(ref)).data();
       if(!isMcpExecutor(key,mcpExecuteTeam()))return [401,{error:'UNAUTHORIZED'}];
       const work=(await tx.get(workRef)).data(),team=work?.teams?.find(t=>t.id===key.teamId);
       if(!activeKey(key,team,at)||!registeredMcpExecutor(key,team))return [401,{error:'UNAUTHORIZED'}];
       const [code,out,changed]=mcpTransition(team,work,key,mode,args,at);
       if(changed){
         if(Buffer.byteLength(JSON.stringify(work),'utf8')>750000)return [429,{error:'WORKSPACE_FULL'}];
         tx.set(workRef,work);
       }
       return [code,out];
     });
   });
   const path=/^\/v1\/(inbox|meetings|meeting-message|meeting-emergency|meeting-ack|claim|replies|review|progress|ack|eta|finish-solo|attachments|attachment|project-chat)$/.exec(req.path);
   if(!path)return res.status(404).json({error:'NOT_FOUND'});
   const evidence=['attachments','attachment'].includes(path[1]);
   if(!evidence&&req.method!==(['inbox','meetings'].includes(path[1])?'GET':'POST'))return res.status(405).json({error:'METHOD_NOT_ALLOWED'});
   const token=req.get('X-AIWarRoom-Key');
   if(!keySyntax.test(token??''))return res.status(401).json({error:'UNAUTHORIZED'});
   if(req.rawBody?.length>(path[1]==='attachments'?4200000:4096))return res.status(413).json({error:'TOO_LARGE'});
   if(req.method==='POST'&&(!req.is('application/json')||!req.body||(!['meeting-emergency','project-chat'].includes(path[1])&&!uuid.test(req.body.id??''))))return res.status(400).json({error:'INVALID_BODY'});
   try{
     const db=getDb(),ref=db.doc('warRoomAgentKeys/'+saltless(token)),workRef=db.doc('humanWarRoom/control'),at=now();
     if(evidence){
       const key=(await ref.get()).data();
       if(!key||key.scope!==undefined||key.revoked||key.expiresAt<=at)return res.status(401).json({error:'UNAUTHORIZED'});
       return await evidenceRoute(db,req,res,{actor:key.actor,at,download:path[1]==='attachment',check:async(id,tx,writing)=>{
         const identity=tx?(await tx.get(ref)).data():key;
         const work=(await (tx?tx.get(workRef):workRef.get())).data();
         const team=work?.teams?.find(t=>t.id===identity?.teamId);
         if(identity?.scope!==undefined||!activeKey(identity,team,at))return false;
         const card=cardScope(team,work,identity).find(c=>c.id===id);
         return Boolean(card&&(!writing||(phase(card,identity)&&(!isSolo(card)||outsideWorkHours(at)))));
       }});
     }
     if(req.method==='GET'){
       const key=(await ref.get()).data();
       if(!key||key.scope!==undefined||key.revoked||key.expiresAt<=at)return res.status(401).json({error:'UNAUTHORIZED'});
       const work=(await workRef.get()).data(), team=work?.teams?.find(t=>t.id===key.teamId);
       if(!activeKey(key,team,at))return res.status(401).json({error:'UNAUTHORIZED'});
       if(path[1]==='meetings')return res.json({teamId:team.id,meetings:meetings.meetingTeam(work,team)?meetings.list(work,team):[]});
       return res.json(inboxProjection(team,work,key,at));
     }
     const [status,payload]=await db.runTransaction(async tx=>{
       const key=(await tx.get(ref)).data();
       if(!key||key.scope!==undefined||key.revoked||key.expiresAt<=at)return [401,{error:'UNAUTHORIZED'}];
       const work=(await tx.get(workRef)).data(),team=work?.teams?.find(t=>t.id===key.teamId);
       if(!activeKey(key,team,at))return [401,{error:'UNAUTHORIZED'}];
       const action=path[1];
       if(action==='project-chat'){
         if(!chat.chatTeam(work,team.id)||(req.body.projectId!=null&&req.body.projectId!==team.projectId))return [404,{error:'CHAT_PROJECT_NOT_FOUND'}];
         return chat.chatTransaction({db,tx,team,identity:chat.agentChat(team,key),body:req.body,at:now()});
       }
       if(action==='meeting-emergency'&&(key.role!=='solo'||key.actor!==team.roles?.coordinator))return [403,{error:'NOT_ALLOWED'}];
       const [code,out,changed]=['meeting-message','meeting-emergency','meeting-ack'].includes(action)
        ? (([code,out])=>[code,out,code<300&&!out.duplicate])(meetings.editMeeting(work,team,{...req.body,action},key.actor,at,randomUUID))
        : moveCards(team,work,key,action,req.body,at);
       if(changed){
         if(Buffer.byteLength(JSON.stringify(work),'utf8')>750000)return [429,{error:'WORKSPACE_FULL'}];
         tx.set(workRef,work);
       }
       return [code,out];
     });
     return res.status(status).json(payload);
   }catch{return res.status(503).json({error:'UNAVAILABLE'});}
 };
}
function keyAdmin(db,mcpExecuteTeam=executeTeam){
 const ref=db.doc('humanWarRoom/control');
 return async(body,at)=>db.runTransaction(async tx=>{
   const w=(await tx.get(ref)).data(), t=w?.teams?.find(x=>x.id===body.teamId);
   if(!t||t.archived)return [404,{error:'TEAM_NOT_FOUND'}];
   const keys=t.agentKeys??[];
   if(['create','create-mcp-read','create-mcp-execute'].includes(body.action)){
     const scope=body.action==='create'?undefined:body.action.slice(7);
     if(scope==='mcp-execute'&&(t.id!==mcpExecuteTeam()||body.role!=='executor'))return [403,{error:'MCP_EXECUTION_NOT_ENABLED'}];
     if(scope&&!['executor','reviewer'].includes(body.role))return [400,{error:'INVALID_ROLE'}];
     const config=registration(t,body.role,at);
     if(!config)return [400,{error:'INVALID_ROLE'}];
     if(keys.some(x=>x.scope===scope&&(x.slot??x.role)===body.role&&!x.revoked&&x.expiresAt>at))return [409,{error:'REVOKE_EXISTING_FIRST'}];
     if(keys.filter(k=>k.scope===scope).length>=30)return [429,{error:'KEY_LIMIT'}];
     if(scope)config.key.scope=scope;else t.durableOnly=true;
     t.agentKeys=[...keys,{...config.key,hash:config.hash}];
     tx.set(ref,w);
     tx.create(db.doc('warRoomAgentKeys/'+config.hash),config.key);
     return [201,{key:config.key,token:config.token}];
   }
   if(body.action==='revoke'){
     const old=keys.find(x=>x.id===body.keyId);
     if(!old)return [404,{error:'KEY_NOT_FOUND'}];
     old.revoked=true;tx.set(ref,w);tx.update(db.doc('warRoomAgentKeys/'+old.hash),{revoked:true});
     return [200,{ok:true}];
   }
   return [400,{error:'INVALID_ACTION'}];
 });
}
module.exports={createDurableHandler,keyAdmin,registration,activeKey,eligibleCards,moveCards};
