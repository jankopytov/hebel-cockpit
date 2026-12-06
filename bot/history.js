/* Verlauf laden: holt Kerzen von KuCoin (nur oeffentliche Daten) und speichert sie auf der Platte (data/history/).
   Wiederaufnehmbar: bereits geladene Zeitraeume werden nicht noch einmal geholt. Reine Papier-Rueckrechnung, kein Handel. */
'use strict';
const fs=require('fs'),path=require('path'),K=require('./kucoin');
const DIR=path.join(__dirname,'data','history');
/* Wie weit vor dem Startzeitpunkt wir Kerzen brauchen, damit die Analyse (300 Kerzen je Ebene) von Anfang an arbeitet */
const LOOKBACK={'5m':0,'15m':320*900e3,'1h':320*3600e3,'4h':320*14400e3,'1d':320*86400e3};
const IVS=['5m','15m','1h','4h','1d'];
const file=(sym,iv,dir=DIR)=>path.join(dir,`${sym}_${iv}.json`);
/* Kompakt speichern: Spalten statt Objekte */
function pack(c){return {t:c.map(k=>k.t),o:c.map(k=>k.o),h:c.map(k=>k.h),l:c.map(k=>k.l),c:c.map(k=>k.c),v:c.map(k=>k.v),q:c.map(k=>k.q||0)};}
function unpack(p){return p.t.map((t,i)=>({t,o:p.o[i],h:p.h[i],l:p.l[i],c:p.c[i],v:p.v[i],q:p.q?p.q[i]:0}));}
function readCache(sym,iv,dir){try{return unpack(JSON.parse(fs.readFileSync(file(sym,iv,dir),'utf8')));}catch(e){return [];}}
function writeCache(sym,iv,c,dir=DIR){fs.mkdirSync(dir,{recursive:true});const f=file(sym,iv,dir);fs.writeFileSync(f+'.tmp',JSON.stringify(pack(c)));fs.renameSync(f+'.tmp',f);}
function merge(a,b){const m=new Map();a.forEach(k=>m.set(k.t,k));b.forEach(k=>m.set(k.t,k));return [...m.values()].sort((x,y)=>x.t-y.t);}
/* Sicherstellen, dass [from-Vorlauf, to] im Cache liegt; laedt nur die fehlenden Raender nach */
async function ensure(sym,iv,from,to,o={}){
  const dir=o.dir||DIR,f=o.fetch||fetch,sec=K.SEC[iv]*1000,need0=from-(LOOKBACK[iv]||0);
  let have=readCache(sym,iv,dir);
  const first=have.length?have[0].t:null,lastT=have.length?have[have.length-1].t:null;
  const jobs=[];
  if(!have.length)jobs.push([need0,to]);
  else{if(first>need0+sec*2&&!o.noBack)jobs.push([need0,first]);if(lastT+sec<to-sec)jobs.push([lastT+sec,to]);}
  for(const [a,b] of jobs){const got=await K.candlesRange(sym,iv,a,b,f);have=merge(have,got);}
  if(jobs.length){writeCache(sym,iv,have,dir);}
  return have;
}
/* Nur geschlossene Kerzen bis to behalten */
const closedTo=(c,iv,to)=>c.filter(k=>k.t+K.SEC[iv]*1000<=to);
async function ensureMarket(sym,from,to,o={}){
  const out={};
  for(const iv of IVS){out[iv]=closedTo(await ensure(sym,iv,from,to,o),iv,to);}
  return out;
}
/* Mehrere Maerkte mit begrenzter Parallelitaet; Fortschritt wird gemeldet */
async function ensureAll(syms,from,to,o={}){
  const n=o.concurrency||3;let i=0,done=0;const res={};
  await Promise.all(Array.from({length:Math.min(n,syms.length)},async()=>{
    while(i<syms.length){const s=syms[i++];
      try{await ensureMarket(s,from,to,o);res[s]=true;}catch(e){res[s]=false;if(o.onError)o.onError(s,e);}
      done++;if(o.onProgress)o.onProgress(done,syms.length,s);}
  }));
  return res;
}
/* Fuer Rechner und Worker: Spalten als Float64Array, schnell im Speicher */
function load(sym,iv,dir=DIR){try{const p=JSON.parse(fs.readFileSync(file(sym,iv,dir),'utf8'));return {t:Float64Array.from(p.t),o:Float64Array.from(p.o),h:Float64Array.from(p.h),l:Float64Array.from(p.l),c:Float64Array.from(p.c),v:Float64Array.from(p.v),q:Float64Array.from(p.q||p.t.map(()=>0)),n:p.t.length};}catch(e){return null;}}
/* Index der ersten Kerze mit t >= x (binaere Suche) */
function lowerBound(t,x){let a=0,b=t.length;while(a<b){const m=(a+b)>>1;if(t[m]<x)a=m+1;else b=m;}return a;}
module.exports={DIR,IVS,LOOKBACK,ensure,ensureMarket,ensureAll,readCache,writeCache,merge,pack,unpack,load,lowerBound,file};
