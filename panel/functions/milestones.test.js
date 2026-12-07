'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {editWorkspace,viewWorkspace}=require('./human-room');
const {teamQueue,teamChange}=require('./human-team-agent');
const {milestones}=require('./milestones');
test('roadmap accepts only ready milestones; card handoff stays blocked in BOTH interfaces',()=>{
 const work={teams:[],comments:{}},t=1000,teamId='team-0001',first='starting',next='after-it',cardId='01234567-1111-2222-3333-444455556666';
 const actor={id:'jorginho',role:'worker'};
 const action=(action,body,id)=>editWorkspace(work,[],{action,teamId,...body},t,()=>id);
 assert.equal(action('team-create',{name:'Misto',roles:{coordinator:'diogo',executor:'jorginho',reviewer:'julia'}},teamId),200);
 work.teams[0].durableOnly=false; // retained legacy team during the migration window
 assert.equal(action('milestone-create',{title:'Antes',check:'Testar a base.',owner:'diogo'},first),200);
 assert.equal(action('milestone-create',{title:'Depois',check:'Testar a entrega.',owner:'julia',needs:[first]},next),200);
 assert.equal(action('milestone-accept',{milestoneId:next,proof:'Tentei pular.'}),409);
 assert.equal(action('milestone-create',{title:'Ciclo',check:'Não deve existir.',owner:'julia',needs:['unknown']},'cycle-01'),400);
 assert.equal(action('card-create',{title:'Implementar',note:'Depois do primeiro marco.',assignee:'jorginho',reviewer:'julia',unlockAfter:first},cardId),200);
 assert.equal(viewWorkspace(work,[],t).teams[1].cards[0].blocked,true);
 assert.equal(teamQueue(work,actor).ready.length,0);
 assert.equal(action('take',{cardId}),409);
 assert.equal(teamChange(work,'claim',{id:cardId},actor,t)[0],404);
 assert.equal(action('milestone-accept',{milestoneId:first,proof:'O teste da base passou.'}),200);
 assert.equal(viewWorkspace(work,[],t).teams[1].cards[0].blocked,false);
 assert.equal(teamQueue(work,actor).ready[0].id,cardId);
 assert.equal(milestones(work,teamId).find(m=>m.id===next).state,'ready');
 assert.equal(teamChange(work,'claim',{id:cardId},actor,t)[0],200);
});
test('native project roadmap keeps the real PR open until its independent approval',()=>{
 const w={teams:[],comments:{}};
 const check=(status)=>milestones(w,'pilot',[{id:'ce089d72-039a-450e-98be-c83d0b9fcafa',status}]);
 assert.equal(check('review').find(m=>m.id==='utf8').state,'in_review');
 assert.equal(check('done').find(m=>m.id==='utf8').state,'done');
 assert.equal(check('done').find(m=>m.id==='reviewer').state,'blocked');
 assert.equal(check('queued').find(m=>m.id==='human-live').state,'done');
});
test('the main roadmap supports operator-created milestones and the meeting waits for prerequisites',()=>{
 const w={teams:[],comments:{}},at=1;
 const meeting=milestones(w,'pilot').find(m=>m.id==='meetings');
 assert.equal(meeting.state,'blocked');
 assert.deepEqual(meeting.blockers,['durable','roles','deadlines','projects']);
 assert.match(meeting.check,/horario, fuso e pauta/);
 assert.equal(editWorkspace(w,[],{action:'milestone-create',teamId:'pilot',title:'Extra',check:'Teste',owner:'julia',needs:['meetings']},at,()=> 'extra-123'),200);
 assert.equal(milestones(w,'pilot').find(m=>m.id==='extra-123').state,'blocked');
});
