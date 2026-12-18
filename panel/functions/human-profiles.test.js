'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync(require.resolve('./human-static/app.js'),'utf8');
const definitions=source.slice(0,source.indexOf('async function profiles()'));
const pick=(team,round)=>JSON.parse(vm.runInNewContext(definitions+'\nJSON.stringify(activeProfiles(team,round));',{team,round}));
test('fichas do time mantêm histórico só para agentes ativos e mostram novos agentes',()=>{
 const round={members:[{actor:'jorginho',status:'answered',notes:['kept']},{actor:'omeguinha',status:'answered'},{actor:'outside'}]};
 const team={agentRoster:[{id:'jorginho',active:true},{id:'omeguinha',active:false},{id:'sexta',active:true}]};
 assert.deepEqual(pick(team,round),[{actor:'jorginho',status:'answered',notes:['kept']},{actor:'sexta',noHistory:true}]);
 assert.deepEqual(pick({...team,archived:true},round),[]);
 assert.deepEqual(pick({...team,pilot:true},round),[]);
 assert.deepEqual(pick({agentRoster:[]},round),[]);
});
test('nome de exibição muda sem reatribuir cartões, revogar chaves ou mudar IDs',()=>{
 const {members,manageAgents}=require('./team-agent-roster');
 const team={agentRoster:[{id:'jorginho',label:'Jorginho',active:true}],roles:{executor:'jorginho'},cards:[{assignee:'jorginho'}],agentKeys:[{actor:'jorginho'}]};
 assert.equal(members(team)[0].label,'Toe Jam');
 assert.equal(manageAgents({},team,{action:'agent-rename',actor:'jorginho',label:'Toe Jam'},1),200);
 assert.deepEqual(team.agentRoster,[{id:'jorginho',label:'Toe Jam',active:true}]);
 assert.deepEqual(team.roles,{executor:'jorginho'});
 assert.deepEqual(team.cards,[{assignee:'jorginho'}]);
 assert.deepEqual(team.agentKeys,[{actor:'jorginho'}]);
 assert.equal(manageAgents({},team,{action:'agent-rename',actor:'missing',label:'Outro'},1),409);
});

test('abrir fichas pelo piloto escolhe time real; seletor persiste e cadastro atualiza',async()=>{
 const make=(tag)=>({
  tag,children:[],append(...els){this.children.push(...els);},replaceChildren(...els){this.children=els;},
  setAttribute(key,value){this[key]=value;}
 });
 const root=make('section');
 const pilot={id:'pilot',pilot:true}, archived={id:'old',archived:true},
  other={id:'outro',name:'Outro',agentRoster:[{id:'sexta',active:true}]},
  main={id:'produto',name:'Produto',agentRoster:[{id:'jorginho',active:true}]};
 const board={teams:[pilot,archived,main,other]};
 const context=vm.createContext({document:{createElement:make,getElementById:()=>root},board});
 const code=source.slice(0,source.indexOf("$('introductions-toggle').onclick="));
 vm.runInContext(code+`
 const current=()=>data?.teams.find(t=>t.id===selected);
 ${source.split('\n').find(x=>x.startsWith('const option='))}
 api=async path=>path==='board'?structuredBoard():{round:null};
 const structuredBoard=()=>JSON.parse(JSON.stringify(board));
 showIntro=true;
 `,context);
 await vm.runInContext('profiles()',context);
 let select=root.children[2].children[0];
 assert.equal(select.value,'produto');
 assert.deepEqual(select.children.map(o=>o.value),['produto','outro']);
 select.value='outro';await select.onchange();
 assert.equal(root.children[2].children[0].value,'outro');
 other.agentRoster=[];
 await vm.runInContext('profiles()',context);
 assert.equal(root.children[2].children[0].value,'outro');
 assert.match(root.children[3].textContent,/Nenhum agente ativo/);
});
