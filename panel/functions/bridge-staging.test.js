'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { stagingHandler } = require('./bridge-staging');
const now = Date.parse('2026-12-07T01:00:00Z');
const good = {
  projectId: 'pilot-project', expectedProject: 'pilot-project',
  pilotEnd: new Date(now + 3600000).toISOString(), now: () => now,
  museKey: 'A'.repeat(48), operatorKey: 'B'.repeat(48),
};

async function send(overrides, request = {}) {
  let code;
  let body;
  let touched = 0;
  let reads = 0;
  const req = { method: 'GET', path: '/inbox', get: (name) => name === 'x-aiwarroom-key' ? good.museKey : undefined, ...request };
  const res = { set() {}, status(n) { code = n; return this; }, json(v) { body = v; return this; } };
  const getDb = () => {
    touched++;
    return { doc(path) {
      assert.ok(['agentBridgeStaging/ping', 'agentBridgeStaging/board', 'humanWarRoom/control', 'humanWarRoom/introductions'].includes(path));
      return { async get() { reads++; return { data: () => undefined }; } };
    } };
  };
  await stagingHandler({ ...good, getDb, ...overrides })(req, res);
  return { code, body, touched, reads };
}

test('fails closed on wrong project, invalid time, or invalid keys', async () => {
  for (const o of [
    { projectId: 'other' }, { pilotEnd: '' }, { pilotEnd: new Date(now).toISOString() },
    { pilotEnd: new Date(now + 90000000).toISOString() },
    { museKey: 'short' }, { operatorKey: good.museKey },
  ]) {
    const r = await send(o);
    assert.equal(r.code, 503);
    assert.equal(r.touched, 0);
  }
});

test('oversize payload and bad key do not read Firestore', async () => {
  const oversize = await send({}, { rawBody: Buffer.alloc(2049) });
  assert.deepEqual([oversize.code, oversize.touched], [413, 0]);
  const wrong = await send({}, { get: () => 'wrong' });
  assert.deepEqual([wrong.code, wrong.reads], [401, 0]);
});

test('authorized request in the pilot window uses the isolated staging document', async () => {
  const ok = await send({});
  assert.deepEqual([ok.code, ok.body, ok.reads], [200, { message: null }, 4]);
});


test('staging exposes submitted cards to the authenticated actor without widening the inbox', async () => {
  const card = { id: 'test-card', title: 'Test', status: 'review', assignee: 'jorginho',
    reviewer: 'julia', expiresAt: now + 1000, history: [] };
  let reads = 0;
  const getDb = () => ({
    doc(path) {
      return { async get() {
        reads++;
        return { data: () => path.endsWith('/board') ? { cards: [card] } : undefined };
      } };
    },
  });
  const fake = (path, key) => send({getDb}, {path, get: () => key});
  assert.equal((await fake('/v1/my-cards', undefined)).code, 401);
  assert.equal(reads, 0);
  assert.deepEqual((await fake('/inbox', good.museKey)).body, {message:null});
  assert.equal((await fake('/v1/my-cards', good.museKey)).body.submitted[0].id, card.id);
  assert.equal((await fake('/v1/my-cards', good.operatorKey)).body.needsReview[0].id, card.id);
  assert.equal((await fake('/v1/my-cards/test-card', good.museKey)).body.card.status, 'review');
});
