'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {timeline}=require('./card-timeline');
test('keeps delivery, receipt and start distinct without inventing attempts',()=>{
 const data={history:[{event:'delivered',by:'a',at:1,nextOwner:'b'},{event:'received',by:'b',at:2},{event:'claimed',by:'b',at:3}]};
 const r=timeline(data,{status:'review',assignee:'a',reviewer:'b'});
 assert.deepEqual(r.history.map(e=>e.event),['delivered','received','claimed']);
 assert.equal(r.history[0].nextOwner,'b');
 assert.equal(r.responsible,'b');
});
test('distinguishes blocked, ETA, unknown waiting and completion',()=>{
 const v={status:'working',assignee:'a',deadline:{state:'awaiting_eta'}};
 assert.equal(timeline({},v).waiting,'person');
 assert.equal(timeline({},{...v,blocked:true}).waiting,'dependency');
 assert.equal(timeline({},{status:'waiting'}).waiting,'unspecified');
 assert.deepEqual(timeline({},{...v,status:'done'}),{responsible:null,waiting:null,history:[]});
});

test('explicit wait reason stays with the active stage and owner only',()=>{
 const view={status:'working',assignee:'a',deadline:{state:'unavailable'}};
 const progress={event:'progress',by:'a',state:'waiting',waitReason:'connection',at:1};
 assert.equal(timeline({history:[progress]},view).waiting,'connection');
 assert.equal(timeline({history:[{...progress,waitReason:'person'}]},view).waiting,'blocked_person');
 assert.equal(timeline({history:[progress,{event:'progress',by:'a',state:'noted',at:2}]},view).waiting,'connection');
 assert.equal(timeline({history:[progress,{event:'progress',by:'a',state:'working',at:2}]},view).waiting,'unavailable');
 assert.equal(timeline({history:[progress,{event:'returned',by:'b',at:2}]},view).waiting,'unavailable');
 assert.equal(timeline({history:[progress]},{...view,assignee:'b'}).waiting,'unavailable');
 assert.equal(timeline({history:[progress]},{...view,blocked:true}).waiting,'dependency');
});

test('human queue only lists signed-stage explicit decision, authorization or access waits',()=>{
 const view={status:'working',assignee:'a',deadline:{state:'unavailable'}};
 const event={event:'progress',by:'a',state:'waiting',at:1,text:'Request'};
 for(const reason of ['human_decision','human_approval','human_access']){
  const history=[{...event,waitReason:reason}];
  assert.deepEqual(timeline({history},view).humanRequest,{reason,by:'a',at:1});
  assert.equal(timeline({history},{...view,blocked:true}).humanRequest,undefined);
  assert.equal(timeline({history},{...view,assignee:'b'}).humanRequest,undefined);
  assert.equal(timeline({history:[...history,{event:'delivered',by:'a',at:2}]},view).humanRequest,undefined);
 }
 for(const reason of ['person','connection',undefined])assert.equal(timeline({history:[{...event,waitReason:reason}]},view).humanRequest,undefined);
});
