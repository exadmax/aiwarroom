'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readCard, readQueues } = require('./card-visibility');
const assignee = { id: 'worker' };
const reviewer = { id: 'reviewer' };
const now = 100;
const card = {
  id: 'A', title: 'A', text: 'Task', assignee: assignee.id, reviewer: reviewer.id,
  status: 'review', createdAt: 10, expiresAt: 150,
  history: [{ at: 99, by: assignee.id, event: 'submitted', text: 'Output', privateField: 'not exposed' }],
  internal: 'not exposed',
};

test('a submitted card leaves assigned work, but remains visible to the executor and reviewer', () => {
  const workerQueues = readQueues([card], assignee, now);
  assert.deepEqual(workerQueues.assigned, []);
  assert.equal(workerQueues.submitted[0].status, 'review');
  assert.deepEqual(workerQueues.needsReview, []);
  assert.equal(readQueues([card], reviewer, now).needsReview[0].id, 'A');
  assert.equal(readCard([card], assignee, 'A', now).history[0].text, 'Output');
});

test('approved work stays visible and leaves the reviewer queue', () => {
  const approved = { ...card, status: 'done' };
  assert.equal(readQueues([approved], assignee, now).submitted[0].status, 'done');
  assert.deepEqual(readQueues([approved], reviewer, now).needsReview, []);
});

test('returned work comes back to the executor with reviewer feedback', () => {
  const returned = { ...card, status: 'queued', history: [...card.history,
    { at: now, by: reviewer.id, event: 'returned', text: 'Add tests' }] };
  assert.equal(readQueues([returned], assignee, now).assigned[0].history.at(-1).text, 'Add tests');
  assert.deepEqual(readQueues([returned], assignee, now).submitted, []);
});

test('unrelated, expired and missing cards reveal nothing', () => {
  const empty = { assigned: [], submitted: [], needsReview: [] };
  assert.deepEqual(readQueues([card], { id: 'other' }, now), empty);
  assert.deepEqual(readQueues([card], assignee, 150), empty);
  assert.deepEqual(readQueues([card], undefined, now), empty);
  assert.equal(readCard([card], { id: 'other' }, 'A', now), null);
  assert.equal(readCard([card], assignee, 'missing', now), null);
});

test('self-review does not appear in the reviewer queue, and only allowed fields leave the server', () => {
  const own = { ...card, reviewer: assignee.id };
  assert.deepEqual(readQueues([own], assignee, now).needsReview, []);
  const dto = readCard([card], assignee, 'A', now);
  assert.equal(dto.internal, undefined);
  assert.equal(dto.history[0].privateField, undefined);
});

test('limits each queue and sorts recent activity without changing stored order', () => {
  const cards = Array.from({length: 28}, (_, i) => ({...card, id: String(i), history: [{at: i}]}));
  const { submitted } = readQueues(cards, assignee, now);
  assert.equal(submitted.length, 24);
  assert.equal(submitted[0].id, '27');
  assert.equal(cards[0].id, '0');
});
