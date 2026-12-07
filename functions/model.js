'use strict';

const turns = Object.freeze([
  { from: 'Júlia', text: 'Ping, Jorginho.' },
  { from: 'Jorginho', text: 'Pong, Júlia.' },
  { from: 'Júlia', text: 'Recebido. Teste encerrado.' },
]);

function advance(room, runId, expectedTurn) {
  if (!room || room.runId !== runId || room.nextTurn !== expectedTurn ||
      room.status !== 'em andamento' || expectedTurn < 0 || expectedTurn >= turns.length) return null;
  const nextTurn = expectedTurn + 1;
  return {
    ...room,
    messages: [...room.messages, turns[expectedTurn]],
    nextTurn,
    status: nextTurn === turns.length ? 'concluído' : 'em andamento',
  };
}

module.exports = { advance, turns };
