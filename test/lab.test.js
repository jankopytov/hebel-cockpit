const test=require('node:test'),assert=require('node:assert');
const M=require('../bot/markets.js'),S=require('../bot/strategies.js'),B=require('../bot/brain.js'),Push=require('../bot/push.js'),R=require('../bot/report.js');
const {PaperBroker}=require('../bot/broker.js'),{Feed,seedRand,hashStr,loadVariants,pool}=require('../bot/lab.js'),{loadConfig,deepMerge}=require('../bot/bot.js');
const T0=Date.UTC(2026,11,7,10,0,0);
const sym=(s,margin=true,quote='USDT',en=true)=>({symbol:s+'-'+quote,baseCurrency:s,quoteCurrency:quote,enableTrading:en,isMarginEnabled:margin});
const tk=(s,v,last=1)=>({symbol:s+'-USDT',volValue:String(v),last:String(last)});
test('Marktauswahl: nur USDT mit Hebel und Umsatz, ohne Stablecoins, nach Umsatz sortiert, Schlupf nach Größe',()=>{
  const syms=[sym('BTC'),sym('ETH'),sym('USDC'),sym('XYZ',false),sym('SMOL'),sym('OFF',true,'USDT',false),sym('EUR',true,'EUR')];
  const tks=[tk('ETH',100e6),tk('BTC',400e6),tk('USDC',50e6),tk('XYZ',60e6),tk('SMOL',2e6),tk('OFF',9e6),tk('NOPE',99e6),{symbol:'BTC-EUR',volValue:'1e9',last:'1'}];
  const r=M.select(syms,tks,{n:10,minVol:1e6});
  assert.deepEqual(r.map(x=>x.base),['BTC','ETH','SMOL']);assert.equal(r[0].slip,0.0003);assert.equal(r[2].slip,0.002);
  assert.equal(M.select(syms,tks,{n:1}).length,1);assert.deepEqual(M.select(syms,[tk('SMOL',500000)],{minVol:1e6}),[]);
});
function mk(n,fn){return Array.from({length:n},(_,i)=>{const o=fn(i-1),c=fn(i);return {t:i*36e5,o,h:Math.max(o,c)*1.001,l:Math.min(o,c)*0.999,c,v:10};});}
const ctxFor=(byIv,an,rule,extra={})=>({sym:'X-USDT',price:an&&an.price||100,an:an||{tf:[],atrPct:2},rule:rule||{verdict:'ABWARTEN',conf:0},byIv,pats:{},bts:{},rand:seedRand(5),...extra});
test('Strategie Analyse: Schwelle, Richtung und nur-Long',()=>{
  const c=(v,conf)=>ctxFor({}, {tf:[],atrPct:2},{verdict:v,conf});
  assert.equal(S.analysis(c('LONG',70),{minConf:65}).side,'long');assert.equal(S.analysis(c('LONG',60),{minConf:65}),null);
  assert.equal(S.analysis(c('SHORT',70),{minConf:65,only:'long'}),null);assert.equal(S.analysis(c('ABWARTEN',90),{minConf:50}),null);
});
test('Strategie Trend und Kombi: Zeitebenen müssen einig sein',()=>{
  const an=(a,d,h=0)=>({atrPct:2,tf:[{iv:'1h',score:h},{iv:'4h',score:a},{iv:'1d',score:d}]});
  assert.equal(S.trend(ctxFor({},an(40,35)),{min:25}).side,'long');assert.equal(S.trend(ctxFor({},an(-40,-35)),{min:25}).side,'short');
  assert.equal(S.trend(ctxFor({},an(40,-35)),{min:25}),null);assert.equal(S.trend(ctxFor({},an(40,35,-30)),{min:25}),null);
  const rule={verdict:'LONG',conf:60};assert.equal(S.combo(ctxFor({},an(40,35),rule),{}).side,'long');
  assert.equal(S.combo(ctxFor({},an(-40,-35),rule),{}),null);
});
test('Strategie Ausbruch: Schluss über der 24-Std.-Spanne mit Volumen',()=>{
  const base=mk(80,i=>100+Math.sin(i/5)),up=base.slice();up[79]={...up[79],c:130,h:131,v:50};
  assert.equal(S.breakout(ctxFor({'1h':up},{tf:[{iv:'1d',score:10}],atrPct:2,price:130}),{}).side,'long');
  assert.equal(S.breakout(ctxFor({'1h':base},{tf:[],atrPct:2}),{}),null);
  const dn=base.slice();dn[79]={...dn[79],c:70,l:69,v:50};assert.equal(S.breakout(ctxFor({'1h':dn},{tf:[{iv:'1d',score:-10}],atrPct:2,price:70}),{}).side,'short');
  assert.equal(S.breakout(ctxFor({'1h':up},{tf:[{iv:'1d',score:-60}],atrPct:2,price:130}),{}),null);
});
test('Strategie Zufall: reproduzierbar, Häufigkeit passt, beide Richtungen',()=>{
  const run=seed=>{const r=seedRand(seed);let n=0,l=0;for(let i=0;i<5000;i++){const s=S.random({rand:r},{prob:0.02});if(s){n++;if(s.side==='long')l++;}}return {n,l};};
  const a=run(3),b=run(3);assert.deepEqual(a,b);assert.ok(a.n>60&&a.n<150,'n='+a.n);assert.ok(a.l>a.n*0.3&&a.l<a.n*0.7);assert.notDeepEqual(run(4),a);
  assert.notEqual(hashStr('BTC-USDT'),hashStr('ETH-USDT'));
});
test('Plan: Stop in Schwankungen, Ziel als Vielfaches, Risiko bleibt gleich, Hebel fest oder automatisch, Deckel 50 %',()=>{
  const cfg=loadConfig(),eq=100;
  const a=B.makePlan(4,cfg,{},eq,0.0005);assert.ok(Math.abs(a.stopPct-6)<1e-9&&Math.abs(a.tpPct-12)<1e-9);assert.ok(Math.abs(a.maxLoss-1.5)<1e-6);assert.equal(a.slip,0.0005);
  const e=B.makePlan(4,cfg,{stopAtr:1.0,rr:3},eq);assert.ok(Math.abs(e.stopPct-4)<1e-9&&Math.abs(e.tpPct-12)<1e-9);assert.ok(Math.abs(e.maxLoss-1.5)<1e-6);
  assert.equal(B.makePlan(4,cfg,{lev:2},eq).lev,2);assert.equal(B.makePlan(4,cfg,{lev:5},eq).lev,5);
  const tiny=B.makePlan(0.1,cfg,{},eq);assert.equal(tiny.stopPct,cfg.plan.minStop);assert.ok(tiny.margin<=50+1e-9);
  const wide=B.makePlan(20,cfg,{},eq);assert.equal(wide.stopPct,cfg.plan.maxStop);
});
const CFG=()=>{const c=loadConfig();return deepMerge(c,{});};
const k=(i,o,h,l,c)=>({t:T0+i*60e3,o,h,l,c,v:1});
test('Nachziehen: Stop folgt dem Kurs, Ausstieg mit Gewinn statt Stop-Verlust; Schlupf je Position',()=>{
  const cfg=deepMerge(CFG(),{protect:{breakevenAtR:1,trailAtR:1.5,trailDistR:1}});
  const b=new PaperBroker(cfg),pl={margin:10,lev:3,stopPct:4,tpPct:12,slip:0.002},p=b.open('A','long',100,pl,T0).pos;
  assert.ok(Math.abs(p.entry-100.2)<1e-9);assert.equal(p.slip,0.002);
  assert.equal(b.sweep(p,[k(1,100,107.5,100,107)]).length,0);assert.equal(p.trail,true);assert.ok(p.stop>p.entry*1.01,'stop='+p.stop);
  const rec=b.sweep(p,[k(2,107,107.3,101,102)]);assert.equal(rec.length,1);assert.ok(rec[0].pnl>0.3,'pnl='+rec[0].pnl);
  const cl=new PaperBroker(CFG()),q=cl.open('B','long',100,{margin:10,lev:3,stopPct:4,tpPct:8,slip:0.002},T0).pos,r2=cl.close(q,100,T0+1000,'x');assert.ok(Math.abs(r2.exit-99.8)<0.01);
});
test('Labor-Stand: alle Konten, Vergleichswerte, Größe unter dem Limit, ohne Geheimnisse',()=>{
  const cfg=CFG(),variants=loadVariants();assert.ok(variants.length>=15);assert.equal(new Set(variants.map(v=>v.id)).size,variants.length);
  assert.ok(variants.some(v=>v.control)&&variants.every(v=>(v.lab&&v.lab!=='technik')||require('../bot/strategies.js').REGISTRY[v.strategy]));
  const state={created:T0,variants:{},markets:[{sym:'BTC-USDT',base:'BTC',vol:4e8,slip:0.0003}],last:{'BTC-USDT':{sym:'BTC-USDT',verdict:'LONG',score:40,conf:66,up:48,down:20,at:T0}},bench:{t0:T0,p0:{'BTC-USDT':100,'ETH-USDT':50}},scans:3};
  const brokers={};variants.forEach(v=>{const b=new PaperBroker(deepMerge(cfg,{risk:v.risk||{},protect:v.protect||{},plan:v.plan||{}}));state.variants[v.id]=b.s;brokers[v.id]=b;b.rollDay(T0,{});b.s.curve=Array.from({length:500},(_,i)=>[T0+i*6e5,100+i*0.01]);});
  brokers.aktiv.open('BTC-USDT','long',100,{margin:5,lev:3,stopPct:4,tpPct:8},T0,{why:'Test'});
  const snap=Push.buildLab(state,brokers,variants,{prices:{'BTC-USDT':103,'ETH-USDT':55},now:T0+60e3,cfg});
  assert.equal(snap.v,2);assert.equal(snap.variants.length,variants.length);assert.ok(snap.variants.every(v=>v.curve.length<=60&&v.closed.length<=10));
  const a=snap.variants.find(v=>v.id==='aktiv');assert.equal(a.positions.length,1);assert.ok(a.positions[0].pnl>0);assert.equal(a.positions[0].why,'Test');
  assert.ok(Math.abs(snap.bench.btc.ret-3)<1e-9);assert.ok(Math.abs(snap.bench.ew.ret-6.5)<1e-9);
  const str=JSON.stringify(snap);assert.ok(str.length<120000,'Größe '+str.length);assert.ok(!/token|apikey|secret/i.test(str));
  assert.ok(snap.variants.find(v=>v.id==='zufall_a').control);
});
test('Bericht Rangliste und Zwischenspeicher der Kerzen',async()=>{
  const cfg=CFG(),variants=[{id:'a',name:'A'},{id:'z',name:'Z',control:true}],lab={created:Date.now()-864e5,markets:[1,2],scans:5,variants:{}};
  variants.forEach(v=>{const b=new PaperBroker(cfg);lab.variants[v.id]=b.s;b.s.curve=[[T0,100],[T0+1,v.id==='a'?103:98]];});
  const rows=R.labRows(lab,variants);assert.equal(rows[0].id,'a');assert.match(R.labText(lab,variants),/Zufalls-Kontrolle/);
  const f=new Feed();assert.equal(f.get.length,3);
  assert.deepEqual(await pool([1,2,3,4,5],2,async x=>x*2),[2,4,6,8,10]);
});
