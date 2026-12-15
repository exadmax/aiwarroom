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
 assert.equal(act('team-edit',{name:'Time atualizado',roles:{...roles,reviewer:'julia'}},T),200);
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

test('team credentials isolate guest reads, writes, evidence and ownership, and existing sessions are revoked',async()=>{
 const team=(id)=>({id,name:id,roles:{executor:'jorginho',reviewer:'omeguinha',coordinator:'julia'},agentKeys:[{id:'key-metadata'}],cards:[{
  id:'card-'+id,title:'Scoped',note:'Scoped evidence',assignee:'jorginho',reviewer:'omeguinha',status:'queued',stageBudget:{executionMinutes:10,reviewMinutes:10}
 }]});
 let now=t;
 const refs=new Map([['humanWarRoom/control',{teams:[team('team-one'),team('team-two')],comments:{}}],['agentBridgeStaging/board',{cards:[]}]]);
 const snapshot=path=>({data:()=>structuredClone(refs.get(path))});
 const db={doc:path=>({path,get:async()=>snapshot(path)}),getAll:async(...docs)=>docs.map(x=>snapshot(x.path)),
  runTransaction:async f=>f({get:async d=>snapshot(d.path),getAll:async(...docs)=>docs.map(x=>snapshot(x.path)),set(d,value){refs.set(d.path,structuredClone(value));}})};
 const Origin='https://warroom.example.test';
 const handler=createHumanHandler({getDb:()=>db,getConfig:()=>cfg,now:()=>now,allowedOrigins:Origin});
 const h=async(path,body,Cookie,origin=Origin)=>{
  const out={code:200,headers:{}}, headers={Origin:origin,Cookie};
  await handler({path,method:body===undefined?'GET':'POST',body,get:k=>headers[k],is:()=>true},{
   status(n){out.code=n;return this;},set(k,v){out.headers[k]=v;return this;},json(b){out.body=b;return this;}
  });return out;
 };
 const owner=(await h('/api/login',cfg)).headers['Set-Cookie'];
 const create={action:'create',teamId:'team-one',login:'a@example.test',role:'contributor'};
 const invitation=await h('/api/human-access',create,owner);
 assert.equal(invitation.code,201);
 const {password,id}=invitation.body;
 const stored=refs.get('humanWarRoom/control').humanGuests[0];
 assert.notEqual(stored.passwordHash,password);
 assert.ok(!JSON.stringify(refs.get('humanWarRoom/control')).includes(password));
 assert.equal((await h('/api/human-access',{...create,login:cfg.login},owner)).code,409);
 const list=(await h('/api/human-access',{action:'list',teamId:'team-one'},owner)).body.guests;
 assert.equal(list.length,1);assert.equal(list[0].passwordHash,undefined);
 assert.equal((await h('/api/login',{login:create.login,password:'q'.repeat(43)})).code,401);
 const guest=(await h('/api/login',{login:create.login,password})).headers['Set-Cookie'];
 assert.ok(guest);assert.equal(activeSession(guest,key,t),false);
 const board=(await h('/api/board',undefined,guest)).body;
 assert.deepEqual(board.teams.map(x=>x.id),['team-one']);assert.equal(board.agentEndpoint,undefined);
 assert.deepEqual(board.teams[0].agentKeys,[]);
 for(const path of ['/api/attachments','/api/attachment','/api/introductions'])assert.equal((await h(path,undefined,guest)).code,403);
 for(const path of ['/api/agent-keys','/api/human-access'])assert.equal((await h(path,{},guest)).code,403);
 const a=(action,extra={})=>h('/api/action',{teamId:'team-one',cardId:'card-team-one',action,...extra},guest);
 assert.equal((await a('comment',{text:'Other team',teamId:'team-two',cardId:'card-team-two'})).code,404);
 assert.equal((await a('comment',{text:'Other card',cardId:'card-team-two'})).code,404);
 assert.equal((await a('team-edit',{})).code,403);
 assert.equal((await h('/api/action',{action:'take',teamId:'team-one',cardId:'card-team-one'},guest,'https://other.example.test')).code,403);
 assert.equal((await a('comment',{text:'Scoped note'})).code,200);
 assert.equal((await a('take')).code,200);
 assert.equal((await a('review',{decision:'approve',evidence:'not an approver'})).code,403);
 assert.equal((await a('submit',{evidence:'Submitted work'})).code,200);
 const team1=refs.get('humanWarRoom/control').teams[0];
 assert.equal(team1.cards[0].assignee,id);assert.equal(team1.cards[0].status,'review');
 assert.equal(team1.cards[0].history.at(-1).by,id);
 assert.equal(team1.cards[0].reviewer,'omeguinha');
 assert.equal((await h('/api/human-access',{action:'revoke',teamId:'team-two',id},owner)).code,404);
 assert.equal((await h('/api/human-access',{action:'revoke',teamId:'team-one',id},owner)).code,200);
 assert.equal((await h('/api/board',undefined,guest)).code,401);
 assert.equal((await h('/api/login',{login:create.login,password})).code,401);
 const release={action:'guest-release',teamId:'team-one',cardId:'card-team-one'};
 assert.equal((await h('/api/action',release,owner)).code,409,'pending review stays independent');
 const storedCard=refs.get('humanWarRoom/control').teams[0].cards[0];
 storedCard.status='working';
 assert.equal((await h('/api/action',release,owner)).code,200);
 const requeued=refs.get('humanWarRoom/control').teams[0].cards[0];
 assert.equal(requeued.status,'queued');assert.equal(requeued.assignee,'jorginho');
 assert.equal(requeued.history.at(-1).event,'fallback_assigned');
 assert.equal((await a('comment',{text:'Revoked'})).code,401);
 const read=(await h('/api/human-access',{...create,role:'viewer'},owner)).body;
 const viewer=(await h('/api/login',{login:read.login,password:read.password})).headers['Set-Cookie'];
 assert.equal((await h('/api/board',undefined,viewer)).body.teams[0].cards[0].canComment,false);
 assert.equal((await h('/api/action',{teamId:'team-one',cardId:'card-team-one',action:'comment',text:'Viewer'},viewer)).code,404);
 now=t+8*3600000;
 assert.equal((await h('/api/board',undefined,viewer)).code,401);
 now=t+7*86400000;
 assert.equal((await h('/api/login',{login:read.login,password:read.password})).code,401);
});

