// 60 ms mono packets fit in one negotiated BLE write. Control frames still use 20 bytes.
const HZ=16000,FRAME=960;
function callPacket(c,m){
 if(c!==callState&&m.type!=='bye')return;
 const packet={...m,cid:c.cid};
 if(c.route===NET)internetSend(c.i,packet);
 else transmit(packet)
}
async function startStream(c){
 if(callState!==c||c.codec)return;
 enableAudio();
 c.codec=new OpusScript(HZ,1,2048,{wasm:false});
 c.codec.setBitrate(c.route===BLE?8000:20000);
 c.codec.encoderCTL(4006,0);
 const src=c.source=audio.createMediaStreamSource(c.local);
 const proc=c.proc=audio.createScriptProcessor(2048,1,1);
 let samples=[],pos=0,seq=0;
 const ratio=audio.sampleRate/HZ;
 proc.onaudioprocess=e=>{
  if(callState!==c)return;
  const input=e.inputBuffer.getChannelData(0);
  for(;pos<input.length;pos+=ratio)samples.push(Math.max(-32768,Math.min(32767,Math.round(input[Math.floor(pos)]*32767))));
  pos-=input.length;
  while(samples.length>=FRAME){
   const pcm=new Int16Array(samples.splice(0,FRAME));
   const data=c.codec.encode(new Uint8Array(pcm.buffer),FRAME);
   if(c.route===NET)callPacket(c,{type:'opus',data:base64(data)});
   else writeAudio(c,data,++seq).catch(()=>{})
  }
 };
 src.connect(proc);proc.connect(audio.destination);
 if(c.video)c.frames=setInterval(()=>{
  const v=$('#local');if(c.hidden||!v?.videoWidth||!ws?.ok||ws.bufferedAmount>180000)return;
  const canvas=c.canvas??=document.createElement('canvas');
  canvas.width=320;canvas.height=Math.round(320*v.videoHeight/v.videoWidth);
  canvas.getContext('2d').drawImage(v,0,0,canvas.width,canvas.height);
  callPacket(c,{type:'frame',data:canvas.toDataURL('image/jpeg',.54)})
 },125);
 clearTimeout(c.timeout);c.since=Date.now();c.last=Date.now();tone('connect');render();
 c.watch=setInterval(()=>{if(Date.now()-c.last>12000)endCall(true,'Нет звука от собеседника. Проверьте соединение.')},2000)
}
function stopStream(c){
 clearInterval(c.frames);clearInterval(c.watch);c.source?.disconnect();
 if(c.proc){c.proc.onaudioprocess=null;c.proc.disconnect()}
 c.codec?.delete();c.codec=null
}
function playPacket(c,data){
 if(c!==callState||!c.codec||!data?.length||data.length>256)return;
 c.last=Date.now();
 if(c.silent)return;
 try{
  const out=c.codec.decode(data);
  const pcm=new Int16Array(out.buffer,out.byteOffset,out.byteLength/2);
  const clip=audio.createBuffer(1,pcm.length,HZ),samples=clip.getChannelData(0);
  for(let n=0;n<pcm.length;n++)samples[n]=pcm[n]/32768;
  if(!c.next||c.next<audio.currentTime||c.next>audio.currentTime+.45)c.next=audio.currentTime+.095;
  const node=audio.createBufferSource();node.buffer=clip;node.connect(audio.destination);node.start(c.next);c.next+=clip.duration
 }catch{}
}
async function writeAudio(c,data,seq){
 const iv=random(12);new DataView(iv.buffer).setUint32(8,seq);
 const box=await subtle.encrypt({name:'AES-GCM',iv,additionalData:bytes(c.cid)},link.keys.send,data);
 const packet=new Uint8Array(13+box.byteLength);packet[0]=4;packet.set(iv,1);packet.set(new Uint8Array(box),13);
 if(c===callState)nativeCommand(BLE,'send',base64(packet))
}
async function readAudio(l,packet){
 const c=callState;if(c?.route!==BLE||!l.keys||packet.length!==89||packet[0]!==4)return;
 const iv=packet.slice(1,13),seq=new DataView(iv.buffer).getUint32(8);
 if(seq<=(c.rx||0))return;
 const data=await subtle.decrypt({name:'AES-GCM',iv,additionalData:bytes(c.cid)},l.keys.receive,packet.slice(13));
 if(seq>(c.rx||0)){c.rx=seq;playPacket(c,new Uint8Array(data))}
}
