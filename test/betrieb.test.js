const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),os=require('os'),path=require('path');
const Ops=require('../bot/ops.js'),Ai=require('../bot/ai.js'),Dry=require('../bot/dryrun.js'),Evl=require('../bot/evaluate.js'),Push=require('../bot/push.js'),M=require('../bot/markets.js');
const {PaperBroker}=require('../bot/broker.js'),{loadConfig,deepMerge}=require('../bot/bot.js'),{loadVariants}=require('../bot/lab.js');
const T0=Date.UTC(2026,11,7,10,0,0);
const tmp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'betrieb-'));
test('Sicherung: eine Kopie pro Tag, alte werden entfernt; Archiv hängt Zeilen an; Log wird rotiert',()=>{
  const d=tmp();assert.equal(Ops.backup(d,T0),null);fs.writeFileSync(path.join(d,'lab.json'),'{"a":1}');
  assert.ok(Ops.backup(d,T0));assert.equal(Ops.backup(d,T0+3600e3),null);
  for(let i=1;i<=20;i++)Ops.backup(d,T0+i*864e5);assert.equal(fs.readdirSync(path.join(d,'backup')).length,14);
  Ops.archiveTrade(d,'aktiv',{sym:'A',pnl:1});Ops.archiveTrade(d,'aktiv',{sym:'B',pnl:-1});
  const lines=fs.readFileSync(path.join(d,'trades.jsonl'),'utf8').trim().split('\n').map(JSON.parse);assert.equal(lines.length,2);assert.equal(lines[0].konto,'aktiv');
  const f=path.join(d,'log.txt');fs.writeFileSync(f,'x'.repeat(100));assert.equal(Ops.rotate(f,50),true);assert.ok(fs.existsSync(f+'.1'));assert.equal(Ops.rotate(f,50),false);
  assert.equal(Ops.killSwitch(d),false);fs.writeFileSync(path.join(d,'STOP'),'');assert.equal(Ops.killSwitch(d),true);
});
test('Gesundheit: Pause bei veralteten Kursen oder Dauerfehlern, Sprünge erst nach Bestätigung',()=>{
  const h=new Ops.Health(T0);h.priceOk(T0);assert.equal(h.pause(T0+60e3,false),null);assert.match(h.pause(T0+6*60e3,false),/veraltet/);
  assert.match(h.pause(T0,true),/Not-Aus/);
  for(let i=0;i<5;i++)h.priceFail(T0+i,'x');assert.match(h.pause(T0+60e3,false),/wiederholt/);h.priceOk(T0+70e3);assert.equal(h.pause(T0+80e3,false),null);
  assert.equal(h.accept('X',100,101),true);assert.equal(h.accept('X',100,200),false);assert.equal(h.accept('X',100,200),false);assert.equal(h.accept('X',100,200),true);assert.equal(h.accept('Y',null,5),true);
  const s=h.status(T0+80e3,false);assert.equal(s.ok,true);assert.equal(s.label,'gesund');assert.ok(s.anomalies>=2);
  h.scanOk(T0);assert.equal(h.status(T0+30*60e3,false).ok,false);
});
const askAnswer=(v,c)=>JSON.stringify({maerkte:[{symbol:'BTC',entscheidung:v,sicherheit:c,hoch:50,seitwaerts:30,runter:20,fazit:'x',gruende:['a'],risiken:['b']}],gesamt:{fazit:'y',marktlage:'z'}});
const mkRes=v=>({an:{score:40,confidence:60,agreement:70,tf:[],pros:[],cons:[],caveats:[]},rule:{verdict:v,conf:62,probs:{up:50,side:30,down:20},plan:null}});
test('KI-Konto: Budget, Tageslimit, Wartezeit je Markt und Pro-Durchlauf-Grenze; Einigkeit nötig',async()=>{
  const state={},calls=[];let ans=askAnswer('LONG',70);
  const remote={ok:true,post:async(p,b)=>{calls.push(b);return {answer:ans,usage:{in:2000,out:300}};}};
  const wf=path.join(tmp(),'w.md');fs.writeFileSync(wf,'# Kommentar\n- Regel eins\n');
  const ai=new Ai.AiAccount({remote,cfg:{budgetPerDay:0.035,maxPerScan:2,minMinutes:30},state,knowledgeFile:wf});
  const r=await ai.check('BTC-USDT',mkRes('LONG'),100,T0);assert.equal(r.ok,true);assert.equal(r.side,'long');assert.match(calls[0].question,/Regel eins/);assert.ok(!/Kommentar/.test(calls[0].question));
  assert.ok(Math.abs(state.ai.spent-0.0105)<1e-6);
  assert.equal((await ai.check('BTC-USDT',mkRes('LONG'),100,T0+60e3)).ok,false);
  ans=askAnswer('ABWARTEN',40);const r2=await ai.check('ETH-USDT',mkRes('LONG'),100,T0);assert.equal(r2.ok,false);assert.match(r2.why,/kein Einstieg/);
  assert.match((await ai.check('SOL-USDT',mkRes('LONG'),100,T0)).why,/pro Durchlauf/);
  ai.startScan();ans=askAnswer('SHORT',70);const r3=await ai.check('SOL-USDT',mkRes('LONG'),100,T0);assert.equal(r3.ok,false);
  assert.match((await ai.check('ADA-USDT',mkRes('LONG'),100,T0)).why,/Tagesbudget/);
  ai.startScan();ans=askAnswer('LONG',70);const next=await ai.check('ADA-USDT',mkRes('LONG'),100,T0+864e5);assert.equal(next.ok,true);
  assert.equal(state.ai.hist.length,1);assert.ok(ai.info(T0+864e5).log.length>=3);
  const off=new Ai.AiAccount({remote:{ok:false},cfg:{},state:{},knowledgeFile:wf});assert.match((await off.check('BTC-USDT',mkRes('LONG'),1,T0)).why,/Token/);
  const bad=new Ai.AiAccount({remote:{ok:true,post:async()=>{throw new Error('Netz weg');}},cfg:{},state:{},knowledgeFile:wf});assert.match((await bad.check('BTC-USDT',mkRes('LONG'),1,T0)).why,/nicht erreichbar/);
  assert.equal(Ai.loadKnowledge(path.join(tmp(),'nix.md')),'');
});
test('Probemodus: Aufträge nur berechnet, Prüfungen schlagen bei zu kleiner Menge oder fehlender Leihe an, nie gesendet',()=>{
  const plan={volume:300,lev:3,margin:100},base={sym:'BTC-USDT',side:'long',plan,entry:90000,stop:88000,tp:94000};
  const ok=Dry.buildOrders({...base,meta:{baseIncrement:'0.00000001',baseMinSize:'0.00001',quoteMinSize:'0.1',maxLeverage:10}});
  assert.equal(ok.ok,true);assert.equal(ok.sent,false);assert.equal(ok.steps.length,5);assert.ok(ok.steps.every(s=>/^\/api\//.test(s.pfad)));assert.ok(!JSON.stringify(ok).match(/key|secret|sign|passphrase/i));
  const small=Dry.buildOrders({...base,plan:{volume:0.5,lev:2,margin:0.25},meta:{baseIncrement:'0.0001',baseMinSize:'0.001',quoteMinSize:'1'}});assert.equal(small.ok,false);
  const sh=Dry.buildOrders({...base,side:'short',meta:{baseBorrowEnable:false}});assert.equal(sh.ok,false);assert.equal(sh.steps[1].koerper.side,'sell');
  assert.equal(Dry.buildOrders({...base,plan:{...plan,lev:20},meta:{maxLeverage:10}}).ok,false);assert.equal(Dry.floorTo(1.23456,0.01),1.23);
  assert.deepEqual(Dry.reconcile([{sym:'A',side:'long',size:1}],[{sym:'A',side:'long',size:1.01}]),{ok:true,diffs:[]});
  const r=Dry.reconcile([{sym:'A',side:'long',size:1},{sym:'B',side:'short',size:2},{sym:'C',side:'long',size:1}],[{sym:'A',side:'short',size:1},{sym:'C',side:'long',size:2},{sym:'D',side:'long',size:1}]);
  assert.equal(r.ok,false);assert.deepEqual(r.diffs.map(d=>d.art).sort(),['andere_menge','andere_richtung','fehlt_an_der_boerse','unbekannt_lokal']);
  const d=tmp();Dry.record(d,{a:1});assert.equal(fs.readFileSync(path.join(d,'dryrun.jsonl'),'utf8').trim(),'{"a":1}');
});
test('Margin-Liste: Leihbarkeit und Hebel je Markt',()=>{
  const m=M.withMargin([{sym:'A-USDT'},{sym:'B-USDT'},{sym:'C-USDT'}],[{symbol:'A-USDT',baseBorrowEnable:false,quoteBorrowEnable:true,tradeEnable:true,maxLeverage:5,flDebtRatio:'0.9'},{symbol:'B-USDT',baseBorrowEnable:true,quoteBorrowEnable:true,tradeEnable:false,maxLeverage:10,flDebtRatio:'0.95'}]);
  assert.equal(m[0].canShort,false);assert.equal(m[0].canLong,true);assert.equal(m[0].maxLev,5);assert.equal(m[0].fl,0.9);assert.equal(m[1].canLong,false);assert.equal(m[2].canShort,undefined);
});
function acc(id,rs,control=false){const b=new PaperBroker(deepMerge(loadConfig(),{}));rs.forEach((r,i)=>{b.s.closed.push({id:i,sym:'A-USDT',side:'long',openedAt:T0+i*36e5,closedAt:T0+i*36e5+1,reason:r>0?'tp':'stop',pnl:r*10,r,fees:0.1,interest:0});});b.s.curve=Array.from({length:50},(_,i)=>[T0+i*864e5/4,1000+i*rs.reduce((a,x)=>a+x,0)*10/50]);return {id,name:id,control,s:b.s};}
test('Live-Auswertung: Ampel, Zufalls-Vergleich, Tagesbericht mit Empfehlung zum Pausieren',()=>{
  const good=Array.from({length:60},(_,i)=>i%3?-0.5:2.5),bad=Array.from({length:60},(_,i)=>i%3?-1:1.2),ctl=[];
  for(let i=0;i<30;i++)ctl.push(acc('z'+i,Array.from({length:40},(_,j)=>((i+j)%2?-1:0.9)),true));
  const ev=Evl.evaluate([acc('gut',good),acc('schlecht',bad),acc('wenig',[1,2,-1]),...ctl]);
  const by=Object.fromEntries(ev.rows.map(r=>[r.id,r]));
  assert.equal(by.gut.ampel.c,'gruen');assert.equal(by.schlecht.ampel.c,'rot');assert.equal(by.wenig.ampel.c,'gelb');assert.equal(by.z1.ampel,null);assert.ok(ev.control.n===30);
  assert.ok(by.gut.sharpe!=null&&by.gut.by.market.length===1);
  const rep=Evl.dailyReport(ev,{now:T0});assert.ok(rep.pause.some(p=>p.id==='schlecht'));assert.ok(rep.promising.some(p=>p.id==='gut'));assert.ok(!rep.pause.some(p=>p.id==='gut'));assert.ok(rep.lines.length>=3);
});
test('Labor-Stand mit Auswertung, Gesundheit, KI und Probemodus bleibt klein und ohne Geheimnisse',()=>{
  const cfg=loadConfig(),variants=loadVariants();assert.ok(variants.length>=30);assert.equal(new Set(variants.map(v=>v.id)).size,variants.length);
  const state={created:T0,variants:{},markets:[{sym:'BTC-USDT',base:'BTC',vol:4e8}],last:{},bench:null,scans:3},brokers={},accs=[];
  variants.forEach(v=>{const b=new PaperBroker(deepMerge(cfg,{risk:v.risk||{},protect:v.protect||{},plan:v.plan||{}}));state.variants[v.id]=b.s;brokers[v.id]=b;b.s.curve=Array.from({length:300},(_,i)=>[T0+i*6e5,1000+i*0.1]);
    for(let i=0;i<25;i++)b.s.closed.push({id:i,sym:'BTC-USDT',side:i%2?'long':'short',openedAt:T0+i*36e5,closedAt:T0+i*36e5+9,reason:'stop',pnl:i%3?-1:2,r:i%3?-0.5:1,fees:0.1,interest:0,entry:1,exit:1,lev:3,margin:10});accs.push({id:v.id,name:v.name,control:v.control,s:b.s});});
  const ev=Evl.evaluate(accs),health=new Ops.Health(T0).status(T0,false);
  const snap=Push.buildLab(state,brokers,variants,{prices:{},now:T0,cfg,eval:ev,health,ai:{budget:0.3,spent:0.1},dry:{n:5,bad:1}});
  const str=JSON.stringify(snap);assert.ok(str.length<150000,'Größe '+str.length);assert.ok(!/token|apikey|secret|passphrase/i.test(str));
  const a=snap.variants.find(v=>v.id==='aktiv');assert.ok(a.ev&&a.ev.n===25&&a.ev.ampel&&a.ev.by.side.length===2);assert.equal(snap.dry.sent,0);assert.equal(snap.health.label,'gesund');assert.equal(snap.ai.budget,0.3);assert.ok(snap.control);
  assert.ok(variants.find(v=>v.id==='ki')&&variants.filter(v=>v.control).length>=8);
});
test('Server: Ergebnis-Speicher nur für erlaubte Schlüssel (bot, replay, report, search)',async()=>{
  const W=await import('../worker/src/index.js'),store={};
  const env={APP_TOKEN:'tok',ALLOWED_ORIGIN:'https://me.github.io',STATE:{get:async(k)=>store[k]?JSON.parse(store[k]):null,put:async(k,v)=>{store[k]=v;}}};
  const call=(p,init={})=>W.default.fetch(new Request('https://api.test'+p,{headers:{'x-app-token':'tok','content-type':'application/json',Origin:'https://me.github.io','cf-connecting-ip':'9.9.9.'+Math.floor(Math.random()*250)},...init}),env,{waitUntil(){}});
  assert.equal((await call('/api/bot?k=replay',{method:'PUT',body:JSON.stringify({snap:{v:1}})})).status,200);
  assert.equal((await (await call('/api/bot?k=replay')).json()).snap.v,1);assert.equal((await (await call('/api/bot')).json()).snap,null);
  assert.equal((await call('/api/bot?k=state',{method:'PUT',body:JSON.stringify({snap:{v:1}})})).status,400);assert.equal((await call('/api/bot?k=../x')).status,400);
});
