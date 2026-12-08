'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHmac,randomUUID}=require('node:crypto');
const {createHumanHandler,mint}=require('./human-room');
const {createDurableHandler}=require('./agent-durable');
const {readConfig,maxTtlSec}=require('./project-media');
const {leaseMs}=require('./project-chat');
const auth={login:'owner@example.test',password:'a'.repeat(48),key:'9'.repeat(64)};
const fakeEnv={AIWARROOM_LIVEKIT_URL:'wss://fixture.livekit.cloud',AIWARROOM_LIVEKIT_API_KEY:'fixturekey-only',AIWARROOM_LIVEKIT_API_SECRET:'fixture-not-a-real-secret-for-signing-tests'};
const allowed='https://warroom.example.test', project='project-a', other='project-b';
function fixture(media=readConfig(fakeEnv)){
 let time=Date.now(),dbReads=0;
 const p=id=>({id,name:id});
 const docs=new Map([['humanWarRoom/control',{teams:[{id:'team-guest',projectId:project}],projects:[p(project),p(other)],comments:{}}],['agentBridgeStaging/board',{cards:[]}]]);
 const snap=(ref)=>({data:()=>structuredClone(docs.get(ref.path))});
 const db={doc:path=>({path,get:async()=>snap({path})}),getAll:async(...rs)=>rs.map(snap),runTransaction:async f=>f({
  get:async x=>{dbReads++;return snap(x);},
  set:(r,v)=>docs.set(r.path,structuredClone(v)),
  delete:r=>docs.delete(r.path)
 })};
 const human=createHumanHandler({getConfig:()=>auth,getDb:()=>db,now:()=>time,allowedOrigins:allowed,getMediaConfig:()=>media});
 const agent=createDurableHandler({getDb:()=>db,now:()=>time});
 const owner='__session='+mint(auth.key,time);
 const call=async(path,body,{cookie=owner,origin=allowed,handler=human}={})=>{
  const out={status:200,headers:{}};
  await handler({path,body,method:body===undefined?'GET':'POST',get:k=>({Cookie:cookie,Origin:origin}[k]),is:()=>true},{
   status(n){out.status=n;return this;},set(k,v){out.headers[k]=v;return this;},json(v){out.body=v;return this;},
   type(v){out.type=v;return this;},send(v){out.body=v;return this;}
  });return out;
 };
 return {call,agent,advance:ms=>time+=ms,dbReads:()=>dbReads};
}
const join=async(f,projectId=project)=>{
 const clientId=randomUUID();
 const j=await f.call('/api/project-chat',{clientId,projectId,action:'join'});
 assert.equal(j.status,200);
 return {clientId,projectId,roomId:j.body.roomId};
};
const verifyToken=(jwt)=>{
 const [h,p,s]=jwt.split('.');
 const sig=createHmac('sha256',fakeEnv.AIWARROOM_LIVEKIT_API_SECRET).update(h+'.'+p).digest('base64url');
 assert.equal(sig,s);return JSON.parse(Buffer.from(p,'base64url'));
};
test('invalid or missing Cloud settings keep live media disabled',async()=>{
 for(const url of ['https://fixture.livekit.cloud','wss://evil.example.test','wss://livekit.cloud','wss://a.livekit.cloud.evil.example.test','wss://user@a.livekit.cloud','wss://a.livekit.cloud/signal','wss://a.livekit.cloud:8800','wss://a.livekit.cloud/?a=b'])
  assert.equal(readConfig({...fakeEnv,AIWARROOM_LIVEKIT_URL:url}),null,url);
 assert.equal(readConfig({}),null);
 const f=fixture(null);
 const b=await f.call('/api/board');
 assert.equal(b.body.mediaAvailable,undefined);
 assert.doesNotMatch(b.headers['Content-Security-Policy'],/livekit/);
 assert.equal((await f.call('/livekit-sdk.js')).status,404);
 assert.equal((await f.call('/api/project-media',{projectId:project})).status,404);
 await join(f);
});
test('a token is short-lived, allows mic and camera only, and differs per connection',async()=>{
 const f=fixture(),one=await join(f),two=await join(f),another=await join(f,other);
 for(const v of [one,two,another])assert.equal((await f.call('/api/project-media',v)).status,200);
 const r=await f.call('/api/project-media',{...one,actor:'other',admin:true,canRecord:true});
 assert.equal(r.headers['Cache-Control'],'private, no-store');
 assert.equal(r.body.url,fakeEnv.AIWARROOM_LIVEKIT_URL);
 assert.equal(r.body.expiresIn,maxTtlSec);
 assert.deepEqual(Object.keys(r.body).sort(),['expiresIn','token','url']);
 const j=verifyToken(r.body.token);
 assert.equal(j.exp-j.nbf,maxTtlSec);
 assert.equal(j.iss,fakeEnv.AIWARROOM_LIVEKIT_API_KEY);
 assert.deepEqual(j.video,{roomJoin:true,room:j.video.room,canSubscribe:true,canPublish:true,canPublishData:false,canPublishSources:['microphone','camera'],canUpdateOwnMetadata:false});
 const k=verifyToken((await f.call('/api/project-media',two)).body.token);
 const l=verifyToken((await f.call('/api/project-media',another)).body.token);
 assert.equal(j.video.room,k.video.room);assert.notEqual(j.sub,k.sub);assert.notEqual(j.video.room,l.video.room);
 const asset=await f.call('/livekit-sdk.js');
 assert.equal(asset.type,'application/javascript');assert.match(asset.body,/LivekitClient/);
});
test('media token cannot be minted by guests or agents, without matching presence, or for expired chat',async()=>{
 const f=fixture(),one=await join(f);
 assert.equal((await f.call('/api/project-media',one,{cookie:''})).status,401);
 assert.equal((await f.call('/api/project-media',one,{origin:'https://somewhere.example.test'})).status,403);
 const invite=await f.call('/api/human-access',{action:'create',teamId:'team-guest',login:'guest@example.test',role:'contributor'});
 const guest=await f.call('/api/login',{login:'guest@example.test',password:invite.body.password});
 assert.ok(guest.headers['Set-Cookie']);
 assert.equal((await f.call('/api/project-media',one,{cookie:guest.headers['Set-Cookie']})).status,403);
 assert.equal((await f.call('/v1/project-media',one,{handler:f.agent})).status,404);
 for(const v of [{...one,clientId:randomUUID()},{...one,roomId:randomUUID()},{...one,projectId:other}])
  assert.equal((await f.call('/api/project-media',v)).status,409);
 f.advance(leaseMs-4000);
 assert.equal((await f.call('/api/project-media',one)).status,409);
 f.advance(5000);
 const fresh=await join(f);
 assert.equal((await f.call('/api/project-media',one)).status,409);
 assert.notEqual(fresh.roomId,one.roomId);
 assert.equal((await f.call('/api/project-media',fresh)).status,200);
 await f.call('/api/project-chat',{...fresh,action:'leave'});
 assert.equal((await f.call('/api/project-media',fresh)).status,409);
});
