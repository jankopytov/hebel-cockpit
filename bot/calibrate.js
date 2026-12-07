#!/usr/bin/env node
/* Trefferprüfung auf der Vergangenheit: Stimmen die Wahrscheinlichkeiten und Spannen der App?
   Spielt die Prognose-Rechnung der App für jede Stunde der letzten Monate durch und vergleicht sie mit dem, was danach wirklich passiert ist.
   Prüft außerdem Zusatzdaten (Finanzierungsrate der Futures, Angst-und-Gier-Index) auf echten Vorhersagewert.
   Start: node calibrate.js [--days 180] [--no-push]    (dauert etwa 8 Minuten) */
'use strict';
const fs=require('fs'),path=require('path'),os=require('os');
const Prog=require('../web/js/prognose.js'),R=require('./replay'),C=require('./calib'),X=require('./extras'),H=require('./history'),Remote=require('./remote'),E=require('./engine');
const arg=(n,d)=>{const i=process.argv.indexOf('--'+n);return i<0?d:process.argv[i+1];};
const log=m=>console.log(new Date().toLocaleTimeString('de-DE')+'  '+m);
const f2=n=>n==null||!isFinite(n)?'–':(Math.round(n*100)/100).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2});
const pc=n=>n==null?'–':Math.round(n*100)+' %';
const HOR=[1,3,7],clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
async function main(){
  const days=+arg('days',180),nW=+arg('workers',Math.max(1,Math.min(10,os.cpus().length-2)));
  const CACHE=path.join(__dirname,'data','calib-preds.json');let preds=[],fund=[],fng=[],own=[],markets=[],cached=null;
  if(process.argv.includes('--reuse')){try{cached=JSON.parse(fs.readFileSync(CACHE,'utf8'));}catch(e){}}
  if(cached){({preds,fund,fng,own}=cached);markets=cached.markets.map(m=>({sym:m}));log(`Zwischenspeicher benutzt: ${preds.length} Prognosen`);}
  else{
  const P=await R.prepare({days,stepMin:60,workers:nW,real:[]}),{t0,to,n,stepMs}=P;markets=P.markets;
  log('Vergleiche Prognosen mit dem, was danach passiert ist ...');
  /* Zusatzdaten laden */
  let fg=[];try{fg=await X.fearGreed(400);}catch(e){log('Angst-Gier-Index nicht erreichbar: '+e.message);}
  let con=null;try{con=await X.contracts();}catch(e){log('Futures-Liste nicht erreichbar: '+e.message);}
  const fh={};
  if(con)for(const mk of markets){const b=mk.m.base,s=con.sym[b];if(!s)continue;try{fh[b]=await X.fundingHistory(s,t0-40*864e5,to);}catch(e){}}
  log(`Finanzierungsraten für ${Object.keys(fh).length} Märkte, Angst-Gier-Index für ${fg.length} Tage`);
  const fgAt=t=>{let v=null;for(const x of fg){if(x.t<=t)v=x.v;else break;}return v;};
  const STRIDE=6;
  for(const mk of markets){
    const d=mk.d,c5=mk.c5,hist=fh[mk.m.base];
    for(let i=0;i<n;i+=STRIDE){
      const P0=d.price[i],sg=d.sigma[i];if(!(P0>0&&sg>0))continue;
      const T=t0+i*stepMs,tilt=clamp(d.score[i]/100*0.25*d.conf[i]/60,-0.25,0.25),pF=(d.pu[i]+(100-d.pu[i]-d.pd[i])/2)/100,week=Math.floor(T/(7*864e5));
      /* Funding-Merkmal: letzter bekannter Wert und Abweichung zu den 21 Werten davor (ca. 1 Woche) */
      let fx=null;if(hist){let k=-1;for(let q=0;q<hist.length;q++){if(hist[q].t<=T)k=q;else break;}if(k>=21){const w=hist.slice(k-21,k).map(v=>v.r),m=w.reduce((a,b)=>a+b,0)/w.length,s=Math.sqrt(w.reduce((a,b)=>a+(b-m)**2,0)/w.length)||1e-9;fx={raw:hist[k].r,z:(hist[k].r-m)/s};}}
      const fv=fgAt(T);
      for(const h of HOR){
        const Tt=T+h*864e5;if(Tt>to-3e5)continue;
        const j=H.lowerBound(c5.t,Tt-3e5+1)-1;if(j<0||Tt-c5.t[j]>20*60e3)continue;
        const r=Math.log(c5.c[j]/P0),z=r/(sg*Math.sqrt(h)),mu=tilt*Math.sqrt(h);
        preds.push({h,mu,z,up:r>0?1:0,pUp:C.Phi(mu),pF,day:week});
        if(h===1||h===3){
          if(fx){fund.push({h,x:fx.z,y:z,day:week,grp:mk.sym});}
          if(fv!=null)fng.push({h,x:fv,y:z,day:week,grp:mk.sym});
          own.push({h,x:d.score[i],y:z,day:week,grp:mk.sym});
        }
      }
    }
  }
  fs.writeFileSync(CACHE,JSON.stringify({preds,fund,fng,own,markets:markets.map(m=>m.sym)}));
  }
  log(`${preds.length} Prognosen ausgewertet`);
  /* So breit sind die Bereiche der App tatsächlich (Simulation mit echter Verteilungsform), damit die Korrektur nicht doppelt zählt */
  const c4=H.load('BTC-USDT','4h'),hist=c4?Prog.standardized(Array.from({length:c4.n},(_,i)=>({c:c4.c[i]}))):null,modelQ={};
  for(const h of HOR){const s=Prog.simulate({price:100,sigmaDaily:0.03,tilt:0,days:h,n:20000,seed:5,hist}),sd=0.03*Math.sqrt(h);modelQ[h]={q50:Math.log(s.pct.p75/s.pct.p25)/2/sd,q80:Math.log(s.pct.p90/s.pct.p10)/2/sd};}
  const ev=C.evaluate(preds,{B:250}),cor=C.corrections(ev,modelQ);
  const study=(items,name,note)=>{const o={name,note,h:{}};for(const h of [1,3]){const it=items.filter(x=>x.h===h).map(x=>({...x}));o.h[h]=C.featureStudy(it,{B:250});}return o;};
  const studies=[study(own,'Eigener Score der App','Hoher Score sollte spätere Kursgewinne bringen'),study(fund,'Finanzierungsrate (Futures)','Hoch = viele Käufer mit Hebel; oft läuft der Kurs dann später schwächer'),study(fng,'Angst-und-Gier-Index','Niedrig = Angst; oft folgen danach Erholungen')];
  const out={v:1,at:Date.now(),days,markets:markets.length,n:preds.length,horizons:ev,corrections:cor,modelQ,studies};
  fs.mkdirSync(path.join(__dirname,'data'),{recursive:true});fs.writeFileSync(path.join(__dirname,'data','calib.json'),JSON.stringify(out));
  /* Ausgabe */
  console.log('\nTrefferprüfung der Prognosen ('+days+' Tage, '+markets.length+' Märkte)\n');
  console.log('A) Spannen: Wie oft liegt der Kurs wirklich in dem Bereich, den die App angibt?');
  for(const h of HOR){const e=ev[h];if(!e||!e.k80)continue;console.log(`  ${h} Tag(e): 50 %-Bereich trifft ${pc(e.cov50)}, 80 %-Bereich trifft ${pc(e.cov80)}, 90 %-Bereich trifft ${pc(e.cov90)}  →  Bereiche der App ${cor.vol[h]>1.05?'zu eng':cor.vol[h]<0.95?'zu weit':'passend'}, Korrektur-Faktor ${f2(cor.vol[h])}`);}
  console.log('\nB) Richtung: Ist "steigt mit 57 %" wirklich 57 % wert?');
  for(const h of HOR){const e=ev[h];if(!e||!e.k80)continue;console.log(`  ${h} Tag(e): Trefferquote bei klarer Tendenz ${pc(e.hitRate)} (${e.hitN} Fälle) · Steigung ${f2(e.slope.b)} (1 = perfekt, 0 = wertlos; 90-%-Spanne ${f2(e.slope.lo)} bis ${f2(e.slope.hi)}) · Güte gegenüber 50:50: ${e.skill==null?'–':(e.skill*100).toFixed(2).replace('.',',')+' %'}  →  Dämpfung der Tendenz auf ${f2(cor.tilt[h])}`);}
  console.log('\nC) Zusatzdaten: Haben sie echten Vorhersagewert? (Rangkorrelation mit der späteren Bewegung)');
  for(const s of studies)for(const h of [1,3]){const r=s.h[h];if(!r||!r.n||r.n<50){console.log(`  ${s.name}, ${h} Tag: zu wenig Daten`);continue;}console.log(`  ${s.name}, ${h} Tag: ${r.n} Fälle, Korrelation ${f2(r.ic)} → ${r.verdict}`);}
  console.log('\nKorrekturen für die App gespeichert (data/calib.json). Papier-Rechnung auf der Vergangenheit, keine Zusage.');
  const env=(()=>{const o={};try{fs.readFileSync(path.join(__dirname,'.env'),'utf8').split(/\r?\n/).forEach(l=>{const m=/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(l);if(m)o[m[1]]=m[2];});}catch(e){}return {...o,...process.env};})(),remote=Remote.make(env);
  if(remote.ok&&!process.argv.includes('--no-push')){try{await remote.put('/api/bot?k=calib',{snap:slim(out)});log('Ergebnis an die App gesendet.');}catch(e){log('Senden nicht möglich: '+e.message);}}
}
/* Kompakte Fassung für die App */
function slim(o){
  const hz={};for(const h of Object.keys(o.horizons)){const e=o.horizons[h];if(!e.k80){hz[h]={n:e.n};continue;}hz[h]={n:e.n,cov50:e.cov50,cov80:e.cov80,cov90:e.cov90,k80:e.k80,hit:e.hitRate,hitN:e.hitN,slope:e.slope.b,slopeLo:e.slope.lo,slopeHi:e.slope.hi,skill:e.skill,bins:e.bins.map(b=>({said:b.said,was:b.was,n:b.n}))};}
  return {v:1,at:o.at,days:o.days,markets:o.markets,n:o.n,horizons:hz,corrections:o.corrections,studies:o.studies.map(s=>({name:s.name,note:s.note,h:Object.fromEntries(Object.entries(s.h).map(([k,v])=>[k,{n:v.n,ic:v.ic,verdict:v.verdict,sig:v.sig,quintiles:v.quintiles}]))}))};
}
if(require.main===module)main().catch(e=>{console.error(e);process.exit(1);});
module.exports={slim};
