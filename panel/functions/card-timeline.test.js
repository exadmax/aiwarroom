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
