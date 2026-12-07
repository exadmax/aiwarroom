'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createCardReadRoutes } = require('./card-read-routes');
const card = { id: 'A', status: 'review', assignee: 'worker', reviewer: 'reviewer', expiresAt: 200 };
const get = (path, actor) => ({ method: 'GET', path, actor });

test('post-delivery readback is private and legacy inbox stays unchanged', async () => {
  const route = createCardReadRoutes({ readCards: async () => [card], now: () => 100 });
  assert.equal(await route(get('/inbox', { id: 'worker' })), null);
  const worker = await route(get('/v1/my-cards', { id: 'worker' }));
  assert.equal(worker.status, 200);
  assert.equal(worker.headers['Cache-Control'], 'no-store');
  assert.equal(worker.body.submitted[0].id, 'A');
  const reviewer = await route(get('/v1/my-cards', { id: 'reviewer' }));
  assert.equal(reviewer.body.needsReview[0].id, 'A');
  assert.equal((await route(get('/v1/my-cards/A', { id: 'worker' }))).body.card.id, 'A');
  assert.deepEqual(await route(get('/v1/my-cards/A', { id: 'other' })),
    await route(get('/v1/my-cards/missing', { id: 'other' })));
});

test('blocked requests do not read the datastore', async () => {
  const route = createCardReadRoutes({ readCards: async () => assert.fail('readCards was called') });
  assert.equal((await route(get('/v1/my-cards'))).status, 401);
  assert.equal((await route({ ...get('/v1/my-cards', { id: 'worker' }), method: 'POST' })).status, 405);
});
