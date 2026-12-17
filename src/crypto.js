const subtle=crypto.subtle;
const bytes=s=>new TextEncoder().encode(s);
const str=b=>new TextDecoder().decode(b);
const random=n=>crypto.getRandomValues(new Uint8Array(n));
function base64(input){
 const buf=new Uint8Array(input);let text='';
 for(let i=0;i<buf.length;i+=8192)text+=String.fromCharCode(...buf.subarray(i,i+8192));
 return btoa(text)
}
const decode=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
const curve={name:'ECDH',namedCurve:'P-256'};
async function identity(){
 const keys=await subtle.generateKey(curve,true,['deriveBits']);
 return {pub:base64(await subtle.exportKey('raw',keys.publicKey)),priv:await subtle.exportKey('jwk',keys.privateKey)}
}
async function sessionKeys(id,peer,a,b){
 const priv=await subtle.importKey('jwk',id.priv,curve,false,['deriveBits']);
 const pub=await subtle.importKey('raw',decode(peer),curve,false,[]);
 const shared=await subtle.deriveBits({name:'ECDH',public:pub},priv,256);
 const root=await subtle.importKey('raw',shared,'HKDF',false,['deriveKey','deriveBits']);
 const salt=bytes([a,b].sort().join(':'));
 const params=label=>({name:'HKDF',hash:'SHA-256',salt,info:bytes('nsmsg-v1:'+label)});
 const derive=label=>subtle.deriveKey(params(label),root,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 const code=base64(await subtle.deriveBits(params('verify'),root,48)).replaceAll('+','-').replaceAll('/','_');
 return {send:await derive(id.pub),receive:await derive(peer),code:code.slice(0,4)+' '+code.slice(4)}
}
async function encrypt(key,data){
 const iv=random(12);
 return base64(iv)+base64(await subtle.encrypt({name:'AES-GCM',iv},key,bytes(JSON.stringify(data))))
}
async function decrypt(key,data){
 const iv=decode(data.slice(0,16));
 return JSON.parse(str(await subtle.decrypt({name:'AES-GCM',iv},key,decode(data.slice(16)))))
}
async function vaultKey(pass,salt){
 const key=await subtle.importKey('raw',bytes(pass),'PBKDF2',false,['deriveKey']);
 return subtle.deriveKey({name:'PBKDF2',salt:decode(salt),hash:'SHA-256',iterations:600000},key,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
function vaultIO(value){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open('nodeshift-messenger',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('local');
  req.onerror=()=>reject(req.error);
  req.onsuccess=()=>{
   const db=req.result;
   const tx=db.transaction('local',value?'readwrite':'readonly');
   const store=tx.objectStore('local');
   const op=value?store.put(value,'vault'):store.get('vault');
   tx.oncomplete=()=>{db.close();resolve(op.result)};
   tx.onabort=()=>{db.close();reject(tx.error)}
  }
 })
}
function keyIO(op,value){
 return new Promise(resolve=>{
  try{
   const req=indexedDB.open('nodeshift-messenger',1);
   req.onupgradeneeded=()=>req.result.createObjectStore('local');
   req.onerror=()=>resolve(null);
   req.onsuccess=()=>{
    const db=req.result;
    const tx=db.transaction('local',op==='get'?'readonly':'readwrite');
    const store=tx.objectStore('local');
    const r=op==='set'?store.put(value,'autoKey'):op==='del'?store.delete('autoKey'):store.get('autoKey');
    tx.oncomplete=()=>{db.close();resolve(op==='get'?r.result:true)};
    tx.onabort=()=>{db.close();resolve(null)}
   }
  }catch{resolve(null)}
 })
}
let key,salt,locked,persistence=Promise.resolve();
function persist(){
 const snapshot={identity:account,me,saved,people:people.map(({via,...p})=>p),chats,order,unread,calls,sounds,session,online};
 persistence=persistence.catch(()=>{}).then(async()=>vaultIO({salt,data:await encrypt(key,snapshot)}));
 persistence.catch(()=>toast('Не удалось сохранить данные на устройстве'));
 return persistence
}
