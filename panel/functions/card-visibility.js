'use strict';

// The caller must come from the bridge's existing authentication, never from
// a URL parameter, request body, or a display name supplied by a client.
const { blocked } = require('./cards');
const statuses = new Set(['queued', 'working', 'review', 'done']);
const MAX_PAGE = 24;

function canRead(card, actor, now) {
  return Boolean(card && statuses.has(card.status)
    && typeof card.id === 'string' && typeof actor?.id === 'string' && actor.id
    && Number.isFinite(card.expiresAt) && card.expiresAt > now
    && (card.assignee === actor.id || card.reviewer === actor.id));
}

function toCard(card) {
  const history = Array.isArray(card.history) ? card.history.filter(item => item && typeof item === 'object') : [];
  return {
    id: card.id,
    title: card.title,
    text: card.text,
    assignee: card.assignee,
    reviewer: card.reviewer,
    status: card.status,
    ...(card.deadline ? { deadline: card.deadline } : {}),
    ...(card.dependsOn ? { dependsOn: card.dependsOn, blocked: blocked(card) } : {}),
    createdAt: card.createdAt,
    expiresAt: card.expiresAt,
    history: history.slice(-20).map(({ at, by, event, text }) => ({ at, by, event, text })),
  };
}

function readCard(cards, actor, id, now = Date.now()) {
  const card = cards.find(item => item?.id === id && canRead(item, actor, now));
  // Missing and unauthorized cards deliberately return the same result.
  return card ? toCard(card) : null;
}

function lastActivity(card) {
  const last = Array.isArray(card.history) ? card.history.at(-1)?.at : undefined;
  const value = Number(last ?? card.createdAt ?? 0);
  return Number.isFinite(value) ? value : 0;
}

function readQueues(cards, actor, now = Date.now()) {
  const visible = cards.filter(card => canRead(card, actor, now))
    .sort((a, b) => lastActivity(b) - lastActivity(a) || a.id.localeCompare(b.id));
  const queue = (predicate) => visible.filter(predicate).slice(0, MAX_PAGE).map(toCard);
  return {
    assigned: queue(c => c.assignee === actor.id && ['queued','working'].includes(c.status) && !blocked(c)),
    ...(visible.some(c => c.deadline?.owner === actor.id && ['awaiting_eta','unavailable'].includes(c.deadline.state))
      ? { needsEta: queue(c => c.deadline?.owner === actor.id && ['awaiting_eta','unavailable'].includes(c.deadline.state)) } : {}),
    ...(visible.some(c => c.assignee === actor.id && blocked(c)) ? { blocked: queue(c => c.assignee === actor.id && blocked(c)) } : {}),
    submitted: queue(c => c.assignee === actor.id && ['review','done'].includes(c.status)),
    needsReview: queue(c => c.reviewer === actor.id && c.assignee !== actor.id && c.status === 'review'),
  };
}

module.exports = { readCard, readQueues };
