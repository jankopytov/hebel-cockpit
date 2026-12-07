'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const MB=require('../bot/meinbot.js'),{PaperBroker}=require('../bot/broker.js');
const STEP={'5m':300e3,'15m':900e3,'1h':3600e3,'4h':14400e3,'1d':86400e3};
/* künstliche Kerzen: gleichmäßig steigend oder fallend mit kleinem Wackeln */
function mk(iv,n,now,drift,base=100){const out=[];let p=base;for(let i=0;i<n;i++){const o=p;p=p*(1+drift+(i%3-1)*0.0006);const h=Math.max(o,p)*1.002,l=Math.min(o,p)*0.998;out.push({t:now-(n-i)*STEP[iv],o,h,l,c:p,v:100+i%7});}return out;}
const CFG=()=>MB.loadConfig();
/* In künstlichen Märkten fällt die Prüfliste meist niedrig aus; hier wird die Stufe fest vorgegeben, um Einstieg, Stop und Auswertung zu prüfen */
const force=level=>(...a)=>{const r=MB.assess(...a);if(r)r.rec={...r.rec,level,pass:level==='klar'?5:4};return r;};
function ctxFor(drift,now,extra={}){
  const cfg=CFG(),broker=new PaperBroker({costs:cfg.costs,risk:cfg.risk,protect:cfg.protect,startCapital:cfg.startCapital});
  const feed={async candles(m,iv,n){return mk(iv,n>300?300:n,now,drift);},async stockPrices(){return {};}};
  const logs=[],notes=[];
  return {cfg,broker,state:{startPrices:{}},feed,log:m=>logs.push(m),notify:(k,t,m)=>notes.push([k,t,m]),now,markets:[{sym:'XRP',stock:false}],logs,notes,assess:force('klar'),...extra};
}
test('Konfiguration: 1000 € Spielgeld, Risiko, Hebelgrenzen',()=>{const c=CFG();assert.equal(c.startCapital,1000);assert.ok(c.risk.maxLev<=10&&c.risk.riskPct<=2&&c.risk.maxOpen>=1);assert.ok(MB.LEVELS[c.minLevel]>=1);});
test('Einstiegsregel: nur Long/Short mit Plan und Mindeststufe',()=>{
  const cfg={minLevel:'schwach'},ok={d:{verdict:'LONG',plan:{}},rec:{level:'schwach'}};
  assert.equal(MB.wantsEntry(ok,cfg),'long');assert.equal(MB.wantsEntry({...ok,d:{verdict:'SHORT',plan:{}}},cfg),'short');
  assert.equal(MB.wantsEntry({...ok,rec:{level:'wait'}},cfg),null);assert.equal(MB.wantsEntry({d:{verdict:'ABWARTEN',plan:{}},rec:{level:'klar'}},cfg),null);
  assert.equal(MB.wantsEntry({...ok,d:{verdict:'LONG',plan:null}},cfg),null);assert.equal(MB.wantsEntry(ok,{minLevel:'klar'}),null);assert.equal(MB.wantsEntry(null,cfg),null);
});
test('Durchlauf: steigender Markt, der Bot steigt mit Hebel, Stop und Ziel ein; Risiko bleibt begrenzt',async()=>{
  const now=Date.now(),ctx=ctxFor(0.004,now),out=await MB.cycle(ctx),s=ctx.broker.s;
  assert.ok(out.assessed.XRP,'Markt ausgewertet');
  assert.equal(s.positions.length,1,'der Bot ist eingestiegen');
  const p=s.positions[0];assert.equal(p.side,'long');assert.ok(p.stop<p.entry&&p.entry<p.tp&&p.liq<p.stop);assert.ok(p.lev>=1&&p.lev<=ctx.cfg.risk.maxLev);
  assert.ok(p.riskEur<=ctx.broker.equity(out.prices)*ctx.cfg.risk.riskPct/100*1.05,'Risiko höchstens ca. 2 % des Kontos');assert.ok(p.margin<=ctx.broker.equity(out.prices)*0.5+1e-6);
  const snap=MB.snapshot(ctx,out,now);assert.equal(snap.mode,'meinbot');assert.equal(snap.open.length,1);assert.equal(snap.start,1000);assert.ok(snap.watching[0].sym==='XRP');assert.ok(JSON.stringify(snap).length<20000);
});
test('Stop-Loss greift: fällt der Kurs durch den Stop, schließt der Bot mit Verlust und merkt es sich',async()=>{
  const now=Date.now(),ctx=ctxFor(0.004,now),out=await MB.cycle(ctx),s=ctx.broker.s;
  assert.equal(s.positions.length,1);
  const p=s.positions[0];
  /* nächster Durchlauf: 5-Minuten-Kerzen mit tiefem Einbruch nach der Eröffnung */
  const later=now+15*60e3;ctx.now=later;
  ctx.feed.candles=async(m,iv,n)=>{if(iv==='5m')return [{t:later,o:p.entry,h:p.entry,l:p.stop*0.99,c:p.stop*0.99,v:1}];return mk(iv,300,later,0.004);};
  await MB.cycle(ctx);
  const rec=s.closed[s.closed.length-1];assert.ok(rec,'Position geschlossen');assert.ok(['stop','liq','breakeven'].includes(rec.reason),'geschlossen durch Stop: '+rec.reason);assert.ok(rec.pnl<=Math.abs(rec.fees)*0.5+1,'kein Gewinn aus einem Einbruch');assert.equal(ctx.broker.s.positions.length,0);assert.ok(ctx.notes.some(n=>/geschlossen/.test(n[1])));
});
test('Stand für die App ist klein und enthält Vergleich "einfach halten"',async()=>{
  const now=Date.now(),ctx=ctxFor(-0.004,now);ctx.state.startPrices={XRP:90};const out=await MB.cycle(ctx),snap=MB.snapshot(ctx,out,now);
  assert.equal(typeof snap.hold,'number');assert.equal(snap.stats.n,0);assert.ok(snap.curve.length>=1);assert.ok(Array.isArray(snap.closed));
});

