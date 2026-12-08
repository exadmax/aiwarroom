'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {createHumanHandler,mint}=require('./human-room');
const {readConfig}=require('./project-media');
const {redeemMs}=require('./project-invites');
const now=Date.now(),project='project-a',other='project-b',origin='https://warroom.example.test';
const auth={login:'owner@example.test',password:'a'.repeat(48),key:'9'.repeat(64)};
const fakeCloud=readConfig({AIWARROOM_LIVEKIT_URL:'wss://fixture.livekit.cloud',AIWARROOM_LIVEKIT_API_KEY:'fixturekey-only',AIWARROOM_LIVEKIT_API_SECRET:'fixture-not-a-real-secret-for-signing-tests'});
function fixture(config=fakeCloud){
 let time=now,queue=Promise.resolve();
 const docs=new Map([['humanWarRoom/control',{teams:[],projects:[{id:project,name:'Alpha'},{id:other,name:'Beta'}],comments:{}}],
  ['agentBridgeStaging/board',{cards:[]}]]);
 const cap=path=>({data:()=>structuredClone(docs.get(path))});
 const db={doc:path=>({path,get:async()=>cap(path)}),getAll:async(...docs)=>docs.map(x=>cap(x.path)),
 runTransaction(fn){const run=queue.then(()=>fn({get:async d=>cap(d.path),set:(d,v)=>docs.set(d.path,structuredClone(v)),delete:d=>docs.delete(d.path)}));queue=run.catch(()=>{});return run;}};
 const handler=createHumanHandler({getConfig:()=>auth,getDb:()=>db,allowedOrigins:origin,now:()=>time,getMediaConfig:()=>config});
 const cookie='__session='+mint(auth.key,time);
 const call=async(path,body,{isOwner=false,src=origin}={})=>{
  const out={status:200,headers:{}};
  await handler({path,body,method:body===undefined?'GET':'POST',get:k=>({Cookie:isOwner?cookie:'',Origin:src}[k]),is:()=>true},{
   status(n){out.status=n;return this;},set(k,v){out.headers[k]=v;return this;},json(v){out.body=v;return this;},
   type(v){out.type=v;return this;},send(v){out.body=v;return this;}
  });return out;
 };
 const owner=(p,b)=>call(p,b,{isOwner:true});
 const join=async(projectId=project)=>{
  const clientId=randomUUID(),j=await owner('/api/project-chat',{projectId,clientId,action:'join'});
  assert.equal(j.status,200);return {clientId,projectId,roomId:j.body.roomId};
 };
 const invite=async(proof)=>{
  const r=await owner('/api/project-invites',{...proof,action:'create'});assert.equal(r.status,201);
  return {raw:r.body.inviteToken,id:r.body.invites.at(-1).id};
 };
 const guestJoin=(raw,clientId=randomUUID(),extra={})=>call('/api/project-guest/redeem',{inviteToken:raw,clientId,displayName:'Visitante A',...extra});
 const advance=(ms=1000)=>{time+=ms;};
 const data=()=>[...docs.entries()].filter(([key])=>key.startsWith('warRoomProjectChat/')).map(([,room])=>room);
 return {call,owner,join,invite,guestJoin,advance,data};
}
test('links require a joined owner, are atomic single use, store hashes only and never grant board or previous history',async()=>{
 const f=fixture(),one=await f.join(),two=await f.join(other);
 await f.owner('/api/project-chat',{...one,action:'message',text:'Conversa privada anterior.'});
 await f.owner('/api/project-chat',{...two,action:'message',text:'Somente outro projeto.'});
 assert.equal((await f.call('/api/project-invites',{...one,action:'create'})).status,401);
 assert.equal((await f.owner('/api/project-invites',{...one,roomId:two.roomId,action:'create'})).status,409);
 const link=await f.invite(one);
 assert.doesNotMatch(JSON.stringify(f.data()),new RegExp(link.raw.split('.').at(-1)));
 const clientId=randomUUID(), rival=randomUUID();
 const [a,b]=await Promise.all([f.guestJoin(link.raw,clientId),f.guestJoin(link.raw,rival)]);
 assert.equal(a.status,201);assert.equal(b.status,410);
 assert.equal(a.body.roomId,one.roomId);assert.deepEqual(a.body.messages,[]);
 assert.notEqual(a.body.session,link.raw);assert.equal(a.body.mediaAvailable,true);
 assert.doesNotMatch(JSON.stringify(f.data()),new RegExp(a.body.session.split('.').at(-1)));
 assert.equal((await f.call('/api/board')).status,401);
 assert.equal((await f.call('/api/meetings')).status,401);
 assert.equal((await f.call('/api/project-media',{...one,session:a.body.session})).status,401);
 const p={session:a.body.session,roomId:one.roomId,clientId};
 const wrong=await f.call('/api/project-guest/chat',{...p,roomId:two.roomId,action:'sync'});
 assert.equal(wrong.status,410);
 const own=await f.call('/api/project-guest/chat',{...p,action:'message',text:'Mensagem do convidado',actor:'diogo',label:'alterado'});
 assert.equal(own.status,200);assert.deepEqual(own.body.messages.map(x=>[x.kind,x.label,x.text]),[['external','Visitante A','Mensagem do convidado']]);
 const owner=await f.owner('/api/project-chat',{...one,action:'sync'});
 assert.equal(owner.body.messages.length,2);assert.equal(owner.body.messages[1].kind,'external');
});
test('the invite revokes both text and future media token; guest token joins only same media generation',async()=>{
 const f=fixture(),owner=await f.join(),link=await f.invite(owner),clientId=randomUUID();
 const guest=(await f.guestJoin(link.raw,clientId)).body;
 const p={session:guest.session,roomId:guest.roomId,clientId};
 const a=await f.owner('/api/project-media',owner),b=await f.call('/api/project-guest/media',p);
 assert.equal(a.status,200);assert.equal(b.status,200);
 const decode=t=>JSON.parse(Buffer.from(t.split('.')[1],'base64url'));
 const u=decode(a.body.token),v=decode(b.body.token);
 assert.equal(u.video.room,v.video.room);assert.notEqual(u.sub,v.sub);
 assert.match(v.name,/convidado externo/);
 assert.equal(v.video.canPublishData,false);
 assert.deepEqual([...v.video.canPublishSources].sort(),['camera','microphone']);
 assert.equal((await f.owner('/api/project-invites',{...owner,action:'revoke',inviteId:link.id})).status,200);
 assert.equal((await f.call('/api/project-guest/chat',{...p,action:'sync'})).status,410);
 assert.equal((await f.call('/api/project-guest/media',p)).status,410);
 assert.equal((await f.owner('/api/project-chat',{...owner,action:'sync'})).body.connections,1);
});
test('expires unused links and invalidates the old generation; normal text remains with LiveKit disabled',async()=>{
 const f=fixture(null),owner=await f.join(),link=await f.invite(owner);
 for(let time=0;time<redeemMs+30000;time+=30000){
  f.advance(30000);await f.owner('/api/project-chat',{...owner,action:'sync'});
 }
 assert.equal((await f.guestJoin(link.raw)).status,410);
 const replace=await f.invite(owner);
 assert.equal((await f.call('/api/project-guest/redeem',{inviteToken:replace.raw,displayName:'Visitante',clientId:randomUUID()},{src:'https://unexpected.example.test'})).status,403);
 assert.equal((await f.guestJoin(replace.raw,randomUUID(),{displayName:'  '})).status,400);
 await f.owner('/api/project-chat',{...owner,action:'leave'});
 assert.equal((await f.guestJoin(replace.raw)).status,410);
 const fresh=await f.join();assert.notEqual(fresh.roomId,owner.roomId);
 const newLink=await f.invite(fresh),clientId=randomUUID();
 const guest=(await f.guestJoin(newLink.raw,clientId)).body;
 const p={session:guest.session,roomId:guest.roomId,clientId};
 assert.equal(guest.mediaAvailable,false);
 assert.equal((await f.call('/api/project-guest/media',p)).status,404);
 assert.equal((await f.call('/api/project-guest/chat',{...p,action:'sync'})).status,200);
 assert.equal((await f.call('/api/project-guest/chat',{...p,action:'leave'})).status,200);
 assert.equal((await f.call('/api/project-guest/chat',{...p,action:'join'})).status,400);
});
