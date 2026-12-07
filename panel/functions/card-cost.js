'use strict';
const stages=new Set(['execute','review']),units=new Set(['credits','tokens','BRL','USD']);
const kinds=new Set(['estimate','observed','unknown']);
function recordCost(card,body,at){
 const {stage,unit,kind,actor}=body;
 const expected=stage==='execute'?card.assignee:card.reviewer;
 if(!stages.has(stage)||!units.has(unit)||!kinds.has(kind)||!expected||expected!==actor)return 400;
 const amount=body.amount, evidence=typeof body.evidence==='string'?body.evidence.trim():null;
 if(evidence===null||evidence.length>320)return 400;
 if(kind==='unknown' ? amount!==null : !Number.isFinite(amount)||amount<0||amount>1e12||(unit==='tokens'&&!Number.isInteger(amount)))return 400;
 if(kind==='observed'&&!evidence)return 400;
 const items=card.costRecords??[];
 const next={actor,stage,unit,kind,amount,evidence,at};
 const keep=items.filter(r=>!(r.actor===actor&&r.stage===stage&&r.unit===unit&&r.kind===kind));
 if(keep.length>=36)return 429;
 card.costRecords=[...keep,next];
 return 200;
}
module.exports={recordCost};