test('Ohne Hinweis kein Einstieg: Stufe "wait" oder Warten-Empfehlung kaufen nichts',async()=>{
  const now=Date.now(),ctx=ctxFor(0.004,now,{assess:force('wait')});await MB.cycle(ctx);assert.equal(ctx.broker.s.positions.length,0);
});
test('Signalwechsel: dreht die Empfehlung klar ins Gegenteil, schließt der Bot die Position',async()=>{
  const now=Date.now(),ctx=ctxFor(0.004,now);await MB.cycle(ctx);assert.equal(ctx.broker.s.positions.length,1);
  const later=now+5*60e3;ctx.now=later;ctx.feed.candles=async(m,iv,n)=>mk(iv,300,later,-0.004);
  ctx.assess=(...a)=>{const r=MB.assess(...a);r.d={...r.d,verdict:'SHORT'};r.rec={...r.rec,level:'klar',pass:5};return r;};
  await MB.cycle(ctx);const rec=ctx.broker.s.closed[ctx.broker.s.closed.length-1];assert.ok(rec&&rec.reason==='signal');
});

test('Nur Favoriten: Märkte außerhalb der Favoriten werden nicht neu gekauft; Favoriten kommen vom Server, bei Ausfall gelten die letzten bekannten',async()=>{
  const now=Date.now(),ctx=ctxFor(0.004,now,{markets:[{sym:'XRP',stock:false,entry:false}]});await MB.cycle(ctx);assert.equal(ctx.broker.s.positions.length,0);
  const cfg=CFG(),state={},ok={ok:true,get:async()=>({keys:{watch:{v:[{sym:'BTC'},{sym:'SPCX'},{sym:'3QSS'}]},pos:{v:[{asset:'XRP'}]},stocks:{v:['SPCX']}}})};
  let m=await MB.loadMarkets(cfg,ok,state);
  assert.deepEqual(m.map(x=>x.sym),['BTC','SPCX','XRP']);assert.equal(m.find(x=>x.sym==='SPCX').stock,true);assert.equal(m.find(x=>x.sym==='BTC').stock,false);assert.ok(m.every(x=>x.entry),'3QSS (abgeleitet) ist ausgenommen');
  const down={ok:true,get:async()=>{throw new Error('weg');}};m=await MB.loadMarkets(cfg,down,state);assert.deepEqual(m.map(x=>x.sym),['BTC','SPCX','XRP'],'letzte bekannte Favoriten');
  state.openSyms=['ETH'];m=await MB.loadMarkets(cfg,down,state);const eth=m.find(x=>x.sym==='ETH');assert.ok(eth&&eth.entry===false,'offene Position außerhalb der Favoriten wird nur betreut');
  assert.deepEqual(await MB.loadMarkets(cfg,{ok:false},{}),[],'ohne Server und ohne Favoriten gibt es keine Märkte, keine erfundene Standardliste');
});

