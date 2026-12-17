const $=q=>document.querySelector(q),root=$('.phone');
let me,account,people=[],chats=[],order=[],calls=[],saved=[],unread={},sounds=true;
let localJoin=false;
let page='join',index,draft,via=WIFI,stack=[];
const pages={auth:authScreen,join,chats:chatsPage,contacts,new:contacts,near:nearby,me:()=>profile(true),person:()=>profile(),edit:editor,calls:callsPage,chat,call:callView};
function render(){
 root.innerHTML=`<div class="screen ${page}">${pages[page]()}</div>`;
 if(page==='chat')$('.thread').scrollTop=$('.thread').scrollHeight;
 if(page==='call')attachMedia();if(ws?.ok)$('.mode')?.classList.add('up')
}
function go(route,reset=false){
 if(reset)stack=[];
 else stack.push({page,index});
 const [name,n]=route.split(':');
 page=name;index=Number(n);
 if(page==='edit')draft={...me};
 if(page==='chat'){delete unread[index];persist()}
 render()
}
function backAction(){
 if(page==='auth'&&!$('.shade'))return cancelAuth();
 if($('.shade'))return closeModal();
 if(callState)return endCall();
 if(!account)return;
 const prior=stack.pop()||{page:'chats'};
 page=prior.page;index=prior.index;render()
}
window.backAction=backAction;
function refreshMessage(){
 if(page==='chat'){
  $('.history').innerHTML=chats[index].map(bubble).join('');
  $('.thread').scrollTop=$('.thread').scrollHeight
 }else if(page==='chats')render()
}
function toast(text){
 $('.toast')?.remove();
 const node=document.createElement('div');node.textContent=text;node.className='toast';node.setAttribute('role','status');
 document.body.append(node);requestAnimationFrame(()=>requestAnimationFrame(()=>node.classList.add('show')));
 setTimeout(()=>node.classList.remove('show'),2800);setTimeout(()=>node.remove(),3100)
}
function closeModal(){$('.shade')?.remove();$('.screen')?.removeAttribute('inert')}
function sheet(title,body){
 closeModal();$('.screen').setAttribute('inert','');
 root.insertAdjacentHTML('beforeend',`<div class="shade"><section class="sheet" role="dialog" aria-modal="true" aria-label="${title}"><h2>${title}</h2>${body}${btn('close','Закрыть','big')}</section></div>`);
 $('.sheet input,.sheet button').focus({preventScroll:true})
}
function upload(a){
 const file=document.createElement('input');file.type='file';file.accept='image/jpeg,image/png,image/webp';
 const target=index;
 file.onchange=async()=>{
  if(!file.files[0])return;
  const url=URL.createObjectURL(file.files[0]);
  try{
   const img=new Image();img.src=url;await img.decode();
   const c=document.createElement('canvas'),ratio=Math.min(1,(a==='avatar'?360:920)/Math.max(img.width,img.height));
   c.width=img.width*ratio;c.height=img.height*ratio;c.getContext('2d').drawImage(img,0,0,c.width,c.height);
   let data;
   for(const q of [.81,.65,.48,.3]){data=c.toDataURL('image/jpeg',q);if(allowedPhoto(data))break}
   if(!allowedPhoto(data))return toast('Выберите фото меньшего размера');
   if(a==='attach'){
    if(page==='chat'&&target===index)await sendMessage('Фото',data)
   }else if(page==='edit'){
    Object.assign(draft,Object.fromEntries(new FormData($('.editor'))),{[a==='avatar'?'pic':'cover']:data});render()
   }
  }catch{toast('Не удалось открыть фото')}finally{URL.revokeObjectURL(url)}
 };file.click()
}
async function act(route){
 const [a,arg]=route.split(':'),i=Number(arg);
 closeModal();
 if(tabs.some(t=>t[0]===a))return go(a,true);
 switch(a){
  case 'local':localJoin=true;return render();
  case 'auth':return startAuth();
  case 'cancelAuth':localJoin=false;return cancelAuth();
  case 'refresh':return captchaImage();
  case 'poll':return checkLogin();
  case 'docs':return sheet('nodeshift.pw',legal+btn('support','Поддержка NodeShift','big'));
  case 'support':return openExternal('https://nodeshift.space/');
  case 'mode':return toggleMode();
  case 'notifications':askNotifications();return toast('Уведомления доступны, пока приложение активно');
  case 'erase':return sheet('Удалить данные?','<p>Профиль, ключи и история мессенджера будут удалены без возможности восстановления. Аккаунт Google и NodeShift останется.</p>'+btn('deleteNow','Удалить навсегда','big miss'));
  case 'deleteNow':
   if(session)await api('delete');stopNet();disconnect();await persistence;
   {const req=indexedDB.deleteDatabase('nodeshift-messenger');req.onsuccess=()=>location.reload();req.onerror=()=>toast('Не удалось очистить данные')}return;
  case 'block':await api('block',{pub:people[i].pub,block:!people[i].blocked});people[i].blocked=!people[i].blocked;persist();return render();
  case 'back':return backAction();
  case 'close':return;
  case 'sounds':sounds=!sounds;tone('receive');persist();return render();
  case 'logout':await api('logout');session=null;online=false;stopNet();await persist();go('me',true);return;
  case 'lock':stopNet();disconnect();await keyIO('del');return persistence.then(()=>location.reload());
  case 'via':via=arg;return render();
  case 'host':return pair(via,'host',String(100000+crypto.getRandomValues(new Uint32Array(1))[0]%900000));
  case 'joinCode':return sheet('Код подключения',`<form class="code"><label>${via}<span class="field"><input name="code" placeholder="6 цифр" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required></span></label>${saveBtn('Подключиться')}</form>`);
  case 'confirm':return confirmPair();
  case 'stop':return disconnect();
  case 'privacy':return sheet('Защита сообщений','<p>Профиль и история зашифрованы паролем на этом устройстве. После закрытия приложения хранилище открывается паролем.</p><p>Перед обменом сверяйте символы на обоих телефонах. Ник можно повторить. Для контактов используется ключ устройства.</p><p>Экспериментальная версия без независимого аудита. Не передавайте чувствительные данные.</p>');
  case 'help':if(online)return sheet('Поиск','<p>Введите точное имя из профиля собеседника. Подтверждение кодом не требуется.</p>');return sheet('Подключение','<p>Выберите одинаковый способ связи на двух телефонах. На первом создайте код и введите его на втором.</p><p>Разрешите доступ к устройствам поблизости или к локальной сети. Сверьте символы и нажмите «Совпадают» на обоих экранах.</p><p>Держите приложение открытым. Поддерживается одно соединение.</p>');
  case 'save':if(saved.includes(i))return sheet('Убрать контакт?',btn('remove:'+i,'Убрать из контактов','big miss'));
   saved.push(i);persist();tone('connect');return render();
  case 'remove':saved=saved.filter(n=>n!==i);persist();return render();
  case 'avatar':case 'banner':case 'attach':return upload(a);
  case 'photo':return sheet('Фото',`<img alt="Фото" src="${chats[index][i][3]}" style="width:100%">`);
  case 'audio':case 'video':return dial(i,a==='video');
  case 'end':return endCall();
  case 'accept':return acceptCall();
  case 'camera':case 'mute':case 'speaker':return toggleMedia(a);
  case 'flip':return flipCamera();
  case 'copyHandle':
   if(navigator.clipboard)await navigator.clipboard.writeText('@'+me.user).catch(()=>{});
   return toast('Скопировано: @'+me.user);
  default:if(Object.hasOwn(pages,a))go(route)
 }
}
root.onclick=e=>{
 const b=e.target.closest('[data-act]');
 if(e.target.classList.contains('shade'))return closeModal();
 if(b)act(b.dataset.act).catch(e=>toast(e.message))
};
root.oninput=e=>{
 if(e.target.type!=='search')return;
 const query=e.target.value.trim().toLowerCase().replace(/^@/,'');let count=0;
 root.querySelectorAll('.find').forEach(el=>{
  el.hidden=!el.dataset.q.toLowerCase().includes(query);if(!el.hidden)count++
 });
 $('.empty').hidden=count>0
};
root.onsubmit=async e=>{
 e.preventDefault();const form=e.target,data=Object.fromEntries(new FormData(form));
 if(form.classList.contains('lookup'))return findUser(data.user);
 if(form.classList.contains('authorize'))return beginLogin(data);
 if(form.classList.contains('code'))return pair(via,'join',data.code);
 if(page==='chat'){
  const input=$('.compose input'),txt=input.value.trim();
  if(txt){input.value='';input.focus();await sendMessage(txt)}
  return
 }
 const error=form.querySelector('[role=alert]');
 let user=data.user?.trim().replace(/^@/,'');
 if(user!==undefined&&!/^[\p{L}\d_]{1,24}$/u.test(user)){error.textContent='Используйте буквы, цифры и знак _';return}
 const submit=form.querySelector('.big');submit.disabled=true;
 try{
  if(page==='edit'){
   if(session&&me.user!==user){user=user.toLowerCase();try{await api('rename',{alias:user})}catch(e){error.textContent=e.message;return}}
   me={...draft,name:data.name.trim()||user,user,bio:data.bio.trim()};
   await persist();shareProfile(link);syncPortraits();go('me',true);toast('Изменения сохранены');return
  }
  salt=locked?.salt||base64(random(16));key=await vaultKey(data.pass,salt);
  if(locked){
   const state=await decrypt(key,locked.data);
   ({identity:account,me,saved,people,chats,order,unread,calls,sounds,session,online=false}=state);
   if(online)connectNet();
  }else{
   me={name:user,user,bio:''};account=await identity();await persist()
  }
  await keyIO('set',key);
  go('chats',true);tone('connect');askNotifications()
 }catch{error.textContent=locked?'Неверный пароль или данные недоступны':'Не удалось сохранить профиль. Проверьте доступ к хранилищу.'}
 finally{submit.disabled=false}
};
document.onkeydown=e=>{if(e.key==='Escape')backAction()};
vaultIO().then(async v=>{
 locked=v;
 if(locked){
  const savedKey=await keyIO('get');
  if(savedKey){
   try{
    const state=await decrypt(savedKey,locked.data);
    salt=locked.salt;key=savedKey;
    ({identity:account,me,saved,people,chats,order,unread,calls,sounds,session,online=false}=state);
    if(online)connectNet();
    go('chats',true);askNotifications();return
   }catch{await keyIO('del')}
  }
 }
 render()
}).catch(()=>{root.innerText='Не удалось открыть хранилище устройства.'});

