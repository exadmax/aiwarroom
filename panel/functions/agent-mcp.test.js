'use strict';
const {test}=require('node:test');
const a=require('node:assert/strict');
const {createDurableHandler,registration,keyAdmin}=require('./agent-durable');
const mk=(id,title)=>({id,name:id,roles:{executor:'jorginho',reviewer:'julia'},cards:[{id:id+'-card',title,status:'queued',assignee:'jorginho',reviewer:'julia'}]});
test('MCP handshake and read-only tool preserve REST scope and reject conflicting context',async()=>{
 const alpha=mk('alpha','Alpha only'),beta=mk('beta','Beta only');
 const reg=registration(alpha,'executor',1),restKey=registration(alpha,'executor',1);
 reg.key.scope='mcp-read';
 const work={teams:[alpha,beta]};
 const docs={'humanWarRoom/control':work,['warRoomAgentKeys/'+reg.hash]:reg.key,['warRoomAgentKeys/'+restKey.hash]:restKey.key};
 let read=0;
 const handler=createDurableHandler({now:()=>2,getDb:()=>({doc:k=>({get:async()=>({data:()=>{read++;return docs[k];}})}),runTransaction:f=>f({get:ref=>ref.get()})})});
 async function run(method,params,opts={}){
  const h={},headers={authorization:'Bearer '+reg.token,...opts.headers};
  const body=opts.body??{jsonrpc:'2.0',...(opts.notification?{}:{id:1}),method,params};
  const r={statusCode:200,set(k,v){h[k]=v;return this;},status(c){this.statusCode=c;return this;},json(o){this.body=o;return this;},end(){return this;}};
  await handler({path:opts.path??'/mcp',method:opts.http??'POST',get:k=>headers[k.toLowerCase()],is:()=>true,body,rawBody:Buffer.from(JSON.stringify(body))},r);
  return r;
 }
 a.equal((await run('initialize',{}, {headers:{authorization:undefined}})).statusCode,401);
 a.equal((await run('initialize',{}, {headers:{origin:'https://example.invalid'}})).statusCode,403);
 a.equal(read,0);
 a.equal((await run('initialize',{protocolVersion:'2025-06-18'})).body.result.protocolVersion,'2025-06-18');
 a.equal((await run('notifications/initialized',{}, {notification:true})).statusCode,202);
 a.deepEqual((await run('tools/list')).body.result.tools.map(t=>t.name),['warroom_inbox']);
 const res=await run('tools/call',{name:'warroom_inbox',arguments:{}});
 const data=JSON.parse(res.body.result.content[0].text);
 a.deepEqual(data.cards.map(c=>c.id),['alpha-card']);
 const rest=await run('',{}, {path:'/v1/inbox',http:'GET',headers:{'x-aiwarroom-key':restKey.token}});
 a.deepEqual(data,JSON.parse(JSON.stringify(rest.body)));
 a.equal((await run('tools/call',{name:'warroom_inbox',arguments:{teamId:'beta'}})).body.error.code,-32602);
 a.equal((await run('tools/call',{name:'claim'})).body.error.code,-32602);
 a.equal((await run('',{}, {path:'/v1/inbox',http:'GET'})).statusCode,401);
 a.equal((await run('',{}, {path:'/v1/inbox',http:'GET',headers:{'x-aiwarroom-key':reg.token}})).statusCode,401);
 a.equal((await run('tools/list',{}, {headers:{authorization:'Bearer '+restKey.token}})).statusCode,401);
 a.equal((await run('',{}, {path:'/v1/claim',headers:{'x-aiwarroom-key':reg.token},body:{id:'00000000-0000-4000-8000-000000000000'}})).statusCode,401);
 a.deepEqual(work.teams.map(t=>t.cards[0].status),['queued','queued']);
 reg.key.revoked=true;
 a.equal((await run('tools/list')).statusCode,401);
});

test('admin issues and revokes isolated MCP keys without replacing or migrating REST keys',async()=>{
 const team=mk('team','Task'), work={teams:[team]}, docs={'humanWarRoom/control':work};
 const tx={get:async k=>({data:()=>docs[k]}),set:(k,v)=>{docs[k]=v;},create:(k,v)=>{docs[k]=v;},update:(k,v)=>Object.assign(docs[k],v)};
 const admin=keyAdmin({doc:k=>k,runTransaction:f=>f(tx)});
 const issue=action=>admin({action,teamId:'team',role:'executor'},1);
 const [code,issued]=await issue('create-mcp-read');
 a.equal(code,201);a.equal(issued.key.scope,'mcp-read');a.equal(team.durableOnly,undefined);
 a.equal((await issue('create-mcp-read'))[0],409);
 const [restCode,rest]=await issue('create');
 a.equal(restCode,201);a.equal(rest.key.scope,undefined);
 a.equal((await admin({action:'revoke',teamId:'team',keyId:issued.key.id},2))[0],200);
 a.equal(team.agentKeys.find(k=>k.id===rest.key.id).revoked,false);
});
