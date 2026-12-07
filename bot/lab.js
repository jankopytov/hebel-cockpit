#!/usr/bin/env node
/* Labor: viele virtuelle Konten (Varianten) laufen gleichzeitig auf denselben Marktdaten, damit Strategien fair verglichen werden.
   Start: node lab.js          (laeuft dauerhaft)
          node lab.js --once   (ein Durchlauf zum Testen)
          node lab.js --reset  (alle Konten zuruecksetzen)
   Alles ist Papierhandel mit Spielgeld. Es gibt keinen Zugang zu einem Boersenkonto. */
'use strict';
const fs=require('fs'),path=require('path');
const {PaperBroker,round}=require('./broker'),K=require('./kucoin'),B=require('./brain'),S=require('./strategies'),M=require('./markets'),Remote=require('./remote'),Push=require('./push');
const GA=require('./grid'),NOTE=require('./notify'),DC=require('./deploycheck'),ACC=require('./account'),CAL=require('./calib'),XT=require('./extras'),NL=require('./newslab'),E=require('./engine'),Ev=require('./events'),Ops=require('./ops'),Ai=require('./ai'),Dry=require('./dryrun'),Evl=require('./evaluate');
const Nach=require('../web/js/nachrichten.js'),Patterns=require('../web/js/patterns.js'),Analysis=require('../web/js/analysis.js'),Decide=require('../web/js/entscheidung.js');
const {loadConfig,deepMerge}=require('./bot');

