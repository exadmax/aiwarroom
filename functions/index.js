'use strict';
const { randomUUID } = require('node:crypto');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { advance, turns } = require('./model');
initializeApp();

exports.startPing = onCall(async (request) => {
  if (process.env.FUNCTIONS_EMULATOR !== 'true' || !process.env.FIRESTORE_EMULATOR_HOST) {
    throw new HttpsError('failed-precondition', 'Disponível apenas nos emuladores.');
  }
  if (!request.auth) throw new HttpsError('unauthenticated', 'Entre antes de iniciar.');
  const db = getFirestore();
  const ref = db.collection('rooms').doc(request.auth.uid);
  const runId = randomUUID();

  await db.runTransaction(async (tx) => {
    const current = (await tx.get(ref)).data();
    if (current?.status === 'em andamento' && current.expiresAt > Date.now()) {
      throw new HttpsError('already-exists', 'Já há um teste em andamento.');
    }
    tx.set(ref, { runId, status: 'em andamento', nextTurn: 0, messages: [], expiresAt: Date.now() + 30000 });
  });
  try {
    for (let turn = 0; turn < turns.length; turn++) {
      await db.runTransaction(async (tx) => {
        const next = advance((await tx.get(ref)).data(), runId, turn);
        if (!next) throw new HttpsError('aborted', 'Turno fora da sequência.');
        tx.set(ref, { ...next, updatedAt: FieldValue.serverTimestamp() });
      });
    }
  } catch (error) {
    await db.runTransaction(async (tx) => {
      const current = (await tx.get(ref)).data();
      if (current?.runId === runId && current.status === 'em andamento') tx.update(ref, { status: 'falhou' });
    });
    throw error;
  }
  return { runId };
});
