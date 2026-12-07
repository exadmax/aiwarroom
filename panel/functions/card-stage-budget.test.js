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

require('node:test').test('connection waits pause the stage exactly once; a person wait resumes it',()=>{
 const assert=require('node:assert/strict'),budget=require('./card-stage-budget');
 const card={status:'queued'};
 assert.equal(budget.configure(card,{executionMinutes:10,reviewMinutes:10}),true);
 card.status='working';budget.start(card,'julia','execute',0);
 budget.trackConnection(card,'other','waiting','connection',10000);
 assert.equal(budget.stageView(card,10000).current.paused,false);
 budget.trackConnection(card,'julia','waiting','connection',120000);
 budget.trackConnection(card,'julia','waiting','connection',180000);
 budget.trackConnection(card,'julia','noted',undefined,190000);
 assert.equal(budget.stageView(card,660000).current.overdue,false);
 assert.equal(budget.stageView(card,660000).current.paused,true);
 assert.equal(budget.etaStatus(card,660000),null);
 budget.trackConnection(card,'julia','waiting','person',660000);
 assert.equal(budget.stageView(card,660000).current.paused,false);
 assert.equal(budget.stageView(card,660000).current.dueAt,1140000);
 assert.equal(budget.etaStatus(card,1140000).state,'awaiting_eta');
 budget.trackConnection(card,'julia','waiting','connection',1140000);
 budget.complete(card,1150000);
 budget.start(card,'reviewer','review',1150000);
 assert.equal(budget.stageView(card,1160000).current.paused,false);
});
