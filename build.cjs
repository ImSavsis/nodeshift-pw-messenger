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
for(const name of 'messages-square message-circle message-circle-more radio phone phone-incoming phone-outgoing phone-missed video video-off mic mic-off volume-2 volume-x user-round users-round search plus check check-check chevron-left chevron-right chevron-down arrow-right arrow-up arrow-left clock-3 lock-keyhole bluetooth bluetooth-connected wifi wifi-off eye eye-off pencil x square-pen camera image paperclip play pause shield-check contact-round rotate-ccw bookmark bookmark-check airplane plane at-sign headphones audio-lines info switch-camera maximize-2 send-horizontal circle-check circle-user-round'.replace('airplane ','').split(' ')){
 const svg=read('node_modules/lucide-static/icons/'+name+'.svg');
 icons[name]=svg.slice(svg.indexOf('>',svg.indexOf('<svg'))+1,svg.indexOf('</svg>')).trim();
}
licenses+=read('node_modules/lucide-static/LICENSE');

const mark='data:image/svg+xml;base64,'+fs.readFileSync(__dirname+'/assets/mark.svg').toString('base64');
const code=['crypto','link','media','view','app'].map(n=>read('src/'+n+'.js')).join('\n');
const html=`<!doctype html>
<html lang="ru"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; media-src blob: data:; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<meta name="theme-color" content="#131416">
<link rel="icon" type="image/svg+xml" href="${mark}">
<title>nodeshift.pw</title>
<style>${fonts}\n${read('src/style.css')}</style></head>
<body><main id="stage"><section class="phone"></section></main>
<script>'use strict';
const icons=${JSON.stringify(icons)},mark="${mark}";
${code}
</script></body></html>
<!--\n${licenses}\n-->`;
fs.mkdirSync('dist',{recursive:true});
fs.writeFileSync('dist/nodeshift.pw.html',html);
