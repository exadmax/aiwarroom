'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {mint,activeSession,editWorkspace,viewWorkspace,createHumanHandler}=require('./human-room');
const t=1800000000000,key='9'.repeat(64), cfg={login:'owner@example.test',password:'a'.repeat(48),key};
test('session is signed, expires, and reads one named cookie',()=>{
 const s=mint(key,t);
 assert.equal(activeSession('x=a; __session='+s,key,t),true);
 assert.equal(activeSession('__session='+s+'x',key,t),false);
 assert.equal(activeSession('__session='+s,'8'.repeat(64),t),false);
 assert.equal(activeSession('__session='+s,key,t+8*3600000),false);
});
test('human team roles, comments, archive and restore, and no self-approval',()=>{
 const w={teams:[],comments:{}}, rows=[];
 const T='team-0001',C='card-0001';
 const act=(action,body={},id)=>editWorkspace(w,rows,{action,teamId:T,cardId:C,...body},t,()=>id);
 const roles={coordinator:'julia',executor:'jorginho',reviewer:'diogo'};
 assert.equal(act('team-create',{name:'Time de teste',roles},T),200);
 assert.equal(act('team-edit',{name:'Time atualizado',roles},T),200);
 assert.equal(w.teams[0].roles.reviewer,'diogo');
 assert.equal(act('card-create',{title:'Teste',note:'Uma verificação',assignee:'jorginho',reviewer:'julia'},C),200);
 assert.equal(act('take'),200);
 assert.equal(act('move',{status:'waiting'}),200);
 assert.equal(act('comment',{text:'Olá, Júlia'}),200);
 assert.equal(act('submit',{evidence:'Teste OK'}),200);
 assert.equal(act('review',{evidence:'Teste OK',decision:'approve'}),409);
 assert.equal(act('team-archive',{confirm:'incorreto'}),409);
 assert.equal(act('team-archive',{confirm:'Time atualizado'}),200);
 assert.equal(viewWorkspace(w,rows,t).teams[1].cards.length,0);
 assert.equal(act('team-restore'),200);
 assert.equal(viewWorkspace(w,rows,t).teams[1].cards[0].comments[0].text,'Olá, Júlia');
});
test('pilot takeover rejects blocked, in-progress and fixed training cards',()=>{
 const w={teams:[],comments:{}}, row={id:'card-0001',title:'Teste',assignee:'jorginho',reviewer:'julia',status:'queued',expiresAt:t+1000};
 const act=(changes)=>editWorkspace(w,[{...row,...changes}],{action:'take',teamId:'pilot',cardId:row.id},t);
 assert.equal(act({dependsOn:'other-001'}),409); assert.equal(act({status:'working'}),409);
 assert.equal(act({omegaTraining:true}),409); assert.equal(act({expiresAt:t}),409);
 assert.equal(act({reviewer:'diogo'}),409);
 assert.equal(act({}),200);
});
test('never reads Firestore for unauthenticated requests and rejects cross-origin login',async()=>{
 let db=0;const handler=createHumanHandler({getDb(){db++;},getConfig:()=>cfg,now:()=>t,allowedOrigins:'https://warroom.example.test'});
 const run=async ({path,method='GET',headers={},body})=>{
  const out={code:200,headers:{}};
  await handler({path,method,body,get:k=>headers[k],is:()=>true},{
   status(c){out.code=c;return this;},set(k,v){out.headers[k]=v;return this;},json(b){out.body=b;return this;}});
  return out;
 };
 assert.equal((await run({path:'/api/board'})).code,401);
 assert.equal((await run({path:'/api/login',method:'POST',headers:{Origin:'https://misdirected.test'},body:cfg})).code,403);
 const yes=await run({path:'/api/login',method:'POST',headers:{Origin:'https://warroom.example.test'},body:cfg});
 assert.equal(yes.code,200);assert.match(yes.headers['Set-Cookie'],/HttpOnly; SameSite=Strict/);
 assert.match(yes.headers['Cache-Control'],/no-store/);assert.equal(db,0);
});
