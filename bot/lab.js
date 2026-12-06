#!/usr/bin/env node
/* Labor: viele virtuelle Konten (Varianten) laufen gleichzeitig auf denselben Marktdaten, damit Strategien fair verglichen werden.
   Start: node lab.js          (laeuft dauerhaft)
          node lab.js --once   (ein Durchlauf zum Testen)
          node lab.js --reset  (alle Konten zuruecksetzen)
   Alles ist Papierhandel mit Spielgeld. Es gibt keinen Zugang zu einem Boersenkonto. */
'use strict';
const fs=require('fs'),path=require('path');
const {PaperBroker,round}=require('./broker'),K=require('./kucoin'),B=require('./brain'),S=require('./strategies'),M=require('./markets'),Remote=require('./remote'),Push=require('./push');
const Patterns=require('../web/js/patterns.js'),Analysis=require('../web/js/analysis.js'),Decide=require('../web/js/entscheidung.js');
const {loadConfig,deepMerge}=require('./bot');

const ROOT=__dirname,DATA=path.join(ROOT,'data'),STATE=path.join(DATA,'lab.json'),LOG=path.join(DATA,'log.txt'),CSV=path.join(DATA,'trades.csv');
const IVS=['15m','1h','4h','1d'],TTL={'15m':4*60e3,'1h':14*60e3,'4h':55*60e3,'1d':3*3600e3};
function readJson(f,def){try{return JSON.parse(fs.readFileSync(f,'utf8'));}catch(e){return def;}}
function loadVariants(){return readJson(path.join(ROOT,'variants.json'),null)||readJson(path.join(ROOT,'variants.default.json'),[]);}
function loadEnv(){const o={};try{fs.readFileSync(path.join(ROOT,'.env'),'utf8').split(/\r?\n/).forEach(l=>{const m=/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(l);if(m)o[m[1]]=m[2].replace(/^["']|["']$/g,'');});}catch(e){}return {...o,...process.env};}
const stamp=ts=>new Date(ts||Date.now()).toLocaleString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
function log(msg){const line=`${stamp()}  ${msg}`;console.log(line);try{fs.mkdirSync(DATA,{recursive:true});fs.appendFileSync(LOG,line+'\n');}catch(e){}}
function saveState(s){fs.mkdirSync(DATA,{recursive:true});const tmp=STATE+'.tmp';fs.writeFileSync(tmp,JSON.stringify(s));fs.renameSync(tmp,STATE);}
function logTrade(v,r){
  log(`[${v.id}] GESCHLOSSEN ${r.sym.replace('-USDT','')} ${r.side==='long'?'Long':'Short'} ${r.lev}x: ${r.pnl>=0?'+':''}${r.pnl} € (${r.reason}, ${r.r==null?'':r.r+' R'})`);
  try{if(!fs.existsSync(CSV))fs.writeFileSync(CSV,'Konto;Eröffnet;Geschlossen;Markt;Richtung;Hebel;Einsatz;Einstieg;Ausstieg;Grund;Brutto;Gebühren;Zinsen;Ergebnis;R;Grund des Einstiegs\n');
    fs.appendFileSync(CSV,[v.id,stamp(r.openedAt),stamp(r.closedAt),r.sym,r.side,r.lev,r.margin,r.entry,r.exit,r.reason,r.gross,r.fees,r.interest,r.pnl,r.r,(r.meta&&r.meta.why)||''].join(';')+'\n');}catch(e){}
}
function seedRand(seed){let a=seed>>>0;return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const hashStr=s=>{let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return h>>>0;};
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
  if(cfg.mode!=='paper'){console.error('Nur Papiermodus. Echtes Geld wird absichtlich nicht bewegt.');process.exit(1);}
  if(args.includes('--reset')){try{fs.unlinkSync(STATE);}catch(e){}log('Alle Konten zurückgesetzt.');}
  const variants=loadVariants(),state=readJson(STATE,null)||{created:Date.now(),variants:{},markets:[],marketsAt:0,last:{},bench:null,scans:0};
  const brokers={};
  for(const v of variants){
    const vcfg=deepMerge(cfg,{risk:v.risk||{},protect:v.protect||{},plan:v.plan||{}});
    const b=new PaperBroker(vcfg,state.variants[v.id]);state.variants[v.id]=b.s;brokers[v.id]=b;
  }
  const remote=Remote.make(env),feed=new Feed(),prices={};
  let lastPush=0,pushNow=true,pushWarned=0,lastCurve=0,lastScan=0,stopping=false;
  log(`Labor gestartet (Papiermodus): ${variants.length} Konten à ${cfg.startCapital} € auf gemeinsamen Marktdaten.`);

  async function ensureMarkets(now){
    if(state.markets.length&&now-state.marketsAt<cfg.lab.refreshMarketsHours*3600e3)return;
    try{
      const sel=M.select(await K.symbols(),await K.tickers(),{n:cfg.lab.markets,minVol:cfg.lab.minVolume});
      if(sel.length){state.markets=sel;state.marketsAt=now;log(`Märkte ausgewählt: ${sel.length} liquide Hebel-Märkte (${sel.slice(0,8).map(m=>m.base).join(', ')} …)`);}
    }catch(e){log('Marktauswahl fehlgeschlagen: '+e.message);}
  }
  async function refreshPrices(){
    try{(await K.tickers()).forEach(t=>{const p=+t.last;if(p>0)prices[t.symbol]=p;});}catch(e){log('Kurse: '+e.message);}
  }
  const allPositions=()=>Object.entries(brokers).flatMap(([id,b])=>b.s.positions.map(p=>({id,b,p})));

  async function manage(now){
    await refreshPrices();
    const open=allPositions(),syms=[...new Set(open.map(x=>x.p.sym))];
    await pool(syms,3,async sym=>{
      try{
        const cs=(await K.candles(sym,'1m',60)).filter(k=>k.t+60e3<=now);
        for(const x of open.filter(o=>o.p.sym===sym)){
          const v=variants.find(q=>q.id===x.id),recs=x.b.sweep(x.p,cs);recs.forEach(r=>{logTrade(v,r);pushNow=true;});
        }
      }catch(e){log(`Prüfung ${sym}: ${e.message}`);}
    });
    for(const v of variants){
      const b=brokers[v.id];b.rollDay(now,prices);
      if(b.checkBrake(prices,now)){log(`[${v.id}] ${b.s.halted}`);for(const p of [...b.s.positions])logTrade(v,b.close(p,prices[p.sym]||p.entry,now,'notbremse'));pushNow=true;}
    }
    if(now-lastCurve>=cfg.lab.curveEveryMinutes*60e3){lastCurve=now;for(const v of variants)brokers[v.id].snapshot(prices,now);}
  }

  async function scanMarket(m,now){
    const byIv={},pats={},bts={};
    for(const iv of IVS){const e=await feed.get(m.sym,iv,now);byIv[iv]=e.data;pats[iv]=e.pat;bts[iv]=e.bt;}
    const price=prices[m.sym];if(!price)return null;
    const tfs={};IVS.forEach(iv=>{if(byIv[iv].length>=60&&pats[iv])tfs[iv]={c:byIv[iv],pat:pats[iv],bt:bts[iv]};});
    if(!Object.keys(tfs).length)return null;
    const inp={price,tfs,news:null,macro:null},an=Analysis.analyze(inp);if(!an)return null;
    const rule=Decide.ruleVerdict(an,{price,settings:{capital:cfg.startCapital,riskPct:cfg.risk.riskPct,maxLev:cfg.risk.maxLev,liqPct:cfg.risk.liqPct},macro:null});
    state.last[m.sym]={sym:m.sym,verdict:rule.verdict,score:an.score,conf:rule.conf,up:rule.probs.up,down:rule.probs.down,at:now};
    if(!state.bench)state.bench={t0:now,p0:{}};
    if(!state.bench.p0[m.sym])state.bench.p0[m.sym]=price;
    return {m,price,an,rule,byIv,pats,bts};
  }

  async function scan(now){
    state.scans++;const t0=Date.now();let analysed=0,signals=0,entries=0;
    await ensureMarkets(now);
    const ctxs=[];
    await pool(state.markets,3,async m=>{try{const c=await scanMarket(m,now);if(c){ctxs.push(c);analysed++;}}catch(e){log(`${m.base}: ${e.message}`);}});
    ctxs.sort((a,b)=>b.m.vol-a.m.vol);
    for(const v of variants){
      const b=brokers[v.id],fn=S.REGISTRY[v.strategy];if(!fn||b.s.halted)continue;
      for(const c of ctxs){
        const rand=seedRand(((v.params&&v.params.seed)||1)*7919+state.scans*104729+hashStr(c.m.sym));
        let sig=null;try{sig=fn({sym:c.m.sym,price:c.price,an:c.an,rule:c.rule,byIv:c.byIv,pats:c.pats,bts:c.bts,rand},v.params||{});}catch(e){log(`[${v.id}] ${c.m.base}: ${e.message}`);}
        if(!sig)continue;signals++;
        if(sig.conf<(v.minSig||0))continue;
        if(!b.canOpen(c.m.sym,sig.side,now).ok)continue;
        const eq=b.equity(prices),plan=B.makePlan(c.an.atrPct,b.cfg,v.plan,eq,c.m.slip);
        if(plan.margin<cfg.risk.minMargin)continue;
        const o=b.open(c.m.sym,sig.side,c.price,plan,now,{why:sig.why,conf:sig.conf});if(!o.ok)continue;
        entries++;pushNow=true;
        log(`[${v.id}] EINSTIEG ${c.m.base} ${sig.side==='long'?'Long':'Short'} ${plan.lev}x mit ${round(plan.margin)} € zu ${o.pos.entry.toPrecision(6)}, Stop ${o.pos.stop.toPrecision(6)}, Ziel ${o.pos.tp.toPrecision(6)}, max. Verlust ${round(plan.maxLoss)} € (${sig.why})`);
      }
    }
    const strong=ctxs.filter(c=>c.rule.verdict!=='ABWARTEN').length;
    log(`Durchlauf ${state.scans}: ${analysed} von ${state.markets.length} Märkten ausgewertet, ${strong} mit Analyse-Signal, ${signals} Strategie-Signale, ${entries} Einstiege (${Math.round((Date.now()-t0)/1000)} s)`);
  }

  async function pushState(now){
    if(!(cfg.app&&cfg.app.push)||!remote.ok)return;
    try{const snap=Push.buildLab(state,brokers,variants,{prices,now,cfg});await remote.put('/api/bot',{snap});lastPush=now;}
    catch(e){if(now-pushWarned>3600e3){pushWarned=now;log('Hinweis: Stand konnte nicht an die App gesendet werden ('+e.message+'). Das Labor läuft weiter.');}}
  }

  const shutdown=()=>{if(stopping)return;stopping=true;try{saveState(state);}catch(e){}log('Labor beendet, Stand gespeichert.');process.exit(0);};
  process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);

  async function tick(){
    const now=Date.now();
    try{
      await manage(now);
      if(now-lastScan>=cfg.scan.everyMinutes*60e3){lastScan=now;await scan(now);await refreshPrices();}
      saveState(state);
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