const ROOT=__dirname,DATA=process.env.HEBEL_DATA||path.join(ROOT,'data'),STATE=path.join(DATA,'lab.json'),LOG=path.join(DATA,'log.txt'),CSV=path.join(DATA,'trades.csv');
const IVS=['15m','1h','4h','1d'],TTL={'15m':4*60e3,'1h':14*60e3,'4h':55*60e3,'1d':3*3600e3};
function readJson(f,def){try{return JSON.parse(fs.readFileSync(f,'utf8'));}catch(e){return def;}}
function loadVariants(){return readJson(path.join(ROOT,'variants.json'),null)||readJson(path.join(ROOT,'variants.default.json'),[]);}
function loadEnv(){const o={};try{fs.readFileSync(path.join(ROOT,'.env'),'utf8').split(/\r?\n/).forEach(l=>{const m=/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(l);if(m)o[m[1]]=m[2].replace(/^["']|["']$/g,'');});}catch(e){}return {...o,...process.env};}
const stamp=ts=>new Date(ts||Date.now()).toLocaleString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
function log(msg){const line=`${stamp()}  ${msg}`;console.log(line);try{fs.mkdirSync(DATA,{recursive:true});Ops.rotate(LOG);fs.appendFileSync(LOG,line+'\n');}catch(e){}}
function saveState(s){fs.mkdirSync(DATA,{recursive:true});const tmp=STATE+'.tmp';fs.writeFileSync(tmp,JSON.stringify(s));fs.renameSync(tmp,STATE);}
let tradeHook=null;
function logTrade(v,r){
  if(tradeHook)try{tradeHook(v,r);}catch(e){}
  log(`[${v.id}] GESCHLOSSEN ${r.sym.replace('-USDT','')} ${r.side==='long'?'Long':'Short'} ${r.lev}x: ${r.pnl>=0?'+':''}${r.pnl} € (${r.reason}, ${r.r==null?'':r.r+' R'})`);
  Ops.archiveTrade(DATA,v.id,r);
  try{if(!fs.existsSync(CSV))fs.writeFileSync(CSV,'Konto;Eröffnet;Geschlossen;Markt;Richtung;Hebel;Einsatz;Einstieg;Ausstieg;Grund;Brutto;Gebühren;Zinsen;Ergebnis;R;Grund des Einstiegs\n');
    fs.appendFileSync(CSV,[v.id,stamp(r.openedAt),stamp(r.closedAt),r.sym,r.side,r.lev,r.margin,r.entry,r.exit,r.reason,r.gross,r.fees,r.interest,r.pnl,r.r,(r.meta&&r.meta.why)||''].join(';')+'\n');}catch(e){}
}
const seedRand=E.seedRand,hashStr=E.hashStr;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function pool(items,n,fn){const out=[];let i=0;await Promise.all(Array.from({length:Math.min(n,items.length)},async()=>{while(i<items.length){const k=i++;out[k]=await fn(items[k],k);}}));return out;}

/* Kerzen mit Zwischenspeicher; Muster und Rueckblick werden nur neu gerechnet, wenn eine neue Kerze da ist */
class Feed{
  constructor(){this.c=new Map();}
  async get(sym,iv,now){
    const key=sym+'|'+iv,e=this.c.get(key);
    if(e&&now-e.at<TTL[iv])return e;
    const data=await K.candles(sym,iv,300);
    const sig=data.length+':'+(data.length?data[data.length-1].t:0),keep=e&&e.sig===sig;
    const n={at:now,data,sig,pat:keep?e.pat:(data.length>=60?Patterns.detect(data):null),bt:keep?e.bt:(data.length>=60?Patterns.backtest(data,{horizon:12}):null)};
    this.c.set(key,n);return n;
  }
}

async function main(){
  const args=process.argv.slice(2),once=args.includes('--once'),cfg=loadConfig(),env=loadEnv();
  if(process.env.HEBEL_NO_PUSH){cfg.app={...cfg.app,push:false};cfg.ai={...cfg.ai,budgetPerDay:0};}
  if(cfg.mode!=='paper'){console.error('Nur Papiermodus. Echtes Geld wird absichtlich nicht bewegt.');process.exit(1);}
  if(args.includes('--reset')){try{fs.unlinkSync(STATE);}catch(e){}log('Alle Konten zurückgesetzt.');}
  const variants=loadVariants(),state=readJson(STATE,null)||{created:Date.now(),variants:{},markets:[],marketsAt:0,last:{},bench:null,scans:0};
  const brokers={};
  for(const v of variants){
    const vcfg=deepMerge(cfg,{risk:v.risk||{},protect:v.protect||{},plan:v.plan||{}});
    const b=new PaperBroker(vcfg,state.variants[v.id]);state.variants[v.id]=b.s;brokers[v.id]=b;
  }
  /* Raster-Konten (Test 4): laufen Kerze für Kerze mit 5-Minuten-Daten, getrennt von den anderen Konten */
  const gridDefs=readJson(path.join(ROOT,'raster.json'),null)||readJson(path.join(ROOT,'raster.default.json'),[]);state.grid=state.grid||{};
  const gridAccts=gridDefs.map(d=>{const a=new GA.GridAccount({capital:d.capital||1000,unit:d.unit,levels:d.levels||8,maxUnits:d.maxUnits||d.levels||8,fee:cfg.costs.feeRate,halfSpread:0.0003,interestDay:cfg.costs.interestPerDay},state.grid[d.id]);state.grid[d.id]=a.s;return {d,a};});
  let gridAt=0;
  async function gridTick(now){
    if(now-gridAt<120e3||!gridAccts.length)return;gridAt=now;
    for(const sym of [...new Set(gridAccts.map(x=>x.d.market))]){
      try{
        const accts=gridAccts.filter(x=>x.d.market===sym),fresh=accts.filter(x=>x.a.s.n===0);
        if(fresh.length){const seed=(await K.candles(sym,'5m',1400)).filter(k=>k.t+300e3<=now);for(const x of fresh){seed.forEach(k=>x.a.step(k,true));x.a.recal();log(`[${x.d.id}] Raster-Konto eingelernt (${seed.length} Kerzen), Mitte ${x.a.s.anchor.toPrecision(6)}, Abstand ${(x.a.s.spacing/x.a.s.anchor*100).toFixed(2)} %`);}}
        const cs=(await K.candles(sym,'5m',40)).filter(k=>k.t+300e3<=now).sort((p,q)=>p.t-q.t);
        for(const x of accts){const was=x.a.s.liquidated,n0=x.a.s.closed;for(const k of cs)if(k.t>x.a.s.lastT)x.a.step(k,false);
          if(x.a.s.closed>n0)pushNow=true;
          if(!was&&x.a.s.liquidated){log(`[${x.d.id}] LIQUIDIERT: das Raster-Konto ist aufgebraucht.`);notify.send('liq-'+x.d.id,'Raster-Konto liquidiert',`Das Spielgeld-Konto „${x.d.name}“ wurde liquidiert.`,{priority:4,cooldownMin:720,tags:['rotating_light']});}}
      }catch(e){log(`Raster ${sym}: ${e.message}`);}
    }
  }
  const gridSnap=()=>gridAccts.map(({d,a})=>{const px=prices[d.market]||a.s.anchor,r=a.summary(px),s=a.s;return {id:d.id,name:d.name,desc:d.desc,market:d.market.replace('-USDT',''),unit:d.unit,levels:d.levels,capital:d.capital,equity:r.final,ret:r.ret,maxDD:r.maxDD,liquidated:r.liquidated,liqAt:r.liqAt,closed:r.closed,winRate:r.winRate,pnlClosed:r.pnlClosed,floating:r.floating,fees:r.fees,interest:r.interest,openUnits:r.openUnits,maxNotional:r.maxNotional,spacingPct:r.spacingPct,anchor:s.anchor,started:s.started,hold:s.p0&&px?(px/s.p0-1)*100:null,price:px,curve:s.curve.slice(-200).filter((_,i,arr)=>i%Math.ceil(arr.length/60||1)===0)};});
  const notify=NOTE.make(env,cfg.notify,log),remote=Remote.make(env),feed=new Feed(),prices={},health=new Ops.Health(Date.now()),dry=cfg.dryrun||{};
  tradeHook=(v,r)=>{if(v.id==='fazit_regeln')notify.send('fz-close-'+r.sym,'Fazit-Konto: Trade beendet',`${r.sym.replace('-USDT','')} ${r.side==='long'?'Long':'Short'} beendet (${r.reason}): ${r.pnl>=0?'Plus':'Minus'}${r.r==null?'':', '+r.r+' R'}`,{cooldownMin:1,tags:[r.pnl>=0?'white_check_mark':'x']});};
  const ai=new Ai.AiAccount({remote,cfg:cfg.ai,state,knowledgeFile:path.join(ROOT,'wissen.md'),log});
  let lastPush=0,pushNow=true,pushWarned=0,lastCurve=0,lastScan=0,lastNews=0,lastDeploy=0,ratesAt=0,lastFazit=0,lastFut=0,lastPred=0,calEval=null,calEvalAt=0,lastBackup=0,reportAt=0,reportSent=0,stopping=false,pauseLogged=null,evalCache=null,evalAt=0,reportCache=null;
  /* Tagesbericht alle 6 Stunden: als Text in data/tagesbericht.txt und (beim naechsten Senden) in der App */
  function makeReport(now){
    if(now-reportAt<6*3600e3)return;reportAt=now;
    const ev=evaluation(now),h=health.status(now,Ops.killSwitch(DATA));reportCache=Evl.dailyReport(ev,{now,health:h});
    const L=[`Tagesbericht ${stamp(now)}`,'',...reportCache.lines,'',reportCache.pause.length?'Empfehlung pausieren:':'Keine Pause-Empfehlung.',...reportCache.pause.map(p=>`  - ${p.name}: ${p.why}`),'',reportCache.promising.length?'Sieht belastbar aus:':'',...reportCache.promising.map(p=>`  - ${p.name}: ${p.why}`)];
    try{fs.writeFileSync(path.join(DATA,'tagesbericht.txt'),L.join('\n')+'\n');}catch(e){}
    log('Tagesbericht erstellt (data/tagesbericht.txt)');
  }
  notify.send('start','Labor gestartet',`Das Labor läuft mit ${variants.length} Spielgeld-Konten.${notify.on?'':''}`,{cooldownMin:30,tags:['robot_face']});
  log(`Labor gestartet (Papiermodus): ${variants.length} Konten à ${cfg.startCapital} € auf gemeinsamen Marktdaten.`);

  const mkt=sym=>state.markets.find(m=>m.sym===sym);
  async function ensureMarkets(now){
    if(state.markets.length&&now-state.marketsAt<cfg.lab.refreshMarketsHours*3600e3)return;
    try{
      let sel=M.select(await K.symbols(),await K.tickers(),{n:cfg.lab.markets,minVol:cfg.lab.minVolume});
      try{sel=M.withMargin(sel,await K.isolated());}catch(e){log('Hinweis: Leih-Liste nicht erreichbar, Leihbarkeit wird nicht geprüft ('+e.message+')');}
      if(sel.length){state.markets=sel;state.marketsAt=now;const ns=sel.filter(m=>m.canShort===false).length;log(`Märkte ausgewählt: ${sel.length} liquide Hebel-Märkte (${sel.slice(0,8).map(m=>m.base).join(', ')} …)${ns?`, ${ns} ohne Short-Möglichkeit`:''}`);}
    }catch(e){log('Marktauswahl fehlgeschlagen: '+e.message);}
  }
  /* Kurse holen, unplausible Spruenge pruefen, aktuelle Geld-Brief-Spanne und Umsatz je Markt nachfuehren */
  async function refreshPrices(now){
    try{
      const tk=await K.tickers();let n=0;
      tk.forEach(t=>{const p=+t.last;if(!(p>0))return;if(!health.accept(t.symbol,prices[t.symbol],p))return;prices[t.symbol]=p;n++;
        const m=mkt(t.symbol);if(m){const bid=+t.buy,ask=+t.sell;if(bid>0&&ask>bid)m.spread=(ask-bid)/((ask+bid)/2);const v=+t.volValue;if(v>0)m.vol=v;}});
      if(n)health.priceOk(now);else health.priceFail(now,'keine Kurse erhalten');
    }catch(e){health.priceFail(now,e.message);log('Kurse: '+e.message);}
  }
  const allPositions=()=>Object.entries(brokers).flatMap(([id,b])=>b.s.positions.map(p=>({id,b,p})));

  async function manage(now){
    await refreshPrices(now);
    const open=allPositions(),pend=Object.entries(brokers).flatMap(([id,b])=>(b.s.pending||[]).map(o=>({id,b,o})));
    const syms=[...new Set(open.map(x=>x.p.sym).concat(pend.map(x=>x.o.sym)))];
    await pool(syms,3,async sym=>{
      try{
        const cs=(await K.candles(sym,'1m',60)).filter(k=>k.t+60e3<=now);
        for(const x of pend.filter(o=>o.o.sym===sym)){
          const opened=x.b.fillPending(sym,cs,x.b.equity(prices)),v=variants.find(q=>q.id===x.id);
          opened.forEach(p=>{pushNow=true;log(`[${x.id}] LIMIT GEFÜLLT ${sym.replace('-USDT','')} ${p.side==='long'?'Long':'Short'} zu ${p.entry.toPrecision(6)}`);x.b.sweep(p,cs).forEach(r=>logTrade(v,r));});
        }
        for(const x of allPositions().filter(o=>o.p.sym===sym)){
          const v=variants.find(q=>q.id===x.id),recs=x.b.sweep(x.p,cs);recs.forEach(r=>{logTrade(v,r);pushNow=true;});
        }
      }catch(e){log(`Prüfung ${sym}: ${e.message}`);}
    });
    for(const v of variants){
      const b=brokers[v.id];b.rollDay(now,prices);
      if(b.checkBrake(prices,now)){log(`[${v.id}] ${b.s.halted}`);notify.send('brake-'+v.id,'Notbremse im Labor',`Das Spielgeld-Konto „${v.name}“ ist unter die Verlustgrenze gefallen und gestoppt.`,{priority:4,cooldownMin:720,tags:['rotating_light']});for(const p of [...b.s.positions])logTrade(v,b.close(p,prices[p.sym]||p.entry,now,'notbremse'));b.s.pending=[];pushNow=true;}
    }
    if(now-lastCurve>=cfg.lab.curveEveryMinutes*60e3){lastCurve=now;for(const v of variants)brokers[v.id].snapshot(prices,now);}
  }

  async function scanMarket(m,now,news,quiet,macro){
    const byIv={},pats={},bts={};
    for(const iv of IVS){const e=await feed.get(m.sym,iv,now);byIv[iv]=e.data;pats[iv]=e.pat;bts[iv]=e.bt;}
    const price=prices[m.sym];if(!price)return null;
    const tfs={};IVS.forEach(iv=>{if(byIv[iv].length>=60&&pats[iv])tfs[iv]={c:byIv[iv],pat:pats[iv],bt:bts[iv]};});
    if(!Object.keys(tfs).length)return null;
    const inp={price,tfs,news:news||null,macro:macro||null},an=Analysis.analyze(inp);if(!an)return null;
    const rule=Decide.ruleVerdict(an,{price,settings:{capital:cfg.startCapital,riskPct:cfg.risk.riskPct,maxLev:cfg.risk.maxLev,liqPct:cfg.risk.liqPct},macro:macro||null});
    if(!quiet){state.last[m.sym]={sym:m.sym,verdict:rule.verdict,score:an.score,conf:rule.conf,up:rule.probs.up,down:rule.probs.down,at:now};
    if(!state.bench)state.bench={t0:now,p0:{}};
    if(!state.bench.p0[m.sym])state.bench.p0[m.sym]=price;}
    const er=byIv['1h']&&byIv['1h'].length>49?E.efficiency(byIv['1h'].map(x=>x.c)):null;
    return {m,price,an,rule,byIv,pats,bts,er,sigma:an.sigmaDaily||an.atrPct/100*3};
  }
  const countBlocked=(b,why)=>{b.s.blocked=b.s.blocked||{};b.s.blocked[why]=(b.s.blocked[why]||0)+1;};

  async function scan(now){
    state.scans++;const t0=Date.now();let analysed=0,signals=0,entries=0;
    await ensureMarkets(now);
    const ctxs=[];
    await pool(state.markets,3,async m=>{try{const c=await scanMarket(m,now);if(c){ctxs.push(c);analysed++;}}catch(e){log(`${m.base}: ${e.message}`);}});
    ctxs.sort((a,b)=>b.m.vol-a.m.vol);ai.startScan();recordPredictions(ctxs,now);
    let btcSt={dir:0,ret24:0};try{const e=await feed.get('BTC-USDT','1h',now);btcSt=E.btcState(e.data.map(x=>x.c));}catch(e){}
    const blackout=Ev.blackout(Ev.list(now-864e5,now+864e5),now),pause=health.pause(now,Ops.killSwitch(DATA));
    if(pause!==pauseLogged){pauseLogged=pause;if(pause){log('PAUSE für neue Einstiege: '+pause);notify.send('pause','Labor pausiert',pause,{priority:4,cooldownMin:120,tags:['warning']});}else{log('Pause beendet, Einstiege wieder möglich.');notify.send('pause-ende','Labor läuft wieder','Die Pause ist beendet, neue Einstiege sind wieder möglich.',{cooldownMin:30,tags:['white_check_mark']});}}
    if(!pause){
      for(const v of variants){
        if((v.lab||'technik')!=='technik')continue;
        const b=brokers[v.id],fn=S.REGISTRY[v.strategy==='ki'?'analysis':v.strategy];if(!fn||b.s.halted)continue;
        for(const c of ctxs){
          const rand=seedRand(((v.params&&v.params.seed)||1)*7919+state.scans*104729+hashStr(c.m.sym));
          let sig=null;try{sig=fn({sym:c.m.sym,price:c.price,an:c.an,rule:c.rule,byIv:c.byIv,pats:c.pats,bts:c.bts,rand},v.params||{});}catch(e){log(`[${v.id}] ${c.m.base}: ${e.message}`);}
          if(!sig)continue;signals++;
          const sym=c.m.sym,open=b.s.positions.find(p=>p.sym===sym),ex=v.exit||{};
          if(open&&ex.reverse&&open.dir!==(sig.side==='long'?1:-1)&&sig.conf>=(ex.reverseConf||0)&&now-open.openedAt>=3600e3){logTrade(v,b.close(open,c.price,now,'umkehr'));pushNow=true;continue;}
          if(sig.conf<(v.minSig||0))continue;
          const g=E.gate(v,{side:sig.side,sym,m:c.m,regime:E.regimeOf(c.er),btc:btcSt,blackout});
          if(!g.ok){countBlocked(b,g.why);continue;}
          const eq0=b.equity(prices);
          if(!b.canOpen(sym,sig.side,now,{eq:eq0,riskEur:0}).ok)continue;
          let why=sig.why;
          if(v.strategy==='ki'){
            const r=await ai.check(sym,{an:c.an,rule:c.rule},c.price,now);
            if(!r.ok){countBlocked(b,'ki');continue;}
            sig={...sig,side:r.side};why=`${sig.why} · ${r.note}`;pushNow=true;
          }
          const eq=b.equity(prices),plan=E.planEntry(v,b.cfg,c.m,c.an.atrPct,c.sigma,sig.side,eq);
          if(plan.margin<cfg.risk.minMargin){countBlocked(b,'einsatz_zu_klein');continue;}
          const can=b.canOpen(sym,sig.side,now,{eq,riskEur:plan.maxLoss});if(!can.ok){if(/Gesamtrisiko/.test(can.reason))countBlocked(b,'gesamtrisiko');continue;}
          if(v.entry&&v.entry.type==='limit'){
            if((b.s.pending||[]).some(x=>x.sym===sym))continue;
            const dir=sig.side==='long'?1:-1,lim=c.price*(1-dir*(v.entry.atr||0.3)*c.an.atrPct/100);
            b.limitOrder(sym,sig.side,lim,plan,now,now+(v.entry.waitMin||60)*60e3,{why,conf:sig.conf});entries++;
            log(`[${v.id}] LIMIT-AUFTRAG ${c.m.base} ${sig.side==='long'?'Long':'Short'} bei ${lim.toPrecision(6)} (Kurs ${c.price.toPrecision(6)}), gültig ${v.entry.waitMin||60} Min.`);continue;
          }
          const o=b.open(sym,sig.side,c.price,plan,now,{why,conf:sig.conf});if(!o.ok)continue;
          entries++;pushNow=true;
          log(`[${v.id}] EINSTIEG ${c.m.base} ${sig.side==='long'?'Long':'Short'} ${plan.lev}x mit ${round(plan.margin)} € zu ${o.pos.entry.toPrecision(6)}, Stop ${o.pos.stop.toPrecision(6)}, Ziel ${o.pos.tp.toPrecision(6)}, max. Verlust ${round(plan.maxLoss)} € (${why})`);
          if(dry.enabled&&(dry.variants||['aktiv']).includes(v.id)){
            const d=Dry.buildOrders({sym,side:sig.side,plan,entry:o.pos.entry,stop:o.pos.stop,tp:o.pos.tp,meta:{...c.m,tradeEnable:c.m.tradeEnable,maxLeverage:c.m.maxLev,quoteBorrowEnable:c.m.canLong!==false,baseBorrowEnable:c.m.canShort!==false}});
            Dry.record(DATA,{t:now,konto:v.id,sym,side:sig.side,ok:d.ok,checks:d.checks,steps:d.steps,sent:false});state.dry=state.dry||{n:0,bad:0};state.dry.n++;if(!d.ok)state.dry.bad++;
          }
        }
      }
    }
    const strong=ctxs.filter(c=>c.rule.verdict!=='ABWARTEN').length;
    health.scanOk(Date.now());
    log(`Durchlauf ${state.scans}: ${analysed} von ${state.markets.length} Märkten ausgewertet, ${strong} mit Analyse-Signal, ${signals} Strategie-Signale, ${entries} Einstiege${blackout?` (Termin-Sperre: ${blackout})`:''} (${Math.round((Date.now()-t0)/1000)} s)`);
  }

  /* ---- Echte Gebühr und Zinsen aus deinem Konto (nur Lesen), falls ein Schlüssel in bot/.env steht ---- */
  async function refreshRates(now){
    if(now-ratesAt<6*3600e3)return;ratesAt=now;const c=ACC.creds(env);if(!c.ok)return;
    try{
      const r=await ACC.fetchRates(env,{now});
      if(!r.ok){log('Konto-Sätze nicht abrufbar: '+(r.errors.join(' | ')||r.why)+' (das Labor rechnet weiter mit Schätzungen)');return;}
      const nc=ACC.applyRates(cfg.costs,r);cfg.costs=nc;
      for(const b of Object.values(brokers))b.cfg.costs={...b.cfg.costs,feeRate:nc.feeRate,interestPerDay:nc.interestPerDay,interestShortPerDay:nc.interestShortPerDay};
      state.rates={at:now,fee:nc.feeRate,usdtDay:nc.interestPerDay,shortDay:nc.interestShortPerDay};
      log(`Sätze aus deinem Konto übernommen: Gebühr ${(nc.feeRate*100).toFixed(3)} % je Seite, Zins USDT ${(nc.interestPerDay*100).toFixed(4)} %/Tag, Short ${(nc.interestShortPerDay*100).toFixed(4)} %/Tag${r.errors.length?' ('+r.errors.length+' Teil(e) nicht abrufbar, dort bleibt die Schätzung)':''}`);
    }catch(e){log('Konto-Sätze: '+e.message);}
  }
  /* ---- Zusatzdaten und laufende Trefferprüfung ---- */
  const clampN=(x,a,b)=>Math.max(a,Math.min(b,x));
  async function futScan(now){
    if(!remote.ok)return;
    const c=await XT.contracts();state.fut={at:now,fut:c.fut};
    await remote.put('/api/bot?k=fut',{snap:{at:now,fut:c.fut}});
    if(now-(state.futLogAt||0)>=3600e3){state.futLogAt=now;
      try{const rows=state.markets.map(m=>{const r=c.fut[m.base];return r?{t:now,b:m.base,fr:r[0],pfr:r[1],oi:r[2],mark:r[3]}:null;}).filter(Boolean);
        if(rows.length)fs.appendFileSync(path.join(DATA,'futures.jsonl'),rows.map(r=>JSON.stringify(r)).join('\n')+'\n');}catch(e){}}
  }
  /* Jede Stunde die aktuellen Prognosen aller Märkte festhalten und nach 1 bzw. 3 Tagen gegen den echten Kurs prüfen */
  function recordPredictions(ctxs,now){
    const cal=state.cal=state.cal||{open:[],done:[]};
    if(now-lastPred<3600e3)return;lastPred=now;
    for(const c of ctxs){const sg=c.sigma;if(!(c.price>0&&sg>0))continue;
      const tilt=clampN(c.an.score/100*0.25*c.an.confidence/60,-0.25,0.25);
      cal.open.push({t:now,sym:c.m.sym,P0:c.price,sg,tilt,pF:(c.rule.probs.up+(100-c.rule.probs.up-c.rule.probs.down)/2)/100});}
    if(cal.open.length>4000)cal.open.splice(0,cal.open.length-4000);
  }
  function settlePredictions(now){
    const cal=state.cal;if(!cal)return;const keep=[];
    for(const r of cal.open){
      const px=prices[r.sym];
      for(const h of [1,3]){
        if(r['d'+h]||now<r.t+h*864e5||!(px>0))continue;
        if(now>r.t+h*864e5+3*3600e3){r['d'+h]=2;continue;}   // zu spät (Labor war aus): nicht werten
        const z=Math.log(px/r.P0)/(r.sg*Math.sqrt(h)),mu=r.tilt*Math.sqrt(h);r['d'+h]=1;
        cal.done.push({h,mu,z,up:z>0?1:0,pUp:CAL.Phi(mu),pF:r.pF,day:Math.floor(r.t/(7*864e5))});
      }
      if(!(r.d1&&r.d3)&&now<r.t+4*864e5)keep.push(r);
    }
    cal.open=keep;if(cal.done.length>9000)cal.done.splice(0,cal.done.length-9000);
  }
  function calibLive(now){
    const cal=state.cal;if(!cal||!cal.done.length)return null;
    if(!calEval||now-calEvalAt>=15*60e3){calEvalAt=now;calEval=CAL.evaluate(cal.done,{B:80});}
    const o={n:cal.done.length,open:cal.open.length,h:{}};
    for(const h of Object.keys(calEval)){const e=calEval[h];o.h[h]=e.k80?{n:e.n,cov50:e.cov50,cov80:e.cov80,hit:e.hitRate,hitN:e.hitN,slope:e.slope&&e.slope.b,skill:e.skill}:{n:e.n};}
    return o;
  }
  /* ---- Experiment 3: dem Fazit der App folgen ---- */
  async function fazitScan(now){
    const fc=cfg.fazit||{},bases=fc.markets||['BTC','XRP'],mk=bases.map(b=>state.markets.find(m=>m.base===b)).filter(Boolean);
    if(!mk.length||!remote.ok)return;
    const items=mk.map(m=>({s:m.base,q:NL.NAMES[m.base]||m.base+' Krypto'}));
    let res=null,mac=null;
    try{res=(await remote.get('/api/newsall?lang=de&limit=6&items='+encodeURIComponent(JSON.stringify(items)),45000)).items;}catch(e){log('Fazit-Nachrichten: '+e.message);}
    try{mac=await remote.get('/api/macro?limit=6',45000);}catch(e){}
    const ms=mac&&mac.themes?Nach.summarizeMacro(mac.themes):null,macro=ms&&ms.n>=6?{n:ms.n,score:ms.score,pos:ms.pos,neg:ms.neg,hot:ms.hot,themes:ms.themes,text:Nach.describe(ms,'Politik und Wirtschaft')}:null;
    state.fazit=state.fazit||{};
    for(const m of mk){
      const it=res&&res[m.base]&&res[m.base].items,sm=it&&it.length?Nach.summarize(it):null,news=sm&&sm.n>=3?{n:sm.n,score:sm.score,pos:sm.pos,neg:sm.neg,themes:sm.themes,text:Nach.describe(sm,'Schlagzeilen zum Markt')}:null;
      const c=await scanMarket(m,now,news,true,macro);if(!c)continue;
      const vd=c.rule.verdict,side=vd==='LONG'?'long':vd==='SHORT'?'short':null;
      const prevVd=state.fazit[m.sym]&&state.fazit[m.sym].verdict;
      if(vd!=='ABWARTEN'&&prevVd&&vd!==prevVd&&((cfg.notify&&cfg.notify.markets)||['BTC','XRP']).includes(m.base))notify.send('fazit-'+m.sym,`Fazit ${m.base}: ${vd} (${c.rule.conf} %)`,`Das Fazit für ${m.base} hat sich von ${prevVd} auf ${vd} geändert.`,{cooldownMin:180,tags:[vd==='LONG'?'chart_with_upwards_trend':'chart_with_downwards_trend']});
      state.fazit[m.sym]={sym:m.sym,base:m.base,verdict:vd,conf:c.rule.conf,up:c.rule.probs.up,down:c.rule.probs.down,news:!!news,macro:!!macro,at:now};
      let kiSide;const kiNeeded=variants.some(v=>v.strategy==='fazit_ki'&&side&&!brokers[v.id].s.positions.some(p=>p.sym===m.sym));
      if(kiNeeded){const r=await ai.check(m.sym,{an:c.an,rule:c.rule},c.price,now);kiSide=r.ok?r.side:null;if(!r.ok)state.fazit[m.sym].ki=r.why;else state.fazit[m.sym].ki=r.note;}
      for(const v of variants){
        if(v.lab!=='fazit')continue;const b=brokers[v.id];if(b.s.halted)continue;
        const open=b.s.positions.find(p=>p.sym===m.sym);
        /* Ausstieg, wenn das Fazit gegenüber dem Einstieg kippt. Gemessen am Fazit beim Einstieg, damit auch die Zufalls-Konten (zufällige Richtung) fair behandelt werden. */
        const fzEntry=open&&open.meta&&open.meta.fz;
        if(open&&side&&fzEntry&&fzEntry!==side){logTrade(v,b.close(open,c.price,now,'umkehr'));pushNow=true;continue;}
        if(open||!side)continue;
        let s2=null,why=`Fazit ${vd} ${c.rule.conf} %`;
        if(v.strategy==='fazit_regeln')s2=side;
        else if(v.strategy==='fazit_ki'){s2=kiSide===side?side:null;if(s2)why+=' · KI einig';}
        else if(v.strategy==='fazit_zufall'){const rr=seedRand(((v.params&&v.params.seed)||1)*7919+hashStr(m.sym)+Math.floor(now/9e5));s2=rr()<0.5?'long':'short';why='Zufall (Kontrolle), Zeitpunkt wie beim Fazit';}
        if(!s2)continue;
        const g=E.gate(v,{side:s2,sym:m.sym,m,regime:E.regimeOf(c.er),btc:null,blackout:null});if(!g.ok){countBlocked(b,g.why);continue;}
        const eq=b.equity(prices),plan=E.planEntry(v,b.cfg,m,c.an.atrPct,c.sigma,s2,eq);
        if(plan.margin<cfg.risk.minMargin){countBlocked(b,'einsatz_zu_klein');continue;}
        const can=b.canOpen(m.sym,s2,now,{eq,riskEur:plan.maxLoss});if(!can.ok)continue;
        const o=b.open(m.sym,s2,c.price,plan,now,{why,conf:c.rule.conf,fz:side});if(!o.ok)continue;pushNow=true;
        if(v.id==='fazit_regeln')notify.send('fz-open-'+m.sym,'Fazit-Konto: Trade eröffnet',`${m.base} ${s2==='long'?'Long':'Short'} (${why}), Spielgeld`,{cooldownMin:1,tags:['moneybag']});
        log(`[${v.id}] FAZIT-EINSTIEG ${m.base} ${s2==='long'?'Long':'Short'} ${plan.lev}x mit ${round(plan.margin)} € zu ${o.pos.entry.toPrecision(6)}, Stop ${o.pos.stop.toPrecision(6)}, Ziel ${o.pos.tp.toPrecision(6)} (${why})`);
      }
    }
  }
  /* ---- Experiment 2: Nachrichten ---- */
  const NEWSLOG=path.join(DATA,'news-events.jsonl'),newsLog=o=>{try{fs.appendFileSync(NEWSLOG,JSON.stringify(o)+'\n');}catch(e){}};
  async function newsTrade(ev,sym,m,sum,now){
    const c=await scanMarket(m,now,sum,true);if(!c)return;
    const verdict={verdict:c.rule.verdict,conf:c.rule.conf};
    for(const v of variants){
      if(v.lab!=='news')continue;
      const b=brokers[v.id];if(b.s.halted)continue;
      const rand=seedRand(((v.params&&v.params.seed)||1)*7919+hashStr(ev.id+sym));
      const d=NL.decide(v,{ev,verdict,rand});if(!d)continue;
      const g=E.gate(v,{side:d.side,sym,m,regime:E.regimeOf(c.er),btc:null,blackout:null});if(!g.ok){countBlocked(b,g.why);continue;}
      if(!b.canOpen(sym,d.side,now,{eq:b.equity(prices),riskEur:0}).ok)continue;
      let why=d.why;
      if(d.needAI){const r=await ai.check(sym,{an:c.an,rule:c.rule},c.price,now);if(!r.ok){countBlocked(b,'ki');continue;}if(r.side!==d.side){countBlocked(b,'ki');continue;}why+=' · '+r.note;}
      const eq=b.equity(prices),plan=E.planEntry(v,b.cfg,m,c.an.atrPct,c.sigma,d.side,eq);
      if(plan.margin<cfg.risk.minMargin){countBlocked(b,'einsatz_zu_klein');continue;}
      const can=b.canOpen(sym,d.side,now,{eq,riskEur:plan.maxLoss});if(!can.ok)continue;
      const o=b.open(sym,d.side,c.price,plan,now,{why,conf:d.conf,news:ev.id.slice(0,60)});if(!o.ok)continue;
      state.news.traded++;pushNow=true;
      log(`[${v.id}] NEWS-EINSTIEG ${m.base} ${d.side==='long'?'Long':'Short'} ${plan.lev}x mit ${round(plan.margin)} € zu ${o.pos.entry.toPrecision(6)}, Stop ${o.pos.stop.toPrecision(6)}, Ziel ${o.pos.tp.toPrecision(6)} (${why})`);
    }
  }
  async function newsScan(now){
    const nc=cfg.news||{},nl=state.news=state.news||NL.freshState();nl.lastAt=now;
    if(!remote.ok)return;
    const mk=state.markets.filter(m=>m.canLong!==false||true),items=NL.queryItems(mk,nc.markets||12);if(!items.length)return;
    let res;try{res=(await remote.get('/api/newsall?lang=de&limit=8&items='+encodeURIComponent(JSON.stringify(items)),45000)).items;}catch(e){log('Nachrichten: '+e.message);return;}
    const {list,sums}=NL.collect(res,mk.filter(m=>items.some(i=>i.s===m.base))),ranked=NL.rank(list,now);
    const evs=NL.newEvents(nl,ranked,now,{minScore:nc.minScore||50,maxAgeMin:+process.env.HEBEL_NEWS_MAXAGE||nc.maxAgeMin||90});
    for(const ev of evs){
      for(const base of ev.syms){
        const m=mk.find(x=>x.base===base),px=m&&prices[m.sym];if(!m||!px)continue;
        NL.startWatch(nl,ev,m.sym,px,now);
        newsLog({typ:'meldung',t:now,sym:m.sym,preis:px,titel:ev.title,quelle:ev.source,score:ev.score,stufe:ev.level,richtung:ev.dir,themen:ev.themes,meldungszeit:ev.at});
        log(`MELDUNG ${base} (${ev.score}/100, ${ev.dir>0?'positiv':ev.dir<0?'negativ':'ohne klare Richtung'}): ${ev.title.slice(0,90)}`);
        if(ev.score>=((cfg.notify&&cfg.notify.minNewsScore)||65)&&((cfg.notify&&cfg.notify.markets)||['BTC','XRP']).includes(base))notify.send('news-'+ev.id.slice(0,40),`Wichtige Meldung: ${base} (${ev.dir>0?'eher positiv':ev.dir<0?'eher negativ':'Richtung unklar'})`,ev.title,{cooldownMin:30,tags:['newspaper']});
        try{await newsTrade(ev,m.sym,m,sums[base],now);}catch(e){log('News-Trade '+base+': '+e.message);}
      }
    }
  }
  /* Auswertung (Spannen, Ampel, Tagesbericht) hoechstens alle 15 Minuten neu rechnen, sie ist teurer als der Rest */
  function evaluation(now){
    if(!evalCache||now-evalAt>=15*60e3){evalAt=now;evalCache=Evl.evaluate(variants.map(v=>({id:v.id,name:v.name,lab:v.lab,control:v.control,s:brokers[v.id].s})));}
    return evalCache;
  }
  async function pushState(now){
    if(!(cfg.app&&cfg.app.push)||!remote.ok)return;
    try{
      const ev=evaluation(now),h=health.status(now,Ops.killSwitch(DATA));
      const snap=Push.buildLab(state,brokers,variants,{prices,now,cfg,eval:ev,health:h,ai:ai.info(now),dry:state.dry||null,calibLive:calibLive(now),grid:gridSnap(),deploy:state.deploy||null,ratesSource:(cfg.costs&&cfg.costs.source)||'Schätzung',fazitNow:Object.values(state.fazit||{}),experiments:readJson(path.join(ROOT,'experimente.json'),[]),news:state.news?{count:state.news.count,traded:state.news.traded,watching:state.news.watch.length,study:NL.study(state.news),recent:state.news.watch.concat(state.news.events.slice(-8)).sort((a,b)=>b.t0-a.t0).slice(0,8).map(w=>({sym:w.sym.replace('-USDT',''),title:w.title,score:w.score,dir:w.dir,t0:w.t0,ret:w.ret}))}:null});
      await remote.put('/api/bot',{snap});lastPush=now;
      if(reportCache&&reportAt>reportSent){await remote.put('/api/bot?k=report',{snap:reportCache});reportSent=reportAt;}
    }catch(e){if(now-pushWarned>3600e3){pushWarned=now;log('Hinweis: Stand konnte nicht an die App gesendet werden ('+e.message+'). Das Labor läuft weiter.');}}
  }

  const shutdown=()=>{if(stopping)return;stopping=true;try{saveState(state);}catch(e){}log('Labor beendet, Stand gespeichert.');process.exit(0);};
  process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);

  async function tick(){
    const now=Date.now();
    try{
      await manage(now);
      if(now-lastScan>=cfg.scan.everyMinutes*60e3){lastScan=now;try{await scan(now);}catch(e){health.scanFail(now,e.message);throw e;}await refreshPrices(now);}
      if(state.news)NL.followUps(state.news,prices,now,w=>newsLog({typ:'folge',sym:w.sym,id:w.id,preis0:w.p0,rendite:w.ret,score:w.score,richtung:w.dir}));
      if(!health.pause(now,Ops.killSwitch(DATA))&&now-lastNews>=((cfg.news&&cfg.news.everyMinutes)||5)*60e3){lastNews=now;try{await newsScan(now);}catch(e){log('Nachrichten-Durchlauf: '+e.message);}}
      if(now-lastDeploy>=3600e3){lastDeploy=now;try{const prev=state.deploy,d=await DC.check((cfg.deploy&&cfg.deploy.pagesUrl)||'https://jankopytov.github.io/hebel-cockpit/',path.join(ROOT,'..'),prev,now);if(!d.ok&&(!prev||prev.ok)){log(`ACHTUNG: Die GitHub-Seite zeigt noch Version ${d.pages}, aktuell ist ${d.head} (seit ${d.minutes} Min.). Die Veröffentlichung bei GitHub ist vermutlich fehlgeschlagen.`);notify.send('deploy','App bei GitHub veraltet',`Die GitHub-Seite zeigt seit ${d.minutes} Minuten nicht die neueste Version. Die Veröffentlichung ist vermutlich fehlgeschlagen.`,{priority:3,cooldownMin:360,tags:['warning']});}if(d.ok&&prev&&!prev.ok){log('GitHub-Seite ist wieder aktuell.');notify.send('deploy-ok','App bei GitHub wieder aktuell','Die Veröffentlichung ist durch.',{cooldownMin:60,tags:['white_check_mark']});}state.deploy=d;}catch(e){}}
      await refreshRates(now);settlePredictions(now);await gridTick(now);
      if(now-lastFut>=10*60e3){lastFut=now;try{await futScan(now);}catch(e){log('Futures-Daten: '+e.message);}}
      if(!health.pause(now,Ops.killSwitch(DATA))&&now-lastFazit>=((cfg.fazit&&cfg.fazit.everyMinutes)||15)*60e3){lastFazit=now;try{await fazitScan(now);}catch(e){log('Fazit-Durchlauf: '+e.message);}}
      makeReport(now);saveState(state);
      if(now-lastBackup>=3600e3){lastBackup=now;const f=Ops.backup(DATA,now);if(f)log('Tägliche Sicherung angelegt: '+path.basename(f));}
      if(pushNow||now-lastPush>=((cfg.app&&cfg.app.everyMinutes)||15)*60e3){pushNow=false;await pushState(now);}
      if(once){const ranking=variants.map(v=>[v.id,round(brokers[v.id].equity(prices))]);console.log('Konten:',ranking.map(r=>r.join(' ')).join(' · '));}
    }catch(e){log('Fehler im Durchlauf: '+e.message);}
    if(once)return;
    if(!stopping)setTimeout(tick,cfg.scan.manageEverySeconds*1000);
  }
  await tick();
}
if(require.main===module)main().catch(e=>{console.error(e);process.exit(1);});
module.exports={Feed,seedRand,hashStr,loadVariants,pool};
