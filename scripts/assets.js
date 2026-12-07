/* Kopiert die App (web/) nach worker/public und setzt die Versionsnummer ein, damit der Server sie ausliefern kann. Aufruf: node scripts/assets.js */
'use strict';
const fs=require('fs'),path=require('path');
const SRC=path.join(__dirname,'..','web'),DST=path.join(__dirname,'..','worker','public'),V=Date.now().toString(36);
function copy(a,b){fs.mkdirSync(b,{recursive:true});for(const f of fs.readdirSync(a)){if(f.startsWith('_'))continue;const s=path.join(a,f),d=path.join(b,f);if(fs.statSync(s).isDirectory())copy(s,d);else if(/\.(html|js)$/.test(f))fs.writeFileSync(d,fs.readFileSync(s,'utf8').replace(/__BUILD__/g,V));else fs.copyFileSync(s,d);}}
fs.rmSync(DST,{recursive:true,force:true});copy(SRC,DST);console.log('App nach worker/public kopiert, Version',V);