test('projects keep legacy teams stable and separate teams and guest views',()=>{
 const w={teams:[],comments:{}}, rows=[];
 const apply=(action,body,id)=>editWorkspace(w,rows,{action,...body},t,()=>id);
 const roles={coordinator:'julia',executor:'jorginho',reviewer:'julia'};
 assert.equal(apply('team-create',{name:'Legacy',roles},'legacy-01'),200);
 assert.equal(apply('project-create',{name:'Alpha'},'project-a'),200);
 assert.equal(apply('project-create',{name:'Beta'},'project-b'),200);
 assert.equal(apply('team-create',{name:'Alpha team',roles,projectId:'project-a'},'team-alpha'),200);
 assert.equal(apply('team-create',{name:'Beta team',roles,projectId:'project-b'},'team-beta'),200);
 assert.equal(apply('team-create',{name:'Invalid',roles,projectId:'missing'},'invalid-1'),404);
 assert.equal(apply('team-edit',{teamId:'team-alpha',name:'Alpha team',roles,projectId:'project-b'}),409);
 assert.equal(apply('card-create',{teamId:'team-beta',title:'Other work',note:'test',assignee:'jorginho',reviewer:'julia'},'card-beta'),200);
 const owner=viewWorkspace(w,rows,t);
 assert.equal(owner.teams.find(x=>x.id==='legacy-01').projectId,null);
 const guest=viewWorkspace(w,rows,t,{id:'guest-a',teamId:'team-alpha',role:'viewer'});
 assert.deepEqual(guest.projects,[{id:'project-a',name:'Alpha'}]);
 assert.deepEqual(guest.teams.map(x=>x.id),['team-alpha']);
 assert.equal(guest.teams[0].cards.length,0);
 assert.equal(apply('project-archive',{projectId:'project-a',confirm:'Alpha'}),409);
 assert.equal(apply('team-archive',{teamId:'team-alpha',confirm:'Alpha team'}),200);
 assert.equal(apply('project-archive',{projectId:'project-a',confirm:'Alpha'}),200);
 assert.equal(apply('team-restore',{teamId:'team-alpha'}),409);
 assert.equal(viewWorkspace(w,rows,t).teams.find(x=>x.id==='team-beta').cards.length,1);
});

