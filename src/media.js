let audio,callState;
function enableAudio(){
 const Engine=window.AudioContext||window.webkitAudioContext;
 if(!Engine)return null;
 if(!audio){
  audio=new Engine();
  audio.onstatechange=()=>{if(callState&&audio.state!=='running')audio.resume().catch(()=>{})}
 }
 if(audio.state!=='running')audio.resume().catch(()=>{});
 try{
  const b=audio.createBuffer(1,1,22050),s=audio.createBufferSource();
  s.buffer=b;s.connect(audio.destination);s.start(0)
 }catch{}
 return audio
}
function nativeAudio(active,speaker=true){
 if(window.Native?.audioMode)window.Native.audioMode(!!active,!!speaker);
 else window.webkit?.messageHandlers?.system?.postMessage({action:'audio',active:active?'1':'0',speaker:speaker?'1':'0'})
}
document.addEventListener('pointerdown',enableAudio,{passive:true});
document.addEventListener('touchstart',enableAudio,{passive:true});
const notes={
 send:[523.25,783.99],receive:[987.77,659.25],connect:[392,493.88,587.33],
 dial:[440,554.37],ring:[659.25,830.61,987.77,830.61],end:[392,293.66]
};
function tone(type){
 if(!sounds||!audio)return;
 const ringing=['ring','dial'].includes(type);
 notes[type].forEach((hz,n)=>{
  const osc=audio.createOscillator(),gain=audio.createGain();
  const t=audio.currentTime+n*(ringing?.16:.067),duration=ringing?.44:.19;
  osc.frequency.value=hz;
  gain.gain.setValueAtTime(.0001,t);
  gain.gain.exponentialRampToValueAtTime(ringing?.13:.072,t+.013);
  gain.gain.exponentialRampToValueAtTime(.0001,t+duration);
  osc.connect(gain);gain.connect(audio.destination);osc.start(t);osc.stop(t+duration+.01)
 })
}
function dial(i,video,incoming=false,cid=base64(random(16))){
 const route=people[i].via;
 if(!route||people[i].blocked||(route===NET&&!ws?.ok))return toast('Нет соединения с собеседником');
 if(route===BLE&&video)return toast('Для видео подключитесь по Wi-Fi или через интернет');
 enableAudio();
 if(callState)return;
 const c=callState={i,video,incoming,route,cid,phase:incoming?'Входящий вызов':'Вызов…',candidates:[],muted:false,hidden:false,silent:false,speaker:true,facing:'user'};
 if(incoming)notifyCall('ring',i,video);
 go('call:'+i);
 const ring=()=>tone(incoming?'ring':'dial');
 ring();c.ring=setInterval(ring,2400);
 c.timeout=setTimeout(()=>endCall(true,'Нет ответа'),45000);
 if(!incoming){if(route===NET)sendPortrait(i);callPacket(c,{type:'invite',video})}
}
function endCall(notify=true,reason){
 const c=callState;if(!c)return;
 callState=null;stopStream(c);
 notifyCall('end',c.i,c.video);
 nativeAudio(false,false);
 if(notify)callPacket(c,{type:'bye'});
 clearInterval(c.ring);clearTimeout(c.timeout);
 c.local?.getTracks().forEach(t=>t.stop());c.pc?.close();
 calls.unshift([c.i,c.incoming?(c.since?'Входящий':'Пропущенный'):'Исходящий',time(),c.video]);
 persist();tone('end');backAction();if(reason)toast(reason)
}
async function capture(c){
 clearInterval(c.ring);
 enableAudio();
 c.phase='Соединение…';render();
 try{
  const audioOpts={echoCancellation:true,noiseSuppression:true,autoGainControl:true};
  const videoOpts=c.video?{facingMode:{ideal:c.facing||'user'},width:{ideal:640},height:{ideal:480}}:false;
  const stream=await navigator.mediaDevices.getUserMedia({audio:audioOpts,video:videoOpts});
  if(c!==callState){stream.getTracks().forEach(t=>t.stop());return false}
  c.local=stream;
  if(c.route!==WIFI){attachMedia();return true}
  const pc=c.pc=new RTCPeerConnection({iceServers:[]});
  stream.getTracks().forEach(t=>pc.addTrack(t,stream));
  pc.onicecandidate=e=>{if(e.candidate&&c===callState)callPacket(c,{type:'ice',candidate:e.candidate.toJSON()})};
  pc.ontrack=e=>{if(c===callState){c.remote=e.streams[0];attachMedia()}};
  pc.onconnectionstatechange=()=>{
   if(c!==callState)return;
   if(pc.connectionState==='connected'){
    clearTimeout(c.timeout);c.since=Date.now();nativeAudio(true,c.speaker);notifyCall('active',c.i,c.video);tone('connect');render()
   }
   if(pc.connectionState==='failed')endCall(true,'Не удалось установить звонок')
  };
  attachMedia();return true
 }catch{if(callState===c)endCall(true,'Проверьте доступ к микрофону и камере');return false}
}
function attachMedia(){
 const c=callState;if(!c)return;
 for(const id of ['local','remote']){
  const v=$('#'+id);if(!v||!c[id])continue;
  v.muted=id==='local'||c.silent;
  if(id==='local')v.classList.toggle('back',c.facing==='environment');
  if(v.srcObject!==c[id])v.srcObject=c[id];
  v.play().catch(()=>{})
 }
}
async function flipCamera(){
 const c=callState;if(!c?.video||!c.local||c.flipping)return;
 c.flipping=true;
 const next=c.facing==='user'?'environment':'user';
 const oldTracks=c.local.getVideoTracks();
 oldTracks.forEach(t=>{t.stop();c.local.removeTrack(t)});
 try{
  const fresh=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:next},width:{ideal:640},height:{ideal:480}},audio:false});
  const track=fresh.getVideoTracks()[0];
  if(!track||c!==callState){fresh.getTracks().forEach(t=>t.stop());return}
  track.enabled=!c.hidden;
  c.local.addTrack(track);
  c.facing=next;
  if(c.pc){
   const sender=c.pc.getSenders().find(s=>s.track?.kind==='video'||!s.track);
   if(sender)await sender.replaceTrack(track).catch(()=>{});
  }
  const v=$('#local');
  if(v){v.srcObject=c.local;v.classList.toggle('back',c.facing==='environment');v.play().catch(()=>{})}
 }catch{
  try{
   const back=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:c.facing},width:{ideal:640},height:{ideal:480}},audio:false});
   const t=back.getVideoTracks()[0];
   if(t&&c===callState){t.enabled=!c.hidden;c.local.addTrack(t);attachMedia()}
  }catch{}
  toast('Не удалось переключить камеру')
 }finally{c.flipping=false}
}
async function acceptCall(){
 enableAudio();
 const c=callState;
 if(c?.incoming&&await capture(c)){callPacket(c,{type:'accept'});if(c.route!==WIFI)await startStream(c)}
}
async function onSignal(i,m){
 const c=callState;
 if(typeof m.cid!=='string'||m.cid.length!==24)return;
 if(m.type==='invite'&&!c)return dial(i,m.video===true,true,m.cid);
 if(c?.cid!==m.cid)return;
 if(!c||i!==c.i)return;
 if(m.type==='opus'&&c.route===NET&&typeof m.data==='string'&&m.data.length<500){
  if(typeof m.seq==='number'&&m.seq<=(c.rxSeq||0))return;
  if(typeof m.seq==='number')c.rxSeq=m.seq;
  return playPacket(c,decode(m.data))
 }
 if(m.type==='frame'&&c.route===NET&&c.video&&allowedPhoto(m.data)){
  const first=!c.picture;c.picture=m.data;
  if(first)render();else if($('#picture'))$('#picture').src=m.data;return
 }
 if(m.type==='bye')return endCall(false);
 try{
  if(m.type==='accept'&&!c.incoming&&!c.pc&&!c.local){
   if(!await capture(c))return;
   if(c.route!==WIFI)return await startStream(c);
   await c.pc.setLocalDescription(await c.pc.createOffer());
   if(c===callState)callPacket(c,{type:'offer',sdp:c.pc.localDescription.sdp})
  }
  if(m.type==='ice'){
   if(!c.pc?.remoteDescription){if(c.candidates.length<100)c.candidates.push(m.candidate)}
   else await c.pc.addIceCandidate(m.candidate)
  }
  if(c.pc&&m.type===(c.incoming?'offer':'answer')){
   await c.pc.setRemoteDescription({type:m.type,sdp:m.sdp});
   for(const candidate of c.candidates)await c.pc.addIceCandidate(candidate);
   c.candidates=[];
   if(c.incoming){
    await c.pc.setLocalDescription(await c.pc.createAnswer());
    if(c===callState)callPacket(c,{type:'answer',sdp:c.pc.localDescription.sdp})
   }
  }
 }catch{if(callState===c)endCall(true,'Не удалось установить звонок')}
}
function toggleMedia(a){
 const c=callState;if(!c?.local)return;
 if(a==='mute'){c.muted=!c.muted;c.local.getAudioTracks().forEach(t=>t.enabled=!c.muted)}
 if(a==='camera'){c.hidden=!c.hidden;c.local.getVideoTracks().forEach(t=>t.enabled=!c.hidden)}
 if(a==='speaker'){
  if(window.Native?.audioMode||window.webkit?.messageHandlers?.system){
   c.speaker=!c.speaker;nativeAudio(true,c.speaker);
   toast(c.speaker?'Громкая связь':'Разговорный динамик')
  }else{
   c.silent=!c.silent
  }
 }
 render();attachMedia()
}
window.nativeCallAction=a=>{
 if(a==='accept')acceptCall();
 else if(a==='end')endCall()
};
window.nativeOpenChat=i=>{
 if(account&&people[i])go('chat:'+i,true)
};
function duration(){
 if(!callState?.since)return callState?.phase;
 const sec=Math.floor((Date.now()-callState.since)/1000);
 return [Math.floor(sec/60),sec%60].map(n=>String(n).padStart(2,'0')).join(':')
}
setInterval(()=>{if(callState&&$('.duration'))$('.duration').textContent=duration()},1000);

