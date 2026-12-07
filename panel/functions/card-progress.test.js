const {test}=require('node:test'),A=require('node:assert/strict'),{applyProgress,listings,describe}=require('./card-progress');
test('scoped card updates are idempotent and cannot cross an open prerequisite',()=>{
 const id='01234567-1111-2222-3333-444455556666',eventId='a1234567-1111-2222-3333-444455556666', at=10000;
 const j={id:'jorginho',role:'worker'},o={id:'omeguinha',role:'reviewer'};
 const c={id,title:'Teste',assignee:'jorginho',reviewer:'omeguinha',status:'queued',history:[]};
 const call=(who,body)=>applyProgress(listings([c],null,who,at),body,who,at);
 const body={id,eventId,state:'working',text:'Running tests'};
 A.equal(call(o,body)[0],404);
 c.dependsOn=eventId;A.equal(call(j,body)[0],409);
 c.dependencyApprovedAt=1;A.equal(call(j,body)[0],201);A.equal(c.status,'working');
 A.equal(call(j,body)[1].duplicate,true);A.equal(call(j,{...body,text:'Other'})[0],409);
 c.omegaTraining=true;c.status='review';A.equal(describe(listings([c],null,o,at),o).available[0].action,'review');
 A.equal(call(o,{...body,state:'waiting',text:'Waiting for evidence'})[0],201);
 A.equal(c.status,'review');
 c.status='done';A.equal(describe(listings([c],null,o,at),o).available.length,0);
});
test('legacy progress tokens never see scoped durable teams',()=>{
 const team={id:'durable-1',durableOnly:true,cards:[{id:'01234567-1111-2222-3333-444455556666',assignee:'jorginho',status:'queued'}]};
 A.equal(listings([],{teams:[team]},{id:'jorginho',role:'worker'},1000).length,0);
});

test('wait reason is restricted to waiting, preserved, and part of event identity',()=>{
 const id='01234567-1111-2222-3333-444455556666',eventId='a1234567-1111-2222-3333-444455556666';
 const c={id,assignee:'jorginho',status:'working',history:[]};
 const call=(body)=>applyProgress([{c,pilot:false,blocked:false}],{id,eventId,text:'Waiting',...body},{id:'jorginho'},10000);
 A.equal(call({state:'working',waitReason:'connection'})[0],400);
 A.equal(call({state:'waiting',waitReason:'other'})[0],400);
 A.equal(call({state:'waiting',waitReason:'connection'})[0],201);
 A.equal(c.history[0].waitReason,'connection');
 A.equal(call({state:'waiting',waitReason:'connection'})[1].duplicate,true);
 A.equal(call({state:'waiting',waitReason:'person'})[0],409);
});
