'use strict';

const {createHash,randomUUID}=require('node:crypto');
const {activeProject}=require('./projects');
const {members}=require('./team-agent-roster');
const leaseMs=90000;
const refreshMs=25000;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const actions=new Set(['join','sync','message','leave']);
const result=(code,error)=>[code,{error}];
function chatTeam(work,teamId){
 const t=work?.teams?.find(t=>t.id===teamId);
 return t&&!t.archived&&activeProject(work,t.projectId)?t:null;
}
const ownerChat={actor:'diogo',label:'Diogo',kind:'human',canPost:true};
const agentChat=(team,key)=>({actor:key.actor,label:members(team).find(a=>a.id===key.actor)?.label??key.actor,kind:'agent',canPost:true});
const same=(a,b)=>a.actor===b.actor&&a.kind===b.kind;
const view=(room,at)=>({roomId:room.id,connections:room.people.length,leaseMs,serverTime:at,messages:room.messages});

function editChat(stored,body,identity,at,makeId=randomUUID){
 if(!body||Array.isArray(body)||!actions.has(body.action)||typeof body.clientId!=='string'||!uuid.test(body.clientId))
   return result(400,'CHAT_INVALID_REQUEST');
 if(body.action!=='join'&&(typeof body.roomId!=='string'||!uuid.test(body.roomId)))
   return result(400,'CHAT_INVALID_ROOM');
 const people=(stored?.people??[]).filter(p=>p.until>at);
 const room=people.length?{id:stored.id,people,messages:stored.messages,...(stored.invites?{invites:stored.invites}:{})}:null;
 const reset=stored&&!room?null:undefined; // delete the expired document without serving its content
 const changed=room&&people.length!==stored.people.length?room:reset;
 if(body.action==='join'){
   const next=room??{id:makeId(),people:[],messages:[]};
   const index=next.people.findIndex(p=>p.clientId===body.clientId);
   if(index!==-1&&!same(next.people[index],identity))return [...result(403,'CHAT_NOT_YOURS'),changed];
   if(index===-1&&next.people.length>=24)return [...result(429,'CHAT_FULL'),changed];
   const p={actor:identity.actor,kind:identity.kind,clientId:body.clientId,until:at+leaseMs};
   if(index>=0)next.people[index]={...next.people[index],until:p.until};else next.people.push(p);
   return [200,view(next,at),next];
 }
 if(!room||room.id!==body.roomId){
   if(body.action==='leave')return [200,{left:true},changed];
   return [...result(409,'CHAT_ENDED'),changed];
 }
 const i=room.people.findIndex(p=>p.clientId===body.clientId&&same(p,identity));
 if(i===-1){
   if(body.action==='leave')return [200,{left:true},changed];
   return [...result(409,'CHAT_NOT_JOINED'),changed];
 }
 if(body.action==='leave'){
   room.people.splice(i,1);
   return [200,{left:true},room.people.length?room:null];
 }
 if(body.action==='message'){
   if(!identity.canPost)return [...result(403,'CHAT_READ_ONLY'),changed];
   const message=typeof body.text==='string'?body.text.trim():'';
   if(!message||message.length>1000)return [...result(400,'CHAT_INVALID_MESSAGE'),changed];
   if(at-(room.people[i].sentAt??-Infinity)<1000)return [...result(429,'CHAT_TOO_FAST'),changed];
   room.people[i]={...room.people[i],until:at+leaseMs,sentAt:at};
   room.messages=[...room.messages,{id:makeId(),by:identity.actor,label:identity.label,kind:identity.kind,at,text:message}].slice(-80);
   return [200,view(room,at),room];
 }
 if(room.people[i].until-at<=leaseMs-refreshMs){
   room.people[i]={...room.people[i],until:at+leaseMs};
   return [200,view(room,at),room];
 }
 return [200,view(room,at),changed];
}

const projectKey=projectId=>createHash('sha256').update(projectId).digest('hex');
const chatRef=(db,projectId)=>db.doc('warRoomProjectChat/'+projectKey(projectId));
function persistRoom(tx,ref,before,next){
 if(next===null&&before)tx.delete(ref);
 if(next)tx.set(ref,{...next,expiresAt:new Date(Math.max(...next.people.map(x=>x.until)))});
}
async function chatTransaction({db,tx,team,identity,body,at}){
 const ref=chatRef(db,team.projectId);
 const before=(await tx.get(ref)).data();
 const [code,out,next]=editChat(before,body,identity,at);
 persistRoom(tx,ref,before,next);
 return [code,out];
}
module.exports={chatTeam,ownerChat,agentChat,editChat,chatTransaction,chatRef,projectKey,persistRoom,leaseMs};
