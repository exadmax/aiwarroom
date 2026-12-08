'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {resolve}=require('node:path');

const mediaSecretNames=['AIWARROOM_LIVEKIT_API_KEY','AIWARROOM_LIVEKIT_API_SECRET'];
function discovered(url){
 const env={PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,HOME:process.env.HOME,
  FIREBASE_CONFIG:JSON.stringify({projectId:'warroom-local-fixture'}),GCLOUD_PROJECT:'warroom-local-fixture',
  ...(url?{AIWARROOM_LIVEKIT_URL:url}:{})};
 const sdk=resolve(__dirname,'node_modules/firebase-functions/lib');
 const script=`
  const {loadStack}=require(${JSON.stringify(sdk+'/runtime/loader.js')});
  const {stackToWire}=require(${JSON.stringify(sdk+'/runtime/manifest.js')});
  loadStack(process.cwd()).then(stack=>{
   console.log(JSON.stringify(stackToWire(stack).endpoints));
  }).catch(err=>{console.error(err);process.exitCode=1;});
 `;
 return JSON.parse(execFileSync(process.execPath,['-e',script],{env,cwd:__dirname,encoding:'utf8',timeout:10000}));
}

test('Firebase discovery binds LiveKit secrets only to humanWarRoom when the public URL is valid',()=>{
 for(const url of [undefined,'https://not-valid.livekit.cloud','wss://media.example.test']){
  const endpoints=discovered(url);
  assert.deepEqual(endpoints.humanWarRoom.secretEnvironmentVariables.map(x=>x.key),['AIWARROOM_HUMAN_LOGIN']);
 }
 const endpoints=discovered('wss://fixture.livekit.cloud');
 assert.deepEqual(endpoints.humanWarRoom.secretEnvironmentVariables.map(x=>x.key),['AIWARROOM_HUMAN_LOGIN',...mediaSecretNames]);
 for(const [name,ep] of Object.entries(endpoints)){
  if(name!=='humanWarRoom')assert.ok(!(ep.secretEnvironmentVariables??[]).some(x=>mediaSecretNames.includes(x.key)),name);
 }
});
