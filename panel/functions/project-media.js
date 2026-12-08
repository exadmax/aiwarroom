'use strict';

const {createHash}=require('node:crypto');
const {chatRef,ownerChat}=require('./project-chat');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const maxTtlSec=45;
const secretLike=/^[\x21-\x7e]{8,256}$/;

function livekitCloudURL(url){
 if(typeof url!=='string'||url.trim()!==url)return null;
 try{
  const u=new URL(url);
  if(u.protocol!=='wss:'||!/^[a-z0-9][a-z0-9-]{0,62}\.livekit\.cloud$/.test(u.hostname)||u.port||u.username||u.password||u.pathname!=='/'||u.search||u.hash)return null;
  return u.origin;
 }catch{return null;}
}
function readConfig(env=process.env){
 const {AIWARROOM_LIVEKIT_URL:input,AIWARROOM_LIVEKIT_API_KEY:apiKey,AIWARROOM_LIVEKIT_API_SECRET:apiSecret}=env;
 const url=livekitCloudURL(input);
 if(!url||typeof apiKey!=='string'||typeof apiSecret!=='string'||!secretLike.test(apiKey)||!secretLike.test(apiSecret)||apiSecret.length<24)return null;
 return {url,apiKey,apiSecret};
}
const requestValid=body=>Boolean(body&&typeof body.clientId==='string'&&typeof body.roomId==='string'&&uuid.test(body.clientId)&&uuid.test(body.roomId));
const digest=(...items)=>createHash('sha256').update(JSON.stringify(items)).digest('hex');

async function checkPresence({db,tx,projectId,body,at}){
 if(!requestValid(body))return null;
 const room=(await tx.get(chatRef(db,projectId))).data();
 if(room?.id!==body.roomId)return null;
 const current=room.people.find(p=>p.kind===ownerChat.kind&&p.actor===ownerChat.actor&&p.clientId===body.clientId);
 return current?participantGrant({projectId,roomId:room.id,identity:current.clientId,name:'Diogo',until:current.until,at}):null;
}
function participantGrant({projectId,roomId,identity,name,until,at}){
 const ttl=Math.min(maxTtlSec,Math.floor((until-at)/1000));
 if(!Number.isFinite(ttl)||ttl<5)return null;
 return {ttl,room:'warroom-'+digest(projectId,roomId).slice(0,40),identity:'human-'+digest(projectId,roomId,identity).slice(0,40),name};
}

async function issueToken(config,grant){
 const {AccessToken,TrackSource}=require('livekit-server-sdk');
 const token=new AccessToken(config.apiKey,config.apiSecret,{identity:grant.identity,name:grant.name,ttl:grant.ttl});
 token.addGrant({roomJoin:true,room:grant.room,canSubscribe:true,canPublish:true,canPublishData:false,
  canPublishSources:[TrackSource.MICROPHONE,TrackSource.CAMERA],canUpdateOwnMetadata:false});
 return {url:config.url,token:await token.toJwt(),expiresIn:grant.ttl};
}
module.exports={livekitCloudURL,readConfig,requestValid,checkPresence,participantGrant,issueToken,maxTtlSec};
