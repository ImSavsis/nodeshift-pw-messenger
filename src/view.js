const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const I=(k,w=22)=>`<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[k]}</svg>`;
const btn=(a,t,c='',label='')=>`<button type="button" class="${c}" data-act="${a}" ${label?'aria-label="'+esc(label)+'"':''}>${t}</button>`;
const ic=(a,k,label,c='round',w=21)=>btn(a,I(k,w),c,label);
const ava=(p,size=52,dot=false)=>`<span class="ava ${dot&&p.via?'online':''}" style="--size:${size}px">${photo(p.pic,p.name)}</span>`;
const back=()=>ic('back','chevron-left','Назад','plain',26);
const tabs=[['chats','message-circle','Чаты'],['near','radio','Рядом'],['calls','phone','Звонки'],['me','user-round','Профиль']];
const nav=active=>`<nav class="tabs">${tabs.map(([a,k,n])=>btn(a,I(online&&a==='near'?'search':k,23)+(online&&a==='near'?'Поиск':n),a===active?'on':'')).join('')}</nav>`;
const head=(title,extra='')=>`<div class="head"><h1>${title}</h1>${extra}</div>`;
const line=(a,k,t,detail='')=>btn(a,I(k)+`<span>${t}</span><small>${detail}</small>`+I('chevron-right',17),'line');
const time=()=>new Date().toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'});
const device=(k)=>k===NET?'globe':k==='Wi-Fi'?'wifi':'bluetooth';
const search=(text)=>`<label class="search">${I('search',20)}<input aria-label="${text}" type="search" placeholder="${text}" autocapitalize="none" autocomplete="off"></label>`;
const rowName=(i)=>`<b>${esc(people[i].name)}</b><small>@${people[i].user}</small>`;
function chatRow(i){
 const p=people[i], [txt,t,out,media,pending]=chats[i].at(-1);
 const markIcon=out?(pending===true?I('clock-3',16):pending==='sent'?I('check',17):I('check-check',17)):'';
 return `<div class="row find" data-q="${esc(p.name)} ${p.user} ${esc(txt)}">${btn('person:'+i,ava(p,56,true),'face','Профиль '+p.name)}
 ${btn('chat:'+i,`<span class="copy"><b>${esc(p.name)}</b><small>${pending===true?I('clock-3',15)+' Отправка · ':out?'Вы: ':''}${media?I('image',15)+' ':''}${esc(txt)}</small></span><span class="meta"><time>${t}</time>${unread[i]?'<em>'+unread[i]+'</em>':markIcon}</span>`,'rowbody')}</div>`
}
const userField=value=>`<label>Юзернейм<span class="field"><span>@</span><input name="user" aria-label="Юзернейм" value="${esc(value)}" placeholder="ваше_имя" maxlength="24" autocorrect="off" autocapitalize="none" spellcheck="false" autocomplete="off" required></span></label>`;
const saveBtn=t=>`<small role="alert"></small><button class="primary big">${t}${I('arrow-right',20)}</button>`;
function editor(d=draft){
 return `<div class="top">${back()}<h2>Мой профиль</h2></div><form class="scroll editor"><div class="cover">${photo(d.cover,'Обложка')}<div>${ic('banner','camera','Изменить баннер')}</div></div>
 ${btn('avatar',ava(d,100)+I('camera',22),'editAva','Изменить фото')}<div class="inset">
 <label>Имя<span class="field"><input name="name" maxlength="26" value="${esc(d.name)}" required></span></label>${userField(d.user)}<label>О себе<span class="field"><input name="bio" maxlength="80" value="${esc(d.bio)}"></span></label>${saveBtn('Сохранить')}</div></form>`
}
function callsPage(){
 return head('Звонки',ic('contacts','users-round','Контакты'))+`<div class="scroll inset">${search('Найти звонок')}${calls.map(([i,kind,t,v])=>`<div class="row find" data-q="${esc(people[i].name)} ${people[i].user}">${btn('person:'+i,ava(people[i],52,true)+`<span class="copy"><b>${esc(people[i].name)}</b><small class="${kind==='Пропущенный'?'miss':''}">${I('phone-'+({Исходящий:'outgoing',Пропущенный:'missed',Входящий:'incoming'})[kind],15)} ${kind}</small></span>`,'who')}<time>${t}</time>${ic((v?'video:':'audio:')+i,v?'video':'phone','Повторить звонок','plain')}</div>`).join('')}<p class="empty" ${calls.length?"hidden":""}>Здесь появятся ваши звонки</p></div>`+nav('calls')
}
function photo(pic,alt,c=''){
 const style=allowedPhoto(pic)?`style="background-image:url('${pic}')"`:'';
 return `<span role="img" aria-label="${esc(alt)}" class="photo ${c}" ${style}>${style?'':c==='banner'?'':esc(Array.from(alt||'?')[0].toUpperCase())}</span>`
}
function join(){
 if(!locked&&!localJoin)return `<div class="scroll inset join welcome"><img alt="NodeShift" src="${mark}" width="88" height="88"><h1>nodeshift.pw</h1><p>Общайтесь через интернет или напрямую, когда вы рядом.</p><div class="welcomeActions">${btn('auth','Войти через Google '+I('arrow-right'),'big primary')}${btn('local',I('bluetooth')+'Без интернета','big')}${btn('docs','Условия и конфиденциальность','skip')}</div></div>`;

 return `<form class="scroll inset join"><img alt="NodeShift" src="${mark}" width="88" height="88"><h1>nodeshift.pw</h1>
 <p>${locked?'Введите пароль, чтобы открыть чаты.':'Для общения рядом.<br>Даже без интернета.'}</p>
 ${locked?'':userField('')}
 <label>${locked?'Пароль':'Придумайте пароль'}<span class="field"><input type="password" name="pass" autocomplete="${locked?'current-password':'new-password'}" placeholder="Минимум 8 символов" required minlength="8"></span></label>
 ${locked?'':'<small>Профиль и чаты хранятся на телефоне. Восстановить их без пароля нельзя.</small>'}
 ${saveBtn(locked?'Открыть':'Создать профиль')}${locked?'':btn('cancelAuth','Назад','skip')}${btn('docs','Условия и конфиденциальность','skip')}</form>`
}
function chatsPage(){
 return head('Чаты',modeButton()+ic('contacts','users-round','Контакты')+ic('new','square-pen','Написать','round primary'))+
 `<div class="scroll inset">${order.length?search('Поиск по чатам'):''}<div class="list">${order.map(chatRow).join('')}</div>
 ${!order.length&&online?`<div class="intro">${I('search',46)}<h2>Первый разговор</h2><p>Найдите собеседника по @имени, чтобы написать или позвонить.</p>${btn('near','Найти по нику','big primary')}</div>`:!order.length?`<div class="intro">${I('radio',54)}<h2>${link?.i!=null?'Связь установлена':'Первый разговор'}</h2><p>${link?.i!=null?'Напишите @'+people[link.i].user:'Откройте «Рядом» на двух телефонах. Один создаёт код, второй его вводит.'}</p>${btn(link?.i!=null?'chat:'+link.i:'near',link?.i!=null?'Написать':'Подключиться','big primary')}</div>`:''}
 <p class="empty" hidden>Ничего не найдено</p></div>`+nav('chats')
}
function nearby(){
 if(online)return onlinePage();
 const l=link,i=l?.i,ready=i!=null,p=people[i];
 const radar=`<div class="radar ${l&&!ready?'scanning':''}"><svg viewBox="0 0 360 308" aria-hidden="true">${[55,100,145,190].map((r,j)=>`<circle cx="180" cy="154" r="${r}" fill="none" stroke="currentColor" stroke-width="1.7" opacity="${[.76,.58,.4,.21][j]}" stroke-dasharray=".1 5" stroke-linecap="round"/>`).join('')}</svg>
 ${btn('me',ava(me,72),'pin self','Мой профиль')}
 ${ready?btn('person:'+i,ava(p,54),'pin pin0',p.name):''}</div>`;
 const controls=`<div class="pick">${[WIFI,BLE].map(v=>btn('via:'+v,I(device(v),18)+v,via===v?'primary':'')).join('')}</div>
 <p>${via===WIFI?'Для чата, фото и звонков подключитесь к одной сети Wi-Fi. Интернет не нужен.':'Для переписки включите Bluetooth на обоих телефонах и держите приложение открытым.'}</p>
 ${btn('host','Создать код','big primary')}${btn('joinCode','Ввести код','big')}`;
 let body=controls;
 if(ready)body=`<h3>На связи</h3>${btn('person:'+i,ava(p,50)+`<span class="copy">${rowName(i)}</span><span class="via">${I(device(l.via),17)}${l.via}</span>`,'row')}${btn('chat:'+i,'Написать','big primary')}`;
 else if(l?.keys)body=`<h3>Сверьте символы</h3><strong>${l.keys.code}</strong><p>${l.ok?'Ждём подтверждения на втором телефоне':'Подтвердите, только если все символы на обоих экранах совпадают.'}</p>${l.ok?'':btn('confirm','Совпадают','big primary')}`;
 else if(l)body=`<h3>${l.via}</h3><strong>${l.code}</strong><p>${l.state==='hello'?'Проверяем соединение…':l.role==='host'?'Введите код на другом телефоне в разделе «Рядом» через '+l.via:'Ищем второй телефон…'}</p>`;
 return head('Рядом',modeButton()+ic('help','info','Как подключиться'))+`<div class="scroll"><div>${radar}</div><div class="inset setup">${body}${l?btn('stop',ready?'Отключиться':'Отменить','big'):''}</div></div>`+nav('near')
}
function contacts(){
 const ids=page==='new'?[...new Set([...saved,...people.map((_,i)=>i)])]:saved;
 return `<div class="top">${back()}<h2>${page==='new'?'Новый чат':'Контакты'}</h2>${ic('near','radio','Люди рядом','plain')}</div><div class="scroll inset">${search('Имя или @юзернейм')}${ids.map(i=>`<div class="find" data-q="${esc(people[i].name)} @${people[i].user}">${btn((page==='new'?'chat:':'person:')+i,ava(people[i],50,true)+`<span class="copy">${rowName(i)}</span>`+I('chevron-right',18),'row')}</div>`).join('')}<p class="empty" ${ids.length?'hidden':''}>Здесь пока никого нет</p>${line('near','radio','Подключиться рядом')}</div>`
}
function profile(own=false){
 const i=index,p=own?me:people[i],has=saved.includes(i);
 const action=(a,k,t)=>btn(a+':'+i,I(k,23)+t,'action');
 return `<div class="scroll profile"><div class="cover">${photo(p.cover,'Баннер','banner')}<div>${own?ic('edit','pencil','Изменить профиль'):ic('back','chevron-left','Назад')}</div></div>
 ${ava(p,108)}<h2>${esc(p.name)}</h2>${own?btn('copyHandle','@'+esc(p.user),'handle copyable','Скопировать юзернейм'):`<div class="handle">@${esc(p.user)}</div>`}
 <p>${esc(p.bio)}</p><div class="inset">
 ${own?line('contacts','users-round','Контакты',saved.length)+line('sounds',sounds?'volume-2':'volume-x','Звуки',sounds?'Вкл':'Выкл')+line('privacy','shield-check','Защита сообщений')+line('notifications','bell','Уведомления')+line('docs','info','Условия и данные')+line('mode','globe',online?'Перейти на Bluetooth':session?'Перейти в интернет':'Войти через Google')+line('lock','lock-keyhole','Заблокировать')+(session?line('logout','user-round','Выйти из сети'):'')+line('erase','x',session?'Удалить аккаунт':'Удалить локальный профиль'):
 `<div class="actions">${action('chat','message-circle','Написать')}${action('audio','phone','Звонок')}${action('video','video','Видео')}</div>
 ${line('save:'+i,has?'bookmark-check':'bookmark',has?'В контактах':'Сохранить контакт')+(p.net&&session?line('block:'+i,'user-round',p.blocked?'Разблокировать':'Заблокировать'):'')+line('near',p.via?device(p.via):'wifi-off','Связь',p.via||'Вне зоны')+line('privacy','lock-keyhole','Защита сообщений')}`}</div></div>${own?nav('me'):''}`
}
function bubble([txt,t,out,media,pending],n){
 const icon=out?I(pending===true?'clock-3':pending==='sent'?'check':'check-check',15):'';
 return `<div class="bubble ${out?'out':''} ${media?'withPhoto':''}">${media?btn('photo:'+n,photo(media,'Фото'),'attachment'):''}<div class="message">${esc(txt)}<time>${pending===true?'Отправка':t} ${icon}</time></div></div>`
}
function chat(){
 const i=index,p=people[i];
 return `<div class="top chatTop">${back()}${btn('person:'+i,ava(p,43)+`<span class="copy"><b>${esc(p.name)}</b><small>${p.via===NET?'Интернет':p.via?'Рядом · '+p.via:online&&p.net?'Офлайн · доставится при входе':'Нет связи'}</small></span>`,'who')}
 ${ic('audio:'+i,'phone','Позвонить','plain')+ic('video:'+i,'video','Видеозвонок','plain',24)}</div>
 <div class="scroll thread">${btn('privacy',I('lock-keyhole',14)+'Сквозное шифрование','lock')}<div class="history">${chats[i].map(bubble).join('')}</div></div>
 ${!p.via&&!(online&&p.net)?btn('near','В очереди до подключения · Рядом','note'):''}
 <form class="compose">${ic('attach','plus','Добавить фото')}<input placeholder="Сообщение" aria-label="Сообщение" autocomplete="off" maxlength="800" enterkeyhint="send"><button aria-label="Отправить" class="round primary">${I('arrow-up')}</button></form>`
}
function callBtn(a,k,label,cls='round',w=25){
 return `<div class="callCtl">${ic(a,k,label,cls,w)}<span>${label}</span></div>`
}
function callView(){
 const c=callState,p=people[c.i],live=c.video&&(c.remote||c.picture);
 const hasNativeAudio=!!(window.Native?.audioMode||window.webkit?.messageHandlers?.system);
 const spkIcon=hasNativeAudio?(c.speaker?'volume-2':'phone'):(c.silent?'volume-x':'volume-2');
 const spkCls=hasNativeAudio?(c.speaker?'round primary':'round'):(c.silent?'round primary':'round');
 const spkLabel=hasNativeAudio?(c.speaker?'Динамик':'Телефон'):'Звук';
 const incomingRing=c.incoming&&!c.local&&c.phase==='Входящий вызов';
 return `<div class="conversation ${live?'live':''}"><video autoplay playsinline id="remote" class="stream" ${live&&!c.picture?'':'hidden'}></video>
 ${c.picture?`<img id="picture" alt="Видеозвонок" class="stream" src="${c.picture}">`:''}<div class="callMain"><div class="secure">${c.route} · ${c.video?'Видеозвонок':'Аудиозвонок'}</div>${live?'':`<div class="sound">${ava(p,154)}</div>`}
 <h2>${esc(p.name)}</h2><div class="callSub">@${esc(p.user)}</div><div class="duration">${duration()}</div>
 <video id="local" autoplay muted playsinline class="selfview ${c.facing==='environment'?'back':''}" ${c.video&&c.local&&!c.hidden?'':'hidden'}></video></div>
 ${incomingRing?`<div class="controls incomingBar">${callBtn('end','phone','Отклонить','round end',27)}${callBtn('accept','phone','Принять','round acceptCall',27)}</div>`:
 `<div class="controls">${c.local?callBtn('mute',c.muted?'mic-off':'mic',c.muted?'Вкл. микр.':'Микрофон',c.muted?'round primary':'round',24)+
 (c.video?callBtn('camera',c.hidden?'video-off':'video','Камера',c.hidden?'round primary':'round',24)+callBtn('flip','switch-camera','Поворот','round',24):'')+
 callBtn('speaker',spkIcon,spkLabel,spkCls,24):''}
 ${callBtn('end','phone','Сбросить','round end',25)}</div>`}</div>`
}

