const test=require('node:test'),assert=require('node:assert');
const {PaperBroker}=require('../bot/broker.js'),K=require('../bot/kucoin.js'),B=require('../bot/brain.js'),R=require('../bot/report.js'),{deepMerge,loadConfig}=require('../bot/bot.js');
const CFG=()=>({startCapital:100,risk:{riskPct:1.5,minLev:2,maxLev:5,liqPct:80,minMargin:5,maxOpen:2,maxSameDirection:2,maxTradesPerDay:4,maxDailyLossPct:5,maxDrawdownPct:25,cooldownHours:6,minConfidence:65},costs:{feeRate:0.001,slippage:0.0003,interestPerDay:0.001},protect:{breakevenAtR:1}});
const T0=Date.UTC(2026,11,7,10,0,0);
const plan=(o={})=>({margin:10,lev:3,stopPct:4,tpPct:8,...o});
const k=(i,o,h,l,c)=>({t:T0+i*60e3,o,h,l,c,v:1});
const open=(b,side='long',p)=>b.open('BTC-USDT',side,100,plan(p),T0).pos;

test('Long: Stop trifft, Verlust etwa 1,2 € plus Gebühren, Kasse stimmt',()=>{
  const b=new PaperBroker(CFG()),p=open(b);
  assert.ok(Math.abs(p.volume-30)<1e-9);assert.ok(Math.abs(p.entry-100.03)<1e-9);assert.ok(p.stop<p.entry&&p.tp>p.entry&&p.liq<p.stop);
  const rec=b.sweep(p,[k(1,100,100.5,95,96)]);
  assert.equal(rec.length,1);const r=rec[0];assert.equal(r.reason,'stop');
  assert.ok(r.pnl<-1.2&&r.pnl>-1.45,'pnl='+r.pnl);assert.ok(r.r<-1&&r.r>-1.2);
  assert.ok(Math.abs(b.s.cash-(100+r.pnl))<1e-3);assert.equal(b.s.positions.length,0);
});
test('Long: Ziel trifft, Gewinn etwa 2,4 € minus Gebühren',()=>{
  const b=new PaperBroker(CFG()),p=open(b),rec=b.sweep(p,[k(1,100,109,99.5,108.5)]);
  assert.equal(rec[0].reason,'tp');assert.ok(rec[0].pnl>2.2&&rec[0].pnl<2.4,'pnl='+rec[0].pnl);
});
test('Short ist spiegelbildlich: Ziel unten, Stop oben',()=>{
  const b=new PaperBroker(CFG()),p=open(b,'short');assert.ok(p.stop>p.entry&&p.tp<p.entry&&p.liq>p.stop);
  assert.equal(b.sweep(p,[k(1,100,100.2,91,92)])[0].reason,'tp');
  const b2=new PaperBroker(CFG()),p2=open(b2,'short');assert.equal(b2.sweep(p2,[k(1,100,105,99,104)])[0].reason,'stop');
});
test('Stop und Ziel in derselben Kerze: konservativ gilt der Stop',()=>{
  const b=new PaperBroker(CFG()),p=open(b),rec=b.sweep(p,[k(1,100,110,90,100)]);assert.equal(rec[0].reason,'stop');
});
test('Lücke unter die Liquidation: Einsatz ist weg, Verlust begrenzt auf Einsatz plus Gebühren',()=>{
  const b=new PaperBroker(CFG()),p=open(b),rec=b.sweep(p,[k(1,60,61,55,58)]);
  assert.equal(rec[0].reason,'liq');assert.ok(rec[0].pnl<-10&&rec[0].pnl>-10.3,'pnl='+rec[0].pnl);assert.ok(b.s.cash>89&&b.s.cash<90);
});
test('Lücke durch den Stop füllt zum Eröffnungskurs, nicht zum Stop',()=>{
  const b=new PaperBroker(CFG()),p=open(b),rec=b.sweep(p,[k(1,94,95,93,94)]);
  assert.equal(rec[0].reason,'stop');assert.ok(rec[0].exit<94.01&&rec[0].exit>93.9,'exit='+rec[0].exit);
});
test('Gewinnschutz: nach +1 R rutscht der Stop auf den Einstieg und kleiner Rücklauf endet bei etwa null',()=>{
  const b=new PaperBroker(CFG()),p=open(b);
  assert.equal(b.sweep(p,[k(1,100,104.5,100,104)]).length,0);assert.equal(p.be,true);assert.ok(p.stop>p.entry);
  const rec=b.sweep(p,[k(2,104,104.2,99,100)]);assert.equal(rec[0].reason,'breakeven');assert.ok(rec[0].pnl<0.05&&rec[0].pnl>-0.3,'pnl='+rec[0].pnl);
});
test('Zinsen laufen über die Haltedauer auf den geliehenen Teil',()=>{
  const b=new PaperBroker(CFG()),p=open(b),later=T0+2*864e5,r=b.close(p,100.03,later,'manuell');
  assert.ok(Math.abs(r.interest-20*0.001*2)<0.01,'zins='+r.interest);
});
test('Sperren: Höchstzahl, Wartezeit, Tageslimit, Tagesverlust',()=>{
  const b=new PaperBroker(CFG());b.rollDay(T0,{});
  open(b);b.s.positions[0].sym='A';b.open('B','long',100,plan(),T0);
  assert.equal(b.canOpen('C','short',T0).ok,false);assert.match(b.canOpen('C','short',T0).reason,/Höchstzahl/);
  const c=new PaperBroker(CFG());c.rollDay(T0,{});c.s.lastClose.BTC=T0-3600e3;assert.match(c.canOpen('BTC','long',T0).reason,/Wartezeit/);assert.equal(c.canOpen('BTC','long',T0+7*3600e3).ok,true);
  const d=new PaperBroker(CFG());d.rollDay(T0,{});d.s.day.trades=4;assert.match(d.canOpen('X','long',T0).reason,/Tageslimit/);
  const e=new PaperBroker(CFG());e.rollDay(T0,{});e.s.day.pnl=-5.5;assert.match(e.canOpen('X','long',T0).reason,/Tagesverlust/);
  e.rollDay(T0+864e5,{});assert.equal(e.canOpen('X','long',T0+864e5).ok,true);
});
test('Notbremse bei zu grossem Gesamtverlust, Kapital und Gleichstand der Rechnung',()=>{
  const b=new PaperBroker(CFG());b.s.cash=70;assert.equal(b.checkBrake({},T0),true);assert.match(b.s.halted,/Notbremse/);assert.equal(b.canOpen('X','long',T0).ok,false);
  const c=new PaperBroker(CFG()),p=open(c);assert.ok(Math.abs(c.equity({'BTC-USDT':p.entry})-(100-p.feeOpen))<1e-9);
  assert.ok(Math.abs(c.free()-(100-p.feeOpen-10))<1e-9);
  assert.equal(c.open('ETH-USDT','long',100,plan({margin:95}),T0).ok,false);
});
test('KuCoin-Kerzen: Feldreihenfolge (Schluss vor Hoch/Tief), Sortierung aufsteigend',async()=>{
  const rows=[['1796594400','46531.8','46423.5','46549.4','46153.1','45.5','2000000'],['1796590800','46787.9','46526.6','46801.3','46490','102','4790501']];
  const f=async u=>({ok:true,json:async()=>({code:'200000',data:rows}),url:u});
  const c=await K.candles('BTC-USDT','1h',100,f,1796595000000);
  assert.equal(c.length,2);assert.ok(c[0].t<c[1].t);assert.equal(c[1].o,46531.8);assert.equal(c[1].c,46423.5);assert.equal(c[1].h,46549.4);assert.equal(c[1].l,46153.1);
  let url='';await K.candles('ETH-USDT','15m',300,async u=>{url=u;return {ok:true,json:async()=>({code:'200000',data:[]})};},1796595000000);
  assert.match(url,/type=15min/);assert.match(url,/symbol=ETH-USDT/);assert.match(url,/startAt=1796325000/);
  await assert.rejects(()=>K.price('X',async()=>({ok:true,json:async()=>({code:'400100',msg:'schlecht'})})),/schlecht/);
  assert.equal(await K.price('X',async()=>({ok:true,json:async()=>({code:'200000',data:{price:'12.5'}})})),12.5);
});
function walk(n,drift,vol,seed=3,start=100){let s=seed,x=start;const a=[];for(let i=0;i<n;i++){s=(s*9301+49297)%233280;const u=s/233280-0.5;const o=x;x*=1+drift+u*vol;a.push({t:i*60e3,o,h:Math.max(o,x)*1.002,l:Math.min(o,x)*0.998,c:x,v:10});}return a;}
test('Gehirn: Analyse aus vier Zeitebenen, Vorschlag zugeschnitten auf Hebel 2 bis 5 und Risiko',()=>{
  const by={'15m':walk(300,0.002,0.01,3),'1h':walk(300,0.002,0.01,5),'4h':walk(300,0.003,0.01,8),'1d':walk(300,0.004,0.01,11)};
  const inp=B.buildInput(by,by['1d'][299].c,null),cfg=CFG(),res=B.analyse(inp,{capital:100,riskPct:1.5,maxLev:5,liqPct:80});
  assert.ok(res&&res.rule&&['LONG','SHORT','ABWARTEN'].includes(res.rule.verdict));assert.equal(res.an.tf.length,4);
  const fake={plan:{lev:1,margin:60,volume:60,stopPct:4,tpPct:8}},p=B.sizePlan(fake,cfg,100);
  assert.equal(p.lev,2);assert.ok(Math.abs(p.volume-60)<1e-9||p.margin<=50);assert.ok(p.margin<=50+1e-9);
  const big=B.sizePlan({plan:{lev:9,margin:5,volume:45,stopPct:4,tpPct:8}},cfg,100);assert.equal(big.lev,5);
  assert.equal(B.sizePlan({},cfg,100),null);assert.equal(B.buildInput({'15m':walk(10,0,0.01)},100,null),null);
});
test('Konfiguration: Standardwerte werden mit eigenen überschrieben, Papiermodus ist Standard',()=>{
  assert.deepEqual(deepMerge({a:{b:1,c:2},d:[1]},{a:{b:9},d:[2]}),{a:{b:9,c:2},d:[2]});
  const c=loadConfig();assert.equal(c.mode,'paper');assert.equal(c.startCapital,100);assert.ok(c.risk.maxLev<=5&&c.risk.minLev>=2);assert.ok(c.markets.length>=1);
});
test('Bericht: Kennzahlen und Text',()=>{
  const b=new PaperBroker(CFG());let p=open(b);b.sweep(p,[k(1,100,109,99.5,108.5)]);p=b.open('ETH-USDT','long',100,plan(),T0).pos;b.sweep(p,[k(1,100,100.5,95,96)]);
  b.s.curve=[[T0,100],[T0+1,102],[T0+2,101]];
  const st=R.stats(b.s);assert.equal(st.trades,2);assert.equal(st.win,50);assert.ok(st.pf>1);assert.ok(Math.abs(st.dd-(1/102*100))<0.05);
  assert.match(R.text(b.s),/Trefferquote 50,00 %/);assert.match(R.html(b.s),/<svg/);
});
const Push=require('../bot/push.js'),Remote=require('../bot/remote.js');
test('Stand für die App: Konto, Positionen mit Ergebnis, letzte Trades, Kurve gekürzt, ohne Geheimnisse',()=>{
  const cfg=CFG();cfg.markets=['BTC-USDT'];cfg.ai={enabled:false};
  const b=new PaperBroker(cfg);b.rollDay(T0,{});const p=open(b);b.s.last={'BTC-USDT':{sym:'BTC-USDT',verdict:'ABWARTEN',score:-5,conf:40,up:30,down:35,at:T0,note:''}};
  b.s.bench={sym:'BTC-USDT',p0:100,t0:T0};b.s.curve=Array.from({length:1000},(_,i)=>[T0+i*60e3,100+i*0.001]);
  const snap=Push.build(b.s,{prices:{'BTC-USDT':103},now:T0+5*60e3,cfg,equity:b.equity({'BTC-USDT':103})});
  assert.equal(snap.mode,'paper');assert.equal(snap.status,'läuft');assert.equal(snap.positions.length,1);
  assert.ok(snap.positions[0].pnl>0.8&&snap.positions[0].pnl<1);assert.ok(snap.positions[0].pnlPct>8);
  assert.ok(snap.curve.length<=220);assert.equal(snap.curve[snap.curve.length-1][0],T0+999*60e3);assert.equal(snap.decisions.length,1);assert.equal(snap.bench.price,103);
  assert.ok(JSON.stringify(snap).length<20000);assert.ok(!/token|apikey|secret/i.test(JSON.stringify(snap)));
  b.s.halted='Notbremse: Test';assert.equal(Push.build(b.s,{prices:{},now:T0,cfg,equity:90}).status,'Notbremse');
  b.s.halted=null;b.s.day.pnl=-6;b.s.day.startEquity=100;assert.match(Push.build(b.s,{prices:{},now:T0,cfg,equity:94}).status,/Pause/);
});
test('Server-Zugriff: Token aus Umgebung, Adresse mit Standard, PUT sendet Token und Inhalt',async()=>{
  let seen=null;const f=async(u,i)=>{seen={u,i};return {ok:true,json:async()=>({ok:true})};};
  const r=Remote.make({HEBEL_TOKEN:'abc'},f);assert.equal(r.ok,true);assert.equal(r.base,Remote.DEFAULT_API);
  await r.put('/api/bot',{snap:{a:1}});assert.equal(seen.i.method,'PUT');assert.equal(seen.i.headers['x-app-token'],'abc');assert.match(seen.u,/\/api\/bot$/);assert.equal(JSON.parse(seen.i.body).snap.a,1);
  const bad=Remote.make({HEBEL_TOKEN:'abc'},async()=>({ok:false,status:401,json:async()=>({error:'Token falsch'})}));await assert.rejects(()=>bad.put('/api/bot',{snap:{}}),/Token falsch/);
  assert.equal(Remote.make({HEBEL_API:'https://x/'},f).base,'https://x');
});
