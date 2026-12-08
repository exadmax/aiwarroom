const {test}=require('node:test'),a=require('node:assert/strict'),{registration,activeKey,eligibleCards,moveCards}=require('./agent-durable');
test('keys isolate team and role, expire, can be revoked and respect scope changes',()=>{
 const t={id:'ABC',roles:{executor:'jorginho',reviewer:'omeguinha'},cards:[]},time=2000;
 const k=registration(t,'executor',time);
 a.equal(k.token.length,64);a.equal(k.key.token,undefined);
 a.equal(activeKey(k.key,t,time),true);a.equal(activeKey(k.key,{...t,id:'DEF'},time),false);
 a.equal(activeKey(k.key,t,k.key.expiresAt),false);a.equal(activeKey({...k.key,revoked:true},t,time),false);
 a.equal(activeKey(k.key,{...t,roles:{executor:'diogo'}},time),false);
 a.equal(registration(t,'coordinator',time),null);
});
test('durable execution and independent review obey milestone and assignee',()=>{
 const t={id:'ABC',roles:{executor:'jorginho',reviewer:'omeguinha'},milestones:[{id:'m',needs:[],title:'Base'}],cards:[{id:'X',status:'queued',assignee:'jorginho',reviewer:'omeguinha',unlockAfter:'m'}]};
 const w={teams:[t]},ej=registration(t,'executor',1).key,ro=registration(t,'reviewer',1).key;
 a.equal(eligibleCards(t,w,ej).length,0);
 w.milestoneAcceptances={ABC:{m:{proof:'OK'}}};
 a.equal(eligibleCards(t,w,ej).length,1);
 a.equal(moveCards(t,w,ej,'claim',{id:'X'},2)[0],200);
 a.equal(moveCards(t,w,ej,'replies',{id:'X',text:'Teste'},3)[0],200);
 a.equal(eligibleCards(t,w,ro)[0].delivery,'Teste');
 a.equal(moveCards(t,w,ej,'review',{id:'X',decision:'approve',text:'OK'},4)[0],409);
 a.equal(moveCards(t,w,ro,'review',{id:'X',decision:'approve',text:'OK'},4)[0],200);
 a.equal(t.cards[0].status,'done');
});

test('existing durable cards start separate ten-minute clocks without changing explicit limits',()=>{
 const t={id:'ABC',roles:{executor:'jorginho',reviewer:'omeguinha'},cards:[
  {id:'X',status:'queued',assignee:'jorginho',reviewer:'omeguinha'},
  {id:'Y',status:'queued',assignee:'jorginho',reviewer:'omeguinha',stageBudget:{executionMinutes:15,reviewMinutes:12}}
 ]},w={teams:[t]},ej=registration(t,'executor',1).key,ro=registration(t,'reviewer',1).key;
 a.equal(t.cards[0].stageClock,undefined);
 a.equal(moveCards(t,w,ej,'claim',{id:'X'},100)[0],200);
 a.equal(t.cards[0].stageClock.dueAt,600100);
 a.equal(moveCards(t,w,ej,'replies',{id:'X',text:'Teste'},200)[0],200);
 a.equal(t.cards[0].stageClock.actor,'omeguinha');
 a.equal(t.cards[0].stageClock.dueAt,600200);
 a.equal(moveCards(t,w,ro,'review',{id:'X',decision:'approve',text:'OK'},300)[0],200);
 a.equal(t.cards[0].stageClock,undefined);
 a.equal(moveCards(t,w,ej,'claim',{id:'Y'},100)[0],200);
 a.equal(t.cards[1].stageClock.dueAt,900100);
});

test('the same executor can work two projects using only each team credential',()=>{
 const team=(id,projectId,cardId)=>({id,projectId,roles:{executor:'jorginho',reviewer:'omeguinha'},cards:[{id:cardId,status:'queued',assignee:'jorginho',reviewer:'omeguinha'}]});
 const alpha=team('alpha-team','alpha-project','alpha-card');
 const beta=team('beta-team','beta-project','beta-card');
 const work={teams:[alpha,beta]};
 const ka=registration(alpha,'executor',1).key,kb=registration(beta,'executor',1).key;
 a.equal(activeKey(ka,beta,2),false);
 a.equal(activeKey(kb,alpha,2),false);
 a.deepEqual(eligibleCards(alpha,work,ka,2).map(c=>c.id),['alpha-card']);
 a.deepEqual(eligibleCards(beta,work,kb,2).map(c=>c.id),['beta-card']);
 a.equal(moveCards(alpha,work,ka,'claim',{id:'beta-card'},2)[0],404);
 a.equal(moveCards(alpha,work,ka,'claim',{id:'alpha-card'},2)[0],200);
 a.equal(moveCards(beta,work,kb,'claim',{id:'beta-card'},2)[0],200);
});
