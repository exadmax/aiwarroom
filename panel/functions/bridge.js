'use strict';
const { createHash, timingSafeEqual, randomUUID } = require('node:crypto');

function matches(header, key) {
  if (!key || key.length < 32 || typeof header !== 'string' || header.length > 256) return false;
  const m = /^Bearer ([A-Za-z0-9_-]+)$/i.exec(header);
  if (!m) return false;
  const digest = (value) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(m[1]), digest(key));
}

function makeBridge({ repository, museKey, operatorKey, keyHeader, now = Date.now, id = randomUUID }) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const route = req.method + ' ' + req.path;
    const isOperator = route === 'POST /seed' || route === 'GET /result';
    const isMuse = route === 'GET /inbox' || route === 'POST /replies';
    if (!isOperator && !isMuse) return res.status(404).json({ error: 'NOT_FOUND' });
    const val = keyHeader ? req.get(keyHeader) : undefined;
    const provided = keyHeader ? (typeof val === 'string' ? 'Bearer ' + val : undefined) : req.get('authorization');
    if (!matches(provided, isOperator ? operatorKey : museKey)) {
      res.set('WWW-Authenticate', 'Bearer');
      return res.status(401).json({ error: 'UNAUTHORIZED' });
    }
    if (route === 'POST /seed') {
      const ping = { id: id(), text: 'PING-001', state: 'pending', expiresAt: now() + 300000 };
      const seeded = await repository.seed(ping, now());
      if (!seeded) return res.status(409).json({ error: 'PING_PENDING' });
      return res.status(201).json({ id: ping.id, state: ping.state });
    }
    if (route === 'POST /replies') {
      if (!req.is('application/json')) return res.status(415).json({ error: 'JSON_REQUIRED' });
      const { id: replyTo, text } = req.body ?? {};
      if (typeof replyTo !== 'string' || !/^[a-f0-9-]{36}$/.test(replyTo) || text !== 'PONG-001') {
        return res.status(400).json({ error: 'INVALID_REPLY' });
      }
      const state = await repository.reply(replyTo, text, now());
      if (state !== 'complete') {
        const status = { missing: 404, expired: 410, duplicate: 409 }[state];
        return res.status(status).json({ error: state.toUpperCase() });
      }
      return res.status(201).json({ id: replyTo, state });
    }
    const ping = await repository.read();
    if (route === 'GET /inbox') {
      const message = ping?.state === 'pending' && ping.expiresAt > now()
        ? { id: ping.id, text: ping.text } : null;
      return res.status(200).json({ message });
    }
    return res.status(200).json({ result: ping ? {
      id: ping.id, state: ping.state === 'pending' && ping.expiresAt <= now() ? 'expired' : ping.state,
      text: ping.reply ?? null,
    } : null });
  };
}

function firestoreRepository(db, path = 'agentBridgeLocal/ping') {
  const doc = db.doc(path);
  return {
    read: async () => (await doc.get()).data(),
    seed: (ping, now) => db.runTransaction(async (tx) => {
      const current = (await tx.get(doc)).data();
      if (current?.state === 'pending' && current.expiresAt > now) return false;
      tx.set(doc, ping);
      return true;
    }),
    reply: (id, text, now) => db.runTransaction(async (tx) => {
      const current = (await tx.get(doc)).data();
      if (current?.id !== id) return 'missing';
      if (current.state === 'complete') return 'duplicate';
      if (current.expiresAt <= now) return 'expired';
      tx.update(doc, { state: 'complete', reply: text });
      return 'complete';
    }),
  };
}


