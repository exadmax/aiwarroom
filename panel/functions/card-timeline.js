'use strict';
const labels=new Set(['created','coordination_assigned','received','claimed','human_claimed','human_overdue_takeover','progress','delivered','approved','returned','solo_queued','solo_restored','solo_completed','eta_requested','eta_received','owner_unavailable','fallback_assigned','delivery_attempted']);
function timeline(card,view){
 const responsible=view.status==='done'?null:view.status==='review'?view.reviewer??null:view.assignee??null;
 const waiting=view.status==='done'?null:view.blocked?'dependency':view.expired?'expired':
  view.deadline?.state==='unavailable'?'unavailable':view.deadline?.state==='awaiting_eta'?'person':
  view.status==='review'&&!responsible?'reviewer':view.status==='waiting'?'unspecified':null;
 const history=(card.history??[]).filter(e=>labels.has(e?.event)&&Number.isFinite(e.at)).slice(-30)
  .map(e=>({event:e.event,by:e.by??null,at:e.at,...(typeof e.nextOwner==='string'?{nextOwner:e.nextOwner}:{}),...(e.event==='progress'?{state:e.state,text:e.text}:{})}));
 return {responsible,waiting,history};
}
module.exports={timeline};
