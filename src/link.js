let link=null;
const WIFI='Wi-Fi',BLE='Bluetooth';
function nativeCommand(via,cmd,value=''){
 const ios=window.webkit?.messageHandlers?.[via===WIFI?'lan':'ble'];
 const android=window[via===WIFI?'LocalLink':'Radio'];
 if(ios)ios.postMessage({cmd,value});
 else if(android)android.command(cmd,value);
 else return false;
 return true
}
// One outstanding 20-byte ATT frame. Retransmit until acknowledged, including the final frame.
function framePipe(write,deliver,fail){
 let sendId=0,recvId=0,timer,retries=0,total=0;
 const queue=[],parts=[];
 const id=(b,n)=>{b[1]=n>>8;b[2]=n&255};
 function pump(){
  clearTimeout(timer);
  if(!queue.length)return;
  if(++retries>14)return fail();
  timer=setTimeout(pump,650);write(base64(queue[0]))
 }
 function push(text){
  const data=decode(text),start=queue.length;
  if(data.length>8192||start>2048)return fail();
  for(let i=0;i<data.length;i+=16){
   const f=new Uint8Array(20),slice=data.slice(i,i+16);
   f[0]=i+16>=data.length?2:1;
   id(f,sendId++);f[3]=slice.length;f.set(slice,4);queue.push(f)
  }
  if(!start)pump()
 }
 function read(s){
  const f=decode(s);if(f.length!==20)return;
  const n=f[1]*256+f[2];
  if(f[0]===3){
   if(queue[0]&&queue[0][1]===f[1]&&queue[0][2]===f[2]){
    clearTimeout(timer);queue.shift();retries=0;timer=setTimeout(pump,32)
   }
   return
  }
  if(![1,2].includes(f[0])||!f[3]||f[3]>16)return;
  if(n!==recvId&&n!==((recvId+65535)%65536))return;
  const ack=new Uint8Array(20);ack[0]=3;id(ack,n);write(base64(ack));
  if(n!==recvId)return;
  recvId=(recvId+1)%65536;
  total+=f[3];if(total>8192)return fail();
  parts.push(...f.slice(4,4+f[3]));
  if(f[0]===2){deliver(base64(parts));parts.length=0;total=0}
 }
 return {push,read,close(){clearTimeout(timer);queue.length=0}}
}
function disconnect(reason){
 const l=link;if(!l)return;
 link=null;l.pipe.close();clearTimeout(l.timeout);
 nativeCommand(l.via,'stop');
 if(l.i!=null)delete people[l.i].via;
 if(callState)endCall(false);
 if(['near','chat','chats','person','contacts'].includes(page))render();
 if(reason)toast(reason)
}
function pair(via,role,code){
 disconnect();
 const l={via,role,code,nonce:base64(random(16)),state:'search',tx:0,rx:0,incoming:Promise.resolve(),outgoing:Promise.resolve()};
 link=l;
 l.fail=()=>{if(link===l)disconnect('Связь прервалась. Проверьте разрешения и повторите.')};
 const write=v=>{if(link===l)nativeCommand(via,'send',v)};
 const read=v=>{l.incoming=l.incoming.then(()=>receive(l,v)).catch(l.fail)};
 l.pipe=framePipe(write,read,l.fail);
 l.put=via===WIFI?write:l.pipe.push;l.get=via===WIFI?read:l.pipe.read;
 l.timeout=setTimeout(l.fail,150000);
 go('near',true);
 if(!nativeCommand(via,role,code))disconnect('Для связи установите приложение на телефон')
}
function onNative(via,type,data){
 const l=link;if(!l||l.via!==via)return;
 if(type==='error')return l.fail();
 if(type==='ready'&&l.state==='search'){
  l.state='hello';l.put(base64(bytes(JSON.stringify({pub:account.pub,nonce:l.nonce}))));
  if(page==='near')render()
 }else if(type==='data'){if(via===BLE&&data.length!==28)readAudio(l,decode(data)).catch(()=>{});else l.get(data)}
}
window.onLAN=(...a)=>onNative(WIFI,...a);
window.onRadio=(...a)=>onNative(BLE,...a);
function transmit(msg){
 const l=link;if(!l?.keys)return;
 l.outgoing=l.outgoing.then(async()=>{
  if(l!==link)return;
  const data=await encrypt(l.keys.send,{n:l.tx++,msg});
  if(l===link)l.put(data)
 }).catch(l.fail)
}
function confirmPair(){
 if(!link?.keys||link.ok)return;
 link.ok=true;transmit({type:'ok'});shareProfile(link);
 if(page==='near')render()
}
function shareProfile(l){
 if(!l?.ok||!l.otherOK)return;
 const {name,user,bio,pic,cover}=me;
 transmit({type:'profile',name,user,bio,...(l.via===WIFI?{pic,cover}:{})})
}
const allowedPhoto=v=>typeof v==='string'&&v.length<=290000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(v);
function attachPerson(l,m){
 if(typeof m.user!=='string'||!/^[\p{L}\d_]{1,24}$/u.test(m.user))return l.fail();
 let i=people.findIndex(p=>p.pub===l.pub);
 if(i===-1){i=people.length;people.push({pub:l.pub});chats[i]=[]}
 const p=people[i];
 Object.assign(p,{name:String(m.name||m.user).slice(0,26),user:m.user,bio:String(m.bio||'').slice(0,80),via:l.via});
 if(l.via===WIFI)for(const k of ['pic','cover'])p[k]=allowedPhoto(m[k])?m[k]:null;
 const fresh=l.i==null;
 l.i=i;l.state='connected';clearTimeout(l.timeout);
 if(fresh){
  tone('connect');toast('На связи · @'+p.user);
  for(const item of chats[i])if(item[2]&&item[4])forward(i,item)
 }
 persist();
 if(['near','chats','person','contacts'].includes(page))render()
}
async function receive(l,data){
 if(l!==link)return;
 if(!l.keys){
  if(l.state!=='hello'||data.length>512)return l.fail();
  const {pub,nonce}=JSON.parse(str(decode(data)));
  if(pub===account.pub||typeof pub!=='string'||pub.length!==88||typeof nonce!=='string'||nonce.length!==24)return l.fail();
  l.pub=pub;l.keys=await sessionKeys(account,pub,l.nonce,nonce);
  if(l!==link)return;
  l.state='verify';go('near',true);return
 }
 const {n,msg:m}=await decrypt(l.keys.receive,data);
 if(l!==link)return;
 if(n!==l.rx++||!m?.type)return l.fail();
 if(m.type==='ok'){l.otherOK=true;shareProfile(l);return}
 if(!l.ok||!l.otherOK)return l.fail();
 if(m.type==='profile')return attachPerson(l,m);
 const i=l.i;if(i==null)return l.fail();
 if(m.type==='text'){
  if(typeof m.id!=='string'||m.id.length!==24||typeof m.text!=='string'||m.text.length>800)return l.fail();
  if(m.pic&&(!allowedPhoto(m.pic)||l.via!==WIFI))return l.fail();
  if(!chats[i].some(x=>x[5]===m.id)){
   chats[i].push([m.text,time(),false,m.pic||null,false,m.id]);
   bump(i);
   const reading=page==='chat'&&index===i;
   if(!reading)unread[i]=(unread[i]||0)+1;
   await persist();
   tone('receive');notifyDevice(false);
   if(reading||page==='chats')refreshMessage();
   else toast('Сообщение от @'+people[i].user)
  }
  if(l===link)transmit({type:'ack',id:m.id})
 }else if(m.type==='ack'){
  const item=chats[i].find(x=>x[2]&&x[5]===m.id);
  if(item){item[4]=false;persist();if(page==='chat'||page==='chats')refreshMessage()}
 }else await onSignal(i,m)
}
function bump(i){order=[i,...order.filter(x=>x!==i)]}
function forward(i,[text,,out,pic,,id]){
 if(online){if(people[i].net)internetSend(i,{type:'text',id,text,pic},true);return}
 if(link?.i!==i||!out||(pic&&link.via!==WIFI))return;
 transmit({type:'text',id,text,pic})
}
async function sendMessage(text,pic=null){
 const i=index;
 if(people[i].blocked)return toast('Контакт заблокирован');
 if(online&&!people[i].net)return toast('Найдите собеседника по нику или переключитесь на Bluetooth');
 if(pic&&people[i].via===BLE)return toast('Для фото нужно подключиться по Wi-Fi');
 const item=[text,time(),true,pic,true,base64(random(18))];
 chats[i].push(item);bump(i);
 await persist();forward(i,item);if(chats[i].length===1)sendPortrait(i);tone('send');
 if(page==='chat'&&index===i)refreshMessage()
}

