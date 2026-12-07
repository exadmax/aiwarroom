'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {editWorkspace,viewWorkspace}=require('./human-room');
const {registration,eligibleCards,moveCards}=require('./agent-durable');
const at=Date.parse('2026-12-07T21:10:00Z'), expired=at+20*60000, id='00000000-0000-4000-8000-000000000006';
function fixture(status='queued'){
 const team={id:'prod-001',roles:{coordinator:'julia',executor:'jorginho',reviewer:'omeguinha'},cards:[{id,title:'Card',status,assignee:'jorginho',reviewer:'omeguinha',history:[]}]};
 const w={teams:[team],comments:{}}, c=team.cards[0];
 const action=(time,extra={})=>editWorkspace(w,[],{teamId:team.id,cardId:id,action:'take-overdue',reason:'No ETA returned',...extra},time);
 return {team,w,c,action,x:registration(team,'executor',at).key,r:registration(team,'reviewer',at).key};
}
test('overdue human execution preserves independent review and removes old executor scope',()=>{
 const {team,w,c,action,x}=fixture();
 a.equal(action(expired),409);
 a.equal(moveCards(team,w,x,'claim',{id},at)[0],200);
 a.equal(action(expired-1),409);
 a.equal(action(expired,{reason:''}),400);
 a.equal(action(expired),200);
 a.equal(action(expired),409);
 a.equal(c.assignee,'diogo');a.equal(c.reviewer,'omeguinha');a.equal(c.status,'working');
 a.equal(c.history.at(-1).event,'human_overdue_takeover');
 a.equal(eligibleCards(team,w,x,expired).length,0);
 a.equal(moveCards(team,w,x,'replies',{id,text:'Late duplicate'},expired)[0],404);
 a.equal(viewWorkspace(w,[],expired).teams[1].cards[0].canSubmit,true);
});
test('overdue review keeps the delivery and forbids reviewer from approving their own work',()=>{
 const {team,w,c,action,x,r}=fixture();
 a.equal(moveCards(team,w,x,'replies',{id,text:'Evidence kept'},at)[0],200);
 c.assignee='diogo';a.equal(action(expired),409);c.assignee='jorginho';
 a.equal(action(expired),200);
 a.equal(c.reviewer,'diogo');a.equal(c.status,'review');
 a.equal(eligibleCards(team,w,r,expired).length,0);
 const v=viewWorkspace(w,[],expired).teams[1].cards[0];
 a.equal(v.latestDelivery,'Evidence kept');a.equal(v.canReview,true);
});

test('assigning coordination neither steals an active stage nor bypasses review',()=>{
 const {team,w,c,x,action}=fixture();
 const edit=(time)=>action(time,{action:'card-coordinate'});
 a.equal(moveCards(team,w,x,'claim',{id},at)[0],200);
 const clock=structuredClone(c.stageClock);
 a.equal(edit(at+1),200);a.equal(edit(at+2),200);
 a.equal(c.history.filter(e=>e.event==='coordination_assigned').length,1);
 a.equal(c.assignee,'jorginho');a.equal(c.reviewer,'omeguinha');
 a.deepEqual(c.stageClock,clock);
 a.equal(eligibleCards(team,w,x,at+2).length,1);
 a.equal(viewWorkspace(w,[],at+2).teams[1].cards[0].coordinationOwner,'julia');
 c.status='done';a.equal(edit(at+3),409);
 c.status='queued';team.roles.coordinator='diogo';a.equal(edit(at+4),409);
});
