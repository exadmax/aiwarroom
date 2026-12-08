'use strict';
const {createHash,randomBytes,randomUUID,timingSafeEqual}=require('node:crypto');
const chat=require('./project-chat');
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const keyRe=/^[a-f0-9]{64}$/;
const secretRe=/^[a-zA-Z0-9_-]{43}$/;
const redeemMs=10*60*1000;
const admittedMs=2*60*60*1000;
const generate=()=>randomBytes(32).toString('base64url');
const hash=s=>createHash('sha256').update(s).digest('hex');
const safe=(digest,raw)=>typeof digest==='string'&&keyRe.test(digest)&&timingSafeEqual(Buffer.from(digest,'hex'),Buffer.from(hash(raw),'hex'));
const response=(code,error)=>[code,{error}];
const isUuid=x=>typeof x==='string'&&uuid.test(x);
const validProof=body=>Boolean(body&&isUuid(body.roomId)&&isUuid(body.clientId));
const guestActor=id=>'external-'+id;
const snapshot=(room)=>({...room,people:[...room.people],invites:[...(room.invites??[])]});
const state=(i,at)=>i.revokedAt!=null?'revoked':i.redeemedAt!=null?(i.sessionUntil>at?'joined':'expired'):i.until>at?'open':'expired';
const summary=(room,at)=>({invites:(room.invites??[]).map(i=>({id:i.id,state:state(i,at),until:i.until,createdAt:i.createdAt}))});
const active=(room,at)=>(room?.people??[]).filter(p=>p.until>at);

function ownerEdit(room,body,projectKey,at){
 if(!validProof(body))return response(400,'INVITE_INVALID_REQUEST');
 if(room?.id!==body.roomId||!active(room,at).some(p=>p.clientId===body.clientId&&p.kind==='human'&&p.actor==='diogo'))
  return response(409,'INVITE_OWNER_NOT_IN_ROOM');
 if(body.action==='list')return [200,summary(room,at)];
 const next=snapshot(room);
 if(body.action==='create'){
  next.invites=next.invites.filter(i=>['open','joined'].includes(state(i,at)));
  if(next.invites.length>=12)return response(429,'INVITE_LIMIT');
  const id=randomUUID(), secret=generate(), until=at+redeemMs;
  next.invites.push({id,secretHash:hash(secret),createdAt:at,until});
  return [201,{...summary(next,at),inviteToken:[projectKey,id,secret].join('.'),until},next];
 }
 if(body.action==='revoke'&&isUuid(body.inviteId)){
  const n=next.invites.findIndex(i=>i.id===body.inviteId);
  if(n<0)return response(404,'INVITE_NOT_FOUND');
  const previous=next.invites[n];
  next.invites[n]={...previous,revokedAt:at};
  delete next.invites[n].sessionHash;
  next.people=active(room,at).filter(p=>p.actor!==guestActor(previous.id)||p.kind!=='external');
  return [200,summary(next,at),next];
 }
 return response(400,'INVITE_INVALID_REQUEST');
}

function parseCapability(value){
 if(typeof value!=='string'||value.length>145)return null;
 const [projectKey,id,raw,extra]=value.split('.');
 if(extra!==undefined||!keyRe.test(projectKey??'')||!isUuid(id)||!secretRe.test(raw??''))return null;
 return {projectKey,id,raw};
}
function identity(invite){
 return {actor:guestActor(invite.id),label:invite.label,kind:'external',canPost:true};
}
function externalView(view,invite){
 if(!Array.isArray(view.messages))return view;
 const hidden=new Set(invite.hiddenMessages??[]);
 return {...view,messages:view.messages.filter(m=>!hidden.has(m.id))};
}
function sessionFor(room,cap,body,at){
 if(!validProof(body)||room?.id!==body.roomId)return null;
 const invite=room.invites?.find(i=>i.id===cap.id);
 if(!invite||invite.revokedAt!=null||invite.clientId!==body.clientId||
    !(invite.sessionUntil>at)||!safe(invite.sessionHash,cap.raw))return null;
 return invite;
}
function redeem(room,cap,body,at){
 const label=typeof body.displayName==='string'?body.displayName.trim():'';
 if(!isUuid(body.clientId)||!label||label.length>48||/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(label))
   return response(400,'INVITE_INVALID_DISPLAY');
 if(!active(room,at).length)return response(410,'INVITE_ENDED');
 const n=room.invites?.findIndex(i=>i.id===cap.id)??-1;
 const old=room.invites?.[n];
 if(!old||state(old,at)!=='open'||!safe(old.secretHash,cap.raw))return response(410,'INVITE_ENDED');
 const secret=generate();
 const invite={id:old.id,createdAt:old.createdAt,until:old.until,redeemedAt:at,sessionUntil:at+admittedMs,
  label,clientId:body.clientId,sessionHash:hash(secret),hiddenMessages:room.messages.map(m=>m.id)};
 const [status,view,next]=chat.editChat(room,{action:'join',clientId:invite.clientId},identity(invite),at);
 if(status!==200)return [status,view];
 next.invites=[...room.invites];
 next.invites[n]=invite;
 return [201,{...externalView(view,invite),session:[cap.projectKey,cap.id,secret].join('.'),displayName:label},next];
}
function publicEdit(room,cap,body,at){
 if(body.action==='join'||!['sync','message','leave'].includes(body.action))return response(400,'INVITE_INVALID_ACTION');
 const invite=sessionFor(room,cap,body,at);
 if(!invite)return response(410,'INVITE_ENDED');
 const [status,out,next]=chat.editChat(room,body,identity(invite),at);
 // A revoked or expired session cannot keep its text presence alive.
 if(next)next.people=next.people.map(p=>p.kind==='external'&&p.actor===guestActor(invite.id)?{...p,until:Math.min(p.until,invite.sessionUntil)}:p);
 return [status,externalView(out,invite),next];
}
function mediaGrant(room,projectId,cap,body,at){
 const invite=sessionFor(room,cap,body,at);
 if(!invite)return null;
 const p=active(room,at).find(p=>p.clientId===body.clientId&&p.kind==='external'&&p.actor===guestActor(invite.id));
 return p?{name:invite.label,identity:guestActor(invite.id),roomId:room.id,projectId,until:Math.min(p.until,invite.sessionUntil)}:null;
}
module.exports={ownerEdit,parseCapability,redeem,publicEdit,mediaGrant,redeemMs,admittedMs};
