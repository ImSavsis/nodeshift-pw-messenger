import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const {identity,sessionKeys,encrypt,decrypt,vaultKey}=new Function(fs.readFileSync('src/crypto.js','utf8')+';return {identity,sessionKeys,encrypt,decrypt,vaultKey}')();
test('paired devices agree on the check value and reject modified data',async()=>{
 const a=await identity(),b=await identity();
 const alice=await sessionKeys(a,b.pub,'salt1','salt2'),bob=await sessionKeys(b,a.pub,'salt2','salt1');
 assert.equal(alice.code,bob.code);
 const text='Озеро 🏔';
 const data=await encrypt(alice.send,text);
 assert.equal(await decrypt(bob.receive,data),text);
 await assert.rejects(decrypt(alice.receive,data));
 await assert.rejects(decrypt(bob.receive,(data[0]==='X'?'Y':'X')+data.slice(1)));
 const later=await sessionKeys(b,a.pub,'new','salt1');
 await assert.rejects(decrypt(later.receive,data));
});
test('local history needs the right password',async()=>{
 const key=await vaultKey('correct','AAECAwQFBgcICQoLDA0ODw==');
 const blob=await encrypt(key,{messages:['Привет']});
 const wrong=await vaultKey('wrong','AAECAwQFBgcICQoLDA0ODw==');
 await assert.rejects(decrypt(wrong,blob));
 assert.deepEqual(await decrypt(key,blob),{messages:['Привет']});
});
