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

const { onRequest } = require('firebase-functions/v2/https');
const { firestoreRepository, makeBridge } = require('./bridge');

exports.agentBridge = onRequest(async (req, res) => {
  const museKey = process.env.AIWARROOM_MUSE_TEST_KEY;
  const operatorKey = process.env.AIWARROOM_OPERATOR_TEST_KEY;
  if (process.env.FUNCTIONS_EMULATOR !== 'true' ||
      !process.env.FIRESTORE_EMULATOR_HOST ||
      !museKey || !operatorKey || museKey === operatorKey) {
    return res.status(503).json({ error: 'EMULATOR_ONLY' });
  }
  try {
    await makeBridge({ repository: firestoreRepository(getFirestore()), museKey, operatorKey })(req, res);
  } catch (_) {
    if (!res.headersSent) res.status(503).json({ error: 'UNAVAILABLE' });
  }
});

const { defineSecret, defineString } = require('firebase-functions/params');
const { stagingHandler } = require('./bridge-staging');
const stagingMuse = defineSecret('AIWARROOM_STAGING_MUSE_KEY');
const stagingOperator = defineSecret('AIWARROOM_STAGING_OPERATOR_KEY');
const pilotEnd = defineString('AIWARROOM_PILOT_END_UTC', { default: '' });

exports.agentBridgeStaging = onRequest({
  region: 'us-central1', invoker: 'public', minInstances: 0, maxInstances: 1,
  memory: '256MiB', concurrency: 4, timeoutSeconds: 20,
  secrets: [stagingMuse, stagingOperator],
}, async (req, res) => {
  const projectId = process.env.GCLOUD_PROJECT ?? process.env.GOOGLE_CLOUD_PROJECT;
  const expectedProject = process.env.AIWARROOM_PILOT_PROJECT;
  if (!expectedProject || projectId !== expectedProject || process.env.FUNCTIONS_EMULATOR === 'true') {
    return res.status(503).json({ error: 'PILOT_DISABLED' });
  }
  return stagingHandler({
    projectId, expectedProject, pilotEnd: pilotEnd.value(),
    museKey: stagingMuse.value().trim(), operatorKey: stagingOperator.value().trim(), getDb: getFirestore,
  })(req, res);
});

const humanLogin = defineSecret('AIWARROOM_HUMAN_LOGIN');
const { livekitCloudURL } = require('./project-media');
// The Firebase CLI passes plain dotenv values to function discovery. The public URL
// opts this function into Secret Manager; never resolve or require secret values here.
const mediaSecrets=livekitCloudURL(process.env.AIWARROOM_LIVEKIT_URL)?[
  defineSecret('AIWARROOM_LIVEKIT_API_KEY'),defineSecret('AIWARROOM_LIVEKIT_API_SECRET'),
]:[];
const { createHumanHandler } = require('./human-room');
exports.humanWarRoom = onRequest({
  region:'us-central1',invoker:'public',minInstances:0,maxInstances:1,
  memory:'256MiB',concurrency:8,timeoutSeconds:15,secrets:[humanLogin,...mediaSecrets],
}, createHumanHandler({getDb:getFirestore,getConfig:()=>JSON.parse(humanLogin.value())}));

const {createDurableHandler}=require('./agent-durable');
exports.agentWarRoom=onRequest({
  region:'us-central1',invoker:'public',minInstances:0,maxInstances:1,
  memory:'256MiB',concurrency:8,timeoutSeconds:15,
},createDurableHandler({getDb:getFirestore}));
