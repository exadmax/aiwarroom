'use strict';
const $=id=>document.getElementById(id);
const names={diogo:'Diogo · humano',julia:'Júlia · agente',jorginho:'Toe Jam · agente',omeguinha:'Omeguinha · agente'};
const events={agent_reassigned:'Agente desativado e trabalho redistribuido',coordination_held:'Bloqueio registrado',coordination_resumed:'Bloqueio removido',delivery_attempted:'Tentativa de aviso registrada',coordination_assigned:"Coordenacao assumida por Julia",human_overdue_takeover:"Etapa vencida assumida por humano",received:"Recebimento confirmado",solo_queued:"Transferido para solo",solo_restored:"Restaurado ao fluxo comum",solo_completed:'Concluído em modo solo',progress:'Atualizou o progresso',created:'Criado',moved:'Movido',claimed:'Assumido',human_claimed:'Assumido por humano',delivered:'Enviado à revisão',approved:'Aprovado',returned:'Devolvido',dependency_approved:'Dependência liberada',fallback_assigned:'Responsável substituído',eta_requested:'Previsão solicitada',owner_unavailable:'Responsável indisponível',eta_received:'Previsão recebida'};
const lanes=[['queued','A fazer'],['working','Em andamento'],['waiting','Aguardando'],['review','Em revisão'],['done','Concluído']];
let data,selected='pilot',pending=false,showIntro=false;
const el=(tag,text,cls)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;return x;};
const isGuest=()=>data?.access==='guest';
const teamAgents=t=>(t?.agentRoster??Object.keys(names).filter(id=>id!=='diogo').map(id=>({id,active:true}))).filter(a=>a.active).map(a=>a.id);
const teamPeople=t=>['diogo',...teamAgents(t)];
const newTeamPeople=['diogo','julia','jorginho'];
const stagePeople=(t,role)=>['diogo',t.roles?.[role],t.reserves?.[role==='executor'?'execute':'review']?.actor].filter(id=>id==='diogo'||teamAgents(t).includes(id));
const knownLabel=id=>current()?.agentRoster?.find(a=>a.id===id)?.label??(Object.hasOwn(names,id)?names[id]:null);
const display=id=>typeof id==='string'&&/^g-[a-f0-9]{32}$/.test(id)?'Convidado '+id.slice(2,10):knownLabel(id)||id||'Sem responsável';
const time=v=>v?new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'}).format(new Date(v)):'';
function showNotice(s){$('notice').textContent=s;}
async function api(path,body){
  const r=await fetch('/api/'+path,body===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});
  if(!r.ok){
    const limits=new Map([
      ['ACTIVE_TEAM_LIMIT','Limite de times ativos. Arquive um time ativo antes de criar ou restaurar outro.'],
      ['ACTIVE_PROJECT_LIMIT','Limite de projetos ativos. Arquive um projeto ativo antes de criar ou restaurar outro.'],
      ['WORKSPACE_FULL','O espaço de armazenamento do War Room está cheio. Nada foi salvo.'],
    ]);
    let specific;
    if(r.status===429){try{specific=limits.get((await r.json())?.error);}catch{}}
    const error=new Error(specific||{400:'Confira os campos.',401:'Acesso não reconhecido. Confira seu login.',403:'Ação não autorizada.',404:'Não encontrado.',409:'O card ou o time mudou. Atualize o quadro.',429:'Limite do piloto atingido.',413:'Arquivo acima do limite de 3 MB.',503:'O Firebase não respondeu. Tente de novo.'}[r.status]||'Não foi possível concluir.');error.status=r.status;throw error;}
  return r.json();
}
function gate(on){$('gate').hidden=!on;$('room').hidden=on||showIntro;$('introductions').hidden=on||!showIntro;$('introductions-toggle').hidden=on||isGuest();$('logout').hidden=on;}
const profileLabels={CAPACIDADES:'O que consegue fazer',AVISOS:'Avisos e push',ATIVACAO:'O que acorda o agente',EVIDENCIA:'Evidência e limites'};
const capabilityNames={tools:'Ferramentas',availability:'Disponibilidade',activation:'Acionamento',permissions:'Permiss\u00f5es',cost:'Custo e cota'};
const capabilityStates={verified:'Verificado',declared:'Declarado',untested:'N\u00e3o testado'};
function capabilityForm(actor,key,previous={}){
 const d=dlg(capabilityNames[key]+' \u00b7 '+display(actor));
 const l=el('label','Grau de confirma\u00e7\u00e3o'),s=el('select');s.name='status';
 for(const [id,label] of Object.entries(capabilityStates))s.append(option(id,label));
 s.value=previous.status??'untested';l.append(s);
 const summary=field('Resumo','summary',previous.summary??'','textarea');
 summary.lastElementChild.maxLength=320;
 const evidence=field('Evid\u00eancia (obrigat\u00f3ria quando verificado)','evidence',previous.evidence??'','textarea');
 const e=evidence.lastElementChild;e.maxLength=520;e.required=s.value==='verified';
 s.onchange=()=>{e.required=s.value==='verified';};
 submitForm(d,'Salvar capacidade',[l,summary,evidence],async(v,b)=>{
  b.disabled=true;try{await api('introductions/capability',{...v,actor,capability:key});await profiles();$('dialog').close();}
  catch(err){d.append(el('p',err.message));}finally{b.disabled=false;}
 });
}
function activeProfiles(team,round){
 if(!team||team.pilot||team.archived)return [];
 const history=new Map((round?.members??[]).map(m=>[m.actor,m]));
 return (team.agentRoster??[]).filter(a=>a.active===true).map(a=>history.get(a.id)??{actor:a.id,noHistory:true});
}
let profileRequest=0;
async function profiles(){
 const request=++profileRequest,root=$('introductions');
 const [board,{round}]=await Promise.all([api('board'),api('introductions')]);
 if(request!==profileRequest||!showIntro)return;
 data=board;
 const teams=board.teams.filter(t=>!t.pilot&&!t.archived);
 const team=teams.find(t=>t.id===selected)??teams.find(t=>teamAgents(t).length>0)??teams[0];
 root.replaceChildren(el('p','ONBOARDING · FORA DO KANBAN','eyebrow'),el('h1','Ficha do personagem'));
 if(!team){root.append(el('p','Nenhum time ativo cadastrado.'));return;}
 selected=team.id;
 const label=el('label','Time das fichas'),choice=el('select');
 choice.setAttribute('aria-label','Time das fichas');
 for(const t of teams){
  const project=board.projects?.find(p=>p.id===t.projectId);
  choice.append(option(t.id,(project?project.name+' / ':'')+t.name));
 }
 choice.value=selected;
 choice.onchange=()=>{selected=choice.value;return profiles().catch(e=>showNotice(e.message));};
 label.append(choice);root.append(label);
 const members=activeProfiles(team,round);
 if(!members.length){root.append(el('p','Nenhum agente ativo cadastrado neste time.'));return;}
 const n=members.filter(x=>x.status==='answered').length;
 root.append(el('p',team.name+' · '+n+'/'+members.length+' responderam. Resposta declarada não é o mesmo que capacidade verificada.'));
 const grid=el('div',undefined,'profile-grid');
 for(const m of members){const x=el('article',undefined,'road-card');x.append(el('h2',display(m.actor)),el('p',m.response?'Respondeu às '+time(m.response.at)+' · '+new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo'}).format(new Date(m.response.at)):'Aguardando resposta do agente','signal-state'));
 if(m.noHistory){x.append(el('p','Agente cadastrado; ainda sem ficha de apresentação registrada.'));grid.append(x);continue;}
 if(m.response) for(const [k,label] of Object.entries(profileLabels)){x.append(el('h3',label),el('p',m.response.fields[k]??''));}
 x.append(el('h3','Capacidades e evid\u00eancias'));
 for(const [key,label] of Object.entries(capabilityNames)){
   const r=m.capabilities?.[key];const p=el('p',label+': '+(capabilityStates[r?.status]??'N\u00e3o preenchido')+(r?' / '+r.summary:''));
   if(r?.at)p.title=time(r.at);
   const edit=el('button','Editar '+label.toLowerCase());edit.onclick=()=>capabilityForm(m.actor,key,r);
   x.append(p);if(r?.evidence)x.append(el('p','Evid\u00eancia: '+r.evidence));x.append(edit);
 }
 x.append(el('h3','Complementos de Diogo'));
 for(const note of m.notes||[]){const a=el('p',note.text);a.title=time(note.at);x.append(a);}
 const b=el('button','Complementar ficha');b.onclick=()=>submitForm(dlg('Complementar '+display(m.actor)),'Salvar complemento',[field('Sua observação','text','','textarea')],async(v,btn)=>{btn.disabled=true;try{await api('introductions',{actor:m.actor,text:v.text});await profiles();$('dialog').close();}catch(e){$('dialog-body').append(el('p',e.message));}finally{btn.disabled=false;}});x.append(b);grid.append(x);}
 root.append(grid);
}
$('introductions-toggle').onclick=async()=>{showIntro=!showIntro;gate(false);$('introductions-toggle').textContent=showIntro?'Voltar ao quadro':'Fichas dos agentes';if(showIntro){try{await profiles();}catch(e){showNotice(e.message);}}else refresh();};
const current=()=>data?.teams.find(t=>t.id===selected);
async function refresh(silent=false){
 try{data=await api('board');gate(false);render();}
 catch(e){if(e.status===401){gate(true);return;}if(!silent)showNotice(e.message);}
}
const option=(v,t)=>{const o=el('option',t);o.value=v;return o;};
function render(){
 const team=current()||data.teams[0];selected=team.id;
 $('sync').textContent='Atualizado às '+time(data.now)+' (Brasília) · consulta a cada 15 s';
 const choices=$('teams');choices.replaceChildren(...data.teams.map(t=>{
  const project=data.projects?.find(p=>p.id===t.projectId);
  return option(t.id,(project?project.name+' / ':'')+t.name+(t.archived?' — arquivado':''));
 }));choices.value=selected;
 $('roles').textContent='Coordenação: '+display(team.roles.coordinator)+' · Execução: '+display(team.roles.executor)+' · Revisão: '+display(team.roles.reviewer);
 const lastRelease=team.pagesReleases?.at(-1);
 const note=$('pages-release-note');
 note.hidden=isGuest()||!lastRelease;
 note.textContent=lastRelease?'\u00daltimo release avaliado para o Pages: PR #'+lastRelease.pr+(lastRelease.impact?' / revis\u00e3o enfileirada':' / sem impacto'):'';
 $('scope').textContent=team.pilot?'Quadro dos agentes. Você pode comentar e assumir cards disponíveis.':team.archived?'Time arquivado, sem alterações até restaurar.':'Quadro deste time. Papéis podem ser humanos ou agentes; a entrega só é concluída com revisão independente. Conecte o agente ao papel para enviar cards deste time. O piloto permanece separado.';
 $('projects-admin').hidden=isGuest();$('team-chat').hidden=isGuest()||team.pilot||team.archived;$('team-meetings').hidden=!team.projectId||team.archived;$('team-meetings').textContent=team.pendingEmergency?'Reuni\u00f5es ('+team.pendingEmergency+' para confirmar)':'Reuni\u00f5es';$('humanaccess').hidden=isGuest()||team.pilot||team.archived;$('newteam').hidden=isGuest();$('agentkeys').hidden=isGuest()||team.pilot||team.archived;$('agentroster').hidden=isGuest()||team.pilot||team.archived;$('reserve-policy').hidden=isGuest()||team.pilot||team.archived;$('newcard').hidden=isGuest()||team.pilot||team.archived;$('newsolo').hidden=isGuest()||team.pilot||team.archived||team.roles.coordinator!=='julia';$('editteam').hidden=isGuest()||team.pilot||team.archived;$('archive').hidden=isGuest()||team.pilot||team.archived;$('restore').hidden=isGuest()||!team.archived;
 renderActivity(team);
 const requests=$('human-requests');
 const waiting=isGuest()?[]:team.cards.filter(c=>c.timeline?.humanRequest);
 requests.hidden=!waiting.length;
 requests.replaceChildren();
 if(waiting.length){
  requests.append(el('h2','Precisa de decis\u00e3o humana'));
  for(const c of waiting){
   const b=el('button',c.title+' / '+display(c.timeline.humanRequest.by));b.onclick=()=>openCard(team,c);requests.append(b);
  }
 }
 renderRoadmap(team);
 $('board').replaceChildren(...(team.archived?[]:lanes.map(([state,label])=>{
  const lane=el('section',undefined,'lane');const cards=team.cards.filter(c=>(c.blocked||c.expired||c.timeline?.coordinationHold||c.timeline?.waiting==='connection'||c.timeline?.waiting==='blocked_person'||c.timeline?.humanRequest||c.deadline?.state==='unavailable'||c.status==='review'&&!c.reviewer?'waiting':c.status)===state);
  const heading=el('h2',label);heading.append(el('span',String(cards.length)));lane.append(heading);
  if(!cards.length)lane.append(el('p','Sem cards','empty'));
  for(const c of cards){
    const card=el('article',undefined,'card'), b=el('button',c.title);b.onclick=()=>openCard(team,c);card.append(b);
    if(c.coordinationOwner)card.append(el('p','Coordenacao: '+display(c.coordinationOwner),'flag'));
   if(c.completionMode==='solo')card.append(el('p','Solo · fora do expediente','flag'));
    card.append(el('p','Com: '+display(c.status==='review'?c.reviewer:c.assignee)));
    card.append(el('p',(events[c.last.event]||'Atualizado')+' · '+time(c.last.at)));
    const flag=c.blocked?'Bloqueado por dependência':c.expired?'Piloto encerrado para este card':c.deadline?.state==='awaiting_eta'?'Previsão solicitada':c.deadline?.state==='unavailable'?'Responsável indisponível':c.status==='review'&&!c.reviewer?'Aguardando revisor independente':null;
    if(flag)card.append(el('p',flag,'flag'));lane.append(card);
  }
  return lane;
 })));
}
function renderActivity(team){
 const root=$('activity-live');root.replaceChildren();if(team.archived)return;
 root.append(el('h2','Quem está fazendo o quê'));
 const signals=el('div',undefined,'signals');
 const actionable=c=>!c.blocked&&!c.expired&&c.status!=='done';
 for(const id of teamAgents(team)){
   const cards=team.cards.filter(c=>actionable(c)&&(c.status==='review'?c.reviewer===id:c.assignee===id));
   const active=cards.filter(c=>c.status==='working'||c.status==='review'||c.status==='waiting').sort((a,b)=>b.last.at-a.last.at);
   const card=active[0]??cards[0];const x=el('article',undefined,'agent-signal');x.append(el('h3',display(id)));
   if(!card){x.append(el('p','Sem card na fila deste quadro.'));signals.append(x);continue;}
   x.append(el('p',card.title,'signal-card'));
   const latest=card.recent?.at(-1);
   let status=card.status==='review'?'Revisão pendente':card.status==='working'?'Assumido':card.status==='waiting'?'Aguardando':'Na fila, ainda não assumido';
   if(card.receipt?.by===id&&['queued','review'].includes(card.status))x.append(el('p','Recebimento confirmado às '+time(card.receipt.at),'signal-state'));
   if(latest?.event==='progress'&&latest.by===id){status=latest.state==='waiting'?'Aguardando resposta':latest.state==='working'?'Passo em execução':'Atualização registrada';x.append(el('p',latest.text));}
   x.append(el('p',status+' · '+time(card.last.at),'signal-state'));if(cards.length>1)x.append(el('p','Mais '+(cards.length-1)+' na fila'));
   signals.append(x);
 }
 root.append(signals);
 const recent=team.cards.flatMap(c=>(c.recent??[]).map(e=>({...e,title:c.title}))).sort((a,b)=>b.at-a.at).slice(0,8);
 if(recent.length){const l=el('details');l.append(el('summary','Ver últimos movimentos do quadro'));for(const e of recent){l.append(el('p',time(e.at)+' · '+display(e.by)+' · '+(events[e.event]??e.event)+' · '+e.title+(e.text?' · '+e.text:'')));}root.append(l);}
}
function renderRoadmap(team){
 const area=$('roadmap');area.replaceChildren();if(team.archived)return;
 const all=team.milestones??[];const titles=Object.fromEntries(all.map(m=>[m.id,m.title]));
 const intro=el('div',undefined,'toolbar');intro.append(el('h2','Marcos e dependências'));
 const add=el('button','Criar marco');add.onclick=()=>newMilestone(team);intro.append(add);area.append(intro);
 if(!all.length){area.append(el('p','Sem marcos. Crie o primeiro para ligar os próximos cards.'));return;}
 const grid=el('div',undefined,'road-grid');
 for(const m of all){const x=el('article',undefined,'road-card');x.dataset.state=m.state;
   x.append(el('p',{done:'Concluído',ready:'Pode andar',blocked:'Bloqueado',in_review:'Em revisão',in_progress:'Em andamento'}[m.state]||m.state,'eyebrow'),el('h3',m.title),el('p',display(m.activeOwner??m.owner)),el('p',m.check));
   if(m.proof)x.append(el('p',m.proof));
   if(m.blockers.length)x.append(el('p','Espera: '+m.blockers.map(id=>titles[id]||id).join(', '),'flag'));
   const next=all.filter(x=>x.needs.includes(m.id));if(next.length)x.append(el('p','Libera: '+next.map(x=>x.title).join(', ')));
   if(!isGuest()&&m.canAccept){const accept=el('button','Registrar aceite');accept.onclick=()=>submitForm(dlg(m.title),'Concluir marco',[field('Evidência de que o critério foi atendido','proof','','textarea')],(v,b)=>mutate({...v,action:'milestone-accept',teamId:team.id,milestoneId:m.id},b));x.append(accept);}
   grid.append(x);
 }
 area.append(grid);
}
function newMilestone(team){
 const d=dlg('Criar marco');const all=team.milestones??[];const check=el('fieldset');check.append(el('legend','Marcos que precisam terminar antes'));
 for(const m of all){const l=el('label',m.title), box=el('input');box.type='checkbox';box.value=m.id;l.prepend(box);check.append(l);}
 submitForm(d,'Salvar marco',[field('Título','title'),field('Critério de aceite','check','','textarea'),field('Responsável','owner','diogo','select',teamPeople(team)),check],(v,b)=>mutate({...v,action:'milestone-create',teamId:team.id,needs:[...check.querySelectorAll(':checked')].map(x=>x.value)},b));
}
function milestoneSelect(team){const l=el('label','Só liberar depois do marco');const s=el('select');s.name='unlockAfter';s.append(option('','Nenhum'));for(const m of team.milestones??[])s.append(option(m.id,m.title));l.append(s);return l;}
function dlg(title){const d=$('dialog-body');d.replaceChildren(el('h2',title));if(!$('dialog').open)$('dialog').showModal();return d;}
function field(label,key,value='',type='input',eligible=Object.keys(names)){
 const l=el('label',label);const x=el(type);x.name=key;x.required=true;
 if(type==='select'){for(const id of new Set(eligible))x.append(option(id,display(id)));}
 if(type!=='select'||eligible.includes(value))x.value=value;l.append(x);return l;
}
function submitForm(d,label,fields,commit){
 const f=el('form');for(const x of fields)f.append(x);const b=el('button',label,'primary');f.append(b);d.append(f);
 f.onsubmit=async event=>{event.preventDefault();await commit(Object.fromEntries(new FormData(f)),b);};
}
async function mutate(body,b){
 if(pending)return;pending=true;if(b)b.disabled=true;
 try{await api('action',body);await refresh();$('dialog').close();showNotice('Alteração registrada.');}
 catch(e){showNotice(e.message);if($('dialog').open)$('dialog-body').append(el('p',e.message));}
 finally{if(b)b.disabled=false;pending=false;}
}
function cardEvidence(card,d){
 const section=el('section',undefined,'evidence-area');section.append(el('h3','Anexos opcionais'));
 section.append(el('p','Use arquivo existente. PNG, JPEG, PDF ou texto, até 3 MB cada. O card não depende de anexo.'));
 const rows=el('ul');section.append(rows);const status=el('p');status.setAttribute('role','status');section.append(status);
 function refreshFiles(){return api('attachments?id='+encodeURIComponent(card.id)).then(({files})=>{rows.replaceChildren();for(const f of files){const li=el('li'),a=el('a',f.name+' · '+Math.ceil(f.size/1024)+' KB');a.href='/api/attachment?id='+encodeURIComponent(card.id)+'&file='+encodeURIComponent(f.id);li.append(a);rows.append(li);}if(!files.length)rows.append(el('li','Sem anexos.'));});}
 const input=el('input');input.type='file';input.accept='.png,.jpeg,.jpg,.pdf,.txt,.log';input.setAttribute('aria-label','Selecionar evidência');
 const button=el('button','Anexar arquivo');button.onclick=async()=>{
   const file=input.files?.[0];if(!file){status.textContent='Escolha um arquivo primeiro.';return;}
   if(file.size>3*1024*1024){status.textContent='O limite é 3 MB por arquivo.';return;}
   const known={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',pdf:'application/pdf',txt:'text/plain',log:'text/plain'};
   const type=known[file.name.split('.').at(-1).toLowerCase()];if(!type){status.textContent='Formato não aceito.';return;}
   button.disabled=true;status.textContent='Enviando...';
   try{const encoded=await new Promise((ok,fail)=>{const reader=new FileReader();reader.onload=()=>ok(String(reader.result).split(',')[1]);reader.onerror=fail;reader.readAsDataURL(file);});await api('attachments',{id:card.id,name:file.name,type,base64:encoded});input.value='';await refreshFiles();status.textContent='Arquivo anexado.';}catch(e){status.textContent=e.message||'Não foi possível anexar.';}finally{button.disabled=false;}
 };
 section.append(input,button);d.append(section);refreshFiles().catch(e=>{status.textContent=e.message;});
}
const costUnits={credits:'Cr\u00e9ditos',tokens:'Tokens',BRL:'BRL',USD:'USD'};
const costKinds={unknown:'Desconhecido',estimate:'Estimado',observed:'Observado'};
function choiceField(label,key,choices){
 const l=el('label',label),s=el('select');s.name=key;
 for(const [id,value] of Object.entries(choices))s.append(option(id,value));
 l.append(s);return l;
}
function costForm(team,card){
 const stage=choiceField('Etapa','stage',card.reviewer?{execute:'Execu\u00e7\u00e3o',review:'Revis\u00e3o'}:{execute:'Execu\u00e7\u00e3o'});
 const kind=choiceField('Tipo','kind',costKinds),amount=field('Quantidade','amount');
 const input=amount.lastElementChild;
 input.type='number';input.min='0';input.step='any';input.disabled=true;input.required=false;
 kind.lastElementChild.onchange=()=>{input.disabled=kind.lastElementChild.value==='unknown';input.required=!input.disabled;};
 const reason=field('Fonte ou motivo','evidence','','textarea');reason.lastElementChild.required=false;reason.lastElementChild.maxLength=320;
 submitForm(dlg('Registrar custo'),'Salvar custo',[stage,choiceField('Unidade','unit',costUnits),kind,amount,reason],(v,b)=>mutate({
 ...v,actor:v.stage==='execute'?card.assignee:card.reviewer,amount:v.kind==='unknown'?null:Number(v.amount),action:'card-cost',teamId:team.id,cardId:card.id
 },b));
}
function costSection(d,t,c){
 if(t.pilot)return;
 const box=el('details');box.append(el('summary','Custo por etapa'));
 if(!c.costRecords?.some(r=>r.kind==='observed'))box.append(el('p','Custo observado: desconhecido.'));
 for(const r of c.costRecords??[]){
  const label=(r.stage==='review'?'Revis\u00e3o':'Execu\u00e7\u00e3o')+' / '+display(r.actor)+' / '+costUnits[r.unit]+' / '+costKinds[r.kind];
  box.append(el('p',label+(r.amount===null?'':': '+r.amount.toLocaleString('pt-BR'))+(r.evidence?' / '+r.evidence:'')));
 }
 if(c.assignee){const b=el('button','Registrar custo');b.onclick=()=>costForm(t,c);box.append(b);}
 d.append(box);
}
function openCard(t,c){
 const d=dlg(c.title);d.append(el('p',c.description||'Sem descrição.'));
 d.append(el('p',c.completionMode==='solo'?'Card solo · responsabilidade da Júlia, sem repasse':'Executor: '+display(c.assignee)+' · Revisor: '+display(c.reviewer)));
 if(c.stageBudget){const s=c.stageBudget.current;d.append(el('p',s?(s.paused?'Prazo pausado enquanto aguarda conex\u00e3o':(s.overdue?'Prazo excedido desde ':'Prazo desta etapa: ')+time(s.dueAt)):c.stageBudget.executionMinutes+(c.completionMode==='solo'?' min de execução solo. O prazo começa ao assumir.':' min de execução, '+c.stageBudget.reviewMinutes+' min de revisão. O prazo começa quando chega a vez de agir.')));}
 if(c.unlockAfter){const m=(t.milestones??[]).find(x=>x.id===c.unlockAfter);d.append(el('p',(c.blocked?'Bloqueado até: ':'Liberado por: ')+(m?.title??'')));}
 d.append(el('p','Último movimento: '+(events[c.last.event]||'Atualizado')+' · '+time(c.last.at)));
 if(c.recent?.length){const log=el('details');log.append(el('summary','Histórico do card'));for(const e of [...c.recent].reverse())log.append(el('p',time(e.at)+' · '+display(e.by)+' · '+(events[e.event]??e.event)+(e.text?' · '+e.text:'')));d.append(log);}
 if(c.latestDelivery){d.append(el('h3','Última entrega'));const a=el('article');a.append(el('p',c.latestDelivery));d.append(a);}
 const flow=c.timeline;
 if(flow){
  if(flow.responsible)d.append(el('p','Responsável pela etapa: '+display(flow.responsible)));
  const reasons={human_decision:'Aguardando decis\u00e3o humana',human_approval:'Aguardando autoriza\u00e7\u00e3o humana',human_access:'Aguardando acesso que s\u00f3 o dono pode liberar',blocked_person:'Aguardando uma pessoa',connection:'Aguardando conex\u00e3o',dependency:'Aguardando dependência',expired:'Piloto encerrado',unavailable:'Responsável indisponível',person:'Aguardando previsão do responsável',reviewer:'Aguardando revisor',unspecified:'Aguardando: motivo não registrado'};
  if(flow.coordinationHold)d.append(el('p','Aguardando: '+flow.coordinationHold.text,'flag'));
  if(flow.waiting&&flow.waiting!=='coordination')d.append(el('p',reasons[flow.waiting],'flag'));
  const list=el('ol'),box=el('details');box.append(el('summary','Linha do tempo do card'));
  if(!flow.history.some(e=>e.event==='delivery_attempted'))box.append(el('p','Nenhuma tentativa de aviso no histórico disponível.'));
  for(const e of [...flow.history].reverse()){
   const stamp=new Date(e.at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});
   list.append(el('li',stamp+' · '+display(e.by)+' · '+(events[e.event]??e.event)+(e.nextOwner?' · Próximo: '+display(e.nextOwner):'')+(e.text?' · '+e.text:'')));
  }
  box.append(list);d.append(box);
 }
 const actions=el('div',undefined,'actions');d.append(actions);
 if(c.takeoverStage){const b=el('button',c.takeoverStage==='review'?'Assumir revisao vencida':'Assumir execucao vencida');b.onclick=()=>submitForm(dlg('Assumir etapa sem previsao'),'Confirmar',[field('Motivo','reason','','textarea')],(v,btn)=>mutate({...v,action:'take-overdue',teamId:t.id,cardId:c.id},btn));actions.append(b);}
 if(c.reserveCandidate){
  const b=el('button','Repassar etapa vencida a '+display(c.reserveCandidate.actor));
  b.onclick=()=>{const panel=dlg('Repassar etapa vencida');panel.append(el('p','O responsável anterior perde acesso à etapa pelo War Room. A revisão continua independente.'));submitForm(panel,'Confirmar repasse',[],(_,btn)=>mutate({action:'reserve-transfer',teamId:t.id,cardId:c.id},btn));};
  actions.append(b);
 }
 if(!isGuest()&&!t.pilot&&c.status!=='done'){
  if(c.timeline?.coordinationHold){const b=el('button','Remover bloqueio');b.onclick=()=>mutate({action:'card-resume',teamId:t.id,cardId:c.id},b);actions.append(b);}
  else submitForm(d,'Marcar como aguardando',[field('Motivo e o que destrava','reason','','textarea')],(v,b)=>mutate({...v,action:'card-hold',teamId:t.id,cardId:c.id},b));
 }
 if(c.canReleaseGuest){const b=el('button','Devolver card ao executor do time');b.onclick=()=>mutate({action:'guest-release',teamId:t.id,cardId:c.id},b);actions.append(b);}
 if(c.canTake){const b=el('button','Assumir este card','primary');b.onclick=()=>mutate({action:'take',teamId:t.id,cardId:c.id},b);actions.append(b);}
 if(c.canMove){for(const [status,label] of lanes.slice(0,3)){if(status===c.status)continue;const b=el('button','Mover para '+label);b.onclick=()=>mutate({action:'move',teamId:t.id,cardId:c.id,status},b);actions.append(b);}}
 if(c.canSubmit)submitForm(d,'Enviar à revisão',[field('O que você entregou e como verificou','evidence','','textarea')],(v,b)=>mutate({...v,action:'submit',teamId:t.id,cardId:c.id},b));
 if(c.canReview){for(const [decision,label] of [['approve','Aprovar'],['return','Devolver']])submitForm(d,label,[field('Parecer','evidence','','textarea')],(v,b)=>mutate({...v,decision,action:'review',teamId:t.id,cardId:c.id},b));}
 if(!isGuest()){costSection(d,t,c);cardEvidence(c,d);}
 d.append(el('h3','Comentários'));for(const note of c.comments){const a=el('article');a.append(el('p',display(note.by)+' · '+time(note.at)),el('p',note.text));d.append(a);}
 if(c.canComment!==false)submitForm(d,'Publicar comentário',[field('Comentário','text','','textarea')],(v,b)=>mutate({...v,action:'comment',teamId:t.id,cardId:c.id},b));
}
function teamForm(t){
 const d=dlg(t?'Editar time e papéis':'Criar time');
 const roles=t?.roles||{coordinator:'diogo',executor:'diogo',reviewer:'julia'};
 const fields=[field('Nome','name',t?.name||''),field('Coordenação','coordinator',roles.coordinator,'select',t?teamPeople(t):newTeamPeople),field('Execução','executor',roles.executor,'select',t?teamPeople(t):newTeamPeople),field('Revisão','reviewer',roles.reviewer,'select',t?teamPeople(t):newTeamPeople)];
 if(!t?.projectId)fields.push(choiceField('Projeto','projectId',{'':'Sem projeto',...Object.fromEntries((data.projects??[]).filter(p=>!p.archived).map(p=>[p.id,p.name]))}));
 submitForm(d,'Salvar time',fields,(v,b)=>mutate({action:t?'team-edit':'team-create',teamId:t?.id,name:v.name,projectId:v.projectId||null,roles:v},b));
}
$('login').onsubmit=async e=>{
 e.preventDefault();const form=e.target,b=form.querySelector('button');b.disabled=true;showNotice('');
 try{await api('login',Object.fromEntries(new FormData(form)));form.reset();await refresh();}
 catch(err){showNotice(err.message);}finally{b.disabled=false;}
};
$('refresh').onclick=()=>refresh();
$('logout').onclick=async()=>{leaveProjectChat();if(chatDialog.open)chatDialog.close();try{await api('logout',{});}catch{}data=null;showIntro=false;$('introductions-toggle').textContent='Fichas dos agentes';$('introductions').replaceChildren();$('board').replaceChildren();$('dialog').close();gate(true);};
$('teams').onchange=e=>{selected=e.target.value;render();};
$('newteam').onclick=()=>teamForm(null);
async function teamMeetings(team){
 const d=dlg('Reuniões de '+team.name);
 const {meetings}=await api('meetings?teamId='+encodeURIComponent(team.id));
 if($('dialog-body').firstElementChild?.textContent!=='Reuniões de '+team.name)return;
 const submit=(action,id,transform=v=>v)=>async(v,b)=>{
  b.disabled=true;try{await api('meetings',{...transform(v),action,id,teamId:team.id});await teamMeetings(team);}
  catch(e){showNotice(e.message);}finally{b.disabled=false;}
 };
 if(!isGuest()){
  const dt=field('Horário de Brasília','date');dt.lastElementChild.type='datetime-local';
  const links={'':'Nenhum',...Object.fromEntries(team.cards.map(c=>[c.id,c.title]))};
  submitForm(d,'Agendar reunião',[field('Título','title'),field('Pauta','agenda','','textarea'),dt,choiceField('Card relacionado','cardId',links)],submit('meeting-create',null,v=>({
   title:v.title,agenda:v.agenda,startsAt:Date.parse(v.date+'-03:00'),cardId:v.cardId||null
  })));
  if(team.cards.length)submitForm(d,'Abrir reuni\u00e3o emergencial',[field('T\u00edtulo da emerg\u00eancia','title'),field('Motivo e pauta','agenda','','textarea'),choiceField('Card obrigat\u00f3rio','cardId',Object.fromEntries(team.cards.map(c=>[c.id,c.title])))],submit('meeting-emergency'));
 }
 if(!meetings.length)d.append(el('p','Sem reuniões neste time.'));
 const stamp=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'});
 for(const m of [...meetings].sort((a,b)=>a.startsAt-b.startsAt)){
  const box=el('section',undefined,'road-card');d.append(box);
  box.append(el('h3',m.title),el('p',stamp.format(m.startsAt)+' / '+(m.status==='closed'?'Encerrada':'Agendada')),el('p','Pauta: '+m.agenda));
  const c=team.cards.find(x=>x.id===m.cardId);
  if(c)box.append(el('p','Card: '+c.title));
  for(const x of m.messages)box.append(el('p',display(x.by)+' / '+stamp.format(x.at)+': '+x.text));
  if(m.urgent){
   box.append(el('p','Emergencial / aviso no War Room. Confirma\u00e7\u00e3o n\u00e3o implica aviso externo.'));
   for(const n of m.notices??[])box.append(el('p',display(n.to)+': '+(n.state==='acknowledged'?'Confirmou '+stamp.format(n.at):'Sem confirma\u00e7\u00e3o')));
   if(!isGuest()&&m.status!=='closed'&&m.notices?.some(n=>n.to==='diogo'&&n.state==='pending'))submitForm(box,'Confirmar que vi o aviso',[],submit('meeting-ack',m.id));
  }
  if(m.decision)box.append(el('p','Decisão: '+m.decision));
  if(m.status==='closed')continue;
  if(!isGuest()||data.guestCanContribute)submitForm(box,'Enviar mensagem',[field('Mensagem','text','','textarea')],submit('meeting-message',m.id));
  if(!isGuest()&&Date.now()>=m.startsAt)submitForm(box,'Encerrar reunião',[field('Decisão e próximos passos','decision','','textarea')],submit('meeting-close',m.id));
 }
}
let chatState=null;
const chatDialog=$('project-chat-dialog');
const chatHint=$('project-chat-status');
const chatLog=$('project-chat-log');
const chatForm=$('project-chat-form');
const chatSend=chatForm.querySelector('button');
const chatInput=chatForm.querySelector('textarea');
const mediaArea=$('project-media');
const mediaJoin=$('project-media-join');
const mediaLeave=$('project-media-leave');
const mediaMic=$('project-media-mic');
const mediaCam=$('project-media-cam');
const mediaHear=$('project-media-hear');
const mediaStatus=$('project-media-status');
const mediaTracks=$('project-media-tracks');
const mediaSelf=$('project-media-self');
let callState=null,mediaSdkPromise;
function mediaSdk(){
 if(!mediaSdkPromise)mediaSdkPromise=new Promise((ok,fail)=>{
  const script=document.createElement('script');script.src='/livekit-sdk.js';script.async=true;
  const failed=()=>{script.remove();fail(new Error('SDK indisponível'));};
  script.onload=()=>window.LivekitClient?ok(window.LivekitClient):failed();
  script.onerror=failed;document.head.append(script);
 }).catch(e=>{mediaSdkPromise=null;throw e;});
 return mediaSdkPromise;
}
function paintMedia(){
 const c=callState, connected=c?.connected===true;
 mediaJoin.hidden=Boolean(c);mediaLeave.hidden=!c;
 mediaMic.hidden=mediaCam.hidden=!connected;
 mediaHear.hidden=!connected||c.room.canPlaybackAudio;
 mediaMic.disabled=mediaCam.disabled=Boolean(c?.busy);
 mediaMic.textContent=connected&&c.room.localParticipant.isMicrophoneEnabled?'Desligar microfone':'Ligar microfone';
 mediaCam.textContent=connected&&c.room.localParticipant.isCameraEnabled?'Desligar câmera':'Ligar câmera';
}
function endMedia(message=''){
 const old=callState;callState=null;
 if(old?.preview)old.preview.detach().forEach(e=>e.remove());
 for(const t of old?.tracks??[])t.detach().forEach(e=>e.remove());
 if(old?.room)void old.room.disconnect().catch(()=>{});
 mediaTracks.replaceChildren();mediaSelf.replaceChildren();mediaStatus.textContent=message;paintMedia();
}
mediaJoin.onclick=async()=>{
 const chat=chatState;
 if(!data?.mediaAvailable||!chat?.roomId||callState)return;
 const c={room:null,connected:false,busy:false,tracks:new Set(),preview:null};
 callState=c;mediaStatus.textContent='Conectando à chamada com microfone e câmera desligados…';paintMedia();
 try{
  const sdk=await mediaSdk();
  if(callState!==c||chatState!==chat)return;
  const {url,token}=await api('project-media',{projectId:chat.projectId,roomId:chat.roomId,clientId:chat.clientId});
  if(callState!==c||chatState!==chat)return;
  const room=new sdk.Room({adaptiveStream:true,dynacast:true,publishDefaults:{stopMicTrackOnMute:true}});
  c.room=room;
  room.on(sdk.RoomEvent.TrackSubscribed,(track)=>{
   if(callState!==c||![sdk.Track.Kind.Audio,sdk.Track.Kind.Video].includes(track.kind))return;
   c.tracks.add(track);const node=track.attach();mediaTracks.append(node);
  }).on(sdk.RoomEvent.TrackUnsubscribed,track=>{
   c.tracks.delete(track);track.detach().forEach(e=>e.remove());
  }).on(sdk.RoomEvent.Disconnected,()=>{
   if(callState===c)endMedia('Chamada encerrada.');
  }).on(sdk.RoomEvent.AudioPlaybackStatusChanged,()=>{if(callState===c)paintMedia();});
  await room.connect(url,token);
  if(callState!==c||chatState!==chat){await room.disconnect();return;}
  c.connected=true;mediaStatus.textContent='Na chamada. Você escolhe quando compartilhar áudio ou vídeo.';paintMedia();
 }catch(_){if(callState===c)endMedia('Não foi possível entrar na chamada. O chat de texto continua funcionando.');}
};
mediaLeave.onclick=()=>endMedia('Você saiu da chamada.');
mediaHear.onclick=()=>callState?.room?.startAudio().catch(()=>{mediaStatus.textContent='Seu navegador não conseguiu iniciar o áudio.';});
const toggleMedia=(video)=>async()=>{
 const c=callState;if(!c?.connected||c.busy)return;
 c.busy=true;paintMedia();
 const p=c.room.localParticipant;
 const enabled=!(video?p.isCameraEnabled:p.isMicrophoneEnabled);
 try{
  if(video){
   const pub=await p.setCameraEnabled(enabled);
   c.preview?.detach().forEach(e=>e.remove());
   if(callState===c){
    c.preview=enabled?pub?.track:null;
    if(c.preview){const node=c.preview.attach();node.muted=true;mediaSelf.append(node);}
   }
  }else await p.setMicrophoneEnabled(enabled);
  if(callState!==c)await c.room.disconnect();
 }catch(_){if(callState===c)mediaStatus.textContent=video?'Câmera indisponível ou sem permissão.':'Microfone indisponível ou sem permissão.';}
 finally{c.busy=false;if(callState===c)paintMedia();}
};
mediaMic.onclick=toggleMedia(false);mediaCam.onclick=toggleMedia(true);
const invitePanel=$('project-invites');
const inviteList=$('project-invite-list');
const inviteStatus=$('project-invite-status');
const inviteLink=$('project-invite-link');
const inviteCopy=$('project-invite-copy');
function clearInvites(){
 invitePanel.hidden=true;invitePanel.open=false;inviteLink.value='';
 inviteLink.hidden=inviteCopy.hidden=true;inviteList.replaceChildren();inviteStatus.textContent='';
}
function inviteCall(state,action,extra={}){
 return api('project-invites',{projectId:state.projectId,roomId:state.roomId,clientId:state.clientId,action,...extra});
}
function paintInvites(state,rows){
 const labels={open:'Aguardando entrada',joined:'Convite usado',expired:'Expirado',revoked:'Revogado'};
 inviteList.replaceChildren(...rows.map((item,i)=>{
  const li=el('li');li.append(el('span','Convite '+(i+1)+' · '+labels[item.state]));
  if(['open','joined'].includes(item.state)){
   const b=el('button','Revogar');b.type='button';li.append(' ',b);
   b.onclick=async()=>{
    b.disabled=true;
    try{const out=await inviteCall(state,'revoke',{inviteId:item.id});if(chatState===state){inviteLink.value='';inviteLink.hidden=inviteCopy.hidden=true;inviteStatus.textContent='Convite revogado.';paintInvites(state,out.invites);}}
    catch(e){if(chatState===state)inviteStatus.textContent=e.message;}
    finally{b.disabled=false;}
   };
  }
  return li;
 }));
}
invitePanel.addEventListener('toggle',async()=>{
 const state=chatState;if(!state?.roomId||!invitePanel.open)return;
 try{const out=await inviteCall(state,'list');if(chatState===state)paintInvites(state,out.invites);}
 catch(e){if(chatState===state)inviteStatus.textContent=e.message;}
});
$('project-invite-create').onclick=async(e)=>{
 const state=chatState;if(!state?.roomId)return;
 e.currentTarget.disabled=true;const button=e.currentTarget;
 try{
  const out=await inviteCall(state,'create');if(chatState!==state)return;
  const link=new URL('/sala',location.href);
  link.hash='convite='+out.inviteToken;
  inviteLink.value=link.href;inviteLink.hidden=inviteCopy.hidden=false;
  inviteStatus.textContent='Válido por 10 minutos e para uma única entrada. Só compartilhe com o convidado desejado.';
  paintInvites(state,out.invites);
 }catch(err){if(chatState===state)inviteStatus.textContent=err.message;}
 finally{button.disabled=false;}
};
inviteCopy.onclick=async()=>{
 if(!inviteLink.value)return;
 try{await navigator.clipboard.writeText(inviteLink.value);inviteStatus.textContent='Link copiado.';}
 catch{inviteLink.focus();inviteLink.select();inviteStatus.textContent='Selecione e copie o link.';}
};
const chatCall=(state,action,extra={},keepalive=false)=>fetch('/api/project-chat',{
 method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',keepalive,
 body:JSON.stringify({action,projectId:state.projectId,clientId:state.clientId,...(state.roomId?{roomId:state.roomId}:{}),...extra}),
}).then(async r=>{
 if(!r.ok){const e=new Error({401:'Sessão expirada. Entre novamente.',403:'Ação não permitida.',404:'Projeto indisponível.',409:'Você saiu da sala. Abra novamente para voltar.',429:'A sala está cheia ou você enviou muito rápido.'}[r.status]??'Não foi possível acessar a sala.');e.status=r.status;throw e;}
 return r.json();
});
function leaveProjectChat(){
 const old=chatState;chatState=null;endMedia();mediaArea.hidden=true;clearInvites();
 clearTimeout(old?.timer);
 chatLog.replaceChildren();chatInput.value='';chatHint.textContent='';chatSend.disabled=true;
 if(old?.roomId)chatCall(old,'leave',{},true).catch(()=>{});
}
function paintProjectChat(state,room){
 if(state.at>room.serverTime)return;
 state.at=room.serverTime;state.roomId=room.roomId;
 chatHint.textContent=room.connections+' '+(room.connections===1?'conexão ativa':'conexões ativas')+'.';
 chatSend.disabled=false;mediaArea.hidden=!data?.mediaAvailable;invitePanel.hidden=false;
 const tip=room.messages.at(-1)?.id??'';
 if(state.last!==tip){
  state.last=tip;
  chatLog.replaceChildren(...(room.messages.length?room.messages.map(m=>{
   const node=el('li');
   node.append(el('strong',m.label+(m.kind==='agent'?' · agente':m.kind==='external'?' · convidado externo':'')+' · '+time(m.at)),el('p',m.text));
   return node;
  }):[el('li','Nenhuma mensagem nesta sessão.')]));
  chatLog.scrollTop=chatLog.scrollHeight;
 }
}
async function chatTick(state){
 if(chatState!==state)return;
 if(!state.sending){
  try{const room=await chatCall(state,'sync');if(chatState===state)paintProjectChat(state,room);}
  catch(e){
   if(chatState!==state)return;
   if([401,403,404,409].includes(e.status)){leaveProjectChat();chatHint.textContent=e.message;return;}
   if(callState)endMedia('A chamada foi encerrada porque a conexão com o chat caiu.');
   mediaArea.hidden=true;chatHint.textContent='Conexão interrompida. Tentando reconectar...';chatSend.disabled=true;
  }
 }
 if(chatState===state)state.timer=setTimeout(()=>chatTick(state),6000);
}
async function enterProjectChat(project){
 if(chatDialog.open)return;
 $('project-chat-title').textContent='Sala de chat · '+project.name;
 chatHint.textContent='Entrando...';chatLog.replaceChildren();
 chatSend.disabled=true;
 const state={projectId:project.id,clientId:crypto.randomUUID(),roomId:null,last:null,sending:false};
 chatState=state;chatDialog.showModal();
 try{
  const room=await chatCall(state,'join');state.roomId=room.roomId;
  if(chatState!==state){chatCall(state,'leave',{},true).catch(()=>{});return;}
  paintProjectChat(state,room);state.timer=setTimeout(()=>chatTick(state),6000);
 }catch(e){if(chatState===state){leaveProjectChat();chatHint.textContent=e.message;}}
}
chatForm.onsubmit=async event=>{
 event.preventDefault();const state=chatState;
 const text=chatInput.value.trim();
 if(!state?.roomId||state.sending||!text)return;
 state.sending=true;chatSend.disabled=true;
 try{const room=await chatCall(state,'message',{text});if(chatState===state){chatInput.value='';paintProjectChat(state,room);}}
 catch(e){if(chatState===state){if([401,403,404,409].includes(e.status))leaveProjectChat();chatHint.textContent=e.message;}}
 finally{state.sending=false;if(chatState===state)chatSend.disabled=false;}
};
chatDialog.addEventListener('close',leaveProjectChat);
$('project-chat-leave').onclick=()=>{leaveProjectChat();chatDialog.close();};
window.addEventListener('pagehide',()=>{leaveProjectChat();if(chatDialog.open)chatDialog.close();});
$('team-chat').onclick=()=>{
 const project=data.projects?.find(p=>p.id===current()?.projectId&&!p.archived);
 if(project){enterProjectChat(project);return;}
 showNotice('Em Projetos, crie ou abra um projeto. Em Editar time e papéis, vincule este time para abrir sua sala.');
};
$('team-meetings').onclick=()=>teamMeetings(current()).catch(e=>showNotice(e.message));
$('projects-admin').onclick=()=>{
 const d=dlg('Projetos');
 const submit=(action,projectId)=>(v,b)=>mutate({...v,action,projectId},b);
 submitForm(d,'Criar projeto',[field('Nome do novo projeto','name')],submit('project-create'));
 for(const p of data.projects??[]){
  d.append(el('h3',p.name+(p.archived?' (arquivado)':'')));
  if(p.archived){submitForm(d,'Restaurar projeto',[],submit('project-restore',p.id));continue;}
  const chatButton=el('button','Sala de chat');chatButton.onclick=()=>{$('dialog').close();enterProjectChat(p);};d.append(chatButton);
  const peers=data.teams.filter(t=>t.projectId===p.id&&!t.archived);
  d.append(el('p',peers.length?peers.map(t=>t.name).join(', '):'Sem times ativos'));
  submitForm(d,'Salvar nome',[field('Nome','name',p.name)],submit('project-edit',p.id));
  if(!peers.length)submitForm(d,'Arquivar projeto',[field('Confirme o nome','confirm')],submit('project-archive',p.id));
 }
};
async function humanAccess(team){
 const d=dlg('Acessos individuais: '+team.name);
 d.append(el('p','O c\u00f3digo funciona com o e-mail do convidado por sete dias, s\u00f3 neste time. Nada \u00e9 enviado automaticamente.'));
 const area=el('div'),form=el('div');d.append(area,form);
 const reload=async()=>{
  const {guests}=await api('human-access',{action:'list',teamId:team.id});
  area.replaceChildren();
  for(const g of guests){
   const line=el('p',g.login+' ('+(g.role==='viewer'?'Leitura':'Colaborador')+')');
   if(g.revoked||g.expiresAt<=Date.now())line.append(' / encerrado');
   else{
    const b=el('button','Revogar');b.onclick=async()=>{b.disabled=true;try{await api('human-access',{action:'revoke',teamId:team.id,id:g.id});await reload();}catch(e){showNotice(e.message);b.disabled=false;}};
    line.append(' ',b);
   }
   area.append(line);
  }
 };
 const login=field('E-mail','login');login.lastElementChild.type='email';
 submitForm(form,'Gerar c\u00f3digo',[login,choiceField('Papel','role',{viewer:'Leitura',contributor:'Colaborador'})],async(v,b)=>{
  b.disabled=true;
  try{
   const {password}=await api('human-access',{action:'create',teamId:team.id,...v});
   form.replaceChildren(el('p','C\u00f3digo exibido uma vez. Compartilhe por um canal privado.'));
   const x=el('input');x.type='password';x.readOnly=true;x.value=password;x.setAttribute('aria-label','C\u00f3digo individual');form.append(x);
   const show=el('button','Mostrar');show.onclick=()=>{x.type=x.type==='password'?'text':'password';show.textContent=x.type==='password'?'Mostrar':'Ocultar';};form.append(show);
   const copy=el('button','Copiar');copy.onclick=()=>navigator.clipboard.writeText(password).then(()=>showNotice('C\u00f3digo copiado.')).catch(()=>x.select());form.append(copy);
   await reload();
  }catch(e){form.append(el('p',e.message));}finally{b.disabled=false;}
 });
 await reload();
}
$('humanaccess').onclick=()=>humanAccess(current()).catch(e=>showNotice(e.message));
$('agentkeys').onclick=()=>keysFor(current());
$('agentroster').onclick=()=>manageRoster(current());
function manageRoster(team){
 const d=dlg('Gerenciar agentes');
 d.append(el('p','O cadastro vale para este time. Em Editar time e papeis, atribua um papel; em Conectar agentes, gere a chave do papel.'));
 const list=el('ul');
 for(const a of team.agentRoster??[]){
  const item=el('li',a.label+' ('+a.id+')'+(a.active?'':' · Desativado'));
  if(a.active){
   const b=el('button','Remover');b.type='button';b.onclick=()=>removeAgent(team,a);
   const rename=el('button','Renomear');rename.type='button';rename.onclick=()=>{
    const box=dlg('Renomear '+a.label), input=field('Nome de exibição','label',a.label);
    input.lastElementChild.maxLength=50;
    submitForm(box,'Salvar nome',[input],(v,btn)=>mutate({action:'agent-rename',teamId:team.id,actor:a.id,...v},btn));
   };item.append(' ',rename,' ',b);
  }
  list.append(item);
 }
 d.append(list);
 const id=field('Identificador do agente','actor');id.lastElementChild.pattern='[a-z][a-z0-9\\-]{1,29}';id.lastElementChild.maxLength=30;
 const label=field('Nome de exibição','label');label.lastElementChild.maxLength=50;
 submitForm(d,'Adicionar ou reativar agente',[id,label],(v,b)=>mutate({action:'agent-add',teamId:team.id,...v},b));
}
function removeAgent(team,a){
 const d=dlg('Remover '+a.label);
 d.append(el('p','Desativa este agente no time, bloqueia as chaves antigas e preserva os cards concluídos. Cards abertos só mudam se a substituição preservar uma revisão independente.'));
 const choices=teamAgents(team).filter(id=>id!==a.id);
 const replacement=(label,name,preferred)=>{
  const l=el('label',label);const s=el('select');s.name=name;
  s.append(option('','Sem substituto'));for(const id of choices)s.append(option(id,display(id)));
  if(choices.includes(preferred))s.value=preferred;l.append(s);return l;
 };
 const e=replacement('Substituto na execução e coordenação','replacementExecutor',team.roles.executor);
 const r=replacement('Substituto na revisão','replacementReviewer',team.roles.reviewer);
 submitForm(d,'Confirmar remoção',[e,r],(v,b)=>mutate({action:'agent-remove',teamId:team.id,actor:a.id,replacementExecutor:v.replacementExecutor||null,replacementReviewer:v.replacementReviewer||null},b));
}

$('reserve-policy').onclick=()=>{
 const team=current(),d=dlg('Reservas por papel');
 d.append(el('p','Primeiro o titular. Só repasse para reserva com disponibilidade declarada, custo dentro do teto e credencial do papel já conectada.'));
 for(const [stage,label] of [['execute','Execução'],['review','Revisão']]){
  const policy=team.reserves?.[stage];
  d.append(el('h3',label),el('p',policy?display(policy.actor)+' / até '+time(policy.readyUntil):'Nenhuma reserva'));
  const members=Object.fromEntries(teamAgents(team).filter(id=>id!==team.roles[stage==='execute'?'executor':'reviewer']).map(id=>[id,display(id)]));
  submitForm(d,'Salvar reserva',[
   choiceField('Agente','actor',members),field('Disponibilidade (minutos, até 720)','readyMinutes','60'),field('Estimativa em créditos','creditEstimate','0'),field('Teto de créditos','creditCap','0')
  ],(v,b)=>mutate({action:'reserve-policy',teamId:team.id,stage,actor:v.actor,readyMinutes:Number(v.readyMinutes),creditEstimate:v.creditEstimate.trim()?Number(v.creditEstimate):null,creditCap:v.creditCap.trim()?Number(v.creditCap):null},b));
  if(policy)submitForm(d,'Remover reserva',[],(_,b)=>mutate({action:'reserve-policy',teamId:team.id,stage,actor:null},b));
 }
};
function keysFor(team){
 const d=dlg('Conectar agentes a '+team.name);
 d.append(el('p','Use uma credencial separada por papel e time. A chave só aparece ao criar. Cole no campo seguro do cliente do agente.'));
 const endpoint=data?.agentEndpoint??'use a URL da função agentWarRoom do seu projeto';
 for(const [role,label] of [['executor','Execução'],['reviewer','Revisão'],...(team.roles.coordinator==='julia'?[['solo','Júlia (solo)']]:[]),...(team.reserves?.execute?[['reserve-executor','Reserva de execução']]:[]),...(team.reserves?.review?[['reserve-reviewer','Reserva de revisão']]:[])]){
  const actor=role==='reserve-executor'?team.reserves.execute.actor:role==='reserve-reviewer'?team.reserves.review.actor:role==='solo'?'julia':team.roles[role];for(const mode of ['rest',...(['executor','reviewer'].includes(role)?['mcp-read']:[]),...(role==='executor'&&(team.mcpExecutionEnabled||team.agentKeys?.some(k=>k.scope==='mcp-execute'&&!k.revoked&&k.expiresAt>Date.now()))?['mcp-execute']:[])]){
  const mcp=mode!=='rest',kind=mode==='mcp-execute'?' · MCP execução (piloto)':mcp?' · MCP leitura':'',old=(team.agentKeys??[]).find(x=>!x.revoked&&(x.slot??x.role)===role&&(x.scope??'rest')===mode&&x.expiresAt>Date.now());
  d.append(el('h3',label+kind+': '+display(actor)));
  if(old){const b=el('button','Revogar chave');b.onclick=async()=>{b.disabled=true;try{await api('agent-keys',{action:'revoke',teamId:team.id,keyId:old.id});await refresh();keysFor(current());}catch(e){d.append(el('p',e.message));}finally{b.disabled=false;}};d.append(b);continue;}
  if(actor==='diogo'||mode==='mcp-execute'&&!team.mcpExecutionEnabled)continue;
  const b=el('button',mode==='mcp-execute'?'Gerar chave MCP de execução (piloto)':mcp?'Gerar chave MCP de leitura para '+label.toLowerCase():'Gerar chave para '+label.toLowerCase());b.onclick=async()=>{b.disabled=true;try{
   const {token}=await api('agent-keys',{action:mcp?'create-'+mode:'create',teamId:team.id,role});
   const title=el('h3','Chave criada. Copie agora.');const input=el('input');input.type='password';input.readOnly=true;input.value=token;input.setAttribute('aria-label','Chave que aparece uma vez');
   const copy=el('button','Copiar chave');copy.onclick=()=>navigator.clipboard.writeText(input.value).then(()=>showNotice('Chave copiada.')).catch(()=>input.select());
   d.append(title,el('p','URL: '+endpoint+(mode==='mcp-execute'?'/mcp-execution':mcp?'/mcp':'')),el('p',mcp?'Autenticação: Authorization: Bearer':'Cabeçalho: X-AIWarRoom-Key'),input,copy);await refresh();
  }catch(e){d.append(el('p',e.message));b.disabled=false;}};d.append(b);
 }
 }
}
$('editteam').onclick=()=>teamForm(current());
$('archive').onclick=()=>{const t=current();submitForm(dlg('Remover '+t.name),'Arquivar time',[field('Digite o nome do time para confirmar','confirm')],(v,b)=>mutate({...v,action:'team-archive',teamId:t.id},b));};
$('restore').onclick=e=>mutate({action:'team-restore',teamId:selected},e.target);
function capacityPreview(d,selectors){
 const panel=el('aside',undefined,'capacity-preview');
 panel.append(el('h3','Capacidade antes de atribuir'));
 const details=el('div');panel.append(details);d.append(panel);
 let members;
 function render(){
  details.replaceChildren();
  for(const select of selectors){
   const who=typeof select==='string'?select:select.value;
   const info=members?.find(m=>m.actor===who)?.capabilities;
   details.append(el('p',display(who)+': '+(info?.availability?.summary??'disponibilidade desconhecida')+
    ' / '+(info?.cost?.summary??'custo e cota desconhecidos')));
  }
 }
 for(const select of selectors)if(typeof select!=='string')select.addEventListener('change',render);
 render();api('introductions').then(({round})=>{members=round?.members;render();}).catch(()=>{});
}
$('newcard').onclick=()=>{
 const t=current(),d=dlg('Criar card');
 const executor=field('Respons\u00e1vel','assignee',t.roles.executor,'select',stagePeople(t,'executor'));
 const reviewer=field('Revisor independente','reviewer',t.roles.reviewer,'select',stagePeople(t,'reviewer'));
 submitForm(d,'Salvar card',[field('T\u00edtulo','title'),field('Descri\u00e7\u00e3o','note','','textarea'),executor,reviewer,milestoneSelect(t)],(v,b)=>mutate({...v,action:'card-create',teamId:t.id},b));
 capacityPreview(d,[executor.lastElementChild,reviewer.lastElementChild]);
};
$('newsolo').onclick=()=>{
 const t=current(),d=dlg('Criar card solo da J\u00falia');
 d.append(el('p','Use para tarefas que n\u00e3o exigem revis\u00e3o independente. Cards comuns continuam no fluxo de revis\u00e3o.'));
 submitForm(d,'Salvar card solo',[field('T\u00edtulo','title'),field('Crit\u00e9rios da entrega','note','','textarea'),milestoneSelect(t)],(v,b)=>mutate({...v,action:'card-create',completionMode:'solo',assignee:'julia',teamId:t.id},b));
 capacityPreview(d,['julia']);
};
$('close').onclick=()=>$('dialog').close();
refresh();
setInterval(()=>{if(document.visibilityState!=='visible')return;if(!$('room').hidden)refresh(true);else if(showIntro&&!$('introductions').hidden)profiles().catch(()=>{});},15000);
