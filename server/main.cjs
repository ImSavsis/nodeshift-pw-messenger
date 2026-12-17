'use strict';
const http=require('node:http'),fs=require('node:fs'),crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {WebSocketServer}=require('ws');
const captcha=require('svg-captcha');
const origin='https://i.savsis.xyz/messenger';
const host='sso.nodeshift.space';
const path='/messenger/';
const minute=60000,day=1440*minute;
const random=()=>crypto.randomBytes(24).toString('hex');
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const validName=v=>typeof v==='string'&&/^[a-z][a-z0-9_]{2,23}$/.test(v);
function validKey(v){
 if(typeof v!=='string'||v.length!==88)return false;
 try{const b=Buffer.from(v,'base64');return b.length===65&&b[0]===4&&crypto.ECDH.convertKey(b,'prime256v1').toString('base64')===v}catch{return false}
}
function verifyJWT(jwt,state,key){
 const [header,data,sig,...extra]=jwt.split('.');
 if(extra.length||!sig||!crypto.verify('RSA-SHA256',Buffer.from(header+'.'+data),key,Buffer.from(sig,'base64url')))throw Error();
 const parse=v=>JSON.parse(Buffer.from(v,'base64url'));
 const claims=parse(data);
 if(parse(header).alg!=='RS256'||claims.iss!==host||claims.aud!=='nodeshift-messenger'||claims.state!==state||claims.type!=='messenger'||!Number.isInteger(claims.exp)||claims.exp<=Date.now()/1000||claims.exp>Date.now()/1000+90||!/^[a-f0-9]{64}$/.test(claims.sub))throw Error();
 return claims.sub
}
function createService(dbFile,key){
 const db=new DatabaseSync(dbFile);
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON;
 CREATE TABLE IF NOT EXISTS users(sub TEXT PRIMARY KEY, alias TEXT UNIQUE, pub TEXT UNIQUE, token TEXT UNIQUE, expires INTEGER, agreed INTEGER, version TEXT);
 CREATE TABLE IF NOT EXISTS pending(id TEXT PRIMARY KEY, dest TEXT, sender TEXT, box TEXT, expiry INTEGER);
 CREATE INDEX IF NOT EXISTS recipients ON pending(dest);
 CREATE TABLE IF NOT EXISTS blocks(owner TEXT,sender TEXT,PRIMARY KEY(owner,sender));`);
 const query=sql=>db.prepare(sql);
 const sessions=new Map(),flows=new Map(),images=new Map(),limits=new Map();
 function rate(tag,max,ms=minute){
  let entry=limits.get(tag);
  if(!entry||entry.until<Date.now()){entry={count:0,until:Date.now()+ms};limits.set(tag,entry)}
  return ++entry.count<=max
 }
 const auth=token=>typeof token==='string'&&token.length===48&&query('SELECT * FROM users WHERE token=? AND expires>?').get(hash(token),Date.now());
 const erase=pub=>{
  sessions.get(pub)?.close(4001);
  query('DELETE FROM pending WHERE dest=? OR sender=?').run(pub,pub);
  query('DELETE FROM blocks WHERE owner=? OR sender=?').run(pub,pub)
 };
 const server=http.createServer(async(req,res)=>{
  const reply=(status,data)=>{if(!res.headersSent&&!res.writableEnded){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data))}};
  const err=(message='Неверный запрос',status=400)=>reply(status,{error:message});
  res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; style-src 'unsafe-inline'; base-uri 'none'");
  res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods','POST, GET, OPTIONS');
  if(req.method==='OPTIONS'){res.writeHead(204);return res.end()}
  try{
   const url=new URL(req.url,'http://localhost'),route=url.pathname.slice(path.length),q=url.searchParams;
   if(!url.pathname.startsWith(path))return err('Не найдено',404);
   const ip=hash(req.headers['x-real-ip']||req.socket.remoteAddress||'');
   const slow=()=>err('Слишком много попыток. Попробуйте позже.',429);
   if(route==='health')return reply(200,{service:'nodeshift.pw',version:'0.3.3',online:sessions.size});
   if(!rate('api'+ip,600))return slow();
   if(route==='oauth/open'&&req.method==='GET'){
    const state=q.get('state'),f=flows.get(state);
    if(!f||f.cookie||f.until<Date.now())return err('Начните вход заново');
    const cookie=random();f.cookie=hash(cookie);
    const target=new URL('https://'+host+'/api/auth/google');
    target.searchParams.set('redirect',origin+'/oauth/callback?state='+state);target.searchParams.set('via','token');
    res.writeHead(302,{Location:target.href,'Set-Cookie':'__Host-ns-msg='+cookie+'; Max-Age=300; Path=/; Secure; HttpOnly; SameSite=Lax'});return res.end()
   }
   if(route==='oauth/callback'&&req.method==='GET'){
    const state=q.get('state'),f=flows.get(state);
    const cookie=req.headers.cookie?.match(/(?:^|; *)__Host-ns-msg=([a-f0-9]{48})(?:;|$)/)?.[1];
    if(!cookie||!f||f.until<Date.now()||f.cookie!==hash(cookie)||f.sub)return err('Ссылка устарела. Начните вход в приложении заново.');
    f.sub=verifyJWT(q.get('sso_token'),state,key);f.until=Date.now()+minute;
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Set-Cookie':'__Host-ns-msg=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Lax'});
    return res.end(`<!doctype html><html lang="ru"><meta name="viewport" content="width=device-width,initial-scale=1"><title>nodeshift.pw</title><body style="background:#131416;color:white;font:18px system-ui;padding:12vh 7%"><h1>Вход подтверждён</h1><p>Вернитесь в приложение на том же устройстве.</p><a style="color:#b6d2ff" href="nsmsgpw://return">Открыть nodeshift.pw</a></body></html>`)
   }
   if(req.method!=='POST')return err('Не найдено',404);
   let body='';for await(const chunk of req){body+=chunk;if(body.length>8192)return err()}
   const d=JSON.parse(body);
   if(!d||typeof d!=='object'||Array.isArray(d))return err();
   if(route==='captcha'){
    if(!rate('img'+ip,60)||images.size>=4096)return slow();
    const text=Array.from({length:5},()=>crypto.randomInt(0,10)).join('');
    const svg=captcha(text,{width:185,height:65,noise:3,fontSize:51,color:false});
    const id=random();images.set(id,{text,until:Date.now()+3*minute,ip});
    return reply(200,{id,image:Buffer.from(svg).toString('base64')})
   }
   if(route==='oauth/start'){
    if(!rate('start'+ip,30)||flows.size>=2048)return slow();
    const image=images.get(d.id);images.delete(d.id);
    if(!image||image.ip!==ip||image.until<Date.now()||image.text!==d.answer)return err('Обновите картинку и повторите ввод');
    if(!validKey(d.pub)||!/^[a-f0-9]{64}$/.test(d.challenge)||d.consent!=='v2')return err();
    const state=random();flows.set(state,{pub:d.pub,challenge:d.challenge,until:Date.now()+5*minute});
    return reply(200,{state})
   }
   if(route==='oauth/finish'){
    const f=flows.get(d.state);
    if(!f||f.until<Date.now()||typeof d.verifier!=='string'||hash(d.verifier)!==f.challenge)return err('Срок входа истёк');
    if(!f.sub)return reply(202,{wait:true});
    const old=query('SELECT * FROM users WHERE sub=?').get(f.sub);
    const name=old?.alias||d.alias;
    if(!validName(name))return err('Выберите юзернейм из 3–24 латинских букв, цифр и _');
    if(query('SELECT 1 FROM users WHERE alias=? AND sub<>?').get(name,f.sub))return reply(409,{taken:true});
    if(query('SELECT 1 FROM users WHERE pub=? AND sub<>?').get(f.pub,f.sub))return err('Этот профиль уже принадлежит другой учётной записи');
    flows.delete(d.state);
    const token=random();
    if(old&&old.pub!==f.pub)erase(old.pub);
    if(old)sessions.get(old.pub)?.close(4001);
    query('INSERT OR REPLACE INTO users VALUES (?,?,?,?,?,?,?)').run(f.sub,name,f.pub,hash(token),Date.now()+30*day,Date.now(),'v2');
    return reply(200,{token,alias:name})
   }
   const u=auth(req.headers.authorization?.replace(/^Bearer /,'')||d._t);
   if(!u)return err('Повторите вход',401);
   if(route==='find'){
    if(!rate('find'+u.sub,120))return slow();
    if(!validName(d.alias))return err('Проверьте @юзернейм');
    const found=query('SELECT alias,pub FROM users WHERE alias=?').get(d.alias);
    if(!found||found.pub===u.pub||blocked(u.pub,found.pub))return err('Пользователь не найден',404);
    return reply(200,found)
   }
   if(route==='rename'){
    if(!validName(d.alias)||!rate('rename'+u.sub,15))return err('Проверьте юзернейм или повторите позже');
    if(query('SELECT 1 FROM users WHERE alias=? AND sub<>?').get(d.alias,u.sub))return err('Это имя занято');
    query('UPDATE users SET alias=? WHERE sub=?').run(d.alias,u.sub);return reply(200,{ok:true})
   }
   if(route==='block'&&validKey(d.pub)){
    query(d.block?'INSERT OR IGNORE INTO blocks VALUES (?,?)':'DELETE FROM blocks WHERE owner=? AND sender=?').run(u.pub,d.pub);
    query('DELETE FROM pending WHERE dest=? AND sender=?').run(u.pub,d.pub);return reply(200,{ok:true})
   }
   if(route==='delete'||route==='logout'){
    if(route==='delete'){erase(u.pub);query('DELETE FROM users WHERE sub=?').run(u.sub)}
    else query('UPDATE users SET token=NULL,expires=0 WHERE sub=?').run(u.sub);
    sessions.get(u.pub)?.close(4001);return reply(200,{ok:true})
   }
   return err('Не найдено',404)
  }catch{return err()}
 });
 function blocked(a,b){return !!query('SELECT 1 FROM blocks WHERE (owner=? AND sender=?) OR (owner=? AND sender=?)').get(a,b,b,a)}
 const wss=new WebSocketServer({noServer:true,maxPayload:1000000,perMessageDeflate:false});
 const log=(...a)=>{if(require.main===module)console.log(new Date().toISOString(),...a)};
 server.on('upgrade',(req,socket,head)=>{
  socket.on('error',()=>{});
  const ip=req.headers['x-real-ip']||req.socket.remoteAddress||'';
  if(req.url!==path+'live'||wss.clients.size>1000||!rate('ws'+ip,240)){
   log('[ws] upgrade rejected',req.url,'clients=',wss.clients.size);
   return socket.destroy();
  }
  wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws))
 });
 function emit(ws,payload){
  if(ws?.readyState===1&&ws.bufferedAmount<6000000){
   try{ws.send(JSON.stringify(payload),()=>{})}catch{}
  }
 }
 wss.on('connection',ws=>{
  let u,streamLog=0;ws.alive=true;ws.on('pong',()=>ws.alive=true);
  const timeout=setTimeout(()=>{log('[ws] auth timeout');ws.terminate()},15000);
  ws.on('error',err=>{log('[ws] error',u?.alias||'-',err.message);ws.terminate()});
  ws.on('close',(code)=>{clearTimeout(timeout);if(u&&sessions.get(u.pub)===ws){sessions.delete(u.pub);log('[ws] close @'+u.alias,'code='+code,'online='+sessions.size)}});
  ws.on('message',raw=>{
   try{
    const msg=JSON.parse(raw);
    if(!msg||typeof msg!=='object'||Array.isArray(msg))return ws.close(4000);
    if(!u){
     u=auth(msg.token);if(!u){log('[ws] bad token');return ws.close(4001)}
     clearTimeout(timeout);sessions.get(u.pub)?.close();sessions.set(u.pub,ws);
     log('[ws] ready @'+u.alias,'pub='+u.pub.slice(0,10),'online='+sessions.size);
     emit(ws,{type:'ready'});
     for(const m of query('SELECT p.id,p.sender,p.box,u.alias FROM pending p JOIN users u ON u.pub=p.sender WHERE dest=? AND expiry>? ORDER BY p.rowid LIMIT 100').all(u.pub,Date.now()))emit(ws,m);
     return
    }
    if(sessions.get(u.pub)!==ws||Date.now()>u.expires){log('[ws] session replaced/expired @'+u.alias);return ws.close(4001)}
    if(!rate('wsmsg'+u.sub,400,1000)){log('[ws] rate limit 4008 @'+u.alias);return ws.close(4008)}
    if(typeof msg.received==='string'){query('DELETE FROM pending WHERE id=? AND dest=?').run(msg.received,u.pub);return}
    const {dest,box,save}=msg;
    if(!validKey(dest)||dest===u.pub||typeof box!=='string'||!box.length||box.length>900000||blocked(u.pub,dest)){
     log('[ws] drop invalid/blocked @'+u.alias,'len='+(box?.length||0));
     return;
    }
    const destRow=query('SELECT alias FROM users WHERE pub=?').get(dest);
    if(!destRow){
     log('[ws] MISSING dest pub='+dest.slice(0,10)+' from @'+u.alias+' (user reinstalled/changed key!)');
     return emit(ws,{type:'missing',dest});
    }
    const target=sessions.get(dest),id=random();
    if(save){
     if(!rate('mail'+u.sub,240)||!rate('mailTotal',1200)||query('SELECT count(*) n FROM pending WHERE dest=?').get(dest).n>=98||query('SELECT count(*) n FROM pending').get().n>=4000||query('SELECT coalesce(sum(length(box)),0) n FROM pending WHERE dest=?').get(dest).n+box.length>4800000)return emit(ws,{type:'full'});
     query('INSERT INTO pending VALUES (?,?,?,?,?)').run(id,dest,u.pub,box,Date.now()+7*day);
     if(typeof msg.mid==='string'&&msg.mid.length<=64)emit(ws,{type:'stored',mid:msg.mid});
    }
    if(!target){
     if(!save){log('[ws] OFFLINE @'+destRow.alias+' from @'+u.alias);emit(ws,{type:'offline',dest})}
     else log('[ws] queued msg @'+u.alias+' -> @'+destRow.alias);
     return
    }
    const selfRow=query('SELECT alias FROM users WHERE sub=?').get(u.sub);
    if(!selfRow){log('[ws] missing self @'+u.alias);return ws.close(4001)}
    u.alias=selfRow.alias;
    const now=Date.now();
    if(save||now-streamLog>3000){streamLog=now;log('[ws] relay @'+u.alias+' -> @'+destRow.alias,'save='+!!save,'bytes='+box.length)}
    emit(target,{sender:u.pub,alias:u.alias,box,id:save?id:null})
   }catch(e){log('[ws] parse/err',u?.alias||'-',e?.message);try{if(ws.readyState===1)ws.close(4000)}catch{}}
  })
 });
 const cleaner=setInterval(()=>{
  const now=Date.now();
  for(const map of [flows,images,limits])for(const [k,v] of map)if(v.until<=now)map.delete(k);
  query('DELETE FROM pending WHERE expiry<=?').run(now);
  for(const client of wss.clients){if(!client.alive)client.terminate();else{client.alive=false;try{client.ping()}catch{}}}
 },35000);cleaner.unref();
 server.on('close',()=>{clearInterval(cleaner);db.close()});
 return {server,images}
}
module.exports={createService,verifyJWT};
if(require.main===module){
 process.on('unhandledRejection',err=>console.error(new Date().toISOString(),'[unhandledRejection]',err));
 createService(process.env.DB_FILE||'messenger.sqlite',fs.readFileSync(process.env.SSO_PUBLIC_KEY||'sso.pub')).server.listen(18756,'127.0.0.1');
}


