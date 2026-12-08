'use strict';
const {createHash,timingSafeEqual}=require('node:crypto');
const {isMilestoneBlocked}=require('./milestones');
const waitReasons=new Set(['person','connection','human_decision','human_approval','human_access']);
const statuses=new Set(['working','waiting','noted']);
const id=/^[a-f0-9-]{36}$/;
const scope=(c,actor,pilot)=>actor.id==='omeguinha' ? pilot&&c.omegaTraining===true&&c.reviewer===actor.id : [c.assignee,c.reviewer].includes(actor.id);
const live=(c,at)=>!Number.isFinite(c.expiresAt)||c.expiresAt>at;
const held=c=>Boolean(c.dependsOn&&c.dependencyApprovedAt==null);
function omegaCredential(raw,hex){
 if(!/^[a-f0-9]{64}$/.test(hex??'')||!/^[a-f0-9]{64}$/.test(raw??''))return false;
 return timingSafeEqual(Buffer.from(hex,'hex'), createHash('sha256').update(raw).digest());
}
function listings(pilotRows,work,actor,at){
 const rows=pilotRows.map(c=>({c,pilot:true,blocked:held(c),team:'War Room'}));
 if(actor.id!=='omeguinha')for(const team of work?.teams??[])if(!team.archived&&!team.durableOnly)for(const c of team.cards??[])rows.push({c,pilot:false,blocked:isMilestoneBlocked(team,c,work),team:team.name});
 return rows.filter(x=>live(x.c,at)&&scope(x.c,actor,x.pilot));
}
function actionFor(x,actor){
 const {c,blocked}=x;
 if(blocked)return null;
 if(c.status==='review'&&c.reviewer===actor.id&&c.assignee!==actor.id)return 'review';
 if(['queued','working','waiting'].includes(c.status)&&c.assignee===actor.id)return 'execute';
 return null;
}
function describe(rows,actor){
 const tasks=rows.map(x=>({id:x.c.id,title:x.c.title,team:x.team,status:x.c.status,action:actionFor(x,actor),
  blocked:x.blocked,update:[...(x.c.history??[])].reverse().find(e=>e.event==='progress'&&e.by===actor.id)??null}));
 return {actor:actor.id,available:tasks.filter(c=>c.action),blocked:tasks.filter(c=>c.blocked&&c.status!=='done')};
}
function applyProgress(rows,body,actor,at){
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['id','state','text','eventId','waitReason'].includes(k)))return [400,{error:'INVALID_PROGRESS'}];
 if(!id.test(body.id??'')||!id.test(body.eventId??'')||!statuses.has(body.state)||typeof body.text!=='string')return [400,{error:'INVALID_PROGRESS'}];
 if(body.waitReason!==undefined&&(body.state!=='waiting'||!waitReasons.has(body.waitReason)))return [400,{error:'INVALID_WAIT_REASON'}];
 const text=body.text.trim();
 if(!text||text.length>320)return [400,{error:'INVALID_PROGRESS'}];
 const x=rows.find(row=>row.c.id===body.id);
 if(!x)return [404,{error:'NOT_FOUND'}];
 const c=x.c, trail=c.history??[];
 const repeat=trail.find(e=>e.event==='progress'&&e.by===actor.id&&e.eventId===body.eventId);
 if(repeat)return repeat.text===text&&repeat.state===body.state&&repeat.waitReason===body.waitReason?[200,{event:repeat,duplicate:true}]:[409,{error:'EVENT_CONFLICT'}];
 const action=actionFor(x,actor);
 if(!action)return [409,{error:'NO_CURRENT_ACTION'}];
 const previous=[...trail].reverse().find(e=>e.event==='progress'&&e.by===actor.id);
 if(previous&&previous.text===text&&previous.state===body.state&&previous.waitReason===body.waitReason&&at-previous.at<30000)return [200,{event:previous,duplicate:true}];
 if(previous&&at-previous.at<2500)return [429,{error:'PROGRESS_TOO_FREQUENT'}];
 if(body.state==='working'&&action==='execute'&&c.status==='queued')c.status='working';
 const event={by:actor.id,at,event:'progress',eventId:body.eventId,state:body.state,text,...(body.waitReason?{waitReason:body.waitReason}:{})};
 c.history=[...trail,event].slice(x.pilot?-20:-30);
 return [201,{event,status:c.status},x];
}
function progressRoute(getDb,now){
 return async(req,res,actor)=>{
   if(!actor)return res.status(401).json({error:'UNAUTHORIZED'});
   if(!['GET','POST'].includes(req.method))return res.status(405).json({error:'METHOD_NOT_ALLOWED'});
   if(req.method==='POST'&&!req.is('application/json'))return res.status(415).json({error:'JSON_REQUIRED'});
   const db=getDb(),p=db.doc('agentBridgeStaging/board'),w=db.doc('humanWarRoom/control');
   const at=now();
   if(req.method==='GET'){
     const pilot=(await p.get()).data()?.cards??[];
     const work=actor.id==='omeguinha'?null:(await w.get()).data();
     return res.json(describe(listings(pilot,work,actor,at),actor));
   }
   const [code,body]=await db.runTransaction(async tx=>{
     const pilot=(await tx.get(p)).data()?.cards??[];
     const work=actor.id==='omeguinha'?null:(await tx.get(w)).data();
     const [status,result,changed]=applyProgress(listings(pilot,work,actor,at),req.body,actor,at);
     if(changed){
       const record=changed.pilot?{cards:pilot}:work;
       if(Buffer.byteLength(JSON.stringify(record),'utf8')>750000)return [429,{error:'WORKSPACE_FULL'}];
       tx.set(changed.pilot?p:w,record);
     }
     return [status,result];
   });
   return res.status(code).json(body);
 };
}
module.exports={progressRoute,omegaCredential,listings,applyProgress,describe};
