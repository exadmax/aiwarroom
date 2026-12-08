'use strict';
const {activeProject}=require('./projects');
const {isPerson}=require('./team-agent-roster');
const year=365*24*3600000;
const value=(v,max)=>typeof v==='string'&&v.trim()&&v.trim().length<=max?v.trim():null;
const meetingTeam=(w,t)=>t&&!t.archived&&activeProject(w,t.projectId)?t:null;
const list=(w,team)=>(w.meetings??[]).filter(m=>m.teamId===team.id&&m.projectId===team.projectId);
function editMeeting(w,team,body,actor,at,makeId){
 if(!meetingTeam(w,team))return [404,{error:'TEAM_NOT_FOUND'}];
 const rows=list(w,team);
 if(body.action==='meeting-create'||body.action==='meeting-emergency'){
  const urgent=body.action==='meeting-emergency';
  if(actor!=='diogo'&&(!urgent||actor!==team.roles?.coordinator))return [403,{error:'NOT_ALLOWED'}];
  const title=value(body.title,100),agenda=value(body.agenda,700),startsAt=urgent?at:body.startsAt;
  const card=body.cardId?(team.cards??[]).find(c=>c.id===body.cardId):null;
  if(!title||!agenda||!Number.isSafeInteger(startsAt)||startsAt<at||startsAt>at+year||(body.cardId||urgent)&&!card)return [400,{error:'INVALID_MEETING'}];
  const targets=urgent?[...new Set(['diogo',...Object.values(team.roles??{})])].filter(x=>isPerson(team,x)):[];
  const existing=urgent?rows.find(m=>m.urgent&&m.status!=='closed'&&m.cardId===card.id):null;
  if(existing)return [200,{meeting:existing,duplicate:true}];
  if(rows.length>=16||(w.meetings??[]).length>=120)return [429,{error:'MEETING_LIMIT'}];
  const m={id:makeId(),teamId:team.id,projectId:team.projectId,title,agenda,startsAt,cardId:card?.id??null,status:'scheduled',createdAt:at,messages:[],...(urgent?{urgent:true,openedBy:actor,notices:targets.map(to=>({to,channel:'war-room',state:'pending'}))}:{})};
  w.meetings=[...(w.meetings??[]),m];return [201,{meeting:m}];
 }
 const m=rows.find(x=>x.id===body.id);
 if(!m)return [404,{error:'MEETING_NOT_FOUND'}];
 if(body.action==='meeting-ack'){
  const notice=m.notices?.find(n=>n.to===actor);
  if(!notice)return [404,{error:'NOTICE_NOT_FOUND'}];
  if(notice.state==='acknowledged')return [200,{ok:true,duplicate:true,at:notice.at}];
  if(m.status==='closed')return [409,{error:'MEETING_CLOSED'}];
  notice.state='acknowledged';notice.at=at;return [200,{ok:true,at}];
 }
 if(m.status==='closed')return [409,{error:'MEETING_CLOSED'}];
 if(body.action==='meeting-message'){
  const text=value(body.text,500);
  if(!text)return [400,{error:'INVALID_MESSAGE'}];
  if(m.messages.length>=50)return [429,{error:'MESSAGE_LIMIT'}];
  m.messages.push({by:actor,at,text});return [200,{ok:true}];
 }
 if(body.action!=='meeting-close'||actor!=='diogo')return [403,{error:'NOT_ALLOWED'}];
 if(at<m.startsAt)return [409,{error:'MEETING_NOT_STARTED'}];
 const decision=value(body.decision,480);
 if(!decision)return [400,{error:'INVALID_DECISION'}];
 if(m.cardId){
  if(!(team.cards??[]).some(c=>c.id===m.cardId))return [409,{error:'CARD_NOT_FOUND'}];
  const key=team.id+'_'+m.cardId, notes=w.comments?.[key]??[];
  if(notes.length>=15||Object.values(w.comments??{}).reduce((n,x)=>n+x.length,0)>=180)return [429,{error:'COMMENT_LIMIT'}];
  w.comments??={};w.comments[key]=[...notes,{by:actor,at,text:'Decisao de reuniao ('+m.title+'): '+decision}];
 }
 m.status='closed';m.decision=decision;m.closedAt=at;
 return [200,{ok:true}];
}
module.exports={meetingTeam,list,editMeeting};
