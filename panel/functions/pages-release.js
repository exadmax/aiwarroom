'use strict';
const {isPerson,isAgent}=require('./team-agent-roster');
function registerRelease(team,body,at,makeId){
 if(!team||team.archived||team.roles?.executor!=='jorginho'||!isAgent(team,'jorginho')||!isPerson(team,team.roles?.reviewer)||team.roles?.reviewer==='jorginho')return 404;
 const {commit,pr,impact}=body;
 if(typeof commit!=='string'||!/^[a-f0-9]{40}$/.test(commit)||!Number.isSafeInteger(pr)||pr<1||typeof impact!=='boolean')return 400;
 const releases=team.pagesReleases??[];
 const previous=releases.find(x=>x.commit===commit);
 const oldCard=team.cards.find(c=>c.pagesRelease?.commit===commit);
 if(previous)return previous.pr===pr&&previous.impact===impact?200:409;
 if(oldCard)return oldCard.pagesRelease.pr===pr&&impact?200:409;
 if(impact&&team.cards.length>=24)return 429;
 const ref='https://github.com/exadmax/aiwarroom/pull/'+pr;
 const id=impact?makeId():null;
 if(impact)team.cards.push({id,title:'Conferir GitHub Pages depois do PR #'+pr,
  note:'Merge '+commit.slice(0,7)+' ('+ref+'). Verifique landing, demo e links públicos; registre evidências e abra PR só se necessário. Nenhum dado privado.',
  assignee:'jorginho',reviewer:team.roles.reviewer,status:'queued',createdAt:at,pagesRelease:{commit,pr},
  history:[{event:'created',by:'system',at,nextOwner:'jorginho'}]});
 team.pagesReleases=[...releases,{commit,pr,impact,cardId:id,at}].slice(-40);
 return 200;
}
module.exports={registerRelease};
