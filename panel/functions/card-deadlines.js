'use strict';

const MIN = 60_000;
const boundedMinutes = (v, max) => Number.isInteger(v) && v >= 1 && v <= max;
const ownerOf = c => c.status === 'review' ? c.reviewer : c.assignee;
const runnable = c => ['queued','working','review'].includes(c.status)
  && (!c.dependsOn || c.dependencyApprovedAt != null);
const isUnavailable = c => c.deadline?.state === 'unavailable';

function policyFor(data) {
  if (data.dueMinutes == null && data.graceMinutes == null) return null;
  const { dueMinutes, graceMinutes = 30, fallbackToCoordinator = true } = data;
  if (typeof fallbackToCoordinator !== 'boolean') return false;
  if (!boundedMinutes(dueMinutes, 24*60) || !boundedMinutes(graceMinutes, 8*60)) return false;
  return { dueMinutes, graceMinutes, fallbackToCoordinator };
}

function startDeadline(card, at) {
  if (!card.timePolicy || !runnable(card) || !ownerOf(card)) return;
  card.deadline = { owner: ownerOf(card), dueAt: at + card.timePolicy.dueMinutes * MIN, state: 'on_time' };
}

function advanceDeadline(card, at) {
  const d = card.deadline;
  if (!d || !runnable(card) || card.expiresAt <= at) return null;
  if (d.state === 'on_time' && at >= d.dueAt) {
    card.deadline = { ...d, state:'awaiting_eta', responseBy: at + card.timePolicy.graceMinutes * MIN };
    return 'eta_requested';
  }
  if (d.state === 'awaiting_eta' && at >= d.responseBy) {
    card.deadline = { ...d, state:'unavailable' };
    return 'owner_unavailable';
  }
  return null;
}

function recordEta(card, actor, etaMinutes, at) {
  const d = card.deadline;
  if (!runnable(card) || !d || actor.id !== d.owner || actor.id !== ownerOf(card)) return 'FORBIDDEN';
  if (!['awaiting_eta','unavailable'].includes(d.state)) return 'WRONG_STATE';
  if (!boundedMinutes(etaMinutes, 24*60) || at + etaMinutes*MIN >= card.expiresAt) return 'INVALID_ETA';
  card.deadline = { owner: d.owner, dueAt: at + etaMinutes*MIN, state:'on_time' };
  return null;
}

module.exports = { policyFor, startDeadline, advanceDeadline, recordEta, isUnavailable };
