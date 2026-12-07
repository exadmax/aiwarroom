'use strict';
const {randomUUID}=require('node:crypto');
const document='humanWarRoom/introductions';
const questionText='Ficha de apresentacao, fora do Kanban. Responda em quatro linhas, com os rotulos exatos: CAPACIDADES: o que voce executa hoje; AVISOS: o War Room consegue entregar push/webhook neste cliente e em qual canal?; ATIVACAO: o que realmente acorda voce sem mensagem manual nem relogio de prazo?; EVIDENCIA: separe testes que fez, suporte apenas declarado e o que nao verificou. Nao teste novos canais sem permissao, nem envie chaves. Se nao houver evidencia, declare isso. Responda somente a sua ficha.';
const labels=['CAPACIDADES','AVISOS','ATIVACAO','EVIDENCIA'];
const capabilities=new Set(['tools','availability','activation','permissions','cost']);
const confidence=new Set(['verified','declared','untested']);
const roster=['julia','jorginho','omeguinha'];
const phase=r=>r&&Object.keys(r.members).length>0&&Object.values(r.members).every(x=>x.response)?'done':'open';
function openRound(existing,at,actors=roster,makeId=randomUUID){
 if(existing)return existing;
 return {version:1,title:'Ficha do personagem',createdAt:at,members:Object.fromEntries([...new Set(actors)].map(actor=>[actor,{id:makeId(),notes:[]}]))};
}
function forActor(round,actor){
 const m=round?.members?.[actor];
 return m?{id:m.id,kind:'introduction',title:'Ficha de apresentacao: avisos e ativacao',text:questionText,status:m.response?'answered':'pending',response:m.response??null}:null;
}
function forHuman(round){
 if(!round)return null;
 return {title:round.title,status:phase(round),questions:questionText,members:Object.entries(round.members).map(([actor,m])=>({actor,status:m.response?'answered':'pending',response:m.response??null,notes:m.notes??[],capabilities:m.capabilities??{}}))};
}
function submit(round,actor,data,at){
 const m=round?.members?.[actor];
 if(!m||data?.id!==m.id)return [404,{error:'INTRODUCTION_NOT_FOUND'}];
 if(typeof data.text!=='string'||data.text.length>1450)return [400,{error:'INTRODUCTION_TOO_LONG'}];
 const fields={};
 for(const line of data.text.trim().split(/\r?\n/)){
   const match=/^([A-Z]+):\s*(.+)$/.exec(line);
   if(!match||!labels.includes(match[1])||fields[match[1]])return [400,{error:'ANSWER_FOUR_LABELED_QUESTIONS'}];
   fields[match[1]]=match[2].trim();
 }
 if(!labels.every(key=>fields[key]?.length>=4))return [400,{error:'ANSWER_FOUR_LABELED_QUESTIONS'}];
 if(m.response){
   return JSON.stringify(m.response.fields)===JSON.stringify(fields)?[200,{status:'answered',roundStatus:phase(round)}]:[409,{error:'ALREADY_ANSWERED'}];
 }
 m.response={fields,at,by:actor};
 return [201,{status:'answered',roundStatus:phase(round)},true];
}
function addNote(round,actor,text,at){
 const m=round?.members && Object.hasOwn(round.members,actor)?round.members[actor]:null;
 if(!m||typeof text!=='string'||text.trim().length===0||text.trim().length>700)return 400;
 if((m.notes??[]).length>=12)return 429;
 m.notes=[...(m.notes??[]),{text:text.trim(),by:'diogo',at}];
 return 200;
}
function editCapability(round,body,at){
 const {actor,capability,status}=body??{};
 const m=round?.members&&Object.hasOwn(round.members,actor)?round.members[actor]:null;
 if(!m||!capabilities.has(capability)||!confidence.has(status))return 400;
 if(typeof body.summary!=='string'||typeof body.evidence!=='string')return 400;
 const summary=body.summary.trim(),evidence=body.evidence.trim();
 if(!summary||summary.length>320||evidence.length>520||(status==='verified'&&!evidence))return 400;
 m.capabilities={...m.capabilities,[capability]:{status,summary,evidence,at}};
 return 200;
}
function introductionRepository(db){
 const doc=db.doc(document);
 return {
   read:async()=> (await doc.get()).data()??null,
   open:(at)=>db.runTransaction(async tx=>{
     const old=(await tx.get(doc)).data();
     const round=openRound(old,at);
     if(!old)tx.set(doc,round);
     return forHuman(round);
   }),
   submit:(actor,body,at)=>db.runTransaction(async tx=>{
     const r=(await tx.get(doc)).data();
     const [code,res,changed]=submit(r,actor,body,at);
     if(changed)tx.set(doc,r);
     return [code,res];
   }),
   editCapability:(body,at)=>db.runTransaction(async tx=>{
     const r=(await tx.get(doc)).data();
     const code=editCapability(r,body,at);
     if(code===200)tx.set(doc,r);
     return code;
   }),
   note:(actor,text,at)=>db.runTransaction(async tx=>{
     const r=(await tx.get(doc)).data();
     const code=addNote(r,actor,text,at);
     if(code===200)tx.set(doc,r);
     return code;
   })
 };
}
module.exports={introductionRepository,openRound,forActor,forHuman,submit,addNote,editCapability};
