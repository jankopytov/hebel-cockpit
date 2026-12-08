#!/usr/bin/env node
/* Mein Bot: EIN Papierkonto mit Spielgeld (1000 Euro). Der Bot folgt der Empfehlung der App selbst:
   Zeigt die Analyse bei einem deiner Favoriten "Long" oder "Short" mit genug Rueckhalt (Pruefliste), kauft er mit dem
   vorgeschlagenen Hebel und Betrag ein und setzt Stop-Loss und Take-Profit. Dann schaut er, ob am Ende Gewinn bleibt.
   Alles ist Spielgeld, es gibt keinen Zugang zu einem Boersenkonto.
   Start: node meinbot.js   (laeuft dauerhaft)   |   --once = ein Durchlauf   |   --reset = Konto zuruecksetzen */
'use strict';
const fs=require('fs'),path=require('path');
const {PaperBroker,round}=require('./broker'),K=require('./kucoin'),B=require('./brain'),Remote=require('./remote'),NOTE=require('./notify');
const Desk=require('../web/js/desk.js'),Decide=require('../web/js/entscheidung.js');
const PROFILE=((process.argv.find(a=>a.startsWith('--profile='))||'').split('=')[1])||process.env.HEBEL_PROFILE||'swing';
const ROOT=__dirname,DATA=process.env.HEBEL_DATA||path.join(ROOT,'data'),SUF=PROFILE==='swing'?'':'-'+PROFILE,FILE=path.join(DATA,'meinbot'+SUF+'.json'),LOG=path.join(DATA,'meinbot'+SUF+'-log.txt');
const IVS=['15m','1h','4h','1d'],TTL={'15m':4*60e3,'1h':14*60e3,'4h':55*60e3,'1d':3*3600e3,'5m':100e3};
const readJson=(f,d)=>{try{return JSON.parse(fs.readFileSync(f,'utf8'));}catch(e){return d;}};
const deepMerge=(a,b)=>{const o={...a};for(const k in b)o[k]=b[k]&&typeof b[k]==='object'&&!Array.isArray(b[k])?deepMerge(a[k]||{},b[k]):b[k];return o;};
function loadConfig(profile=PROFILE){
  let c=readJson(path.join(ROOT,'meinbot.default.json'),{});
  if(profile!=='swing')c=deepMerge(c,readJson(path.join(ROOT,`meinbot.${profile}.default.json`),{}));
  return deepMerge(c,readJson(path.join(ROOT,profile==='swing'?'meinbot.json':`meinbot.${profile}.json`),{}));
}
function loadEnv(){const o={};try{fs.readFileSync(path.join(ROOT,'.env'),'utf8').split(/\r?\n/).forEach(l=>{const m=/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(l);if(m)o[m[1]]=m[2].replace(/^["']|["']$/g,'');});}catch(e){}return {...o,...process.env};}
const stamp=ts=>new Date(ts||Date.now()).toLocaleString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
function log(msg){const line=`${stamp()}  ${msg}`;console.log(line);try{fs.mkdirSync(DATA,{recursive:true});fs.appendFileSync(LOG,line+'\n');}catch(e){}}
function save(s){fs.mkdirSync(DATA,{recursive:true});const t=FILE+'.tmp';fs.writeFileSync(t,JSON.stringify(s));fs.renameSync(t,FILE);}
const LEVELS={klar:2,schwach:1,wait:0};
/* Uhrzeit in Berlin als Dezimalstunde (15:45 = 15.75) */
function berlinHour(ts){const p=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit',hour12:false}).formatToParts(new Date(ts)),h=+p.find(x=>x.type==='hour').value%24,m=+p.find(x=>x.type==='minute').value;return h+m/60;}
const inWindow=(w,h)=>!w||(h>=w[0]&&h<w[1]);
const eur=n=>(n>=0?'+':'')+(Math.round(n*100)/100).toString().replace('.',',')+' €';

/* ---- Marktdaten: Krypto direkt von KuCoin, Aktien ueber den eigenen Server (Euro, Nachtkurse inklusive) ---- */
function makeFeed(remote,f=K){
  const cache=new Map();
  async function candles(m,iv,n,now){
    const key=m.sym+'|'+iv+'|'+n,e=cache.get(key);if(e&&now-e.at<(TTL[iv]||60e3))return e.data;
    let data;
    if(m.stock){const j=await remote.get(`/api/candles?symbol=${encodeURIComponent(m.sym)}&interval=${iv}&limit=${n}`);data=Array.isArray(j)?j.map(k=>({t:k.t,o:k.o,h:k.h,l:k.l,c:k.c,v:k.v||0})):[];}
    else data=await f.candles(m.sym+'-USDT',iv,n);
    cache.set(key,{at:now,data});return data;
  }
  async function stockPrices(syms){if(!syms.length||!remote.ok)return {};const j=await remote.get('/api/quotes?symbols='+syms.join(','));const o={};for(const s of syms){const q=j&&j[s];if(q&&!q.error&&q.price>0)o[s]=q.price;}return o;}
  return {candles,stockPrices};
}

/* ---- Analyse: dieselbe Rechnung wie die App (Zustand, Pruefliste, Empfehlung) ---- */
function assess(byIv,price,settings,costCfg,prof){
  const inp=B.buildInput(byIv,price,null,prof&&prof.ivs);if(!inp)return null;
  if(prof&&prof.weights)inp.weights=prof.weights;if(prof&&prof.mainIv)inp.mainIv=prof.mainIv;
  const res=B.analyse(inp,settings);if(!res)return null;
  const d=Decide.merge(res.rule,null),reg=Desk.regimeOf(res.an);
  const cost=Desk.costs({settings:{feeOpen:costCfg.feeRate*100,feeClose:costCfg.feeRate*100},spreadPct:costCfg.slippage*100,sigmaDaily:res.an.sigmaDaily,lev:d.plan?d.plan.lev:1});
  const checks=Desk.checklist(d,cost),rec=Desk.recommend(d,checks,reg);
  return {res,d,reg,cost,checks,rec};
}
/* Soll der Bot einsteigen? Nur bei Long/Short mit Mindeststufe und Plan */
function wantsEntry(a,cfg){
  if(!a||!a.d||!a.rec)return null;
  if(a.d.verdict!=='LONG'&&a.d.verdict!=='SHORT')return null;
  if(!a.d.plan||(LEVELS[a.rec.level]||0)<(LEVELS[cfg.minLevel]||1))return null;
  return a.d.verdict==='LONG'?'long':'short';
}
const whyText=a=>`${a.rec.head}${a.reg?' · '+a.reg.label:''} · ${a.rec.pass}/${a.rec.total} Prüfpunkte`;

/* ---- Ein Durchlauf ---- */
async function cycle(ctx){
  const {cfg,broker,state,feed,log:lg,notify,now}=ctx,s=broker.s;
  const markets=ctx.markets,prices={},assessed={};
  const stockSyms=markets.filter(m=>m.stock).map(m=>m.sym);
  let sp={};try{sp=await feed.stockPrices(stockSyms);}catch(e){lg('Aktienkurse nicht erreichbar: '+e.message);}
  /* Analyse je Markt */
  for(const m of markets){
    try{
      const byIv={};
      const ivs=cfg.ivs||IVS;
      for(const iv of ivs)byIv[iv]=await feed.candles(m,iv,300,now);
      const c5=await feed.candles(m,'5m',80,now),b0=byIv[ivs[0]]||[];
      const last=c5.length?c5[c5.length-1].c:(b0.length?b0[b0.length-1].c:null);
      const price=m.stock?(sp[m.sym]||last):(last);
      if(!(price>0))continue;
      prices[m.sym]=price;
      const eq=broker.equity(prices);
      const a=(ctx.assess||assess)(byIv,price,{capital:Math.max(50,eq),riskPct:cfg.risk.riskPct,maxLev:cfg.risk.maxLev,liqPct:cfg.risk.liqPct,feeOpen:cfg.costs.feeRate*100,feeClose:cfg.costs.feeRate*100},cfg.costs,cfg);
      if(a){a.price=price;a.c5=c5;assessed[m.sym]=a;}
    }catch(e){lg(`${m.sym}: ${e.message}`);}
  }
  broker.rollDay(now,prices);
  /* offene Positionen: Stop, Ziel, Liquidation aus den 5-Minuten-Kerzen; dann Signalwechsel */
  for(const pos of [...s.positions]){
    const a=assessed[pos.sym];if(!a)continue;
    const recs=broker.sweep(pos,a.c5.map(k=>({...k,dur:300e3})));
    recs.forEach(r=>{lg(`GESCHLOSSEN ${pos.sym} ${r.side==='long'?'Long':'Short'} ${r.lev}x: ${eur(r.pnl)} (${reasonTxt(r.reason)})`);notify&&notify('close-'+r.id,`${pos.sym} geschlossen`,`${eur(r.pnl)} (${reasonTxt(r.reason)})`,r);});
    if(!s.positions.some(p=>p.id===pos.id))continue;
    if(cfg.closeOnFlip){
      const w=wantsEntry(a,{...cfg,minLevel:'klar'});
      if(w&&w!==pos.side){const r=broker.close(pos,a.price,now,'signal');lg(`GESCHLOSSEN ${pos.sym} ${r.side==='long'?'Long':'Short'}: ${eur(r.pnl)} (Signal dreht)`);notify&&notify('close-'+r.id,`${pos.sym} geschlossen`,`${eur(r.pnl)} (Signal dreht)`,r);}
    }
  }
  /* Tagesschluss (Daytrading): ab der eingestellten Uhrzeit wird alles geschlossen und bis zum Morgen nichts neu gekauft */
  const hr=ctx.hour!=null?ctx.hour:berlinHour(now),afterEod=!!(cfg.eod&&(hr>=cfg.eod.hour||hr<(cfg.eod.restart||0)));
  if(cfg.eod&&hr>=cfg.eod.hour){
    for(const pos of [...s.positions]){const a=assessed[pos.sym];if(!a)continue;const r=broker.close(pos,a.price,now,'tag');lg(`GESCHLOSSEN ${pos.sym} ${r.side==='long'?'Long':'Short'}: ${eur(r.pnl)} (Tagesschluss)`);notify&&notify('close-'+r.id,`${pos.sym} geschlossen`,`${eur(r.pnl)} (Tagesschluss)`,r);}
  }
  /* neue Einstiege */
  for(const m of markets){
    const a=assessed[m.sym];if(!a||m.entry===false||afterEod)continue;
    if(cfg.hours&&!inWindow(m.stock?cfg.hours.stock:cfg.hours.crypto,hr))continue;
    if(s.positions.some(p=>p.sym===m.sym)||(s.pending||[]).some(o=>o.sym===m.sym))continue;
    const side=wantsEntry(a,cfg);if(!side)continue;
    const eq=broker.equity(prices),sized=cfg.plan?B.makePlan(a.res.an.atrPct,cfg,null,eq,cfg.costs.slippage):B.sizePlan(a.d,cfg,eq);if(!sized)continue;
    const gate=broker.canOpen(m.sym,side,now,{eq,riskEur:sized.maxLoss});
    if(!gate.ok){state.lastBlock={sym:m.sym,why:gate.reason,t:now};continue;}
    const r=broker.open(m.sym,side,a.price,{...sized,slip:cfg.costs.slippage,maxHours:cfg.protect.maxHours},now,{why:whyText(a)});
    if(r.ok){const p=r.pos;lg(`EINSTIEG ${m.sym} ${side==='long'?'Long':'Short'} ${p.lev}x mit ${round(p.margin)} € zu ${round(p.entry,4)}, Stop ${round(p.stop,4)}, Ziel ${round(p.tp,4)}, max. Verlust ${round(p.riskEur)} € (${whyText(a)})`);notify&&notify('open-'+p.id,`${m.sym} ${side==='long'?'Long':'Short'} eröffnet`,`${p.lev}x, ${round(p.margin)} € Einsatz, Stop ${round(p.stop,4)}, Ziel ${round(p.tp,4)}`,null);}
    else state.lastBlock={sym:m.sym,why:r.reason,t:now};
  }
  if(broker.checkBrake(prices,now)){lg(broker.s.halted);notify&&notify('brake',(cfg.name||'Mein Bot')+' gestoppt',broker.s.halted,null);}
  broker.snapshot(prices,now);
  return {prices,assessed};
}
const reasonTxt=r=>({tp:'Ziel erreicht',stop:'Stop-Loss',liq:'Liquidation',breakeven:'Stop auf Einstieg',zeit:'Zeitlimit',signal:'Signal dreht',tag:'Tagesschluss',teil:'Teilgewinn'}[r]||r);

/* ---- Stand fuer die App ---- */
function snapshot(ctx,out,now){
  const {cfg,broker,state}=ctx,s=broker.s,prices=out.prices,eq=broker.equity(prices),closed=s.closed.filter(r=>!String(r.id).includes('.')||true);
  const n=closed.length,wins=closed.filter(r=>r.pnl>0).length,sum=closed.reduce((a,r)=>a+r.pnl,0),fees=closed.reduce((a,r)=>a+(r.fees||0),0),interest=closed.reduce((a,r)=>a+(r.interest||0),0);
  let peak=s.start,dd=0;(s.curve||[]).forEach(([,v])=>{if(v>peak)peak=v;dd=Math.max(dd,(peak-v)/peak*100);});
  const hold=[];Object.keys(state.startPrices||{}).forEach(k=>{const p0=state.startPrices[k],p1=prices[k];if(p0>0&&p1>0)hold.push((p1/p0-1)*100);});
  const open=s.positions.map(p=>{const pr=prices[p.sym]||p.entry,pnl=broker.unrealized(p,pr);return {id:p.id,sym:p.sym,side:p.side,lev:round(p.lev,1),margin:round(p.margin),entry:p.entry,price:pr,stop:p.stop,tp:p.tp,liq:p.liq,pnl:round(pnl),pnlPct:round(pnl/p.margin*100,1),openedAt:p.openedAt,why:(p.meta&&p.meta.why)||'',be:!!p.be};});
  const watching=Object.keys(out.assessed).map(sym=>{const a=out.assessed[sym];return {sym,price:a.price,verdict:a.d.verdict,level:a.rec.level,pass:a.rec.pass,total:a.rec.total,conf:a.d.conf,regime:a.reg?a.reg.label:'',head:a.rec.head,hasPos:s.positions.some(p=>p.sym===sym)};});
  const cur=(s.curve||[]),step=Math.max(1,Math.floor(cur.length/160));
  return {v:3,mode:'meinbot',name:cfg.name||'Mein Bot',profile:cfg.profile||'swing',at:now,start:s.start,equity:round(eq),ret:round((eq/s.start-1)*100,2),cash:round(s.cash),since:s.created,
    stats:{n,wins,winRate:n?Math.round(wins/n*100):null,sum:round(sum),fees:round(fees),interest:round(interest),best:n?round(Math.max(...closed.map(r=>r.pnl))):null,worst:n?round(Math.min(...closed.map(r=>r.pnl))):null,maxDD:round(dd,1),openRisk:round(open.length?s.positions.reduce((a,p)=>a+(p.riskEur||0),0):0)},
    hold:hold.length?round(hold.reduce((a,b)=>a+b,0)/hold.length,2):null,
    open,watching,closed:closed.slice(-25).reverse().map(r=>({sym:r.sym,side:r.side,lev:r.lev,margin:r.margin,entry:r.entry,exit:r.exit,pnl:r.pnl,reason:reasonTxt(r.reason),openedAt:r.openedAt,closedAt:r.closedAt,fees:r.fees,why:(r.meta&&r.meta.why)||''})),
    curve:cur.filter((_,i)=>i%step===0||i===cur.length-1).slice(-170),halted:s.halted||null,block:state.lastBlock||null,cfg:{minLevel:cfg.minLevel,maxOpen:cfg.risk.maxOpen,riskPct:cfg.risk.riskPct,maxLev:cfg.risk.maxLev,rules:cfg.rulesText||null}};
}

/* ---- Favoriten der App: NUR diese werden neu gekauft. Nicht mehr in den Favoriten, aber noch offen: Position wird weiter betreut. ---- */
const STOCKS=new Set(['SPCX','ANET','QQQ','NVDA','TSLA','AAPL','AMD','AVGO','MRVL','CSCO','SMCI','VRT','CLS','PLTR','MSFT','GOOGL','AMZN','META']);
const DERIVED=new Set(['3QSS']);
async function loadMarkets(cfg,remote,state){
  let fav=null,stocks=new Set();
  if(remote.ok){
    try{
      const j=await remote.get('/api/state'),k=(j&&j.keys)||{};
      const watch=((k.watch&&k.watch.v)||[]).map(w=>w&&w.sym).filter(Boolean),pos=((k.pos&&k.pos.v)||[]).map(p=>p&&p.asset).filter(Boolean);
      (((k.stocks&&k.stocks.v)||[])).filter(x=>typeof x==='string').forEach(x=>stocks.add(x));
      if(k.watch||k.pos){fav=[...new Set([...watch,...pos])];state.favs=fav;state.stockSet=[...stocks];}
    }catch(e){}
  }
  if(!fav)fav=state.favs||[];                                   // Server gerade nicht erreichbar: letzte bekannte Favoriten
  if(!stocks.size&&state.stockSet)stocks=new Set(state.stockSet);
  const favList=fav.filter(x=>!DERIVED.has(x)).slice(0,cfg.maxMarkets);
  const entry=new Set(favList);
  const extra=((state.openSyms)||[]).filter(x=>!entry.has(x));
  return [...favList,...extra].map(sym=>({sym,stock:stocks.has(sym)||STOCKS.has(sym),entry:entry.has(sym)}));
}

async function main(){
  const args=process.argv.slice(2),once=args.includes('--once'),cfg=loadConfig(),env=loadEnv(),remote=Remote.make(env);
  if(args.includes('--reset')){try{fs.unlinkSync(FILE);}catch(e){}log('Konto zurückgesetzt.');return;}
  const saved=readJson(FILE,null),broker=new PaperBroker({costs:cfg.costs,risk:cfg.risk,protect:cfg.protect,startCapital:cfg.startCapital},saved&&saved.broker),state=saved&&saved.state||{startPrices:{},startedAt:Date.now()};
  const nt=NOTE.make(env,cfg.notify,log),notify=(key,title,msg)=>nt.send(key,title,msg,{cooldownMin:0,tags:['robot']}).catch(()=>{});
  const feed=makeFeed(remote);
  log(`${cfg.name||'Mein Bot'} gestartet (Papiermodus, Profil ${PROFILE}): ${cfg.startCapital} € Spielgeld, folgt den Empfehlungen (ab Stufe "${cfg.minLevel}").`);
  const push=async(snap)=>{if(process.env.HEBEL_NO_PUSH||!remote.ok)return;try{await remote.put('/api/bot?k='+(cfg.pushKey||'bot'),{snap});}catch(e){log('Stand nicht gesendet: '+e.message);}};
  let lastPushAt=0,lastSig='';
  state.openSyms=broker.s.positions.map(p=>p.sym);let markets=await loadMarkets(cfg,remote,state),lastMk=Date.now();
  for(;;){
    const now=Date.now();
    try{
      state.openSyms=broker.s.positions.map(p=>p.sym);if(now-lastMk>110e3){markets=await loadMarkets(cfg,remote,state);lastMk=now;}
      const ctx={cfg,broker,state,feed,log,notify,now,markets};
      const out=await cycle(ctx);
      Object.keys(out.prices).forEach(k=>{if(!state.startPrices[k])state.startPrices[k]=out.prices[k];});
      const snap=snapshot(ctx,out,now);
      save({broker:broker.s,state});
      /* Senden schont das tägliche Schreiblimit des Servers (Gratis-Tarif ca. 1000 Schreibzugriffe): nur bei Änderung (Einstieg, Ausstieg, Stopp) oder alle pushEveryMin Minuten */
      const sig=snap.open.map(p=>p.id).join(',')+'|'+snap.stats.n+'|'+(snap.halted?1:0);
      if(sig!==lastSig||now-lastPushAt>=(cfg.pushEveryMin||10)*60e3){lastSig=sig;lastPushAt=now;await push(snap);}
      log(`Durchlauf: ${Object.keys(out.prices).length} Märkte, Konto ${snap.equity} € (${snap.ret>=0?'+':''}${snap.ret} %), ${snap.open.length} offen, ${snap.stats.n} geschlossen`);
    }catch(e){log('Fehler im Durchlauf: '+e.message);}
    if(once)break;
    await new Promise(r=>setTimeout(r,cfg.everyMinutes*60e3));
  }
}
if(require.main===module)main();
module.exports={berlinHour,inWindow,assess,wantsEntry,cycle,snapshot,loadMarkets,makeFeed,loadConfig,reasonTxt,LEVELS};
