'use strict';
const labels=new Set(['created','coordination_assigned','received','claimed','human_claimed','human_overdue_takeover','progress','delivered','approved','returned','solo_queued','solo_restored','solo_completed','eta_requested','eta_received','owner_unavailable','fallback_assigned','delivery_attempted','coordination_held','coordination_resumed']);
function timeline(card,view){
 const responsible=view.status==='done'?null:view.status==='review'?view.reviewer??null:view.assignee??null;
 const stageChanges=new Set(['created','claimed','human_claimed','human_overdue_takeover','fallback_assigned','delivered','returned','solo_queued','solo_restored','moved']);
 const holdEvent=[...(card.history??[])].reverse().find(e=>stageChanges.has(e.event)||['coordination_held','coordination_resumed'].includes(e.event)||(e.event==='progress'&&e.by===responsible&&e.state==='working'));
 const coordinationHold=view.status!=='done'&&holdEvent?.event==='coordination_held'?{text:holdEvent.text,at:holdEvent.at}:null;
 const current=[...(card.history??[])].reverse().find(e=>stageChanges.has(e.event)||
  (e.event==='progress'&&e.by===responsible&&e.state!=='noted'));
 const explicit=current?.event==='progress'&&current.state==='waiting'?
  ({person:'blocked_person',connection:'connection',human_decision:'human_decision',human_approval:'human_approval',human_access:'human_access'})[current.waitReason]:null;
 const waiting=view.status==='done'?null:view.blocked?'dependency':view.expired?'expired':
  explicit??(view.deadline?.state==='unavailable'?'unavailable':view.deadline?.state==='awaiting_eta'?'person':
  view.status==='review'&&!responsible?'reviewer':view.status==='waiting'?'unspecified':null)??(coordinationHold?'coordination':null);
 const history=(card.history??[]).filter(e=>labels.has(e?.event)&&Number.isFinite(e.at)).slice(-30)
  .map(e=>({event:e.event,by:e.by??null,at:e.at,...(typeof e.nextOwner==='string'?{nextOwner:e.nextOwner}:{}),...(e.event==='progress'?{state:e.state,text:e.text,...(e.waitReason?{waitReason:e.waitReason}:{})}:e.event==='coordination_held'?{text:e.text}:{})}));
 return {responsible,waiting,history,...(coordinationHold?{coordinationHold}:{}),...(['human_decision','human_approval','human_access'].includes(waiting)?{humanRequest:{reason:waiting,by:current.by,at:current.at}}:{})};
}
module.exports={timeline};
