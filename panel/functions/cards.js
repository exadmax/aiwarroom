'use strict';
const { randomUUID } = require('node:crypto');
const { policyFor, startDeadline, advanceDeadline, recordEta, isUnavailable } = require('./card-deadlines');
const UUID = /^[a-f0-9-]{36}$/;
const text = (v, max) => typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null;
const maxCards = 24, maxTrail = 20, ttl = 8 * 3600000;
const active = (c, at) => c.expiresAt > at && c.status !== 'done';
const blocked = c => Boolean(c.dependsOn && c.dependencyApprovedAt == null);
const isWorker = (c, actor) => actor.id === c.assignee && (actor.role === 'worker' || (actor.id === 'julia' && actor.role === 'operator'));
const append = (c, event) => { c.history = [...c.history, event].slice(-maxTrail); };

function editBoard(rows, action, data, actor, at, generateId = randomUUID) {
  const cards = rows.slice();
  if (action === 'deadlines-tick') {
    if (actor.role !== 'operator') return [403, { error:'FORBIDDEN' }];
    const changes = [];
    for (let i=0; i<cards.length; i++) {
      const card = { ...cards[i] };
      const event = advanceDeadline(card, at);
      if (!event) continue;
      append(card, { at, by: 'system', event });
      const owner = card.deadline.owner;
      changes.push({id:card.id, owner, event});
      if (event === 'owner_unavailable' && card.timePolicy.fallbackToCoordinator && !card.omegaTraining && owner !== 'julia') {
        if (card.status !== 'review') {
          card.assignee = 'julia';
          card.status = 'queued';
          if (card.reviewer === 'julia') card.reviewer = null;
        } else if (card.assignee !== 'julia') {
          card.reviewer = 'julia';
        }
        if (card.assignee === 'julia' && card.status === 'queued' || card.reviewer === 'julia' && card.status === 'review') {
          append(card, {at, by:'system', event:'fallback_assigned', text:'Responsável anterior: ' + owner + '; assumido por Júlia.'});
          startDeadline(card, at);
          changes.push({id:card.id, owner:'julia', event:'fallback_assigned'});
        }
      }
      cards[i] = card;
    }
    return [200, {changes}, changes.length ? cards : undefined];
  }
  if (action === 'create' || action === 'omega-seed') {
    if (actor.role !== 'operator') return [403, { error: 'FORBIDDEN' }];
    const training = action === 'omega-seed';
    if (training && cards.some(c => c.omegaTraining === true && c.expiresAt > at)) {
      return [409, {error:'TRAINING_ALREADY_EXISTS'}];
    }
    const title = training ? 'Teste controlado: revisão do Omeguinha' : text(data.title, 100);
    const body = training
      ? 'Só dados fictícios. Entregue objetivo, resultado, teste realizado e resultado do teste. Não rode comandos ou use dados reais. No primeiro envio omita o teste; se houver devolução, acrescente uma evidência fictícia.'
      : text(data.text, 950);
    const assignee = training ? 'jorginho' : data.assignee;
    if (!title || !body || assignee !== 'jorginho') return [400, { error: 'INVALID_CARD' }];
    if (cards.filter(c => active(c, at)).length >= 6) return [429, { error: 'BOARD_FULL' }];
    const dependency = !training && data.dependsOn != null
      ? cards.find(c => c.id === data.dependsOn && c.expiresAt > at) : null;
    if (!training && data.dependsOn != null && !dependency) return [400, { error: 'INVALID_DEPENDENCY' }];
    const timePolicy = !training ? policyFor(data) : null;
    if (timePolicy === false) return [400, {error:'INVALID_DEADLINE'}];
    const id = generateId();
    const card = { id, title, text: body, assignee, reviewer: training ? 'omeguinha' : actor.id, ...(training ? {omegaTraining:true} : {}),
      ...(dependency ? { dependsOn: dependency.id, ...(dependency.status === 'done' ? { dependencyApprovedAt: at } : {}) } : {}),
      status: 'queued', createdAt: at, expiresAt: at + ttl, history: [] };
    if (timePolicy) card.timePolicy = timePolicy;
    startDeadline(card, at);
    append(card, { at, by: actor.id, event: 'created', text: body });
    const keep = cards.filter(c => active(c, at));
    const archived = cards.filter(c => !active(c, at)).slice(-(maxCards - keep.length - 1));
    return [201, { card }, [...archived, ...keep, card]];
  }
  if (typeof data.id !== 'string' || !UUID.test(data.id)) return [400, { error: 'INVALID_ID' }];
  const index = cards.findIndex(c => c.id === data.id);
  if (index < 0) return [404, { error: 'NOT_FOUND' }];
  const c = { ...cards[index] };
  if (actor.role === 'reviewer' && (c.omegaTraining !== true || c.reviewer !== actor.id)) {
    return [404, {error:'NOT_FOUND'}];
  }
  const canReview = actor.id === c.reviewer && actor.id !== c.assignee &&
    (actor.role === 'operator' || (actor.role === 'reviewer' && actor.id === 'omeguinha' && c.omegaTraining === true));
  if (action === 'eta') {
    if (c.expiresAt <= at) return [410, {error:'EXPIRED'}];
    const error = recordEta(c, actor, data.etaMinutes, at);
    if (error) return [error === 'FORBIDDEN' ? 403 : error === 'WRONG_STATE' ? 409 : 400, {error}];
    append(c, {at, by:actor.id, event:'eta_received'});
    cards[index] = c;
    return [200, {card:c}, cards];
  }
  if ((action === 'review' && !canReview) ||
      (action !== 'review' && !isWorker(c, actor))) return [403, { error: 'FORBIDDEN' }];
  if (c.expiresAt <= at) return [410, { error: 'EXPIRED' }];

  if ((action === 'claim' || action === 'reply') && blocked(c)) return [409, { error: 'DEPENDENCY_PENDING' }];

  if (action === 'claim') {
    if (c.status === 'working') return [200, { card: c }];
    if (c.status !== 'queued') return [409, { error: 'WRONG_STATE' }];
    c.status = 'working';
    append(c, { at, by: actor.id, event: 'claimed' });
  } else if (action === 'reply') {
    if (!['queued','working'].includes(c.status)) return [409, { error: 'WRONG_STATE' }];
    const body = text(data.text, 950);
    if (!body) return [400, { error: 'INVALID_REPLY' }];
    c.status = 'review';
    delete c.deadline;
    startDeadline(c, at);
    append(c, { at, by: actor.id, event: 'delivered', text: body });
  } else if (action === 'review') {
    if (c.status !== 'review') return [409, { error: 'WRONG_STATE' }];
    const note = text(data.text, 950);
    if (!['approve','return'].includes(data.decision) || !note) return [400, { error: 'INVALID_REVIEW' }];
    c.status = data.decision === 'approve' ? 'done' : 'queued';
    delete c.deadline;
    startDeadline(c, at);
    append(c, { at, by: actor.id, event: data.decision === 'approve' ? 'approved' : 'returned', text: note });
  } else return [404, { error: 'NOT_FOUND' }];
  cards[index] = c;
  if (c.status === 'done') {
    for (let i = 0; i < cards.length; i++) {
      const next = cards[i];
      if (next.dependsOn !== c.id || !blocked(next) || !active(next, at)) continue;
      const unblocked = { ...next, dependencyApprovedAt: at };
      startDeadline(unblocked, at);
      append(unblocked, { at, by: actor.id, event: 'dependency_approved' });
      cards[i] = unblocked;
    }
  }
  return [200, { card: c }, cards];
}

function cardForInbox(cards, actor, at) {
  const eligible = c => isWorker(c, actor) && active(c, at) && !blocked(c) && !isUnavailable(c);
  const card = cards.find(c => c.status === 'working' && eligible(c)) ??
    cards.find(c => c.status === 'queued' && eligible(c));
  if (!card) return null;
  const feedback = [...card.history].reverse().find(e => e.event === 'returned')?.text;
  return { id: card.id, kind: 'card', title: card.title, text: card.text, status: card.status,
    ...(feedback ? { feedback } : {}),
    ...(card.deadline?.state === 'awaiting_eta' ? { deadline: card.deadline, nextAction: 'Informe uma previsão em minutos ou entregue o card.' } : {}) };
}

function boardRepository(db) {
  const doc = db.doc('agentBridgeStaging/board');
  return {
    read: async () => (await doc.get()).data()?.cards ?? [],
    change: (action, data, actor, at) => db.runTransaction(async tx => {
      const old = (await tx.get(doc)).data()?.cards ?? [];
      const [code, json, next] = editBoard(old, action, data, actor, at);
      if (next) tx.set(doc, { cards: next });
      return [code, json];
    }),
  };
}

module.exports = { editBoard, cardForInbox, boardRepository, UUID, blocked };
