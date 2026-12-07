const assert = require('node:assert/strict');
async function json(url, method, body, bearer) {
  const response = await fetch(url, {
    method, headers: {
      ...(body ? {'content-type':'application/json'} : {}),
      ...(bearer ? {authorization:'Bearer ' + bearer} : {})
    }, body: body ? JSON.stringify(body) : undefined
  });
  return [response.status, await response.json()];
}
async function main() {
  const signup = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key';
  const fn = 'http://127.0.0.1:5001/demo-aiwarroom/us-central1/startPing';
  const [signupStatus, a] = await json(signup, 'POST', {returnSecureToken:true});
  assert.equal(signupStatus, 200);
  const [, b] = await json(signup, 'POST', {returnSecureToken:true});
  assert.equal((await json(fn, 'POST', {data:{}}))[0], 401);
  const [status, result] = await json(fn, 'POST', {data:{}}, a.idToken);
  assert.equal(status, 200, JSON.stringify(result));
  const room = 'http://127.0.0.1:8080/v1/projects/demo-aiwarroom/databases/(default)/documents/rooms/' + a.localId;
  const [readStatus, doc] = await json(room, 'GET', null, a.idToken);
  assert.equal(readStatus, 200, JSON.stringify(doc));
  assert.equal(doc.fields.status.stringValue, 'concluído');
  assert.deepEqual(doc.fields.messages.arrayValue.values.map((m) => m.mapValue.fields.from.stringValue), ['Júlia','Jorginho','Júlia']);
  assert.equal((await json(room, 'GET', null, b.idToken))[0], 403);
  assert.equal((await json(room, 'PATCH', {fields:{status:{stringValue:'forjado'}}}, a.idToken))[0], 403);
  console.log('Validado: ping, acesso por dono, bloqueio de escrita e chamada anônima sem token.');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
