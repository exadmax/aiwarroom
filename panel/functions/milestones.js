'use strict';
const plan=[
 {id:'human-live',title:'Painel humano publicado',needs:[],owner:'julia',check:'Login, quadro real, times, papeis, comentarios e assumir cards.',fixed:'Publicado no Firebase; fluxo validado no navegador.'},
 {id:'agent-pilot',title:'Repasse e revisao em piloto',needs:[],owner:'julia',check:'Devolucao, nova entrega, aprovacao e desbloqueio de B.',fixed:'Ciclo A → B confirmado no Firebase com Jorginho, Omeguinha e Julia.'},
 {id:'utf8',title:'UTF-8 e primeiro PR real',needs:['human-live','agent-pilot'],owner:'jorginho',check:'PR com teste de ida e volta e revisao independente.',cardId:'ce089d72-039a-450e-98be-c83d0b9fcafa'},
 {id:'durable',title:'Ponte permanente dos agentes',needs:['agent-pilot'],owner:'julia',check:'Credenciais por papel e por time; migrar do piloto e testar sem o notebook.'},
 {id:'deadlines',title:'Prazos e avisos automaticos',needs:['durable'],owner:'julia',check:'Cobrar previsao, registrar ausencia e repassar sem autoaprovacao; avisar o novo responsavel.'},
 {id:'reviewer',title:'Revisor em um PR real',needs:['utf8','durable'],owner:'julia',check:'Dar ao Omeguinha acesso apenas ao diff autorizado; verificar regressao e evidencia.'},
 {id:'roles',title:'Contas humanas e permissoes por time',needs:['human-live','durable'],owner:'julia',check:'Convites individuais, isolamento por time, organograma e permissao por papel.'},
 {id:'capacity',title:'Capacidade e custo por card',needs:['durable'],owner:'julia',check:'Registrar estimativa, custo observado, saldo/cota e aguardar se indisponivel.'},
 {id:'reserve',title:'Agente reserva por papel',needs:['deadlines','roles'],owner:'julia',check:'Substituir Julia como reserva quando houver um bot elegivel.'},
 {id:'projects',title:'Varios projetos no War Room',needs:['durable','roles'],owner:'julia',check:'Criar projetos com times, marcos, quadros e filas isolados; agentes veem suas tarefas em todos os projetos autorizados.'},
 {id:'meetings',title:'Sala de reuniao do time',needs:['durable','roles','deadlines','projects'],owner:'julia',check:'Agendar reuniao com horario, fuso e pauta no projeto; humano e agentes autorizados no mesmo chat de texto, com card, historico, decisoes e responsaveis isolados por projeto. Sem audio ou video.'},
 {id:'ready',title:'Operacao completa com varios times',needs:['reviewer','roles','capacity','reserve','projects','meetings'],owner:'diogo',check:'Validar que o quadro segue sozinho com revisao, repasse e custos visiveis.'}
];
function milestones(work,teamId,pilotRows=[]){
 const configured=teamId==='pilot'?[...plan,...(work.pilotMilestones??[])]:[...(work.teams.find(t=>t.id===teamId)?.milestones??[])];
 const accepted=work.milestoneAcceptances?.[teamId]??{};
 const finished=new Map();
 return configured.map((m)=>{
   const proof=m.fixed??(m.cardId?((pilotRows.find(c=>c.id===m.cardId&&c.status==='done'))?'Card aprovado no fluxo de revisao.':null):accepted[m.id]?.proof);
   const blockers=m.needs.filter(id=>!finished.get(id));
   const done=Boolean(proof&&!blockers.length);
   finished.set(m.id,done);
   const card=m.cardId?pilotRows.find(c=>c.id===m.cardId):null;
   const state=done?'done':blockers.length?'blocked':card?.status==='review'?'in_review':card?.status==='working'?'in_progress':'ready';
   return {...m,proof:done?proof:null,state,activeOwner:card?.status==='review'?card.reviewer:card?.assignee??m.owner,
     canAccept:!done&&!blockers.length&&!m.cardId,blockers};
 });
}
function isMilestoneBlocked(team,card,work){
 return Boolean(card.unlockAfter && !milestones(work,team.id).some(m=>m.id===card.unlockAfter&&m.state==='done'));
}
module.exports={milestones,isMilestoneBlocked};
