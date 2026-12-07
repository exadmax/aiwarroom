const {test}=require('node:test'),a=require('node:assert/strict'),b=require('./card-stage-budget');
test('execution and review get distinct ten-minute clocks only when actionable',()=>{
 const c={status:'queued'};a.equal(b.configure(c,{executionMinutes:10,reviewMinutes:10}),true);
 a.equal(b.stageView(c,99999).current,null);
 b.start(c,'jorginho','execute',10000);a.equal(b.stageView(c,10000).current.dueAt,610000);
 b.start(c,'jorginho','execute',12000);a.equal(b.stageView(c,10000).current.dueAt,610000);
 a.equal(b.stageView(c,610001).current.overdue,true);
 b.complete(c,15000);b.start(c,'omeguinha','review',15000);
 a.equal(b.stageView(c,15000).current.dueAt,615000);
 b.complete(c,20000);a.equal(b.stageView(c,20000).current,null);
});
