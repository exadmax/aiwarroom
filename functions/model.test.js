'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { advance } = require('./model');
const start = () => ({ runId: 'r1', status: 'em andamento', nextTurn: 0, messages: [] });

test('ping, pong, confirmação; termina sem loop', () => {
  const result = [0, 1, 2].reduce((room, turn) => advance(room, 'r1', turn), start());
  assert.deepEqual(result.messages.map((m) => m.from), ['Júlia', 'Jorginho', 'Júlia']);
  assert.equal(result.status, 'concluído');
  assert.equal(advance(result, 'r1', 3), null);
});
test('não aceita evento duplicado, fora de ordem ou de outra execução', () => {
  const state = advance(start(), 'r1', 0);
  assert.equal(advance(state, 'r1', 0), null);
  assert.equal(advance(state, 'r1', 2), null);
  assert.equal(advance(state, 'old', 1), null);
  assert.equal(advance(undefined, 'r1', 1), null);
});
