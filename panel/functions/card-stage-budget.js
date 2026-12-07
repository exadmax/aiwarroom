'use strict';
const cfg=c=>c.stageBudget;
const safe=v=>Number.isInteger(v)&&v>=1&&v<=240;
function configure(c,raw){
 if(c.status!=='queued'||c.stageClock||!safe(raw.executionMinutes)||!safe(raw.reviewMinutes))return false;
 c.stageBudget={executionMinutes:raw.executionMinutes,reviewMinutes:raw.reviewMinutes};
 return true;
}
function start(c,person,stage,at){
 const limit=cfg(c)?.[stage==='review'?'reviewMinutes':'executionMinutes'];
 if(!safe(limit)||!person)return;
 if(c.stageClock?.part===stage&&c.stageClock.actor===person)return;
 c.stageClock={part:stage,actor:person,startedAt:at,dueAt:at+limit*60000};
}
function complete(c,at){
 if(c.stageClock)c.lastStageClock={...c.stageClock,endedAt:at};
 delete c.stageClock;
}
const paused=clock=>Number.isFinite(clock?.connectionPausedAt);
function trackConnection(c,actor,state,reason,at){
 const clock=c.stageClock;
 if(!clock||clock.actor!==actor||!['working','waiting'].includes(state))return;
 if(state==='waiting'&&reason==='connection'){
  if(!paused(clock))clock.connectionPausedAt=at;
  return;
 }
 if(paused(clock)){
  const elapsed=Math.max(0,at-clock.connectionPausedAt);
  clock.dueAt+=elapsed;
  clock.connectionPausedTotalMs=(clock.connectionPausedTotalMs??0)+elapsed;
  delete clock.connectionPausedAt;
 }
}
function stageView(c,at){
 if(!cfg(c))return null;
 return {...cfg(c),current:c.stageClock?{...c.stageClock,paused:paused(c.stageClock),overdue:!paused(c.stageClock)&&c.stageClock.dueAt<=at}:null};
}
const ETA_GRACE=10*60000;
function etaStatus(c,at){
 const clock=c.stageClock;
 if(!clock||paused(clock)||clock.dueAt>at||!['working','review'].includes(c.status))return null;
 const responseBy=clock.dueAt+ETA_GRACE;
 return {owner:clock.actor,dueAt:clock.dueAt,responseBy,state:at>=responseBy?'unavailable':'awaiting_eta'};
}
function submitEta(c,actor,minutes,at){
 if(!safe(minutes))return [400,{error:'INVALID_ETA'}];
 const clock=c.stageClock;
 if(!clock||clock.actor!==actor)return [409,{error:'NO_ACTIVE_STAGE'}];
 if(clock.etaMinutes===minutes&&clock.etaAt!=null&&at<clock.dueAt)
   return [200,{dueAt:clock.dueAt,duplicate:true},false];
 if(etaStatus(c,at)?.state!=='awaiting_eta')return [409,{error:'ETA_WINDOW_CLOSED'}];
 const dueAt=at+minutes*60000;
 c.stageClock={...clock,dueAt,etaAt:at,etaMinutes:minutes};
 c.history=[...(c.history??[]),{by:actor,at,event:'eta_received',text:String(minutes)}].slice(-30);
 return [200,{dueAt},true];
}
module.exports={configure,start,complete,stageView,trackConnection,etaStatus,submitEta};
