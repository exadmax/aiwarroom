'use strict';
const budget=require('./card-stage-budget');
const {isSolo}=require('./solo-card');
const defaults=[{id:'julia',label:'J\u00falia',active:true},{id:'jorginho',label:'Toe Jam',active:true},{id:'omeguinha',label:'Omeguinha',active:true}];
const validId=/^[a-z][a-z0-9-]{1,29}$/;
const validAgentId=id=>typeof id==='string'&&validId.test(id)&&!['diogo','constructor','prototype','system','anonymous'].includes(id);
const members=t=>Array.isArray(t?.agentRoster)?t.agentRoster.map(a=>a.id==='jorginho'&&a.label==='Jorginho'?{...a,label:'Toe Jam'}:a):defaults.map(a=>({...a,active:!(t?.inactiveAgents??[]).includes(a.id)}));
const isAgent=(t,id)=>validAgentId(id)&&members(t).some(a=>a.id===id&&a.active===true);
const isPerson=(t,id)=>id==='diogo'||isAgent(t,id);
const initialRoster=()=>defaults.filter(a=>a.id!=='omeguinha').map(a=>({...a}));
const canAssign=(t,id,role)=>id==='diogo'||(isAgent(t,id)&&(t?.roles?.[role]===id||t?.reserves?.[role==='executor'?'execute':'review']?.actor===id));
function manageAgents(work,t,body,at){
 if(!t||t.archived)return 404;
 const id=body.actor;
 if(!validAgentId(id))return 400;
 const roster=members(t), prior=roster.find(a=>a.id===id);
 if(body.action==='agent-rename'){
  const label=typeof body.label==='string'?body.label.trim():'';
  if(!label||label.length>50)return 400;
  if(!prior?.active)return 409;
  t.agentRoster=roster.map(a=>a.id===id?{...a,label}:a);
  return 200;
 }
 if(body.action==='agent-add'){
  const label=typeof body.label==='string'?body.label.trim():'';
  if(!label||label.length>50)return 400;
  if(prior?.active)return 409;
  if(!prior&&roster.length>=32)return 429;
  t.agentRoster=[...roster.filter(a=>a.id!==id),{id,label,active:true}];
  return 200;
 }
 if(!prior?.active)return 409;
 const choices={executor:body.replacementExecutor,reviewer:body.replacementReviewer};
 if(Object.values(choices).some(x=>x!=null&&(!isAgent(t,x)||x===id)))return 400;
 const roles={...(t.roles??{})};
 for(const kind of ['executor','reviewer','coordinator']){
  if(roles[kind]!==id)continue;
  const next=kind==='coordinator'?(choices.executor??choices.reviewer):choices[kind];
  if(!next)return 409;
  roles[kind]=next;
 }
 const reserves=Object.fromEntries(Object.entries(t.reserves??{}).filter(([,r])=>r?.actor!==id));
 const changes=[];
 for(const c of t.cards??[]){
  if(c.status==='done'||![c.assignee,c.reviewer,c.coordinationOwner].includes(id))continue;
  const assignee=c.assignee===id?choices.executor:c.assignee;
  const reviewer=c.reviewer===id?choices.reviewer:c.reviewer;
  const coordinationOwner=c.coordinationOwner===id?(roles.coordinator??choices.executor):c.coordinationOwner;
  if(!assignee||(!isSolo(c)&&(!reviewer||reviewer===assignee))||(isSolo(c)&&assignee!=='julia'))return 409;
  // A replacement must occupy that role or a configured reserve slot so it can obtain an appropriate key.
  if(c.assignee===id&&roles.executor!==assignee&&reserves.execute?.actor!==assignee)return 409;
  if(c.reviewer===id&&roles.reviewer!==reviewer&&reserves.review?.actor!==reviewer)return 409;
  changes.push({c,assignee,reviewer,coordinationOwner});
 }
 const milestones=(t.milestones??[]).filter(m=>m.owner===id&&!work.milestoneAcceptances?.[t.id]?.[m.id]);
 if(milestones.length&&(!roles.coordinator||roles.coordinator===id))return 409;
 t.roles=roles;
 if(t.reserves)t.reserves=reserves;
 t.agentRoster=roster.map(a=>a.id===id?{...a,active:false,removedAt:at}:a);
 t.agentKeys=(t.agentKeys??[]).map(k=>k.actor===id?{...k,revoked:true}:k);
 for(const m of milestones)m.owner=roles.coordinator;
 for(const {c,assignee,reviewer,coordinationOwner} of changes){
  const stage=c.status==='review'?'review':'execute';
  const stageChanged=(stage==='review'?c.reviewer:c.assignee)===id;
  if(c.assignee!==assignee)c.assignee=assignee;
  if(c.reviewer!==reviewer)c.reviewer=reviewer;
  if(c.coordinationOwner!==coordinationOwner)c.coordinationOwner=coordinationOwner;
  const nextOwner=stage==='review'?reviewer:assignee;
  if(stageChanged){
   budget.complete(c,at);
   delete c.deadline;delete c.receipt;
   c.receiptCycle=(c.receiptCycle??0)+1;
   if(c.status==='working')c.status='queued';
   if(c.status==='review')budget.start(c,reviewer,'review',at);
  }
  c.history=[...(c.history??[]),{event:'agent_reassigned',at,by:'diogo',nextOwner,text:'Agente desativado: '+id+'.'}].slice(-30);
 }
 return 200;
}
module.exports={members,isAgent,isPerson,manageAgents,initialRoster,canAssign};
