#!/usr/bin/env node
/* Rueckrechnung: spielt alle Strategien auf den echten Kerzen der letzten Monate durch (Papierhandel, nichts wird gesendet).
   Start:  node replay.js                     (180 Tage, alle Maerkte des Labors, 50 Zufalls-Kontrollen)
           node replay.js --days 365 --workers 8 --controls 80
           node replay.js --only aktiv,trend  (nur diese Konten, zum schnellen Test)
   Ergebnis: data/replay.json (alles), kurze Zusammenfassung im Terminal, optional an die App gesendet. */
'use strict';
const fs=require('fs'),path=require('path'),os=require('os');
const K=require('./kucoin'),H=require('./history'),E=require('./engine'),Ev=require('./events'),St=require('./stats'),Sim=require('./sim'),W=require('./replay-worker'),M=require('./markets'),Remote=require('./remote');
const {loadConfig,deepMerge}=require('./bot');
const DATA=path.join(__dirname,'data');
const arg=(n,d)=>{const i=process.argv.indexOf('--'+n);return i<0?d:(process.argv[i+1]&&!process.argv[i+1].startsWith('--')?process.argv[i+1]:true);};
const readJson=(f,d)=>{try{return JSON.parse(fs.readFileSync(f,'utf8'));}catch(e){return d;}};
const f1=n=>(Math.round(n*10)/10).toLocaleString('de-DE'),f2=n=>(Math.round(n*100)/100).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2});
const log=m=>console.log(new Date().toLocaleTimeString('de-DE')+'  '+m);
function loadVariants(){return readJson(path.join(__dirname,'variants.json'),null)||readJson(path.join(__dirname,'variants.default.json'),[]);}
/* Zusaetzliche Zufalls-Kontrollen: dieselben Risikoregeln wie das Konto "aktiv", nur der Einstieg ist Zufall */
function makeControls(variants,count){
  const have=variants.filter(v=>v.control).length,base=variants.find(v=>v.id==='aktiv')||variants[0],out=[];
  for(let i=0;i<Math.max(0,count-have);i++)out.push({id:'zufall_k'+String(i+1).padStart(2,'0'),name:'Zufall K'+(i+1),strategy:'random',control:true,params:{prob:0.02,seed:1000+i*17},risk:base.risk||{}});
  return out;
}
/* Markt-Stammdaten: Umsatz, echte Geld-Brief-Spanne (aus den Kurslisten), Leihbarkeit und maximaler Hebel (oeffentliche Liste) */
async function marketMeta(syms,prev){
  const meta={};let tick=[],iso=[];
  try{tick=await K.tickers();}catch(e){log('Kursliste nicht erreichbar: '+e.message);}
  try{iso=await K.isolated();}catch(e){log('Margin-Liste nicht erreichbar: '+e.message);}
  const T=new Map(tick.map(t=>[t.symbol,t])),I=new Map(iso.map(x=>[x.symbol,x]));
  for(const s of syms){
    const t=T.get(s),i=I.get(s),p=(prev||[]).find(m=>m.sym===s)||{},vol=t?+t.volValue:p.vol||0,bid=t?+t.buy:0,ask=t?+t.sell:0;
    meta[s]={sym:s,base:s.replace('-USDT',''),vol,spread:bid>0&&ask>bid?(ask-bid)/((ask+bid)/2):null,
      canShort:i?!!i.baseBorrowEnable&&!!i.tradeEnable:true,canLong:i?!!i.quoteBorrowEnable&&!!i.tradeEnable:true,maxLev:i?+i.maxLeverage:null,fl:i?+i.flDebtRatio:0.95};
  }
  return meta;
}
function downsample(a,n){if(a.length<=n)return a.slice();const o=[],st=(a.length-1)/(n-1);for(let i=0;i<n;i++)o.push(a[Math.round(i*st)]);return o;}
/* Gemeinsame Vorbereitung fuer Rueckrechnung und Parameter-Suche: Maerkte, Verlauf, Analyse auf allen Kernen, BTC-Richtung, Termine */
async function prepare(o){
  const cfg=loadConfig(),days=o.days,stepMs=o.stepMin*60e3,nW=o.workers;
  const lab=readJson(path.join(DATA,'lab.json'),null);
  let syms=(lab&&lab.markets&&lab.markets.length?lab.markets.map(m=>m.sym):null);
  if(!syms){const sel=M.select(await K.symbols(),await K.tickers(),{n:cfg.lab.markets,minVol:cfg.lab.minVolume});syms=sel.map(m=>m.sym);}
  if(!syms.includes('BTC-USDT'))syms.unshift('BTC-USDT');
  const to=Math.floor(Date.now()/3e5)*3e5,t0=Math.ceil((to-days*864e5)/stepMs)*stepMs,n=Math.floor((to-t0)/stepMs);
  log(`${days} Tage, ${syms.length} Märkte, Schritt ${o.stepMin} Min., ${n} Zeitschritte`);
  const meta=await marketMeta(syms,lab&&lab.markets);
  /* 1) Verlauf laden (fehlende Teile, schon geladenes bleibt) */
  const t1=Date.now();
  const ok=await H.ensureAll(syms,t0,to,{concurrency:3,onProgress:(d,tot,s)=>{if(d%5===0||d===tot)log(`  Daten ${d}/${tot} (${s})`);},onError:(s,e)=>log(`  Daten ${s}: ${e.message}`)});
  syms=syms.filter(s=>ok[s]);log(`Daten bereit für ${syms.length} Märkte (${Math.round((Date.now()-t1)/1000)} s)`);
  syms.sort((a,b)=>(meta[b].vol||0)-(meta[a].vol||0));
  /* 2) Analyse und Signale auf allen Kernen */
  const real=o.real,settings={capital:cfg.startCapital,riskPct:cfg.risk.riskPct,maxLev:cfg.risk.maxLev,liqPct:cfg.risk.liqPct};
  const results={};let done=0;const t2=Date.now();
  await W.runPool(syms,{dir:H.DIR,t0,stepMs,n,variants:real.map(v=>({id:v.id,strategy:v.strategy,params:v.params||{}})),settings},nW,m=>{
    if(m.err||!m.res)log(`  ${m.sym}: ${m.err||'keine Daten'}`);else results[m.sym]=m.res;done++;if(done%4===0||done===syms.length)log(`  Analyse ${done}/${syms.length} (${Math.round((Date.now()-t2)/1000)} s)`);});
  const markets=syms.filter(s=>results[s]).map(s=>({sym:s,m:meta[s],c5:H.load(s,'5m'),d:results[s]}));
  const sigRows=real.map(()=>Array.from({length:n},()=>null));
  markets.forEach((mk,mi)=>{for(const [i,vi,dir,conf,why] of mk.d.sigs){(sigRows[vi][i]=sigRows[vi][i]||[]).push({mi,dir,conf,why});}});
  /* 3) BTC-Richtung und Termine */
  const b1=H.load('BTC-USDT','1h'),btc=[];
  for(let i=0;i<n;i++){const T=t0+i*stepMs,end=H.lowerBound(b1.t,T-3600e3+1);btc.push(E.btcState(Array.from(b1.c.subarray(Math.max(0,end-200),end))));}
  return {cfg,markets,sigRows,real,t0,to,n,stepMs,btc,events:Ev.list(t0,to)};
}
function loadEnv(){const o={};try{fs.readFileSync(path.join(__dirname,'.env'),'utf8').split(/\r?\n/).forEach(l=>{const m=/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(l);if(m)o[m[1]]=m[2].replace(/^["']|["']$/g,'');});}catch(e){}return {...o,...process.env};}
/* Nur das gespeicherte Ergebnis (data/replay.json bzw. search.json) erneut an die App senden */
async function pushOnly(){
  const remote=Remote.make(loadEnv());if(!remote.ok){console.log('Kein App-Token gefunden.');return;}
  const r=readJson(path.join(DATA,'replay.json'),null),s=readJson(path.join(DATA,'search.json'),null);
  if(r){await remote.put('/api/bot?k=replay',{snap:compact(r)});console.log('Rückrechnung gesendet.');}
  if(s){await remote.put('/api/bot?k=search',{snap:s});console.log('Parameter-Suche gesendet.');}
  if(!r&&!s)console.log('Noch kein Ergebnis vorhanden.');
}
async function main(){
  if(process.argv.includes('--push-only'))return pushOnly();
  const cfg0=loadConfig(),days=+arg('days',180),stepMin=+arg('step',60),delayMin=+arg('delay',5),split=+arg('split',0.6),nCtl=+arg('controls',50),nW=+arg('workers',Math.max(1,Math.min(10,os.cpus().length-2)));
  const only=arg('only',null),scanMs=cfg0.scan.everyMinutes*60e3;
  log(`Rückrechnung: Einstieg ${delayMin} Min. nach dem Signal`);
  let variants=loadVariants().filter(v=>v.strategy!=='ki'&&(v.lab||'technik')==='technik');variants=variants.concat(makeControls(variants,nCtl));
  if(only&&only!==true){const ids=new Set(String(only).split(','));variants=variants.filter(v=>ids.has(v.id)||v.control);}
  const real=variants.filter(v=>v.strategy!=='random');
  const P=await prepare({days,stepMin,workers:nW,real}),{cfg,markets,sigRows,t0,to,n,stepMs,btc,events}=P;
  const btcI=markets.findIndex(m=>m.sym==='BTC-USDT');
  /* 5) Konten simulieren */
  log(`Simulation von ${variants.length} Konten ...`);const t3=Date.now();
  const tSplit=t0+Math.floor(n*split)*stepMs,out=[];
  for(const v of variants){
    const sigAt=v.strategy==='random'?Sim.randomSigs(v,markets,n,stepMs,scanMs):(()=>{const rows=sigRows[real.indexOf(v)];return i=>rows[i];})();
    const b=Sim.simulate({cfg:deepMerge(cfg,{risk:{maxDrawdownPct:100}}),v,markets,t0,stepMs,n,sigAt,events,btc,delayMs:delayMin*60e3,deepMerge});
    const s=b.s,closed=St.merge(s.closed),seg=f=>closed.filter(f),start=s.start,cv=s.curve,eqAt=t=>{let e=start;for(const [tt,x] of cv){if(tt>t)break;e=x;}return e;};
    const all=St.summarize(closed),is=St.summarize(seg(t=>t.openedAt<tSplit)),oos=St.summarize(seg(t=>t.openedAt>=tSplit));
    const eSplit=eqAt(tSplit),eEnd=cv.length?cv[cv.length-1][1]:start;
    out.push({id:v.id,name:v.name,desc:v.desc,strategy:v.strategy,control:!!v.control,all,is,oos,risk:St.curveStats(cv,start),
      retIs:(eSplit/start-1)*100,retOos:(eEnd/eSplit-1)*100,ret:(eEnd/start-1)*100,blocked:s.blocked,halted:s.halted||null,
      open:s.positions.length,curve:downsample(cv,120).map(([t,e])=>[t,Math.round(e*100)/100]),by:St.breakdown(closed)});
  }
  log(`Simulation fertig (${Math.round((Date.now()-t3)/1000)} s)`);
  /* 6) Statistik: Zufalls-Vergleich, Mehrfachtest, Ampel */
  const ctl=out.filter(r=>r.control),real2=out.filter(r=>!r.control);
  const dist=sel=>ctl.map(r=>sel(r)).sort((a,b)=>a-b);
  const dAll=dist(r=>r.all.avgR),dOos=dist(r=>r.oos.avgR);
  real2.forEach(r=>{r.p=St.pVsControls(r.all.avgR,dAll);r.pOos=St.pVsControls(r.oos.avgR,dOos);});
  const q=St.benjaminiHochberg(real2.map(r=>r.p));real2.forEach((r,i)=>{r.q=q[i];r.ampel=St.ampel({n:r.all.n,avgR:r.all.avgR,ciLo:r.all.ciLo,ret:r.ret,p:r.p,q:r.q,oosAvgR:r.oos.n>=8?r.oos.avgR:null});});
  const q2=r=>({lo:St.quantile(dist(x=>x.all.avgR),0.05),mid:St.quantile(dist(x=>x.all.avgR),0.5),hi:St.quantile(dist(x=>x.all.avgR),0.95)});
  const control={n:ctl.length,avgR:q2(),ret:{lo:St.quantile(dist(x=>x.ret),0.05),mid:St.quantile(dist(x=>x.ret),0.5),hi:St.quantile(dist(x=>x.ret),0.95)}};
  const btcRet=(()=>{const mk=markets[btcI];if(!mk)return null;const p=mk.d.price;let a=0;for(let i=0;i<n;i++)if(p[i]>0){a=p[i];break;}const z=p[n-1]||a;return a>0?(z/a-1)*100:null;})();
  const result={v:1,at:Date.now(),period:{from:t0,to,split:tSplit,days,stepMin,delayMin},markets:markets.length,marketList:markets.map(m=>m.sym.replace('-USDT','')),
    blockedBorrow:markets.filter(m=>m.m.canShort===false).map(m=>m.sym.replace('-USDT','')),control,btcRet,events:events.length,variants:real2.sort((a,b)=>b.all.avgR-a.all.avgR),controlsAll:ctl.map(r=>({id:r.id,avgR:r.all.avgR,ret:r.ret,n:r.all.n}))};
  fs.mkdirSync(DATA,{recursive:true});fs.writeFileSync(path.join(DATA,'replay.json'),JSON.stringify(result));
  /* Ausgabe */
  const pad=(s,n)=>String(s).padEnd(n),num=(s,w)=>String(s).padStart(w);
  console.log(`\nRückrechnung ${new Date(t0).toLocaleDateString('de-DE')} bis ${new Date(to).toLocaleDateString('de-DE')}, ${markets.length} Märkte, BTC ${btcRet==null?'–':f1(btcRet)+' %'}`);
  console.log(`Zufalls-Konten (${ctl.length}): Ø R je Trade zwischen ${f2(control.avgR.lo)} und ${f2(control.avgR.hi)} (Mitte ${f2(control.avgR.mid)}), Ergebnis ${f1(control.ret.lo)} % bis ${f1(control.ret.hi)} %\n`);
  console.log(pad('Konto',26)+num('Trades',7)+num('Ø R',7)+num('Spanne 95 %',16)+num('Ergebnis',10)+num('Übung',8)+num('Test',8)+num('Rückg.',8)+'  Ampel');
  for(const r of result.variants)console.log(pad(r.name,26)+num(r.all.n,7)+num(f2(r.all.avgR),7)+num(r.all.ciLo==null?'–':`${f2(r.all.ciLo)}…${f2(r.all.ciHi)}`,16)+num(f1(r.ret)+' %',10)+num(f1(r.retIs)+' %',8)+num(f1(r.retOos)+' %',8)+num(f1(r.risk.dd)+' %',8)+'  '+r.ampel.label+' ('+r.ampel.why+')');
  console.log('\nÜbung = erste '+Math.round(split*100)+' % des Zeitraums, Test = Rest (nie zum Einstellen benutzt). Papierhandel, keine Anlageberatung.');
  /* 7) an die App senden */
  const env=(()=>{const o={};try{fs.readFileSync(path.join(__dirname,'.env'),'utf8').split(/\r?\n/).forEach(l=>{const m=/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(l);if(m)o[m[1]]=m[2].replace(/^["']|["']$/g,'');});}catch(e){}return {...o,...process.env};})();
  const remote=Remote.make(env);
  if(remote.ok&&!process.argv.includes('--no-push')){
    try{await remote.put('/api/bot?k=replay',{snap:compact(result)});log('Ergebnis an die App gesendet.');}catch(e){log('Senden an die App nicht möglich ('+e.message+'). Ergebnis liegt in data/replay.json.');}
  }
}
/* Kompakte Fassung fuer die App (unter 200 KB) */
function compact(r){
  return {v:1,at:r.at,period:r.period,markets:r.markets,btcRet:r.btcRet,control:r.control,blockedBorrow:r.blockedBorrow,events:r.events,
    variants:r.variants.map(x=>({id:x.id,name:x.name,desc:x.desc,strategy:x.strategy,n:x.all.n,avgR:x.all.avgR,ciLo:x.all.ciLo,ciHi:x.all.ciHi,pf:isFinite(x.all.pf)?x.all.pf:null,win:x.all.win,ret:x.ret,retIs:x.retIs,retOos:x.retOos,nIs:x.is.n,nOos:x.oos.n,avgROos:x.oos.avgR,dd:x.risk.dd,sharpe:x.risk.sharpe,sortino:x.risk.sortino,calmar:x.risk.calmar,fees:x.all.fees,p:x.p,q:x.q,ampel:x.ampel,blocked:x.blocked,curve:downsample(x.curve,50),by:{market:x.by.market.slice(0,4).concat(x.by.market.slice(-2)),side:x.by.side,hour:x.by.hour}}))};
}
if(require.main===module)main().catch(e=>{console.error(e);process.exit(1);});
module.exports={makeControls,marketMeta,compact,prepare,downsample,loadVariants};
