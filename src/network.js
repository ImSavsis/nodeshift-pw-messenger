const API='https://i.savsis.xyz/messenger/',NET='Интернет';
let online=false,ws,session,login,retryTimer,netRx=Promise.resolve(),netTx=Promise.resolve(),audioRx=Promise.resolve(),audioTx=Promise.resolve();
const hex=v=>Array.from(new Uint8Array(v),n=>n.toString(16).padStart(2,'0')).join('');
const validAlias=v=>/^[a-z][a-z0-9_]{2,23}$/.test(v);
function openExternal(url){
 if(window.Native)window.Native.open(url);
 else if(window.webkit?.messageHandlers?.system)window.webkit.messageHandlers.system.postMessage({url});
 else window.open(url,'_blank','noopener')
}
const iosReqs=new Map();
let iosReqId=0;
window._iosApi=(id,status,text,err)=>{
 const p=iosReqs.get(id);if(!p)return;
 iosReqs.delete(id);
 if(err)p.reject(Error(err));
 else p.resolve({ok:status>=200&&status<300,status,text})
};
async function api(route,body={}){
 const payload=session?{...body,_t:session.token}:body;
 let res;
 if(window.webkit?.messageHandlers?.system){
  const id=String(++iosReqId);
  res=await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{iosReqs.delete(id);reject(Error('Сервер не отвечает. Попробуйте ещё раз.'))},15000);
   iosReqs.set(id,{resolve:v=>{clearTimeout(timer);resolve(v)},reject:e=>{clearTimeout(timer);reject(e)}});
   window.webkit.messageHandlers.system.postMessage({action:'api',id,url:API+route,body:JSON.stringify(payload),token:session?.token||''})
  }).catch(err=>{
   throw Error(err?.message?.startsWith('Сервер')?err.message:'Сервер недоступен. Проверьте интернет.')
  });
 }else{
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);
  let response;
  try{
   response=await fetch(API+route,{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify(payload),signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer'})
  }catch(err){
   if(err?.name==='AbortError')throw Error('Сервер не отвечает. Попробуйте ещё раз.');
   if(typeof navigator!=='undefined'&&navigator.onLine===false)throw Error('Нет подключения к интернету.');
   throw Error('Сервер недоступен. Проверьте интернет.')
  }finally{clearTimeout(timeout)}
  res={ok:response.ok,status:response.status,text:await response.text()}
 }
 let result={};
 try{result=JSON.parse(res.text)}catch{}
 if(result.taken)return result;
 if(!res.ok){
  const e=Error(result.error||(res.status===429?'Слишком много попыток. Подождите минуту.':'Ошибка сервера ('+res.status+')'));
  e.status=res.status;
  throw e
 }
 return result
}
function authScreen(){
 const alias=me?.user||login?.alias||'';
 if(login?.state&&!login.taken)return `<div class="scroll inset join"><img src="${mark}" width="78" height="78" alt=""><h2>Вход в браузере</h2><p>Выберите Google-аккаунт в браузере и вернитесь сюда. Пароль Google остаётся в браузере.</p>${btn('poll','Проверить вход','big primary')}${btn('cancelAuth','Отмена','big')}</div>`;
 return `<form class="scroll inset join authorize"><img src="${mark}" width="68" height="68" alt=""><h2>${login?.taken?'Имя занято':'Вход через Google'}</h2>
 <p>${login?.taken?'Выберите другой юзернейм.':'NodeShift откроет браузер. Для нового профиля выберите имя для поиска.'}</p>
 ${userField(alias)}<small>3–24 символа · латиница, цифры и _</small>
 ${!account&&!login?.taken?'<label>Пароль для чатов на этом телефоне<span class="field"><input type="password" name="pass" autocomplete="new-password" placeholder="Не короче 8 символов" required minlength="8"></span></label>':''}
 ${login?.taken?'':`<div class="captcha">${login?.image?`<img src="data:image/svg+xml;base64,${login.image}" alt="Пять цифр на картинке" width="185" height="65">`:'Проверка…'}${ic('refresh','rotate-ccw','Обновить картинку')}</div>
 <label>Цифры с картинки<span class="field"><input name="answer" pattern="[0-9]{5}" inputmode="numeric" maxlength="5" required></span></label>
 <label class="agree"><input type="checkbox" required>Принимаю условия использования</label>
 <label class="agree"><input type="checkbox" required>Согласен на обработку данных для входа, поиска по нику и общения</label>
 ${btn('docs','Условия и конфиденциальность','skip')}`}
 ${saveBtn('Продолжить')}${btn('cancelAuth','Назад','skip')}</form>`
}
async function captchaImage(){
 try{
  const c=await api('captcha');if(page!=='auth'||login?.state)return;
  login=c;const area=$('.captcha');if(area)area.innerHTML=`<img src="data:image/svg+xml;base64,${c.image}" width="185" height="65" alt="Пять цифр на картинке">`+ic('refresh','rotate-ccw','Обновить картинку')
 }catch(e){toast(e.message)}
}
function startAuth(){
 login={};go('auth');captchaImage()
}
function cancelAuth(){
 login=null;if(account)go('me',true);else go('join',true)
}
async function beginLogin(data){
 const alias=data.user.toLowerCase().trim().replace(/^@/,'');
 if(!validAlias(alias))return toast('Начните имя с латинской буквы. Длина от 3 до 24.');
 if(login?.taken){login.alias=alias;login.taken=false;return checkLogin()}
 if(!login?.id)return captchaImage();
 const f=login;
 try{
  const id=account||await identity(),verifier=hex(random(32));
  const challenge=hex(await subtle.digest('SHA-256',bytes(verifier)));
  const result=await api('oauth/start',{pub:id.pub,id:f.id,answer:data.answer,challenge,consent:'v2'});
  if(login!==f||page!=='auth')return;
  login={...result,verifier,alias,id,pass:data.pass,until:Date.now()+300000};
  render();openExternal(API+'oauth/open?state='+login.state);setTimeout(checkLogin,1400)
 }catch(e){toast(e.message);if(e.status!==429)captchaImage()}
}
async function checkLogin(){
 const f=login;
 if(!f?.state||f.busy||f.taken||page!=='auth')return;
 if(Date.now()>f.until){cancelAuth();toast('Время входа истекло');return}
 f.busy=true;
 try{
  const r=await api('oauth/finish',{state:f.state,verifier:f.verifier,alias:f.alias});
  if(login!==f||page!=='auth')return;
  if(r.wait){setTimeout(checkLogin,2400);return}
  if(r.taken){f.taken=true;render();return}
  if(!account){
   salt=base64(random(16));key=await vaultKey(f.pass,salt);account=f.id;me={name:r.alias,user:r.alias,bio:''}
  }
  me.user=r.alias;session=r;login=null;disconnect();online=true;await persist();await keyIO('set',key);askNotifications();go('chats',true);connectNet()
 }catch(e){toast(e.message);if(login===f)cancelAuth()}finally{f.busy=false}
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden){checkLogin();if(online&&!ws)connectNet()}});
window.addEventListener('online',()=>{if(online&&!ws)connectNet()});
function stopNet(){
 clearTimeout(retryTimer);const old=ws;ws=null;old?.close();
 for(const p of people)if(p.via===NET)delete p.via
}
function toggleMode(){
 if(!online&&!session)return startAuth();
 online=!online;
 if(online){disconnect();connectNet()}else{stopNet();via=BLE}
 persist();go(online?'chats':'near',true)
}
function modeButton(){
 const label=online?(ws?.ok?'Интернет':'Сеть…'):'Рядом';
 return btn('mode',I(online?'wifi':'bluetooth',17)+label,'mode'+(online&&ws?.ok?' up':online?' connecting':''),online?'Переключиться на режим рядом (Bluetooth/Wi-Fi)':'Переключиться на интернет')
}
function netPerson(pub,alias){
 let i=people.findIndex(p=>p.pub===pub);
 if(i===-1){
  i=people.length;people.push({pub,name:alias,user:alias,bio:''});chats[i]=[]
 }
 Object.assign(people[i],{user:alias,net:alias,via:NET});return i
}
async function findUser(name){
 const alias=name.toLowerCase().trim().replace(/^@/,'');
 try{
  const result=await api('find',{alias});
  if(!online)return;
  const i=netPerson(result.pub,result.alias);persist();go('person:'+i)
 }catch(e){toast(e.message)}
}
function onlinePage(){
 return head('Поиск',ic('help','info','Как найти человека'))+`<div class="scroll inset"><form class="lookup">${userField('')}${saveBtn('Найти по нику')}</form>
 <p class="muted">Введите точный юзернейм. Для переписки и звонков код подключения не нужен.</p>
 <h3>Контакты</h3>${saved.filter(i=>people[i].net).map(i=>btn('person:'+i,ava(people[i],50)+`<span class="copy">${rowName(i)}</span>`,'row')).join('')||'<p class="muted">Здесь будут сохранённые профили.</p>'}
 </div>`+nav('near')
}
function connectNet(){
 if(!session||!online||ws)return;
 const socket=ws=new WebSocket(API.replace('https:','wss:')+'live');
 socket.onopen=()=>socket.send(JSON.stringify({token:session.token}));
 socket.onmessage=e=>{
  if(ws!==socket)return;
  let packet;
  try{packet=JSON.parse(e.data)}catch{return}
  if(packet.type==='ready'){
   socket.ok=true;
   for(let i=0;i<people.length;i++)if(people[i].net){
    people[i].via=NET;
    for(const m of chats[i])if(m[2]&&m[4]===true)forward(i,m)
   }
   const indicator=$('.mode');
   if(indicator){indicator.classList.add('up');indicator.classList.remove('connecting');indicator.lastChild.textContent='Интернет'}
   if(page==='chat'&&!$('.compose input')?.value)render();
   return
  }
  if(packet.type==='stored'&&typeof packet.mid==='string'){
   for(let i=0;i<chats.length;i++){
    const item=chats[i]?.find(x=>x[2]&&x[5]===packet.mid);
    if(item&&item[4]===true){item[4]='sent';persist();if(page==='chat'||page==='chats')refreshMessage();break}
   }
   return
  }
  if(packet.type==='missing'){refreshMissing(packet.dest);return}
  if(packet.type==='offline'){if(callState&&people[callState.i]?.pub===packet.dest)endCall(false,'Пользователь не в сети');return}
  if(packet.type==='full')return toast('Очередь заполнена. Повторите позже.');
  // Ephemeral packets (audio/video frames, call signaling) run without blocking behind persistent messages
  if(!packet.id){
   audioRx=audioRx.then(async()=>{if(ws===socket)await readNet(packet)}).catch(()=>{});
   return
  }
  netRx=netRx.then(async()=>{
   if(ws!==socket)return;
   await readNet(packet)
  }).catch(()=>toast('Не удалось открыть входящее сообщение'))
 };
 socket.onclose=e=>{
  if(ws!==socket)return;
  ws=null;
  const indicator=$('.mode');
  if(indicator){indicator.classList.remove('up');if(online){indicator.classList.add('connecting');indicator.lastChild.textContent='Сеть…'}}
  if(callState)endCall(false,'Связь прервалась');
  if(e.code===4001){session=null;online=false;stopNet();persist();go('me',true);toast('Сеанс завершён. Повторите вход.');return}
  if(online)retryTimer=setTimeout(connectNet,2500+Math.random()*1200)
 }
}
const refreshing=new Set();
async function refreshMissing(dest){
 if(refreshing.has(dest))return;
 const idx=people.findIndex(p=>p.pub===dest);
 const p=people[idx];
 const raw=p&&(p.net||p.user);
 const alias=typeof raw==='string'?raw.toLowerCase().trim().replace(/^@/,''):'';
 const notifyMissing=msg=>{
  if(callState&&(callState.i===idx||people[callState.i]?.pub===dest))endCall(false,msg);
  else toast(msg)
 };
 if(!p||!validAlias(alias))return notifyMissing('Пользователь сменил устройство. Найдите его заново.');
 refreshing.add(dest);
 try{
  const result=await api('find',{alias});
  if(!account||!key||people[idx]!==p)return;
  if(result?.pub&&result.pub!==dest){
   const nextAlias=result.alias||alias;
   p.pub=result.pub;p.net=nextAlias;p.user=nextAlias;
   if(online&&ws?.ok)p.via=NET;
   pairKeys.delete(dest);portraitSent.delete(dest);
   const msg='Ключ @'+nextAlias+' обновлён. Повторите звонок.';
   if(callState&&(callState.i===idx||people[callState.i]?.pub===dest))endCall(false,msg);
   else{await persist();toast(msg)}
   if(online&&ws?.ok)for(const m of chats[idx]||[])if(m[2]&&m[4])forward(idx,m);
   return
  }
  notifyMissing('Пользователь сменил устройство. Найдите его заново.')
 }catch{
  notifyMissing('Пользователь сменил устройство. Найдите его заново.')
 }finally{
  refreshing.delete(dest)
 }
}
const pairKeys=new Map(),portraitSent=new Set();
async function peerKeys(pub){
 if(!pairKeys.has(pub))pairKeys.set(pub,sessionKeys(account,pub,'internet','v2'));
 return pairKeys.get(pub)
}
function internetSend(i,m,save=false){
 const socket=ws,p=people[i];
 if(!socket?.ok||!p?.net||p.blocked)return;
 if(m.type==='opus'){
  if(socket.bufferedAmount>180000)return;
  audioTx=audioTx.then(async()=>{
   if(socket!==ws||socket.readyState!==1)return;
   const keys=await peerKeys(p.pub);
   const envelope={...m,at:Date.now(),nonce:base64(random(16))};
   const box=await encrypt(keys.send,envelope);
   if(socket===ws&&socket.readyState===1)socket.send(JSON.stringify({dest:p.pub,box,save:false}))
  }).catch(()=>{});
  return
 }
 if(m.type==='frame'){
  if(socket.bufferedAmount>64000)return;
  (async()=>{
   if(socket!==ws||socket.readyState!==1)return;
   const keys=await peerKeys(p.pub);
   const envelope={...m,at:Date.now(),nonce:base64(random(16))};
   const box=await encrypt(keys.send,envelope);
   if(socket===ws&&socket.readyState===1&&socket.bufferedAmount<=128000)socket.send(JSON.stringify({dest:p.pub,box,save:false}))
  })().catch(()=>{});
  return
 }
 netTx=netTx.then(async()=>{
  if(socket!==ws)return;
  const keys=await peerKeys(p.pub);
  const envelope={...m,at:Date.now(),nonce:base64(random(16))};
  if(m.type==='text'||m.type==='invite')Object.assign(envelope,{name:me.name,bio:me.bio});
  const box=await encrypt(keys.send,envelope);
  if(socket===ws&&socket.readyState===1)socket.send(JSON.stringify({dest:p.pub,box,save,...(m.type==='text'&&m.id?{mid:m.id}:{})}))
 }).catch(()=>toast('Отправка отложена'))
}
const seen=new Set();
async function readNet({sender,alias,box,id}){
 if(!validAlias(alias)||typeof box!=='string')return;
 const keys=await peerKeys(sender),m=await decrypt(keys.receive,box);
 if(!online||!m.nonce)return; if(seen.has(m.nonce)){if(id&&ws?.readyState===1)ws.send(JSON.stringify({received:id}));return}
 seen.add(m.nonce);if(seen.size>6000)seen.delete(seen.values().next().value);
 if(!['text','ack','profile'].includes(m.type)&&Math.abs(Date.now()-m.at)>90000)return;
 if(!['text','invite','profile'].includes(m.type)&&!people.some(p=>p.pub===sender))return;
 const i=netPerson(sender,alias),p=people[i];if(p.blocked)return;
 if(typeof m.name==='string'){p.name=m.name.slice(0,26);p.bio=String(m.bio||'').slice(0,80)}
 if(m.type==='text'){
  if(typeof m.text!=='string'||m.text.length>800||typeof m.id!=='string'||m.id.length!==24||(m.pic&&!allowedPhoto(m.pic)))return;
  if(!chats[i].some(x=>x[5]===m.id)){
   chats[i].push([m.text,time(),false,m.pic||null,false,m.id]);bump(i);
   const reading=page==='chat'&&index===i;
   if(!reading)unread[i]=(unread[i]||0)+1;
   await persist();tone('receive');notifyMessage(i,m.text,!!m.pic);
   if(reading||page==='chats')refreshMessage();else toast('Сообщение от @'+alias)
  }
  internetSend(i,{type:'ack',id:m.id},true);
  sendPortrait(i)
 }else if(m.type==='ack'){
  const item=chats[i].find(x=>x[2]&&x[5]===m.id);
  if(item&&item[4]){item[4]=false;await persist();if(page==='chat'||page==='chats')refreshMessage()}
 }else if(m.type==='profile'){
  if('pic' in m)p.pic=allowedPhoto(m.pic)?m.pic:null;
  if('cover' in m)p.cover=allowedPhoto(m.cover)?m.cover:null;
  persist();
  if(['person','chats','contacts','calls','near'].includes(page))render();
  if(page==='chat'&&index===i){const av=document.querySelector('.who .ava');if(av)av.outerHTML=ava(p,43)}
  if(page==='call'&&callState?.i===i){const av=document.querySelector('.sound .ava');if(av)av.outerHTML=ava(p,154)}
 }else if(m.type==='invite'||callState?.i===i){
  if(m.type==='invite')sendPortrait(i);
  await onSignal(i,m)
 }
 if(id&&ws?.readyState===1)ws.send(JSON.stringify({received:id}))
}
function sendPortrait(i,force=false){
 const p=people[i];
 if(!online||!ws?.ok||!p?.net||p.blocked)return;
 if(!force&&portraitSent.has(p.pub))return;
 portraitSent.add(p.pub);
 if(me.pic||force)internetSend(i,{type:'profile',name:me.name,bio:me.bio,pic:me.pic||null},true);
 if(me.cover||force)internetSend(i,{type:'profile',cover:me.cover||null},true)
}
function syncPortraits(){
 portraitSent.clear();
 if(!online||!ws?.ok)return;
 for(let i=0;i<people.length;i++)if(people[i]?.net)sendPortrait(i,true)
}
function askNotifications(){
 if(window.Native?.notifications)window.Native.notifications();
 else if(window.webkit?.messageHandlers?.system)window.webkit.messageHandlers.system.postMessage({action:'allow'});
 else if(typeof Notification!=='undefined'&&Notification.permission==='default')Notification.requestPermission().catch(()=>{})
}
function notifyMessage(i,text,hasPic=false){
 const p=people[i];
 const who=p?.name||('@'+(p?.user||'nodeshift.pw'));
 const body=hasPic&&(!text||text==='Фото')?'📷 Фото':String(text||'Новое сообщение').slice(0,120);
 if(window.Native?.messageNotice)window.Native.messageNotice(i,who,body);
 else if(window.webkit?.messageHandlers?.system)window.webkit.messageHandlers.system.postMessage({action:'msgNotice',peer:String(i),who,text:body});
 else if(typeof Notification!=='undefined'&&Notification.permission==='granted'&&document.hidden){
  try{const n=new Notification(who,{body});n.onclick=()=>{window.focus();window.nativeOpenChat?.(i)}}catch{}
 }
}
function notifyCall(state,i,video=false){
 const p=i!=null?people[i]:null;
 const who=p?.name||(p?.user?'@'+p.user:'Собеседник');
 if(window.Native?.callNotice)window.Native.callNotice(state,who,!!video);
 else if(window.webkit?.messageHandlers?.system)window.webkit.messageHandlers.system.postMessage({action:'callNotice',state,who,video:video?'1':'0'});
 else if(state==='ring'&&typeof Notification!=='undefined'&&Notification.permission==='granted'&&document.hidden){
  try{const n=new Notification(who,{body:video?'Входящий видеозвонок':'Входящий аудиозвонок'});n.onclick=()=>window.focus()}catch{}
 }
}
function notifyDevice(incoming){
 if(incoming)notifyCall('ring',callState?.i,callState?.video);
 else notifyMessage(0,'nodeshift.pw','Новое сообщение')
}


