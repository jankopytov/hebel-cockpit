#!/usr/bin/env node
/* Robuste Parameter-Suche mit Vorwaerts-Pruefung (walk-forward): Einstellungen werden nur auf einem Zeitabschnitt gewaehlt
   und danach auf dem naechsten, ungesehenen Abschnitt geprueft. So sieht man, ob Feinabstimmung echt hilft oder nur die Vergangenheit auswendig lernt.
   Start: node search.js [--days 180] [--train 60] [--test 30] */
'use strict';
const fs=require('fs'),path=require('path'),os=require('os');
const R=require('./replay'),Sim=require('./sim'),St=require('./stats'),Remote=require('./remote');
const {deepMerge}=require('./bot');
const arg=(n,d)=>{const i=process.argv.indexOf('--'+n);return i<0?d:process.argv[i+1];};
const log=m=>console.log(new Date().toLocaleTimeString('de-DE')+'  '+m);
const f2=n=>(Math.round(n*100)/100).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2});
const GRID={minConf:[52,58,65,72],stopAtr:[1.0,1.5,2.2],rr:[1.5,2,3]};
const key=c=>`${c.minConf}/${c.stopAtr}/${c.rr}`;
/* Alle Kombinationen */
function combos(){const out=[];for(const m of GRID.minConf)for(const s of GRID.stopAtr)for(const r of GRID.rr)out.push({minConf:m,stopAtr:s,rr:r});return out;}
/* Nachbarn im Raster (eine Stufe weiter in einer Richtung): fuer die Frage, ob eine Einstellung in einer stabilen Gegend liegt */
function neighbors(c){
  const out=[],step=(arr,v,d)=>{const i=arr.indexOf(v)+d;return i>=0&&i<arr.length?arr[i]:null;};
  for(const d of [-1,1]){const m=step(GRID.minConf,c.minConf,d),s=step(GRID.stopAtr,c.stopAtr,d),r=step(GRID.rr,c.rr,d);
    if(m!=null)out.push({...c,minConf:m});if(s!=null)out.push({...c,stopAtr:s});if(r!=null)out.push({...c,rr:r});}
  return out;
}
/* Abschnitte: Training train Tage, danach test Tage, Schrittweite test */
function folds(t0,to,trainD,testD){
  const out=[];for(let a=t0;a+(trainD+testD)*864e5<=to+1;a+=testD*864e5)out.push({trainFrom:a,trainTo:a+trainD*864e5,testTo:a+(trainD+testD)*864e5});
  return out;
}
/* Wahl: bester Wert nach der unteren Grenze der 80-%-Spanne von Ø R, also nicht der glaenzendste Zufallstreffer. Mindestens minN Trades. */
function score(trades,minN=15){if(trades.length<minN)return -Infinity;const rs=trades.map(t=>t.r||0),b=St.bootstrap(rs,St.mean,400,7,0.8);return b.lo==null?-Infinity:b.lo;}
async function main(){
  const days=+arg('days',180),trainD=+arg('train',60),testD=+arg('test',30),nW=+arg('workers',Math.max(1,Math.min(10,os.cpus().length-2)));
  const base=R.loadVariants().find(v=>v.id==='aktiv')||{risk:{maxTradesPerDay:8,cooldownHours:3,maxOpen:3}};
  const real=GRID.minConf.map(m=>({id:'s'+m,strategy:'analysis',params:{minConf:m}}));
  const P=await R.prepare({days,stepMin:60,workers:nW,real}),{cfg,markets,sigRows,t0,to,n,stepMs,btc,events}=P;
  const cs=combos(),runs=new Map();log(`Suche: ${cs.length} Einstellungen auf ${n} Zeitschritten ...`);
  for(const c of cs){
    const v={id:'k'+key(c),strategy:'analysis',params:{minConf:c.minConf},plan:{stopAtr:c.stopAtr,rr:c.rr},risk:base.risk||{}},rows=sigRows[real.findIndex(r=>r.params.minConf===c.minConf)];
    const b=Sim.simulate({cfg:deepMerge(cfg,{risk:{maxDrawdownPct:100}}),v,markets,t0,stepMs,n,sigAt:i=>rows[i],events,btc,delayMs:300e3,deepMerge});
    runs.set(key(c),St.merge(b.s.closed));
  }
  const FO=folds(t0,to,trainD,testD);if(!FO.length){console.log('Zeitraum zu kurz für diese Abschnitte.');return;}
  const out=[];
  for(const f of FO){
    const inWin=(tr,a,b)=>tr.filter(t=>t.openedAt>=a&&t.openedAt<b),scored=cs.map(c=>({c,tr:inWin(runs.get(key(c)),f.trainFrom,f.trainTo),te:inWin(runs.get(key(c)),f.trainTo,f.testTo)}));
    scored.forEach(x=>{x.s=score(x.tr);x.avgTr=St.mean(x.tr.map(t=>t.r||0));x.avgTe=St.mean(x.te.map(t=>t.r||0));});
    const best=scored.filter(x=>isFinite(x.s)).sort((a,b)=>b.s-a.s)[0];
    const allTe=scored.filter(x=>x.te.length>=5).map(x=>x.avgTe);
    out.push({trainFrom:f.trainFrom,trainTo:f.trainTo,testTo:f.testTo,chosen:best?best.c:null,trainAvgR:best?best.avgTr:null,trainN:best?best.tr.length:0,testAvgR:best?best.avgTe:null,testN:best?best.te.length:0,allTestAvgR:allTe.length?St.mean(allTe):null});
  }
  /* Gesamtbild: ueber alle Abschnitte */
  const valid=out.filter(o=>o.chosen&&o.testN>=5),oosChosen=valid.length?St.mean(valid.map(o=>o.testAvgR)):null,oosAll=valid.length?St.mean(valid.map(o=>o.allTestAvgR).filter(x=>x!=null)):null;
  const picks={};out.forEach(o=>{if(o.chosen)picks[key(o.chosen)]=(picks[key(o.chosen)]||0)+1;});
  /* Robuste Wahl: bester Durchschnitt aus Einstellung und ihren Nachbarn ueber den ganzen Zeitraum, mindestens 30 Trades */
  const full=Object.fromEntries(cs.map(c=>{const tr=runs.get(key(c));return [key(c),{n:tr.length,avgR:St.mean(tr.map(t=>t.r||0))}];}));
  const rob=cs.filter(c=>full[key(c)].n>=30).map(c=>{const nb=neighbors(c).filter(x=>full[key(x)].n>=20),m=St.mean([full[key(c)].avgR,...nb.map(x=>full[key(x)].avgR)]);return {c,avgR:full[key(c)].avgR,n:full[key(c)].n,around:m};}).sort((a,b)=>b.around-a.around);
  const res={v:1,at:Date.now(),days,trainD,testD,grid:GRID,folds:out,oosChosen,oosAll,picks,robust:rob.slice(0,5),
    verdict:oosChosen==null?'zu wenig Daten':(oosChosen>0&&oosChosen>oosAll+0.05)?'Die Auswahl auf dem Übungsabschnitt hat sich im Testabschnitt bewährt.':'Die Auswahl auf dem Übungsabschnitt hat sich im Testabschnitt NICHT bewährt: Feinabstimmung bringt hier nichts (oder nur Zufall).'};
  fs.mkdirSync(path.join(__dirname,'data'),{recursive:true});fs.writeFileSync(path.join(__dirname,'data','search.json'),JSON.stringify(res));
  const d=t=>new Date(t).toLocaleDateString('de-DE',{day:'2-digit',month:'2-digit'});
  console.log('\nParameter-Suche mit Vorwärts-Prüfung (Sicherheit ab / Stop in Schwankungen / Ziel-Verhältnis)\n');
  out.forEach(o=>console.log(`Üben ${d(o.trainFrom)}–${d(o.trainTo)} → gewählt ${o.chosen?key(o.chosen):'–'} (Übung ${o.chosen?f2(o.trainAvgR)+' R, '+o.trainN+' Trades':'–'}) → Test bis ${d(o.testTo)}: ${o.chosen?f2(o.testAvgR)+' R, '+o.testN+' Trades':'–'}  (Ø aller Einstellungen im Test: ${o.allTestAvgR==null?'–':f2(o.allTestAvgR)} R)`));
  console.log(`\nØ Test mit gewählter Einstellung: ${oosChosen==null?'–':f2(oosChosen)} R · Ø Test aller Einstellungen: ${oosAll==null?'–':f2(oosAll)} R`);
  console.log(res.verdict);
  console.log('\nStabilste Gegend (Einstellung samt Nachbarn im Raster, ganzer Zeitraum):');rob.slice(0,5).forEach(r=>console.log(`  ${key(r.c)}: ${f2(r.avgR)} R bei ${r.n} Trades, mit Nachbarn ${f2(r.around)} R`));
  const env=(()=>{const o={};try{fs.readFileSync(path.join(__dirname,'.env'),'utf8').split(/\r?\n/).forEach(l=>{const m=/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(l);if(m)o[m[1]]=m[2].replace(/^["']|["']$/g,'');});}catch(e){}return {...o,...process.env};})(),remote=Remote.make(env);
  if(remote.ok&&!process.argv.includes('--no-push')){try{await remote.put('/api/bot?k=search',{snap:res});log('Ergebnis an die App gesendet.');}catch(e){log('Senden nicht möglich: '+e.message);}}
}
if(require.main===module)main().catch(e=>{console.error(e);process.exit(1);});
module.exports={combos,neighbors,folds,score,key,GRID};
