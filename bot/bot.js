#!/usr/bin/env node
/* Hebel-Bot (Papiermodus): handelt mit virtuellem Geld nach den Empfehlungen des Cockpits.
   Start: node bot.js          (laeuft dauerhaft, alle Entscheidungen stehen in data/log.txt)
          node bot.js --once   (ein einzelner Durchlauf zum Testen)
          node bot.js --reset  (Konto auf Anfang zuruecksetzen)
   Es gibt bewusst keinen Live-Modus: dieser Bot kann kein echtes Geld bewegen. */
'use strict';
const fs=require('fs'),path=require('path');
const {PaperBroker,round}=require('./broker'),K=require('./kucoin'),B=require('./brain'),Remote=require('./remote'),Push=require('./push');

const ROOT=__dirname,DATA=path.join(ROOT,'data'),STATE=path.join(DATA,'state.json'),LOG=path.join(DATA,'log.txt'),CSV=path.join(DATA,'trades.csv');
function loadEnv(){const o={};try{fs.readFileSync(path.join(ROOT,'.env'),'utf8').split(/\r?\n/).forEach(l=>{const m=/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(l);if(m)o[m[1]]=m[2].replace(/^["']|["']$/g,'');});}catch(e){}return {...o,...process.env};}
function deepMerge(a,b){const o={...a};for(const k in b)o[k]=b[k]&&typeof b[k]==='object'&&!Array.isArray(b[k])?deepMerge(a[k]||{},b[k]):b[k];return o;}
function loadConfig(){
  const def=JSON.parse(fs.readFileSync(path.join(ROOT,'config.example.json'),'utf8'));
  let user={};try{user=JSON.parse(fs.readFileSync(path.join(ROOT,'config.json'),'utf8'));}catch(e){}
  return deepMerge(def,user);
}
function stamp(ts){return new Date(ts||Date.now()).toLocaleString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});}
function log(msg){const line=`${stamp()}  ${msg}`;console.log(line);try{fs.mkdirSync(DATA,{recursive:true});fs.appendFileSync(LOG,line+'\n');}catch(e){}}
function loadState(){try{return JSON.parse(fs.readFileSync(STATE,'utf8'));}catch(e){return null;}}
function saveState(s){fs.mkdirSync(DATA,{recursive:true});const tmp=STATE+'.tmp';fs.writeFileSync(tmp,JSON.stringify(s));fs.renameSync(tmp,STATE);}
function csvRow(r){return [stamp(r.openedAt),stamp(r.closedAt),r.sym,r.side,r.lev,r.margin,r.entry,r.exit,r.reason,r.gross,r.fees,r.interest,r.pnl,r.r].join(';');}
function logTrade(r){
  log(`GESCHLOSSEN ${r.sym} ${r.side==='long'?'Long':'Short'} ${r.lev}x: ${r.pnl>=0?'+':''}${r.pnl} € (${r.reason}, ${r.r==null?'':r.r+' R'}, Gebühren ${r.fees} €)`);
  try{if(!fs.existsSync(CSV))fs.writeFileSync(CSV,'Eröffnet;Geschlossen;Markt;Richtung;Hebel;Einsatz;Einstieg;Ausstieg;Grund;Brutto;Gebühren;Zinsen;Ergebnis;R\n');fs.appendFileSync(CSV,csvRow(r)+'\n');}catch(e){}
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

async function main(){
  const args=process.argv.slice(2),once=args.includes('--once'),cfg=loadConfig(),env=loadEnv();
  if(cfg.mode!=='paper'){console.error('Dieser Bot kennt nur den Papiermodus ("mode": "paper"). Echtes Geld wird absichtlich nicht bewegt.');process.exit(1);}
  if(args.includes('--reset')){try{fs.unlinkSync(STATE);}catch(e){}log('Konto zurückgesetzt.');}
  const broker=new PaperBroker(cfg,loadState());
  const remote=Remote.make(env),aiLast={};
  if(cfg.ai.enabled&&!remote.ok)log('Hinweis: KI-Prüfung ist an, aber es gibt kein App-Token (HEBEL_TOKEN in .env oder Datei ~/.hebel-app-token). Es läuft nur die Regelanalyse.');
  if(!remote.ok)log('Hinweis: Kein App-Token gefunden, der Stand wird nicht an die App gesendet.');
  log(`Bot gestartet (Papiermodus, ${cfg.startCapital} € Startkapital, Märkte: ${cfg.markets.join(', ')}). Konto: ${round(broker.equity({}))} €`);

  const prices={};let lastPush=0,pushWarned=0,pushNow=true;
  async function pushState(now,why){
    if(!(cfg.app&&cfg.app.push)||!remote.ok)return;
    try{
      const snap=Push.build(broker.s,{prices,now,cfg,equity:broker.equity(prices)});
      await remote.put('/api/bot',{snap});lastPush=now;
    }catch(e){if(now-pushWarned>3600e3){pushWarned=now;log('Hinweis: Stand konnte nicht an die App gesendet werden ('+e.message+'). Der Bot läuft trotzdem weiter.');}}
  }
  async function refreshPrices(syms){for(const s of syms){try{prices[s]=await K.price(s);}catch(e){log(`Kurs ${s}: ${e.message}`);}}}

  async function manage(now){
    const pos=[...broker.s.positions];
    for(const p of pos){
      try{
        const cs=(await K.candles(p.sym,'1m',60)).filter(k=>k.t+60e3<=now);
        const recs=broker.sweep(p,cs);recs.forEach(logTrade);if(recs.length)pushNow=true;
      }catch(e){log(`Prüfung ${p.sym}: ${e.message}`);}
    }
    await refreshPrices(broker.s.positions.map(p=>p.sym));
    broker.rollDay(now,prices);
    if(broker.checkBrake(prices,now)){log(broker.s.halted);for(const p of [...broker.s.positions]){const px=prices[p.sym]||p.entry;logTrade(broker.close(p,px,now,'notbremse'));}}
    broker.snapshot(prices,now);
  }

  async function scan(now){
    const eq=broker.equity(prices);
    for(const sym of cfg.markets){
      try{
        const general=broker.canOpen(sym,'long',now);
        if(!general.ok&&/Position in diesem Markt/.test(general.reason))continue;
        const byIv={};for(const iv of B.IVS){byIv[iv]=await K.candles(sym,iv,300);await sleep(150);}
        const price=await K.price(sym);prices[sym]=prices[sym]||price;
        const inp=B.buildInput(byIv,price,null);if(!inp){log(`${sym}: zu wenig Daten`);continue;}
        const settings={capital:eq,riskPct:cfg.risk.riskPct,maxLev:cfg.risk.maxLev,liqPct:cfg.risk.liqPct};
        const res=B.analyse(inp,settings);if(!res){log(`${sym}: keine Analyse`);continue;}
        const r=res.rule;
        log(`${sym.replace('-USDT','')}: ${r.verdict} (Score ${res.an.score>0?'+':''}${res.an.score}, Sicherheit ${r.conf} %, hoch ${r.probs.up} % / fällt ${r.probs.down} %)`);
        broker.s.last=broker.s.last||{};broker.s.last[sym]={sym,verdict:r.verdict,score:res.an.score,conf:r.conf,up:r.probs.up,down:r.probs.down,at:now,note:''};
        if(!broker.s.bench&&sym==='BTC-USDT')broker.s.bench={sym:'BTC-USDT',p0:price,t0:now};
        if(r.verdict==='ABWARTEN'||r.conf<cfg.risk.minConfidence){if(r.verdict!=='ABWARTEN'){log(`  → kein Einstieg: Sicherheit unter ${cfg.risk.minConfidence} %`);broker.s.last[sym].note=`Sicherheit unter ${cfg.risk.minConfidence} %`;}continue;}
        const side=r.verdict==='LONG'?'long':'short',gate=broker.canOpen(sym,side,now);
        if(!gate.ok){log(`  → kein Einstieg: ${gate.reason}`);broker.s.last[sym].note=gate.reason;continue;}
        /* optionale KI-Gegenpruefung: nur bei einem echten Kandidaten und nicht oefter als alle minMinutes je Markt */
        let final=r.verdict,note='nur Regeln';
        if(cfg.ai.enabled&&remote.ok){
          if(!aiLast[sym]||now-aiLast[sym]>cfg.ai.minMinutes*60e3){
            aiLast[sym]=now;
            try{
              const j=await remote.post('/api/ask',{format:'json',tier:'fast',max_tokens:600,question:B.AI_Q,context:B.aiContext(sym,res,price)});
              const parsed=B.Decide.parseAI(j.answer),it=parsed&&Object.values(parsed.items)[0];
              if(it){const m=B.Decide.merge(r,it);final=m.verdict;note=`KI: ${it.verdict} (${it.conf} %), ${m.agree==='ja'?'einig':'nicht einig'}`;}
              else note='KI-Antwort nicht lesbar, nur Regeln';
            }catch(e){note='KI nicht erreichbar ('+e.message+'), nur Regeln';}
          }else{final='ABWARTEN';note='KI erst vor Kurzem gefragt, später erneut';}
        }
        if(final==='ABWARTEN'){log(`  → kein Einstieg (${note})`);broker.s.last[sym].note=note;continue;}
        const plan=B.sizePlan(r,cfg,eq);
        if(!plan||plan.margin<cfg.risk.minMargin){log(`  → kein Einstieg: Einsatz zu klein (${plan?round(plan.margin):0} €)`);broker.s.last[sym].note='Einsatz zu klein';continue;}
        const o=broker.open(sym,side,price,plan,now,{score:res.an.score,conf:r.conf,note});
        if(!o.ok){log(`  → kein Einstieg: ${o.reason}`);continue;}
        broker.s.last[sym].note=`Position eröffnet (${note})`;pushNow=true;
        log(`EINSTIEG ${sym} ${side==='long'?'Long':'Short'} ${plan.lev}x mit ${round(plan.margin)} € zu ${o.pos.entry.toPrecision(6)}, Stop ${o.pos.stop.toPrecision(6)}, Ziel ${o.pos.tp.toPrecision(6)}, max. Verlust ${round(plan.maxLoss)} € (${note})`);
      }catch(e){log(`${sym}: ${e.message}`);}
    }
  }

  let lastScan=0,stopping=false;
  const shutdown=()=>{if(stopping)return;stopping=true;try{saveState(broker.s);}catch(e){}log('Bot beendet, Stand gespeichert.');process.exit(0);};
  process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);

  async function tick(){
    const now=Date.now();
    try{
      await manage(now);
      if(!broker.s.halted&&now-lastScan>=cfg.scan.everyMinutes*60e3){lastScan=now;await scan(now);await refreshPrices(broker.s.positions.map(p=>p.sym));}
      const eq=round(broker.equity(prices));
      saveState(broker.s);
      if(pushNow||now-lastPush>=((cfg.app&&cfg.app.everyMinutes)||15)*60e3){pushNow=false;await pushState(now);}
      if(once)console.log(`Konto: ${eq} € · offene Positionen: ${broker.s.positions.length} · geschlossene Trades: ${broker.s.closed.length}`);
    }catch(e){log('Fehler im Durchlauf: '+e.message);}
    if(once)return;
    if(!stopping)setTimeout(tick,cfg.scan.manageEverySeconds*1000);
  }
  await tick();
}
if(require.main===module)main().catch(e=>{console.error(e);process.exit(1);});
module.exports={loadConfig,deepMerge};
