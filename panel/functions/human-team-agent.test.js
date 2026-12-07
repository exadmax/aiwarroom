'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {teamQueue,teamChange}=require('./human-team-agent');
test('native mixed teams expose only assigned work, after which only the chosen reviewer can approve',()=>{
 const id='01234567-1111-2222-3333-444455556666';
 const j={id:'jorginho',role:'worker'}, ju={id:'julia',role:'operator'}, o={id:'omeguinha',role:'reviewer'};
 const c={id,title:'Misto',note:'Descrição',status:'queued',assignee:'jorginho',reviewer:'julia',history:[]};
 const w={teams:[{name:'Misto',cards:[c]},{name:'Arquivo',archived:true,cards:[{...c}]}],comments:{private:[{text:'not sent'}]}};
 assert.equal(teamQueue(w,j).ready.length,1);
 assert.equal(teamQueue(w,o).ready.length,0);
 assert.equal(teamQueue(w,j).ready[0].comments,undefined);
 assert.equal(teamChange(w,'reply',{id,text:'Teste passou'},j,2)[0],200);
 assert.equal(teamQueue(w,j).ready.length,0);
 assert.equal(teamQueue(w,ju).review.length,1);
 assert.equal(teamChange(w,'review',{id,text:'Aprovado',decision:'approve'},j,3)[0],404);
 assert.equal(teamChange(w,'review',{id,text:'Aprovado',decision:'approve'},ju,3)[0],200);
 assert.equal(teamQueue(w,j).submitted[0].status,'done');
});
