const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),os=require('os'),path=require('path');
const K=require('../bot/kucoin.js'),H=require('../bot/history.js'),E=require('../bot/engine.js'),St=require('../bot/stats.js'),Ev=require('../bot/events.js'),Sim=require('../bot/sim.js');
const {PaperBroker}=require('../bot/broker.js'),{loadConfig,deepMerge}=require('../bot/bot.js'),{computeMarket}=require('../bot/replay-worker.js'),R=require('../bot/replay.js');
const T0=Date.UTC(2026,5,1,0,0,0);
const CFG=()=>({startCapital:1000,risk:{riskPct:1.5,minLev:2,maxLev:5,liqPct:80,minMargin:2,maxOpen:3,maxSameDirection:3,maxTradesPerDay:8,maxDailyLossPct:5,maxDrawdownPct:25,cooldownHours:0,minConfidence:60},costs:{feeRate:0.001,slippage:0.0003,interestPerDay:0.001},protect:{breakevenAtR:0}});
/* ---- Kerzen laden in Stuecken ---- */
test('Zeitraum wird in 1500er-Stuecken rückwärts geladen, ohne Doppelte',async()=>{
  const urls=[];const f=async u=>{urls.push(u);const s=+/startAt=(\d+)/.exec(u)[1],e=+/endAt=(\d+)/.exec(u)[1],rows=[];
    for(let t=e-(e%300);t>=s&&rows.length<1500;t-=300)rows.push([String(t),'1','1','2','0.5','3','4']);return {ok:true,json:async()=>({code:'200000',data:rows})};};
  const from=T0,to=T0+4000*300e3,c=await K.candlesRange('A-USDT','5m',from,to,f);
  assert.ok(urls.length>=3&&urls.length<=4,'Anfragen '+urls.length);assert.ok(c.length>=3990&&c.length<=4001);
  assert.ok(c.every((k,i)=>i===0||k.t>c[i-1].t));assert.equal(c[0].q,4);
});
test('Verzögerter Fehler 429 wird wiederholt',async()=>{
  let n=0;const f=async()=>{n++;return n<2?{ok:false,status:429,json:async()=>({})}:{ok:true,status:200,json:async()=>({code:'200000',data:[]})};};
  const r=await K.candles('A-USDT','1h',10,f);assert.deepEqual(r,[]);assert.equal(n,2);
});
test('Verlauf: zweiter Aufruf lädt nur das Fehlende nach',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hist-')),calls=[];
  const f=async u=>{calls.push(u);const s=+/startAt=(\d+)/.exec(u)[1],e=+/endAt=(\d+)/.exec(u)[1],sec=/1hour/.test(u)?3600:/5min/.test(u)?300:/15min/.test(u)?900:/4hour/.test(u)?14400:86400,rows=[];
    for(let t=e-(e%sec);t>=s&&rows.length<1500;t-=sec)rows.push([String(t),'1','1','2','0.5','3','4']);return {ok:true,json:async()=>({code:'200000',data:rows})};};
  const to=T0+2*86400e3,a=await H.ensure('A-USDT','1h',T0,to,{dir,fetch:f}),n1=calls.length;
  assert.ok(a.length>=48+300);const b=await H.ensure('A-USDT','1h',T0,to,{dir,fetch:f});assert.equal(calls.length,n1);assert.equal(b.length,a.length);
  const c=await H.ensure('A-USDT','1h',T0,to+5*3600e3,{dir,fetch:f});assert.equal(calls.length,n1+1);assert.equal(c.length,a.length+5);
  const col=H.load('A-USDT','1h',dir);assert.equal(col.n,c.length);assert.equal(H.lowerBound(col.t,col.t[10]),10);
});
/* ---- Kosten und Regeln ---- */
test('Liquidation nach KuCoin-Schuldenquote: Long weiter weg bei kleinem Hebel, Short spiegelbildlich',()=>{
  assert.ok(Math.abs(E.liqMove('long',5)-0.15789)<1e-4);assert.ok(Math.abs(E.liqMove('short',5)-0.1875)<1e-9);
  assert.ok(E.liqMove('long',2)>E.liqMove('long',5));assert.ok(E.liqMove('short',2)>E.liqMove('short',5));
});
test('Schlupf wächst mit der Ordergröße und ist in dünnen Märkten höher',()=>{
  const m={vol:2e6,spread:0.001};assert.ok(E.slipModel(m,10000,0.04)>E.slipModel(m,500,0.04));
  assert.ok(E.slipModel({vol:4e8,spread:0.0001},3000,0.03)<E.slipModel(m,3000,0.03));assert.ok(E.slipModel(m,1e9,0.5)<=0.03);
  assert.ok(E.slipModel({vol:1e6},1000,0.03)>=0.001);
});
test('Marktphase und BTC-Richtung',()=>{
  const up=Array.from({length:60},(_,i)=>100+i),zig=Array.from({length:60},(_,i)=>100+(i%2?1:-1));
  assert.ok(E.efficiency(up)>0.95);assert.ok(E.efficiency(zig)<0.1);assert.equal(E.regimeOf(0.5),'trend');assert.equal(E.regimeOf(0.1),'range');
  const bull=Array.from({length:120},(_,i)=>100*(1+0.001*i)),bear=bull.slice().reverse();
  assert.equal(E.btcState(bull).dir,1);assert.equal(E.btcState(bear).dir,-1);assert.equal(E.btcState(Array(120).fill(100)).dir,0);
});
test('Filter: nicht leihbar immer, Marktphase/BTC/Ereignis nur wenn verlangt',()=>{
  const m={canShort:false},v={strategy:'trend',gate:{regime:'auto',btc:true,blackout:true}};
  assert.equal(E.gate({},{side:'short',m}).why,'nicht_leihbar');assert.ok(E.gate({},{side:'long',m}).ok);
  assert.equal(E.gate(v,{side:'long',m:{},regime:'range'}).why,'marktphase');assert.ok(E.gate(v,{side:'long',m:{},regime:'trend'}).ok);
  assert.equal(E.gate(v,{side:'long',m:{},regime:'trend',btc:{dir:-1},sym:'ETH-USDT'}).why,'btc_richtung');assert.ok(E.gate(v,{side:'long',m:{},btc:{dir:-1},sym:'BTC-USDT'}).ok);
  assert.equal(E.gate(v,{side:'long',m:{},blackout:'FOMC'}).why,'ereignis');assert.ok(E.gate({strategy:'meanrev',gate:{regime:'auto'}},{side:'long',m:{},regime:'range'}).ok);
  assert.ok(E.gate({},{side:'long',m:{},regime:'range',btc:{dir:-1},blackout:'x',sym:'ETH-USDT'}).ok);
});
test('Plan: Hebel-Grenze des Marktes, Liquidationsabstand, Schlupf gesetzt',()=>{
  const cfg=CFG();cfg.plan={stopAtr:1.5,rr:2,minStop:1.2,maxStop:12};
  const p=E.planEntry({},cfg,{vol:5e7,spread:0.0002,maxLev:3,fl:0.95},1,0.02,'long',1000);
  assert.ok(p.lev<=3);assert.ok(p.liqMove>p.stopPct/100);assert.ok(p.slip>0&&p.slip<0.01);
  const s=E.planEntry({},cfg,{vol:5e7},1,0.02,'short',1000);assert.ok(s.liqMove>0);
});
test('Termine: Zinsentscheid und Arbeitsmarktbericht sperren, eigene Termine zählen',()=>{
  const ev=Ev.list(Date.parse('2026-06-01'),Date.parse('2026-07-31'),[{t:Date.parse('2026-07-10T12:00:00Z'),name:'CPI',before:3600e3,after:3600e3}]);
  assert.equal(Ev.blackout(ev,Date.parse('2026-06-17T18:00:00Z')),'US-Zinsentscheid');assert.equal(Ev.blackout(ev,Date.parse('2026-06-05T13:30:00Z')),'US-Arbeitsmarktbericht');
  assert.equal(Ev.blackout(ev,Date.parse('2026-07-10T12:30:00Z')),'CPI');assert.equal(Ev.blackout(ev,Date.parse('2026-06-10T12:00:00Z')),null);
});
/* ---- Broker: neue Ausstiege und Aufträge ---- */
const k=(i,o,h,l,c,dur=300e3)=>({t:T0+i*dur,o,h,l,c,v:1,dur});
test('Teilgewinn: Hälfte zum Zielpreis, Rest läuft mit Stop auf Einstieg weiter',()=>{
  const b=new PaperBroker(deepMerge(CFG(),{protect:{partialAtR:1,partialFrac:0.5}})),p=b.open('A','long',100,{margin:10,lev:3,stopPct:4,tpPct:12,slip:0},T0).pos,m0=p.margin;
  const rec=b.sweep(p,[k(1,100,104.5,100,104)]);assert.equal(rec.length,1);assert.equal(rec[0].reason,'teil');assert.ok(rec[0].pnl>0.4,'pnl='+rec[0].pnl);
  assert.ok(Math.abs(p.margin-m0/2)<1e-9);assert.ok(p.stop>p.entry);assert.equal(b.s.positions.length,1);
  const r2=b.sweep(p,[k(2,104,104,99,100)]);assert.equal(r2[0].reason,'breakeven');assert.ok(Math.abs(b.s.cash-(1000+rec[0].pnl+r2[0].pnl+0))<0.02,'cash '+b.s.cash);
});
test('Ein Trade mit Teilgewinn zählt als ein Trade, R wird auf das volle Risiko bezogen und addiert sich',()=>{
  const b=new PaperBroker(deepMerge(CFG(),{protect:{partialAtR:1,partialFrac:0.5}})),p=b.open('A','long',100,{margin:10,lev:3,stopPct:4,tpPct:12,slip:0},T0).pos,full=p.riskEur;
  const a=b.sweep(p,[k(1,100,104.5,100,104)]),c=b.sweep(p,[k(2,104,104,99,100)]);
  assert.ok(a[0].r>0.4&&a[0].r<0.6,'Teil-R '+a[0].r);const m=St.merge(b.s.closed);assert.equal(m.length,1);
  assert.ok(Math.abs(m[0].r-(a[0].pnl+c[0].pnl)/full)<0.01);assert.ok(Math.abs(m[0].pnl-(a[0].pnl+c[0].pnl))<1e-9);assert.equal(m[0].reason,'breakeven');
  assert.equal(St.ampel({n:50,avgR:0.3,p:0.02,q:0.04,ciLo:0.05,ret:-5,oosAvgR:0.2}).c,'gelb');
});
test('Zeitausstieg schließt zum Kerzenschluss, auch mit 5-Minuten-Kerzen',()=>{
  const b=new PaperBroker(deepMerge(CFG(),{protect:{maxHours:1}})),p=b.open('A','long',100,{margin:10,lev:3,stopPct:4,tpPct:12,slip:0},T0).pos;
  const cs=Array.from({length:14},(_,i)=>k(i+1,100,100.5,99.5,100.2));const rec=b.sweep(p,cs);
  assert.equal(rec.length,1);assert.equal(rec[0].reason,'zeit');assert.ok(rec[0].closedAt-rec[0].openedAt>=3600e3);assert.ok(rec[0].closedAt-rec[0].openedAt<3600e3+600e3);
});
test('Limit-Auftrag: füllt bei Rücksetzer, verfällt sonst, kein Schlupf beim Einstieg',()=>{
  const b=new PaperBroker(CFG()),pl={margin:10,lev:3,stopPct:4,tpPct:8,slip:0.001,maxLoss:1.2};
  b.limitOrder('A','long',99,pl,T0,T0+3600e3);
  assert.equal(b.fillPending('A',[k(1,100,100.5,99.5,100)],1000).length,0);assert.equal(b.s.pending.length,1);
  const o=b.fillPending('A',[k(2,99.5,99.6,98.8,99.2)],1000);assert.equal(o.length,1);assert.equal(o[0].entry,99);assert.equal(b.s.pending.length,0);
  const c=new PaperBroker(CFG());c.limitOrder('B','short',101,pl,T0,T0+600e3);c.fillPending('B',[k(3,100,100.5,99.5,100,300e3),k(5,100,102,99,101)],1000);
  assert.equal(c.s.positions.length,0);assert.equal(c.s.pending.length,0);assert.equal(c.s.blocked.limit,1);
});
test('Gesamtrisiko begrenzt neue Einstiege; Short-Zinsen eigener Satz',()=>{
  const b=new PaperBroker(deepMerge(CFG(),{risk:{maxTotalRiskPct:3}}));b.open('A','long',100,{margin:100,lev:3,stopPct:4,tpPct:8,slip:0},T0);
  assert.ok(b.canOpen('B','long',T0,{eq:1000,riskEur:12}).ok);assert.match(b.canOpen('B','long',T0,{eq:1000,riskEur:30}).reason,/Gesamtrisiko/);
  const s=new PaperBroker(deepMerge(CFG(),{costs:{interestShortPerDay:0.004}})),p=s.open('S','short',100,{margin:10,lev:3,stopPct:4,tpPct:8,slip:0},T0).pos,r=s.close(p,100,T0+864e5,'x');
  const l=new PaperBroker(CFG()),q=l.open('S','long',100,{margin:10,lev:3,stopPct:4,tpPct:8,slip:0},T0).pos,r2=l.close(q,100,T0+864e5,'x');assert.ok(r.interest>3.5*r2.interest);
});
/* ---- Statistik ---- */
test('Bootstrap-Spanne umschließt den Mittelwert und wird mit mehr Trades enger',()=>{
  const mk=n=>Array.from({length:n},(_,i)=>i%2?1.5:-1),a=St.bootstrap(mk(40),St.mean,800),b=St.bootstrap(mk(400),St.mean,800);
  assert.ok(a.lo<a.est&&a.est<a.hi);assert.ok(b.hi-b.lo<a.hi-a.lo);assert.deepEqual(St.bootstrap([1],St.mean),{lo:null,hi:null,est:1});
  assert.deepEqual(St.bootstrap(mk(40),St.mean,200,7),St.bootstrap(mk(40),St.mean,200,7));
});
test('Zufalls-Vergleich, Mehrfachtest-Korrektur und Ampel',()=>{
  const ctl=Array.from({length:49},(_,i)=>-0.2+i*0.008);
  assert.equal(St.pVsControls(5,ctl),1/50);assert.equal(St.pVsControls(-5,ctl),1);
  const q=St.benjaminiHochberg([0.01,0.04,0.03,0.5]);assert.ok(q[0]<=q[2]&&q.every((x,i)=>x>=[0.01,0.04,0.03,0.5][i]-1e-12));
  assert.equal(St.ampel({n:10,avgR:1}).label,'unsicher');assert.equal(St.ampel({n:50,avgR:-0.1}).label,'Zufall');assert.equal(St.ampel({n:50,avgR:0.2,p:0.6,ciLo:-0.1}).label,'Zufall');
  assert.equal(St.ampel({n:50,avgR:0.3,p:0.02,q:0.04,ciLo:0.05,oosAvgR:0.2}).c,'gruen');assert.equal(St.ampel({n:50,avgR:0.3,p:0.02,q:0.04,ciLo:0.05,oosAvgR:-0.2}).c,'gelb');
  assert.equal(St.ampel({n:50,avgR:0.3,p:0.02,q:0.4,ciLo:0.05}).c,'gelb');
});
test('Auswertung nach Markt, Richtung, Tageszeit und Grund; Kennzahlen aus der Kurve',()=>{
  const tr=[{sym:'A-USDT',side:'long',openedAt:Date.UTC(2026,0,1,3),reason:'tp',pnl:2,r:2},{sym:'A-USDT',side:'short',openedAt:Date.UTC(2026,0,1,15),reason:'stop',pnl:-1,r:-1},{sym:'B-USDT',side:'long',openedAt:Date.UTC(2026,0,1,16),reason:'stop',pnl:-1,r:-1}];
  const b=St.breakdown(tr);assert.equal(b.market[0].k,'A');assert.equal(b.side.length,2);assert.equal(b.hour.length,2);assert.equal(b.reason.find(x=>x.k==='stop').n,2);
  const curve=Array.from({length:200},(_,i)=>[T0+i*36e5,1000+i*0.5-(i>100&&i<120?20:0)]),cs=St.curveStats(curve,1000);assert.ok(cs.ret>0&&cs.dd>0&&cs.sharpe!=null&&cs.days>7);
  const s=St.summarize(tr);assert.equal(s.n,3);assert.ok(Math.abs(s.avgR-0)<1e-9);assert.equal(s.worst,-1);
});
/* ---- Simulation auf synthetischen Daten ---- */
function synth(n5,seed=1){const r=E.seedRand(seed),c5={t:new Float64Array(n5),o:new Float64Array(n5),h:new Float64Array(n5),l:new Float64Array(n5),c:new Float64Array(n5),v:new Float64Array(n5).fill(1),q:new Float64Array(n5).fill(1e5),n:n5};let p=100;
  for(let i=0;i<n5;i++){const o=p,c=p*(1+(r()-0.5)*0.012);c5.t[i]=T0+i*300e3;c5.o[i]=o;c5.c[i]=c;c5.h[i]=Math.max(o,c)*1.001;c5.l[i]=Math.min(o,c)*0.999;p=c;}return c5;}
