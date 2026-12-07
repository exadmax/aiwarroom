'use strict';

const { readCard, readQueues } = require('./card-visibility');

// Call after bridge authentication; readCards() is the bridge's private
// repository. A null result lets the existing routes (including /inbox) run.
function createCardReadRoutes({ readCards, now = Date.now }) {
  return async function cardReadRoute({ method, path, actor }) {
    const isQueue = path === '/v1/my-cards';
    const detail = typeof path === 'string' && /^\/v1\/my-cards\/([A-Za-z0-9-]{1,80})$/.exec(path);
    if (!isQueue && !detail) return null;
    if (method !== 'GET') {
      return { status: 405, headers: { Allow: 'GET', 'Cache-Control': 'no-store' }, body: { error: 'METHOD_NOT_ALLOWED' } };
    }
    const headers = { 'Cache-Control': 'no-store' };
    if (typeof actor?.id !== 'string' || !actor.id) {
      return { status: 401, headers, body: { error: 'UNAUTHENTICATED' } };
    }
    const cards = await readCards();
    const timestamp = now();
    if (isQueue) return { status: 200, headers, body: readQueues(cards, actor, timestamp) };
    const card = readCard(cards, actor, detail[1], timestamp);
    return card
      ? { status: 200, headers, body: { card } }
      : { status: 404, headers, body: { error: 'CARD_NOT_FOUND' } };
  };
}

module.exports = { createCardReadRoutes };
