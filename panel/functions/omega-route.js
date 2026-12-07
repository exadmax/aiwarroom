'use strict';
const { createHash, timingSafeEqual } = require('node:crypto');
const { boardRepository } = require('./cards');
const { readCard } = require('./card-visibility');

function valid(token, hash) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) ||
      typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) return false;
  return timingSafeEqual(createHash('sha256').update(token).digest(), Buffer.from(hash,'hex'));
}

function createOmegaRoute({ getDb, now, tokenHash }) {
  return async (req, res, { operator }) => {
    if (req.path !== '/v1/omega-training') return false;
    if (!/^[a-f0-9]{64}$/.test(tokenHash ?? '')) {
      res.status(503).json({error:'TRAINING_DISABLED'});
      return true;
    }
    const reviewer = valid(req.get('x-aiwarroom-key'), tokenHash);
    if (!operator && !reviewer) { res.status(401).json({error:'UNAUTHORIZED'}); return true; }
    const repository = boardRepository(getDb());
    const actor = { id:'omeguinha', role:'reviewer' };
    const at = now();
    if (req.method === 'GET') {
      const rows = await repository.read();
      const c = rows.find(x => x.omegaTraining === true && x.reviewer === actor.id && x.expiresAt > at);
      const result = c ? readCard([c],actor,c.id,at) : null;
      res.status(200).json({ambiente:'FIREBASE_TREINO',card:result});
    } else if (req.method === 'POST' && operator) {
      const [code, data] = await repository.change('omega-seed',{}, {id:'julia',role:'operator'},at);
      res.status(code).json(data);
    } else if (req.method === 'POST' && reviewer) {
      if (!req.is('application/json')) { res.status(415).json({error:'JSON_REQUIRED'}); return true; }
      const body=req.body;
      if (!body || typeof body!=='object' || Array.isArray(body) ||
          Object.keys(body).some(k=>!['id','decision','text'].includes(k))) {
        res.status(400).json({error:'INVALID_REVIEW'}); return true;
      }
      const [code, data] = await repository.change('review',body,actor,at);
      res.status(code).json(data);
    } else { res.set('Allow','GET, POST'); res.status(405).json({error:'METHOD_NOT_ALLOWED'}); }
    return true;
  };
}
module.exports = { createOmegaRoute };
