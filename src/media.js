let audio,callState;
function enableAudio(){
 const Engine=window.AudioContext||window.webkitAudioContext;
 if(!Engine)return;
 audio??=new Engine();
 if(audio.state==='suspended')audio.resume().catch(()=>{})
}
document.addEventListener('pointerdown',enableAudio,{passive:true});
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
function dial(i,video,incoming=false){
 if(people[i].via!==WIFI)return toast('Соедините телефоны через «Рядом» по Wi-Fi');
 if(callState)return;
 const c=callState={i,video,incoming,phase:incoming?'Входящий вызов':'Вызов…',candidates:[],muted:false,hidden:false,silent:false};
 go('call:'+i);
 const ring=()=>tone(incoming?'ring':'dial');
 ring();c.ring=setInterval(ring,2400);
 c.timeout=setTimeout(()=>endCall(true,'Нет ответа'),45000);
 if(!incoming)transmit({type:'invite',video})
}
function endCall(notify=true,reason){
 const c=callState;if(!c)return;
 callState=null;
 if(notify)transmit({type:'bye'});
 clearInterval(c.ring);clearTimeout(c.timeout);
 c.local?.getTracks().forEach(t=>t.stop());c.pc?.close();
 calls.unshift([c.i,c.incoming?(c.since?'Входящий':'Пропущенный'):'Исходящий',time(),c.video]);
 persist();tone('end');backAction();if(reason)toast(reason)
}
async function capture(c){
 clearInterval(c.ring);
 c.phase='Соединение…';render();
 try{
  const stream=await navigator.mediaDevices.getUserMedia({audio:true,video:c.video?{facingMode:'user',width:{ideal:640},height:{ideal:480}}:false});
  if(c!==callState){stream.getTracks().forEach(t=>t.stop());return false}
  c.local=stream;
  const pc=c.pc=new RTCPeerConnection({iceServers:[]});
  stream.getTracks().forEach(t=>pc.addTrack(t,stream));
  pc.onicecandidate=e=>{if(e.candidate&&c===callState)transmit({type:'ice',candidate:e.candidate.toJSON()})};
  pc.ontrack=e=>{if(c===callState){c.remote=e.streams[0];attachMedia()}};
  pc.onconnectionstatechange=()=>{
   if(c!==callState)return;
   if(pc.connectionState==='connected'){
    clearTimeout(c.timeout);c.since=Date.now();tone('connect');render()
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
  if(v.srcObject!==c[id])v.srcObject=c[id];
  v.play().catch(()=>{})
 }
}
async function acceptCall(){
 const c=callState;
 if(c?.incoming&&await capture(c))transmit({type:'accept'})
}
async function onSignal(i,m){
 const c=callState;
 if(m.type==='invite'&&!c)return dial(i,m.video===true,true);
 if(!c||i!==c.i)return;
 if(m.type==='bye')return endCall(false);
 try{
  if(m.type==='accept'&&!c.incoming&&!c.pc){
   if(!await capture(c))return;
   await c.pc.setLocalDescription(await c.pc.createOffer());
   if(c===callState)transmit({type:'offer',sdp:c.pc.localDescription.sdp})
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
    if(c===callState)transmit({type:'answer',sdp:c.pc.localDescription.sdp})
   }
  }
 }catch{if(callState===c)endCall(true,'Не удалось установить звонок')}
}
function toggleMedia(a){
 const c=callState;if(!c?.local)return;
 if(a==='mute'){c.muted=!c.muted;c.local.getAudioTracks().forEach(t=>t.enabled=!c.muted)}
 if(a==='camera'){c.hidden=!c.hidden;c.local.getVideoTracks().forEach(t=>t.enabled=!c.hidden)}
 if(a==='speaker')c.silent=!c.silent;
 render()
}
function duration(){
 if(!callState?.since)return callState?.phase;
 const sec=Math.floor((Date.now()-callState.since)/1000);
 return [Math.floor(sec/60),sec%60].map(n=>String(n).padStart(2,'0')).join(':')
}
setInterval(()=>{if(callState&&$('.duration'))$('.duration').textContent=duration()},1000);

