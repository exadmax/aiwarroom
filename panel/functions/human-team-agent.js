'use strict';
const {isMilestoneBlocked}=require('./milestones');
const {UUID}=require('./cards');
const record=(c,by,event,at,text)=>{c.history=[...(c.history??[]),{by,event,at,...(text?{text}:{})}].slice(-30);};
const validText=v=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=900?v.trim():null;
const visible=w=>(w?.teams??[]).filter(t=>!t.archived&&!t.durableOnly).flatMap(t=>t.cards.filter(card=>!isMilestoneBlocked(t,card,w)).map(card=>({card,team:t.name})));
const publicCard=({card:c,team})=>({id:c.id,kind:'card',title:c.title,text:c.note,team,status:c.status,assignee:c.assignee,reviewer:c.reviewer,
  ...(c.history?.at(-1)?.event==='returned'?{feedback:c.history.at(-1).text}:{})});
function teamQueue(work,actor){
 const rows=visible(work);
 if(actor.id==='jorginho'&&actor.role==='worker'){
   const ready=rows.filter(({card:c})=>c.assignee===actor.id&&['queued','working'].includes(c.status));
   return {ready:ready.map(publicCard), review:[], submitted:rows.filter(({card:c})=>c.assignee===actor.id&&['review','done'].includes(c.status)).map(publicCard)};
 }
 if(actor.id==='julia'&&actor.role==='operator')
   return {ready:[],submitted:[],review:rows.filter(({card:c})=>c.reviewer===actor.id&&c.assignee!==actor.id&&c.status==='review').map(publicCard)};
 return {ready:[],review:[],submitted:[]};
}
function teamChange(work,action,body,actor,at){
 if(typeof body.id!=='string'||!UUID.test(body.id))return [404,{error:'NOT_FOUND'}];
 const row=visible(work).find(({card})=>card.id===body.id);
 if(!row)return [404,{error:'NOT_FOUND'}];
 const c=row.card,isWorker=actor.role==='worker'&&actor.id==='jorginho'&&c.assignee===actor.id;
 const reviewer=actor.role==='operator'&&actor.id==='julia'&&c.reviewer===actor.id&&c.assignee!==actor.id;
 if(action==='claim'||action==='reply'){
   if(!isWorker)return [404,{error:'NOT_FOUND'}];
   if(!['queued','working'].includes(c.status))return [409,{error:'WRONG_STATE'}];
   if(action==='claim'){
     if(c.status==='working')return [200,{card:publicCard(row)},false];
     c.status='working';record(c,actor.id,'claimed',at);
   } else {
     const text=validText(body.text);if(!text)return [400,{error:'INVALID_REPLY'}];
     c.status='review';record(c,actor.id,'delivered',at,text);
   }
 }else if(action==='review'){
   if(!reviewer)return [404,{error:'NOT_FOUND'}];
   if(c.status!=='review')return [409,{error:'WRONG_STATE'}];
   const text=validText(body.text);if(!text||!['approve','return'].includes(body.decision))return [400,{error:'INVALID_REVIEW'}];
   c.status=body.decision==='approve'?'done':'queued';
   record(c,actor.id,c.status==='done'?'approved':'returned',at,text);
 }else return [404,{error:'NOT_FOUND'}];
 return [200,{card:publicCard(row)},true];
}
function humanTeamRepository(db){
 const doc=db.doc('humanWarRoom/control');
 return {
  read:async actor=>teamQueue((await doc.get()).data(),actor),
  change:(action,body,actor,at)=>db.runTransaction(async tx=>{
   const w=(await tx.get(doc)).data();
   const [status,response,changed]=teamChange(w,action,body,actor,at);
   if(changed)tx.set(doc,w);
   return [status,response];
  }),
 };
}
module.exports={humanTeamRepository,teamQueue,teamChange};
