'use strict';
const $=id=>document.getElementById(id);
const make=(tag,value)=>{const e=document.createElement(tag);if(value!==undefined)e.textContent=value;return e;};
const status=$('guest-status'),joinForm=$('guest-join'),sendForm=$('guest-send'),sendButton=sendForm.querySelector('button');
const log=$('project-chat-log'),input=sendForm.querySelector('textarea');
let inviteToken=new URLSearchParams(location.hash.slice(1)).get('convite');
history.replaceState(null,'',location.pathname);
let session=null,call=null,sdkPromise;
const secureClock=new Intl.DateTimeFormat('pt-BR',{hour:'2-digit',minute:'2-digit'});
const seen=(r)=>[401,403,404,409,410].includes(r.status);
async function post(path,body,keepalive=false){
 const r=await fetch('/api/project-guest/'+path,{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',cache:'no-store',body:JSON.stringify(body),keepalive});
 if(!r.ok){const err=new Error({400:'Confira os campos.',403:'Ação não permitida.',404:'Serviço indisponível.',409:'A sala foi encerrada ou sua presença expirou.',410:'O convite expirou, foi revogado ou já foi usado.',429:'A sala está cheia ou você enviou rápido demais.'}[r.status]??'Sem conexão com a sala.');err.status=r.status;throw err;}
 return r.json();
}
const proof=(s)=>({roomId:s.roomId,clientId:s.clientId,session:s.token});
function draw(s,r){
 if(s.at>r.serverTime)return;
 s.at=r.serverTime;status.textContent=r.connections+' '+(r.connections===1?'conexão ativa':'conexões ativas')+'.';sendButton.disabled=s.sending;
 $('project-media').hidden=!s.media;
 const last=r.messages.at(-1)?.id??'';
 if(s.last===last)return;s.last=last;
 log.replaceChildren(...(r.messages.length?r.messages.map(m=>{
  const li=make('li');li.append(make('strong',m.label+(m.kind==='external'?' · convidado externo':m.kind==='agent'?' · agente':'')+' · '+secureClock.format(m.at)),make('p',m.text));return li;
 }):[make('li','Nenhuma mensagem nesta sessão.')]));
 log.scrollTop=log.scrollHeight;
}
function end(text,signal){
 const old=session;session=null;if(old)clearTimeout(old.timer);
 stopCall();$('guest-room').hidden=true;joinForm.hidden=true;log.replaceChildren();input.value='';status.textContent=text;
 if(old&&signal)post('chat',{...proof(old),action:'leave'},true).catch(()=>{});
}
async function poll(s){
 if(session!==s)return;
 if(!s.sending){
  try{const r=await post('chat',{...proof(s),action:'sync'});if(session===s)draw(s,r);}
  catch(e){if(session!==s)return;if(seen(e)){end(e.message,false);return;}
   stopCall('A chamada foi encerrada porque a conexão com a sala caiu.');sendButton.disabled=true;$('project-media').hidden=true;status.textContent='Sem conexão. Tentando reconectar…';}
 }
 if(session===s)s.timer=setTimeout(()=>poll(s),6000);
}
joinForm.hidden=!inviteToken;
if(!inviteToken)status.textContent='Abra um link de convite da sala para entrar.';
joinForm.onsubmit=async e=>{
 e.preventDefault();if(!inviteToken)return;
 const b=joinForm.querySelector('button');b.disabled=true;const clientId=crypto.randomUUID();
 try{
  const r=await post('redeem',{inviteToken,clientId,displayName:joinForm.elements.displayName.value});
  inviteToken=null;joinForm.reset();joinForm.hidden=true;
  const s={clientId,token:r.session,roomId:r.roomId,media:r.mediaAvailable,last:null,at:0,sending:false};
  session=s;$('guest-room').hidden=false;draw(s,r);s.timer=setTimeout(()=>poll(s),6000);
 }catch(e){status.textContent=e.message;if(seen(e)){inviteToken=null;joinForm.hidden=true;}}
 finally{b.disabled=false;}
};
sendForm.onsubmit=async e=>{
 e.preventDefault();const s=session,text=input.value.trim();if(!s||!text||s.sending)return;
 s.sending=true;sendButton.disabled=true;
 try{const r=await post('chat',{...proof(s),action:'message',text});if(session===s){input.value='';draw(s,r);}}
 catch(e){if(session===s){if(seen(e))end(e.message,false);else status.textContent=e.message;}}
 finally{s.sending=false;if(session===s)sendButton.disabled=false;}
};
$('project-chat-leave').onclick=()=>end('Você saiu da sala.',true);
window.addEventListener('pagehide',()=>{inviteToken=null;end('Você saiu da sala.',true);});
const tracks=$('project-media-tracks'),mediaStatus=$('project-media-status');
const button=name=>$('guest-media-'+name);
function paintCall(){
 const c=call,ready=c?.ready===true;
 button('join').hidden=Boolean(c);button('leave').hidden=!c;
 button('mic').hidden=button('cam').hidden=!ready;button('hear').hidden=!ready||c.room.canPlaybackAudio;
 button('mic').disabled=button('cam').disabled=Boolean(c?.busy);
 button('mic').textContent=ready&&c.room.localParticipant.isMicrophoneEnabled?'Desligar microfone':'Ligar microfone';
 button('cam').textContent=ready&&c.room.localParticipant.isCameraEnabled?'Desligar câmera':'Ligar câmera';
}
function stopCall(message=''){
 const old=call;call=null;
 for(const t of old?.tracks??[])t.detach().forEach(e=>e.remove());
 if(old?.room)old.room.disconnect().catch(()=>{});
 tracks.replaceChildren();mediaStatus.textContent=message;paintCall();
}
function loadSdk(){
 if(!sdkPromise)sdkPromise=new Promise((ok,fail)=>{
  const node=make('script');node.src='/livekit-sdk.js';node.async=true;
  const failure=()=>{node.remove();fail(new Error('SDK indisponível'));};
  node.onload=()=>window.LivekitClient?ok(window.LivekitClient):failure();node.onerror=failure;document.head.append(node);
 }).catch(e=>{sdkPromise=null;throw e;});
 return sdkPromise;
}
button('join').onclick=async()=>{
 const s=session;if(!s?.media||call)return;
 const c={room:null,tracks:new Set(),ready:false,busy:false};call=c;
 mediaStatus.textContent='Conectando com microfone e câmera desligados…';paintCall();
 try{
  const sdk=await loadSdk();if(call!==c||session!==s)return;
  const {url,token}=await post('media',proof(s));if(call!==c||session!==s)return;
  const room=c.room=new sdk.Room({adaptiveStream:true,dynacast:true,publishDefaults:{stopMicTrackOnMute:true}});
  room.on(sdk.RoomEvent.TrackSubscribed,(track)=>{
   if(call===c&&[sdk.Track.Kind.Audio,sdk.Track.Kind.Video].includes(track.kind)){c.tracks.add(track);tracks.append(track.attach());}
  }).on(sdk.RoomEvent.TrackUnsubscribed,track=>{track.detach().forEach(e=>e.remove());c.tracks.delete(track);})
   .on(sdk.RoomEvent.AudioPlaybackStatusChanged,()=>{if(call===c)paintCall();})
   .on(sdk.RoomEvent.Disconnected,()=>{if(call===c)stopCall('Chamada encerrada.');});
  await room.connect(url,token);if(call!==c||session!==s){await room.disconnect();return;}
  c.ready=true;mediaStatus.textContent='Na chamada. Ligue a câmera ou o microfone se quiser compartilhar.';paintCall();
 }catch(e){if(call===c){if(e.status===410)end(e.message,false);else stopCall('Não consegui entrar na chamada. O texto continua funcionando.');}}
};
button('leave').onclick=()=>stopCall('Você saiu da chamada.');
button('hear').onclick=()=>call?.room.startAudio().catch(()=>{mediaStatus.textContent='Seu navegador não conseguiu iniciar o áudio.';});
const toggle=(camera)=>async()=>{
 const c=call;if(!c?.ready||c.busy)return;
 c.busy=true;paintCall();
 const p=c.room.localParticipant, prop=camera?'isCameraEnabled':'isMicrophoneEnabled';
 try{if(camera)await p.setCameraEnabled(!p[prop]);else await p.setMicrophoneEnabled(!p[prop]);if(call!==c)await c.room.disconnect();}
 catch{if(call===c)mediaStatus.textContent=camera?'Câmera indisponível ou sem permissão.':'Microfone indisponível ou sem permissão.';}
 finally{c.busy=false;if(call===c)paintCall();}
};
button('mic').onclick=toggle(false);button('cam').onclick=toggle(true);
