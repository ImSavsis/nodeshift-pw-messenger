const fs=require('node:fs');
const read=f=>fs.readFileSync(__dirname+'/'+f,'utf8');
let fonts='',licenses='';
for(let font of ['unbounded','manrope']){
 const path='node_modules/@fontsource-variable/'+font+'/';
 licenses+=read(path+'LICENSE')+'\n';
 for(let script of ['cyrillic','latin']){
 const css=read(path+'wght.css').split('/* '+font+'-'+script+'-wght-normal */')[1].split('}')[0];
 fonts+=css.replace(/url\(\.\/([^)]+)\)/,(_,f)=>'url(data:font/woff2;base64,'+fs.readFileSync(__dirname+'/'+path+f).toString('base64')+')')+'}\n';
 }}
const icons={};
for(const name of 'bell globe messages-square message-circle message-circle-more radio phone phone-incoming phone-outgoing phone-missed video video-off mic mic-off volume-2 volume-x user-round users-round search plus check check-check chevron-left chevron-right chevron-down arrow-right arrow-up arrow-left clock-3 lock-keyhole bluetooth bluetooth-connected wifi wifi-off eye eye-off pencil x square-pen camera image paperclip play pause shield-check contact-round rotate-ccw bookmark bookmark-check airplane plane at-sign headphones audio-lines info switch-camera maximize-2 send-horizontal circle-check circle-user-round'.replace('airplane ','').split(' ')){
 const svg=read('node_modules/lucide-static/icons/'+name+'.svg');
 icons[name]=svg.slice(svg.indexOf('>',svg.indexOf('<svg'))+1,svg.indexOf('</svg>')).trim();
}
licenses+=read('node_modules/lucide-static/LICENSE');

const mark='data:image/svg+xml;base64,'+fs.readFileSync(__dirname+'/assets/mark.svg').toString('base64');
const opus='node_modules/opusscript/';
licenses+=read(opus+'LICENSE')+read(opus+'build/COPYING.libopus');
// Precompile the six fixed embind wrappers so the mobile app never needs unsafe-eval.
function opusRuntime(){
 const src=read(opus+'build/opusscript_native_nasm.js'),wrappers=[];
 const start=src.indexOf('function yb(a){var b=Function;'),end=src.indexOf('function zb(',start);
 if(start<0||end<0)throw Error('Check bindings after an opusscript update');
 const target={};
 const instrumented=src.slice(0,start)+'function yb(a){collect(a);return function(){return function(){}}}\n'+src.slice(end);
 new Function('module','exports','require','__dirname','collect',instrumented)(target,{},require,__dirname,args=>{
  const body=args.at(-1),name=body.match(/return function ([^\s(]+)/)[1];
  wrappers.push('if(a[a.length-1].startsWith("return function '+name+'("))return function('+args.slice(0,-1).join(',')+'){'+body+'}\n')
 });
 target.exports();
 if(wrappers.length!==6)throw Error('Unexpected Opus wrapper count');
 return src.slice(0,start)+'function yb(a){'+wrappers.join('')+'throw Error("Unknown Opus binding")}\n'+src.slice(end)
}

const codec="const OpusScript=(()=>{const module={exports:{}},exports=module.exports;"+opusRuntime()+";const load=module.exports,require=()=>load,Buffer={from:arr=>Uint8Array.from(arr)};"+read(opus+'index.js')+";return module.exports})();";
const code=['crypto','link','media','stream','network','docs','view','app'].map(n=>read('src/'+n+'.js')).join('\n');
const html=`<!doctype html>
<html lang="ru"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src https://i.savsis.xyz wss://i.savsis.xyz; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; media-src blob: data:; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<meta name="theme-color" content="#131416">
<link rel="icon" type="image/svg+xml" href="${mark}">
<title>nodeshift.pw</title>
<style>${fonts}\n${read('src/style.css')}</style></head>
<body><main id="stage"><section class="phone"></section></main>
<script>'use strict';
const icons=${JSON.stringify(icons)},mark="${mark}";
${codec}
${code}
</script></body></html>
<!--\n${licenses}\n-->`;
fs.mkdirSync('dist',{recursive:true});
fs.writeFileSync('dist/nodeshift.pw.html',html);


