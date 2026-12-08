'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {editWorkspace,viewWorkspace}=require('./human-room');
const {registration,activeKey}=require('./agent-durable');
const {members}=require('./team-agent-roster');
const t=1800000000000,id='test-team';
const open=(p={})=>({id:'card-00001',status:'working',assignee:'jorginho',reviewer:'omeguinha',history:[{event:'created',at:t-2}],...p});
function fixture(cards=[]){
 const team={id,name:'Produto',roles:{coordinator:'julia',executor:'jorginho',reviewer:'omeguinha'},cards};
 const work={teams:[team],comments:{}};
 const action=(action,body={})=>editWorkspace(work,[],{teamId:id,action,...body},t,()=> 'card-00002');
 return {work,team,action};
}
test('disabling Omeguinha changes current and future routing, preserves history, and never revives the old key',()=>{
 const current=open({stageClock:{actor:'jorginho',part:'execute',dueAt:t+7000},receipt:{by:'jorginho'},receiptCycle:3});
 const review=open({id:'card-00003',status:'review',stageBudget:{executionMinutes:10,reviewMinutes:10},stageClock:{actor:'omeguinha',part:'review',dueAt:t+8000},receipt:{by:'omeguinha'},receiptCycle:5});
 const archived=open({id:'card-00004',status:'done'});
 const {team,work,action}=fixture([current,review,archived]);
 const other=fixture().team;other.id='other-team';work.teams.push(other);
 const prior=registration(team,'reviewer',t).key;
 team.agentKeys=[prior];
 assert.equal(activeKey(prior,team,t),true);
 assert.equal(action('agent-remove',{actor:'omeguinha',replacementReviewer:'julia'}),200);
 assert.equal(team.roles.reviewer,'julia');
 assert.equal(current.reviewer,'julia');
 assert.equal(current.stageClock.actor,'jorginho');
 assert.equal(current.receiptCycle,3);
 assert.deepEqual(current.receipt,{by:'jorginho'});
 assert.deepEqual(current.history.map(x=>x.event),['created','agent_reassigned']);
 assert.equal(review.status,'review');
 assert.equal(review.stageClock.actor,'julia');
 assert.equal(review.lastStageClock.actor,'omeguinha');
 assert.equal(review.receiptCycle,6);
 assert.equal(review.receipt,undefined);
 assert.equal(archived.reviewer,'omeguinha');
 assert.equal(archived.history.length,1);
 assert.equal(other.roles.reviewer,'omeguinha');
 assert.equal(activeKey(prior,team,t),false);
 assert.equal(action('card-create',{title:'Não atribuir',note:'Somente teste',assignee:'jorginho',reviewer:'omeguinha'}),400);
 assert.equal(action('agent-add',{actor:'omeguinha',label:'Omeguinha'}),200);
 assert.equal(action('team-edit',{name:team.name,roles:{...team.roles,reviewer:'omeguinha'}}),200);
 assert.equal(activeKey(prior,team,t),false);
 assert.equal(activeKey(registration(team,'reviewer',t).key,team,t),true);
});
test('invalid replacement causes no mutation, including self-review or unreachable role',()=>{
 const {team,action,work}=fixture([open()]);
 const before=structuredClone(work);
 assert.equal(action('agent-remove',{actor:'omeguinha'}),409);
 assert.equal(action('agent-remove',{actor:'omeguinha',replacementReviewer:'jorginho'}),409);
 assert.deepEqual(work,before);
 const key=registration(team,'reviewer',t).key;
 assert.equal(activeKey(key,team,t),true);
 for(const actor of ['constructor','__proto__','diogo','g-'+ 'a'.repeat(32)])assert.equal(action('agent-add',{actor,label:'Não pode'}),400);
});
test('admin adds a new agent, edits their role, and issues a scoped credential',()=>{
 const {work,team,action}=fixture();
 assert.equal(action('agent-add',{actor:'tester-2',label:'Revisora nova'}),200);
 assert.equal(action('team-edit',{name:team.name,roles:{...team.roles,reviewer:'tester-2'}}),200);
 const key=registration(team,'reviewer',t).key;
 assert.equal(key.actor,'tester-2');
 assert.equal(activeKey(key,team,t),true);
 assert.equal(viewWorkspace(work,[],t).teams.find(x=>x.id===id).agentRoster.find(a=>a.id==='tester-2').label,'Revisora nova');
 assert.equal(Object.hasOwn(viewWorkspace(work,[],t,{id:'fixture',teamId:id,role:'viewer'}).teams[0],'agentRoster'),false);
});
test('disabled legacy actor remains inactive without affecting the pilot',()=>{
 const {team}=fixture();
 team.inactiveAgents=['omeguinha'];
 assert.equal(members(team).find(x=>x.id==='omeguinha').active,false);
 assert.equal(registration(team,'reviewer',t),null);
});

test('new teams start with two agents, and cards require a reachable slot',()=>{
 const work={teams:[],comments:{}};
 const d=(action,body)=>editWorkspace(work,[],{action,teamId:id,...body},t,()=>id);
 const roles={coordinator:'diogo',executor:'jorginho',reviewer:'julia'};
 assert.equal(d('team-create',{name:'New',roles:{...roles,reviewer:'jorginho'}}),400);
 assert.equal(d('team-create',{name:'New',roles}),200);
 assert.deepEqual(work.teams[0].agentRoster.map(x=>x.id),['julia','jorginho']);
 assert.equal(d('agent-add',{actor:'new-reviewer',label:'New reviewer'}),200);
 const request={title:'Fixture',note:'Fixture delivery',assignee:'jorginho',reviewer:'new-reviewer'};
 assert.equal(d('card-create',request),400);
 assert.equal(d('team-edit',{name:'New',roles:{...roles,reviewer:'new-reviewer'}}),200);
 assert.equal(d('card-create',request),200);
 assert.equal(d('card-create',{...request,assignee:'new-reviewer'}),400);
});