/* ---- Daytrading-Bot ---- */
const DAY=()=>MB.loadConfig('day');
function dayCtx(now,hour,drift=0.004,extra={}){
  const cfg=DAY(),broker=new PaperBroker({costs:cfg.costs,risk:cfg.risk,protect:cfg.protect,startCapital:cfg.startCapital});
  const feed={async candles(m,iv,n){return mk(iv,n>300?300:n,now,drift);},async stockPrices(){return {};}};
  return {cfg,broker,state:{startPrices:{}},feed,log:()=>{},notify:null,now,hour,markets:[{sym:'XRP',stock:false}],assess:force('klar'),...extra};
}
test('Daytrading-Konfiguration: kurze Ebenen, enge Stops, Tagesschluss, eigener Speicherschlüssel',()=>{
  const c=DAY(),sw=CFG();
  assert.equal(c.profile,'day');assert.equal(c.pushKey,'bot2');assert.deepEqual(c.ivs,['5m','15m','1h']);assert.ok(c.plan.minStop<=0.5&&c.plan.maxStop<=1.5);assert.ok(c.eod.hour>=20);assert.equal(c.startCapital,1000);
  assert.ok(c.risk.maxTradesPerDay>sw.risk.maxTradesPerDay&&c.risk.cooldownHours<sw.risk.cooldownHours&&c.protect.maxHours<sw.protect.maxHours,'mehr Trades, kürzere Wartezeit und Haltedauer als der Standard-Bot');
  assert.equal(sw.pushKey,undefined,'Standard-Bot bleibt beim bisherigen Schlüssel');
});
test('Daytrading: Stop eng (0,5 bis 1,5 %), Risiko 1 %, Einstieg nur im Zeitfenster',async()=>{
  const now=Date.now(),ctx=dayCtx(now,12);await MB.cycle(ctx);const s=ctx.broker.s;
  assert.equal(s.positions.length,1,'mittags im Krypto-Fenster eingestiegen');const p=s.positions[0];
  assert.ok(p.stopPct>=0.5-1e-9&&p.stopPct<=1.5+1e-9,'Stop '+p.stopPct);assert.ok(p.riskEur<=ctx.broker.equity({XRP:p.entry})*0.011,'höchstens ca. 1 % Risiko');assert.ok(p.tpPct>p.stopPct);
  const night=dayCtx(now,3);await MB.cycle(night);assert.equal(night.broker.s.positions.length,0,'nachts kein Einstieg');
  const stockNo=dayCtx(now,12,0.004,{markets:[{sym:'SPCX',stock:true}],feed:{async candles(m,iv,n){return mk(iv,300,now,0.004);},async stockPrices(){return {SPCX:100};}}});await MB.cycle(stockNo);assert.equal(stockNo.broker.s.positions.length,0,'Aktien um 12 Uhr nicht (US-Zeiten erst ab 15:45)');
  const stockOk=dayCtx(now,17,0.004,{markets:[{sym:'SPCX',stock:true}],feed:{async candles(m,iv,n){return mk(iv,300,now,0.004);},async stockPrices(){return {SPCX:100};}}});await MB.cycle(stockOk);assert.equal(stockOk.broker.s.positions.length,1,'Aktien um 17 Uhr ja');
});
test('Tagesschluss: um 22 Uhr schließt der Daytrading-Bot alles und kauft bis zum Morgen nichts mehr',async()=>{
  const now=Date.now(),ctx=dayCtx(now,12);await MB.cycle(ctx);assert.equal(ctx.broker.s.positions.length,1);
  ctx.hour=22.2;ctx.now=now+60e3;ctx.feed.candles=async(m,iv,n)=>mk(iv,300,ctx.now,0.004);await MB.cycle(ctx);
  const rec=ctx.broker.s.closed[ctx.broker.s.closed.length-1];assert.ok(rec&&rec.reason==='tag','geschlossen zum Tagesschluss');assert.equal(ctx.broker.s.positions.length,0);
  assert.equal(MB.reasonTxt('tag'),'Tagesschluss');
  assert.ok(Math.abs(MB.berlinHour(Date.UTC(2026,11,7,16,45))-17.75)<1e-9,'Berlin im Winter = UTC+1');assert.ok(MB.inWindow([7,22],12)&&!MB.inWindow([7,22],3)&&MB.inWindow(null,3));
});