function mkMarket(sym,c5,n,stepMs){const d={price:new Float64Array(n),atr:new Float64Array(n).fill(1.5),sigma:new Float64Array(n).fill(0.03),er:new Float64Array(n).fill(0.4),vol:new Float64Array(n).fill(5e7)};
  for(let i=0;i<n;i++){const idx=H.lowerBound(c5.t,T0+i*stepMs-300e3+1);d.price[i]=idx>=1?c5.c[idx-1]:0;}
  return {sym,m:{sym,vol:5e7,spread:0.0002,canShort:true,canLong:true},c5,d};}
test('Simulation: Einstieg zur Kerze nach der Verzögerung, Ergebnis stimmt mit Kasse überein, Zufall reproduzierbar',()=>{
  const stepMs=3600e3,n=240,c5=synth(n*12+24),mk=mkMarket('A-USDT',c5,n,stepMs),cfg=deepMerge(CFG(),{plan:{stopAtr:1.5,rr:2,minStop:1.2,maxStop:12},scan:{everyMinutes:5}});
  const v={id:'z',strategy:'random',params:{prob:0.05,seed:3},risk:{maxTradesPerDay:8,cooldownHours:0,maxOpen:3}};
  const run=()=>Sim.simulate({cfg,v,markets:[mk],t0:T0,stepMs,n,sigAt:Sim.randomSigs(v,[mk],n,stepMs,300e3),delayMs:300e3,deepMerge});
  const b=run(),b2=run();assert.ok(b.s.closed.length>3,'Trades '+b.s.closed.length);assert.deepEqual(b.s.closed.map(t=>t.pnl),b2.s.closed.map(t=>t.pnl));
  const t=b.s.closed[0];assert.equal((t.openedAt-T0)%300e3,0);assert.ok(t.openedAt>=T0+300e3);
  const sum=b.s.closed.reduce((a,x)=>a+x.pnl,0),eq=b.equity({A:100});assert.ok(Math.abs(b.s.cash+b.s.positions.reduce((a,p)=>a-p.feeOpen*0,0)-(1000+sum))<1.5+b.s.positions.length*2,'cash '+b.s.cash+' sum '+sum);
  assert.ok(b.s.curve.length>=n-1);
});
test('Simulation: Marktfilter und Leihbarkeit zählen als gesperrt, Limit-Einstieg füllt nur manchmal',()=>{
  const stepMs=3600e3,n=240,c5=synth(n*12+24,5),mk=mkMarket('A-USDT',c5,n,stepMs),cfg=deepMerge(CFG(),{plan:{stopAtr:1.5,rr:2,minStop:1.2,maxStop:12},scan:{everyMinutes:5}});
  const base={strategy:'random',params:{prob:0.05,seed:9},risk:{maxTradesPerDay:20,cooldownHours:0,maxOpen:3}};
  const nb={...mk,m:{...mk.m,canShort:false}},v1={id:'a',...base},b1=Sim.simulate({cfg,v:v1,markets:[nb],t0:T0,stepMs,n,sigAt:Sim.randomSigs(v1,[nb],n,stepMs,300e3),deepMerge});
  assert.ok(b1.s.blocked.nicht_leihbar>0);assert.ok(b1.s.closed.every(t=>t.side==='long'));
  const v2={id:'b',...base,entry:{type:'limit',atr:0.5,waitMin:60}},b2=Sim.simulate({cfg,v:v2,markets:[mk],t0:T0,stepMs,n,sigAt:Sim.randomSigs(v2,[mk],n,stepMs,300e3),deepMerge});
  const v3={id:'c',...base},b3=Sim.simulate({cfg,v:v3,markets:[mk],t0:T0,stepMs,n,sigAt:Sim.randomSigs(v3,[mk],n,stepMs,300e3),deepMerge});
  assert.ok(b2.s.closed.length>0&&b2.s.closed.length<b3.s.closed.length+3);assert.ok(b2.s.closed.every(t=>t.meta&&t.meta.limit));
});
test('Rechen-Arbeiter: Analyse je Zeitschritt auf gespeicherten Kerzen, Strategien liefern Signale im Format',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rw-')),r=E.seedRand(11),agg=(c,k)=>{const o=[];for(let i=0;i+k<=c.length;i+=k){const s=c.slice(i,i+k);o.push({t:s[0].t,o:s[0].o,h:Math.max(...s.map(x=>x.h)),l:Math.min(...s.map(x=>x.l)),c:s[k-1].c,v:s.reduce((a,x)=>a+x.v,0),q:s.reduce((a,x)=>a+x.q,0)});}return o;};
  const days=200,n5=days*288,c5=[];let p=100;for(let i=0;i<n5;i++){const o=p,c=p*(1+(r()-0.5)*0.01+0.0001*Math.sin(i/500));c5.push({t:T0-150*864e5+i*300e3,o,h:Math.max(o,c)*1.002,l:Math.min(o,c)*0.998,c,v:1+r(),q:1e5});p=c;}
  H.writeCache('X-USDT','5m',c5,dir);H.writeCache('X-USDT','15m',agg(c5,3),dir);H.writeCache('X-USDT','1h',agg(c5,12),dir);H.writeCache('X-USDT','4h',agg(c5,48),dir);H.writeCache('X-USDT','1d',agg(c5,288),dir);
  const t0=T0-150*864e5+120*864e5,o={sym:'X-USDT',dir,t0,stepMs:3600e3,n:24*10,variants:[{id:'t',strategy:'trend',params:{min:15}},{id:'a',strategy:'analysis',params:{minConf:50}}],settings:{capital:1000,riskPct:1.5,maxLev:5,liqPct:80}};
  const res=computeMarket(o);assert.ok(res&&res.price[5]>0&&res.atr[5]>0&&res.sigma[5]>0);assert.ok(res.vol[5]>0);assert.ok(res.er[5]>=0&&res.er[5]<=1);
  for(const [i,vi,dir_,conf,why] of res.sigs){assert.ok(i>=0&&i<o.n&&(vi===0||vi===1)&&(dir_===1||dir_===-1)&&conf>0&&typeof why==='string');}
  assert.equal(computeMarket({...o,sym:'NOPE-USDT'}),null);
});
test('Zusätzliche Zufalls-Kontrollen ergänzen auf die gewünschte Anzahl, gleiche Risikoregeln wie "aktiv"',()=>{
  const vs=[{id:'aktiv',risk:{maxOpen:3}},{id:'zufall_a',control:true},{id:'zufall_b',control:true}],c=R.makeControls(vs,50);
  assert.equal(c.length,48);assert.ok(c.every(x=>x.control&&x.strategy==='random'&&x.risk.maxOpen===3));assert.equal(new Set(c.map(x=>x.params.seed)).size,48);
  const cmp=R.compact({at:1,period:{},markets:1,variants:[{id:'x',name:'X',all:{n:1,avgR:0.1,pf:Infinity},is:{n:1},oos:{n:1,avgR:0},ret:1,retIs:1,retOos:0,risk:{dd:1},curve:Array.from({length:120},(_,i)=>[i,i]),by:{market:[],side:[],hour:[]},ampel:{c:'gelb'}}]});
  assert.equal(cmp.variants[0].curve.length,50);assert.equal(cmp.variants[0].pf,null);
});
test('Kostenaufstellung: Gebühren, Zinsen und Schlupf getrennt; ohne Kosten wäre das Ergebnis genau um deren Summe besser',()=>{
  const cfg=deepMerge(CFG(),{costs:{interestPerDay:0.002,interestShortPerDay:0.003}});
  for(const side of ['long','short']){
    const b=new PaperBroker(cfg),p=b.open('A','x'===0?'':side,100,{margin:100,lev:3,stopPct:4,tpPct:8,slip:0.002},T0).pos;
    const rec=b.close(p,(side==='long'?97:103),T0+864e5,'stop'),dir=side==='long'?1:-1;
    const free=dir*((side==='long'?97:103)-100)*p.qty;                  // Ergebnis ohne jede Kosten
    assert.ok(rec.slip>0&&rec.fees>0&&rec.interest>0,side);
    assert.ok(Math.abs(rec.pnl+rec.fees+rec.interest+rec.slip-free)<0.01,`${side}: pnl ${rec.pnl} + Kosten ${rec.fees+rec.interest+rec.slip} = ${free}`);
    assert.ok(Math.abs(rec.costR-(rec.fees+rec.interest+rec.slip)/p.riskFull)<0.002);
  }
  const lim=new PaperBroker(cfg),q=lim.open('A','long',100,{margin:100,lev:3,stopPct:4,tpPct:8,slip:0.002},T0).pos,r2=lim.close(q,q.tp,T0+36e5,'tp');
  assert.ok(Math.abs(r2.slip-(q.entry-100)*q.qty)<0.005,'Ziel ist ein Limit-Auftrag: nur Einstiegs-Schlupf');
  const s=St.summarize(St.merge([{id:1,r:-0.5,pnl:-5,fees:0.3,interest:0.1,slip:0.2,costR:0.05},{id:2,r:1,pnl:10,fees:0.3,interest:0.1,slip:0.2,costR:0.05}]));
  assert.ok(Math.abs(s.avgCostR-0.05)<1e-9&&Math.abs(s.avgGrossR-(0.25+0.05))<1e-9&&Math.abs(s.feesOnly-0.6)<1e-9&&Math.abs(s.slipSum-0.4)<1e-9);
});
