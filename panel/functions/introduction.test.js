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
