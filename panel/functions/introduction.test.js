const {test}=require('node:test'),a=require('node:assert/strict'),{openRound,forActor,forHuman,submit,addNote}=require('./introduction');
test('an introduction only completes after all agents answer; human notes are separate',()=>{
 const r=openRound(null,1),text='CAPACIDADES: Revisar cards\nAVISOS: Sem push testado\nATIVACAO: Chamada manual\nEVIDENCIA: Consulta confirmada';
 const jo=forActor(r,'jorginho'),om=forActor(r,'omeguinha'),ju=forActor(r,'julia');
 a.equal(submit(r,'omeguinha',{id:jo.id,text},2)[0],404);
 a.equal(submit(r,'jorginho',{id:jo.id,text:'CAPACIDADES: incompleto'},2)[0],400);
 a.equal(submit(r,'jorginho',{id:jo.id,text},2)[0],201);
 a.equal(addNote(r,'__proto__','forbidden',2),400);
 a.equal(addNote(r,'jorginho','Nota do Diogo',2),200);
 a.equal(forHuman(r).status,'open');
 a.equal(submit(r,'omeguinha',{id:om.id,text},2)[0],201);
 a.equal(forHuman(r).status,'open');
 a.equal(submit(r,'julia',{id:ju.id,text},2)[1].roundStatus,'done');
 a.equal(forHuman(r).members.find(m=>m.actor==='jorginho').notes[0].by,'diogo');
 a.equal(submit(r,'jorginho',{id:jo.id,text},3)[0],200);
});

test('admin capability evidence is typed, editable and separate from the agent answer',()=>{
 const {editCapability}=require('./introduction');
 const r=openRound(null,1);
 const input={actor:'jorginho',capability:'tools',status:'verified',summary:'Can read cards',evidence:'Successful inbox test at 09:15'};
 a.equal(editCapability(r,{...input,actor:'__proto__'},2),400);
 a.equal(editCapability(r,{...input,capability:'constructor'},2),400);
 a.equal(editCapability(r,{...input,evidence:''},2),400);
 a.equal(editCapability(r,input,3),200);
 a.deepEqual(forHuman(r).members.find(m=>m.actor==='jorginho').capabilities.tools,
  {status:'verified',summary:input.summary,evidence:input.evidence,at:3});
 a.equal(forActor(r,'jorginho').response,null);
 a.equal(editCapability(r,{...input,capability:'cost',status:'untested',summary:'Unknown',evidence:''},4),200);
 a.equal(forHuman(r).status,'open');
 a.equal(editCapability(r,{...input,status:'declared',summary:'Claimed only',evidence:''},5),200);
 a.equal(forHuman(r).members.find(m=>m.actor==='jorginho').capabilities.tools.status,'declared');
});
