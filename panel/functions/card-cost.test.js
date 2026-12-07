'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),{recordCost}=require('./card-cost');
test('cost preserves provenance and units; missing is never zero',()=>{
 const c={assignee:'julia',reviewer:'omeguinha'};
 const item={actor:'julia',stage:'execute',unit:'credits',kind:'unknown',amount:null,evidence:'Not reported'};
 a.equal(recordCost(c,item,1),200);
 a.equal(c.costRecords[0].amount,null);
 a.equal(recordCost(c,{...item,amount:0},2),400);
 a.equal(recordCost(c,{...item,kind:'observed',amount:0,evidence:''},2),400);
 a.equal(recordCost(c,{...item,kind:'observed',amount:'0'},2),400);
 a.equal(recordCost(c,{...item,kind:'observed',amount:0},2),200);
 a.equal(recordCost(c,{...item,kind:'estimate',amount:5,unit:'USD'},3),200);
 a.equal(recordCost(c,{...item,kind:'estimate',amount:3.5,unit:'tokens'},4),400);
 a.equal(recordCost(c,{...item,actor:'jorginho'},4),400);
 a.equal(recordCost(c,{...item,stage:'review',actor:'omeguinha',unit:'tokens'},4),200);
 a.equal(recordCost(c,{...item,kind:'observed',amount:3},5),200);
 a.equal(c.costRecords.length,4);
 a.equal(c.costRecords.find(x=>x.kind==='observed').amount,3);
});