const { boardRepository, cardForInbox, UUID } = require('./cards');
const { createCardReadRoutes } = require('./card-read-routes');
const {introductionRepository,forActor}=require('./introduction');
const {progressRoute,omegaCredential}=require('./card-progress');
const { humanTeamRepository } = require('./human-team-agent');
const { createOmegaRoute } = require('./omega-route');
function makeCardRoutes({keyHeader, museKey, operatorKey, getDb, now, pingHandler, omegaTokenHash}) {
  return async (req,res) => {
    const route = req.method + ' ' + req.path;
    const auth = req.get(keyHeader);
    const muse = matches('Bearer ' + (auth ?? ''), museKey);
    const operator = matches('Bearer ' + (auth ?? ''), operatorKey);
    if(['/v1/introduction','/v1/introduction/open'].includes(req.path)){
      const id=operator?'julia':muse?'jorginho':omegaCredential(auth,omegaTokenHash)?'omeguinha':null;
      if(!id)return res.status(401).json({error:'UNAUTHORIZED'});
      const board=introductionRepository(getDb());
      if(req.path.endsWith('/open')){
        if(!operator)return res.status(401).json({error:'UNAUTHORIZED'});
        if(req.method!=='POST')return res.status(405).json({error:'METHOD_NOT_ALLOWED'});
        return res.json(await board.open(now()));
      }
      if(req.method==='GET')return res.json({card:forActor(await board.read(),id)});
      if(req.method!=='POST')return res.status(405).json({error:'METHOD_NOT_ALLOWED'});
      if(!req.is('application/json'))return res.status(415).json({error:'JSON_REQUIRED'});
      const [status,data]=await board.submit(id,req.body,now());return res.status(status).json(data);
    }
    if(req.path==='/v1/progress'){
      const actor=operator?{id:'julia',role:'operator'}:muse?{id:'jorginho',role:'worker'}:omegaCredential(auth,omegaTokenHash)?{id:'omeguinha',role:'reviewer'}:null;
      return progressRoute(getDb,now)(req,res,actor);
    }
    if (req.path === '/v1/my-cards' || /^\/v1\/my-cards\/[A-Za-z0-9-]{1,80}$/.test(req.path)) {
      const actor = operator ? {id:'julia',role:'operator'} : muse ? {id:'jorginho',role:'worker'} : undefined;
      const result = await createCardReadRoutes({ readCards: () => boardRepository(getDb()).read(), now })({
        method: req.method, path: req.path, actor,
      });
      for (const [name, value] of Object.entries(result.headers)) res.set(name, value);
      return res.status(result.status).json(result.body);
    }
    if (await createOmegaRoute({getDb, now, tokenHash:omegaTokenHash})(req,res,{operator})) return;
    const tickOp = route === 'POST /v1/deadlines/tick';
    const etaOp = route === 'POST /v1/eta';
    const teamRead = route === 'GET /v1/team-cards';
    const readOp = route === 'GET /v1/cards';
    const createOp = route === 'POST /v1/cards';
    const reviewOp = route === 'POST /v1/review';
    const claimOperator = route === 'POST /v1/operator/claim';
    const replyOperator = route === 'POST /v1/operator/replies';
    const claimMuse = route === 'POST /v1/claim';
    const inboxMuse = route === 'GET /v1/inbox' || route === 'GET /inbox';
    const replyMuse = route === 'POST /v1/replies' || route === 'POST /replies';
    if (!teamRead && !claimOperator && !replyOperator && !tickOp && !etaOp && !readOp && !createOp && !reviewOp && !claimMuse && !inboxMuse && !replyMuse) return pingHandler(req,res);
    if ((claimOperator || replyOperator || tickOp || readOp || createOp || reviewOp) ? !operator : (etaOp || teamRead) ? !(operator || muse) : !muse) return res.status(401).json({error:'UNAUTHORIZED'});
    const actor = operator ? {id:'julia',role:'operator'} : {id:'jorginho',role:'worker'};
    const board = boardRepository(getDb());
    if (teamRead) return res.status(200).json(await humanTeamRepository(getDb()).read(actor));
    if (readOp) return res.status(200).json({cards: await board.read()});
    if (inboxMuse) {
      const message = cardForInbox(await board.read(),actor,now());
      if (message) return res.status(200).json({message});
      const team = await humanTeamRepository(getDb()).read(actor).catch(()=>({ready:[]}));
      const fallback = team.ready.find(x=>x.status==='working') ?? team.ready[0] ?? null;
      if(fallback)return res.status(200).json({message:fallback});
      const intro=forActor(await introductionRepository(getDb()).read().catch(()=>null),actor.id);
      if(intro?.status==='pending')return res.status(200).json({message:intro});
      if(route==='GET /v1/inbox')return res.status(200).json({message:null});
      return pingHandler(req,res);
    }
    if (!req.is('application/json')) return res.status(415).json({error:'JSON_REQUIRED'});
    const data = req.body;
    if (!data || typeof data !== 'object' || Array.isArray(data)) return res.status(400).json({error:'INVALID_REQUEST'});
    const action = tickOp ? 'deadlines-tick' : etaOp ? 'eta' : createOp ? 'create' : reviewOp ? 'review' : (claimMuse || claimOperator) ? 'claim' : 'reply';
    let [code,json] = await board.change(action,data,actor,now());
    if (code===404 && (reviewOp || claimMuse || replyMuse) && UUID.test(data.id??'')) {
      [code,json]=await humanTeamRepository(getDb()).change(action,data,actor,now());
    }
    if(code===404 && replyMuse && UUID.test(data.id??'') && data.text!=='PONG-001'){
      [code,json]=await introductionRepository(getDb()).submit(actor.id,data,now());
    }
    if (route === 'POST /replies' && code === 404 && UUID.test(data.id) && data.text === 'PONG-001') {
      return pingHandler(req,res);
    }
    return res.status(code).json(json);
  };
}

module.exports = { firestoreRepository, makeBridge, makeCardRoutes };
