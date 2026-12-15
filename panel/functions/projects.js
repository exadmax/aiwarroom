'use strict';
const activeProject=(w,id)=>(w.projects??[]).find(p=>p.id===id&&!p.archived);
function editProject(w,body,makeId){
 const rows=w.projects??[];
 const atActiveProjectLimit=()=>rows.filter(p=>!p.archived).length>=24;
 if(body.action==='project-restore'){
  const p=rows.find(x=>x.id===body.projectId&&x.archived);
  if(!p)return 404;
  if(rows.some(x=>!x.archived&&x.name.toLowerCase()===p.name.toLowerCase()))return 409;
  if(atActiveProjectLimit())return 429;
  p.archived=false;return 200;
 }
 if(body.action==='project-archive'){
  const p=activeProject(w,body.projectId);
  if(!p)return 404;
  if(p.name!==body.confirm||w.teams.some(t=>t.projectId===p.id&&!t.archived))return 409;
  p.archived=true;return 200;
 }
 const name=typeof body.name==='string'?body.name.trim():'';
 if(!name||name.length>80)return 400;
 if(rows.some(p=>(body.action==='project-create'||p.id!==body.projectId)&&!p.archived&&p.name.toLowerCase()===name.toLowerCase()))return 409;
 if(body.action==='project-create'){
  if(atActiveProjectLimit())return 429;
  w.projects=[...rows,{id:makeId(),name,archived:false}];return 200;
 }
 const p=activeProject(w,body.projectId);
 if(!p)return 404;
 p.name=name;return 200;
}
function visibleProjects(w,guest){
 const id=(w.teams??[]).find(t=>guest&&t.id===guest.teamId)?.projectId;
 return (w.projects??[]).filter(p=>!guest||(!p.archived&&p.id===id)).map(({id,name,archived})=>({id,name,...(archived?{archived:true}:{})}));
}
module.exports={activeProject,editProject,visibleProjects};