test('admin hold preserves agent assignments and stage; resume or execution clears it',()=>{
 const teamId='team-0001',cardId='card-0001';
 const card={id:cardId,title:'Example',status:'queued',assignee:'jorginho',reviewer:'omeguinha',createdAt:t,history:[]};
 const w={teams:[{id:teamId,name:'Example',roles:{coordinator:'diogo',executor:'jorginho',reviewer:'omeguinha'},cards:[card]}],comments:{}};
 const act=(action,extra={})=>editWorkspace(w,[],{action,teamId,cardId,...extra},t+1);
 const view=()=>viewWorkspace(w,[],t+2).teams.find(x=>x.id===teamId).cards[0];
 assert.equal(act('card-hold',{reason:' '}),400);
 assert.equal(act('card-hold',{reason:'Wait for client receipt'}),200);
 assert.equal(act('card-hold',{reason:'Wait for client receipt'}),200);
 assert.equal(card.history.length,1);
 assert.equal(view().timeline.waiting,'coordination');
 assert.equal(view().timeline.coordinationHold.text,'Wait for client receipt');
 assert.equal(card.status,'queued');
 assert.equal(card.assignee,'jorginho');
 assert.equal(card.reviewer,'omeguinha');
 assert.equal(act('card-resume'),200);
 assert.equal(view().timeline.coordinationHold,undefined);
 assert.equal(act('card-hold',{reason:'Wait for client receipt'}),200);
 card.history.push({event:'claimed',by:'jorginho',at:t+2});
 assert.equal(view().timeline.coordinationHold,undefined);
 card.status='done';
 assert.equal(act('card-hold',{reason:'Do not reopen'}),409);
});
test('archived teams do not consume the active slot; restoring obeys the same limit',()=>{
 const roles={coordinator:'julia',executor:'jorginho',reviewer:'diogo'};
 const active=Array.from({length:14},(_,i)=>({id:'active-'+i,name:'Active '+i,archived:false,roles,cards:[]}));
 const saved={id:'archived-01',name:'Archived first',archived:true,roles,cards:[{id:'keep-card',title:'Keep'}]};
 const archive=[saved,{id:'archived-02',name:'Archived second',archived:true,roles,cards:[]}];
 const w={teams:[...active,...archive],comments:{}},rows=[];
 const act=(action,body={})=>editWorkspace(w,rows,{action,...body},t,()=> 'new-team');
 assert.equal(act('team-create',{name:'New team',roles}),200);
 assert.equal(act('team-create',{name:'Another team',roles}),429);
 assert.equal(act('team-restore',{teamId:saved.id}),429);
 assert.equal(saved.cards[0].id,'keep-card');
 assert.equal(act('team-restore',{teamId:active[0].id}),200);
 assert.equal(act('team-archive',{teamId:active[0].id,confirm:active[0].name}),200);
 assert.equal(act('team-restore',{teamId:saved.id}),200);
 assert.equal(saved.archived,false);
 assert.equal(w.teams.filter(x=>!x.archived).length,15);
 assert.equal(w.teams.length,17);
});
test('archived projects do not count; creation and reactivation share 24 active slots',()=>{
 const active=Array.from({length:23},(_,i)=>({id:'project-'+i,name:'Active '+i,archived:false}));
 const saved={id:'old-project',name:'Archive',archived:true};
 const w={teams:[],comments:{},projects:[...active,saved,{id:'old-project-2',name:'Other archive',archived:true}]};
 const act=(action,body={})=>editWorkspace(w,[],{action,...body},t,()=> 'new-project');
 assert.equal(act('project-create',{name:'Fenda'}),200);
 assert.equal(act('project-create',{name:'Another project'}),429);
 assert.equal(act('project-restore',{projectId:saved.id}),429);
 assert.equal(act('project-archive',{projectId:active[0].id,confirm:active[0].name}),200);
 assert.equal(act('project-restore',{projectId:saved.id}),200);
 assert.equal(w.projects.filter(x=>!x.archived).length,24);
 assert.equal(w.projects.length,26);
});
test('the authenticated panel distinguishes team, project and storage capacity without persisting rejected writes',async()=>{
 const roles={coordinator:'julia',executor:'jorginho',reviewer:'diogo'};
 const origin='https://warroom.example.test';
 let w,saves=0;
 const doc=path=>({path});
 const db={doc,runTransaction:async f=>f({
  getAll:async(...docs)=>docs.map(d=>({data:()=>d.path==='humanWarRoom/control'?structuredClone(w):{cards:[]}})),
  set(){saves++;},
 })};
 const handler=createHumanHandler({getDb:()=>db,getConfig:()=>cfg,now:()=>t,allowedOrigins:origin});
 const act=async body=>{
  const out={};
  await handler({path:'/api/action',method:'POST',body,is:()=>true,get:n=>({Origin:origin,Cookie:'__session='+mint(key,t)})[n]},{
   set(){return this;},status(code){out.code=code;return this;},json(result){out.result=result;return this;}
  });return out;
 };
 w={teams:Array.from({length:15},(_,i)=>({id:'team-'+i,name:'Team '+i,roles,cards:[]})),comments:{}};
 assert.deepEqual(await act({action:'team-create',name:'Next',roles}),{code:429,result:{error:'ACTIVE_TEAM_LIMIT'}});
 w={teams:[],projects:Array.from({length:24},(_,i)=>({id:'proj-'+i,name:'Project '+i})),comments:{}};
 assert.deepEqual(await act({action:'project-create',name:'Next'}),{code:429,result:{error:'ACTIVE_PROJECT_LIMIT'}});
 w={teams:[],projects:[],comments:{},fixture:'a'.repeat(750000)};
 assert.deepEqual(await act({action:'project-create',name:'Next'}),{code:429,result:{error:'WORKSPACE_FULL'}});
 assert.equal(saves,0);
 w={teams:[],projects:[],comments:{}};
 assert.deepEqual(await act({action:'project-create',name:'Next'}),{code:200,result:{ok:true}});
 assert.equal(saves,1);
});
