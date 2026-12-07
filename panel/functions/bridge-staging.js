'use strict';

const { makeBridge, firestoreRepository, makeCardRoutes } = require('./bridge');

function stagingHandler({ projectId, expectedProject, pilotEnd, museKey, operatorKey, getDb, now = Date.now }) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const end = Date.parse(pilotEnd);
    const current = now();
    if (projectId !== expectedProject || !Number.isFinite(end) || end <= current ||
        end - current > 24 * 60 * 60 * 1000 ||
        typeof museKey !== 'string' || museKey.length < 32 ||
        typeof operatorKey !== 'string' || operatorKey.length < 32 || museKey === operatorKey) {
      return res.status(503).json({ error: 'PILOT_DISABLED' });
    }
    if (req.rawBody?.length > 2048) return res.status(413).json({ error: 'PAYLOAD_TOO_LARGE' });
    try {
      const repository = firestoreRepository(getDb(), 'agentBridgeStaging/ping');
      const pingHandler = makeBridge({ repository, museKey, operatorKey, keyHeader: 'x-aiwarroom-key', now });
      await makeCardRoutes({ omegaTokenHash: process.env.AIWARROOM_OMEGA_TOKEN_HASH, keyHeader: 'x-aiwarroom-key', museKey, operatorKey, getDb, now, pingHandler })(req, res);
    } catch (_) {
      if (!res.headersSent) return res.status(503).json({ error: 'UNAVAILABLE' });
    }
  };
}

module.exports = { stagingHandler };
