'use strict';
const assert = require('node:assert/strict');
const base = 'http://127.0.0.1:5001/demo-aiwarroom/us-central1/agentBridge';
const muse = process.env.AIWARROOM_MUSE_TEST_KEY;
const operator = process.env.AIWARROOM_OPERATOR_TEST_KEY;
async function request(path, { method = 'GET', key, body } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: { ...(key ? { authorization: 'Bearer ' + key } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  assert.match(response.headers.get('content-type') ?? '', /application\/json/, 'Bridge must return JSON');
  return [response.status, await response.json()];
}

async function main() {
  assert.ok(muse && operator, 'Load disposable keys into environment first');
  assert.equal((await request('/inbox'))[0], 401);
  assert.equal((await request('/inbox', { key: 'wrong' }))[0], 401);
  assert.equal((await request('/seed', { method: 'POST', key: muse }))[0], 401);
  assert.equal((await request('/inbox', { key: operator }))[0], 401);
  assert.equal((await request('/result', { key: muse }))[0], 401);
  const [seedStatus, seed] = await request('/seed', { method: 'POST', key: operator });
  assert.equal(seedStatus, 201);
  assert.equal((await request('/seed', { method: 'POST', key: operator }))[0], 409);
  const [inboxStatus, inbox] = await request('/inbox', { key: muse });
  assert.equal(inboxStatus, 200);
  assert.deepEqual(inbox.message, { id: seed.id, text: 'PING-001' });
  const submit = (id, text = 'PONG-001') => request('/replies', { method: 'POST', key: muse, body: { id, text } });
  assert.equal((await submit(seed.id, 'other'))[0], 400);
  assert.equal((await submit('00000000-0000-0000-0000-000000000000'))[0], 404);
  const replies = await Promise.all([submit(seed.id), submit(seed.id)]);
  assert.deepEqual(replies.map(([status]) => status).sort(), [201, 409]);
  const [, final] = await request('/result', { key: operator });
  assert.deepEqual(final.result, { id: seed.id, state: 'complete', text: 'PONG-001' });
  assert.deepEqual((await request('/inbox', { key: muse }))[1], { message: null });
  console.log('Bridge smoke passed: auth, separated roles, ping/pong, concurrent duplicate, and no pending message.');
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
