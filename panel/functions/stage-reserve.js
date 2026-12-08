'use strict';
const time=require('./card-stage-budget');
const {isSolo}=require('./solo-card');
const eligible=new Set(['julia','jorginho','omeguinha']);
const stages={execute:'executor',review:'reviewer'};
const cost=v=>Number.isSafeInteger(v)&&v>=0&&v<=10000;
function configure(team,body,at){
 const kind=stages[body.stage];
 if(!Object.hasOwn(stages,body.stage))return 400;
 team.reserves??={};
 const previous=team.reserves[body.stage];
 if(previous?.actor!==body.actor&&(team.agentKeys??[]).some(k=>k.slot==='reserve-'+kind&&!k.revoked&&k.expiresAt>at))return 409;
 if(body.actor===null){delete team.reserves[body.stage];return 200;}
 if(!eligible.has(body.actor)||body.actor===team.roles?.[kind]||
  !Number.isSafeInteger(body.readyMinutes)||body.readyMinutes<1||body.readyMinutes>720||
  !cost(body.creditCap)||!cost(body.creditEstimate)||body.creditEstimate>body.creditCap)return 400;
 team.reserves[body.stage]={actor:body.actor,readyUntil:at+body.readyMinutes*60000,
  creditEstimate:body.creditEstimate,creditCap:body.creditCap};
 return 200;
}
function candidate(team,card,at,isActive){
 const clock=card.stageClock;
 if(!clock||isSolo(card)||card.dependsOn&&!card.dependencyApprovedAt||time.etaStatus(card,at)?.state!=='unavailable')return null;
 const stage=card.status==='working'?'execute':card.status==='review'?'review':null;
 const config=team.reserves?.[stage];
 if(!stage||clock.part!==stage||!config||config.readyUntil<=at||!cost(config.creditEstimate)||!cost(config.creditCap)||config.creditEstimate>config.creditCap)return null;
 const prev=stage==='execute'?card.assignee:card.reviewer,other=stage==='execute'?card.reviewer:card.assignee;
 if(clock.actor!==prev||!other||config.actor===prev||config.actor===other)return null;
 const slot='reserve-'+stages[stage];
 if(!(team.agentKeys??[]).some(k=>k.slot===slot&&k.actor===config.actor&&isActive(k,team,at)))return null;
 return {stage,actor:config.actor,prev};
}
function transfer(team,card,at,isActive){
 const next=candidate(team,card,at,isActive);
 if(!next)return null;
 time.complete(card,at);delete card.deadline;delete card.receipt;card.receiptCycle=(card.receiptCycle??0)+1;
 if(next.stage==='execute'){card.assignee=next.actor;card.status='queued';}
 else {card.reviewer=next.actor;time.start(card,next.actor,'review',at);}
 card.history=[...(card.history??[]),{event:'fallback_assigned',at,by:'diogo',nextOwner:next.actor,text:'Etapa vencida sem previsao; reserva assumira de '+next.prev+'.'}].slice(-30);
 return next;
}
module.exports={configure,candidate,transfer};
