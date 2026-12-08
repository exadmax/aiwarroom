'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {meetingTeam,list,editMeeting}=require('./project-meetings');
test('scheduled project meetings do not leak, and closing records a decision on the related card',()=>{
 const alpha={id:'team-alpha',projectId:'project-a',cards:[{id:'alpha-card',status:'working'}]};
 const beta={id:'team-beta',projectId:'project-b',cards:[{id:'beta-card'}]};
 const w={projects:[{id:'project-a'},{id:'project-b'}],teams:[alpha,beta],comments:{}};
 const base={action:'meeting-create',title:'Standup',agenda:'Release check',startsAt:500,cardId:'alpha-card'};
 const edit=(team,body,actor='diogo',at=100)=>editMeeting(w,team,body,actor,at,()=> 'meeting-a');
 a.equal(meetingTeam(w,{id:'legacy'}),null);
 a.equal(edit(beta,base)[0],400);
 a.equal(edit(alpha,base,'jorginho')[0],403);
 a.equal(edit(alpha,{...base,startsAt:99})[0],400);
 a.equal(edit(alpha,base)[0],201);
 a.deepEqual(list(w,beta),[]);
 a.equal(edit(beta,{action:'meeting-message',id:'meeting-a',text:'Outside'},'jorginho')[0],404);
 a.equal(edit(alpha,{action:'meeting-message',id:'meeting-a',text:'Agent reply'},'jorginho')[0],200);
 const close={action:'meeting-close',id:'meeting-a',decision:'Run the smoke test next'};
 a.equal(edit(alpha,close,'jorginho',600)[0],403);
 a.equal(edit(alpha,close)[0],409);
 a.equal(edit(alpha,close,'diogo',600)[0],200);
 a.equal(edit(alpha,close,'diogo',601)[0],409);
 a.equal(list(w,alpha)[0].status,'closed');
 a.equal(list(w,alpha)[0].messages[0].by,'jorginho');
 a.match(w.comments['team-alpha_alpha-card'][0].text,/Run the smoke test next/);
 a.equal(alpha.cards[0].status,'working');
 assertNoOtherWrites(w,beta);
});
function assertNoOtherWrites(w,team){
 a.equal(Object.keys(w.comments).length,1);
 a.equal(list(w,team).length,0);
}

test('emergency room requires team coordinator and card, and notices start unconfirmed',()=>{
 const team={id:'team-a',projectId:'project-a',roles:{coordinator:'julia',executor:'jorginho',reviewer:'omeguinha'},cards:[{id:'linked'}]};
 const w={projects:[{id:'project-a'}],teams:[team],comments:{}};
 const body={action:'meeting-emergency',cardId:'linked',title:'Urgent',agenda:'Discuss access'};
 const edit=(b,actor,at=20)=>editMeeting(w,team,b,actor,at,()=> 'emergency-a');
 a.equal(edit(body,'jorginho')[0],403);
 a.equal(edit({...body,cardId:null},'julia')[0],400);
 const m=edit(body,'julia')[1].meeting;
 a.equal(edit(body,'julia',21)[1].duplicate,true);
 a.equal(list(w,team).length,1);
 a.equal(m.startsAt,20);a.equal(m.openedBy,'julia');
 a.deepEqual(m.notices.map(n=>n.to),['diogo','julia','jorginho','omeguinha']);
 a.equal(m.notices.every(n=>n.state==='pending'),true);
 const ack={action:'meeting-ack',id:m.id};
 a.equal(edit(ack,'uninvited')[0],404);
 a.equal(edit(ack,'jorginho',21)[0],200);
 a.equal(edit(ack,'jorginho',22)[1].duplicate,true);
 a.equal(m.notices.find(n=>n.to==='jorginho').at,21);
 a.equal(m.notices.find(n=>n.to==='omeguinha').state,'pending');
 a.equal(edit({action:'meeting-close',id:m.id,decision:'Continue work'},'diogo',23)[0],200);
 a.equal(edit(ack,'omeguinha',24)[0],409);
});
