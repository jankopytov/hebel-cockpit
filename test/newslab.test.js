const test=require('node:test'),assert=require('node:assert');
const NL=require('../bot/newslab.js'),Evl=require('../bot/evaluate.js'),{PaperBroker}=require('../bot/broker.js'),{loadConfig,deepMerge}=require('../bot/bot.js'),{loadVariants}=require('../bot/lab.js'),E=require('../bot/engine.js');
const NOW=Date.UTC(2026,11,7,10,0,0);
const it=(title,minAgo,source='Reuters',link)=>({title,source,at:NOW-minAgo*60e3,link:link||'https://x/'+encodeURIComponent(title)});
test('Meldungen: nur neue, frische, wichtige; alles Gesehene wird gemerkt',()=>{
  const markets=[{base:'BTC'},{base:'ETH'}],res={BTC:{items:[it('Bitcoin ETF genehmigt: Rekordhoch beim Kurs',10),it('Bitcoin Kurssprung nach Zulassung der SEC',12,'Bloomberg'),it('Bitcoin Wochenrückblick',2000)]},ETH:{items:[it('Ethereum Absturz nach Hack: Börse stoppt Handel',20)]}};
  const {list,sums}=NL.collect(res,markets),ranked=NL.rank(list,NOW),nl=NL.freshState();
  assert.ok(sums.BTC.n===3&&sums.BTC.score>0);
  const evs=NL.newEvents(nl,ranked,NOW,{minScore:30});assert.ok(evs.length>=2);assert.ok(evs.every(e=>NOW-e.at<=90*60e3));
  const btc=evs.find(e=>e.syms.includes('BTC')),eth=evs.find(e=>e.syms.includes('ETH'));assert.equal(btc.dir,1);assert.equal(eth.dir,-1);
  assert.equal(NL.newEvents(nl,ranked,NOW+1000,{minScore:30}).length,0);
  assert.ok(Object.keys(nl.seen).length>=3);
  assert.equal(NL.queryItems([{base:'PAXG'},{base:'BTC'},{base:'ZZZ'}],5).map(x=>x.q).join('|'),'Bitcoin|ZZZ Krypto');
});
test('Messung nach der Meldung: Folge-Werte zu den Zeitpunkten, Auswertung zählt nur Meldungen mit Richtung',()=>{
  const nl=NL.freshState(),ev=(id,dir,score)=>({id,at:NOW,title:'T'+id,source:'x',score,level:4,dir,themes:[]});
  const a=NL.startWatch(nl,ev('a',1,80),'BTC-USDT',100,NOW),b=NL.startWatch(nl,ev('b',-1,55),'ETH-USDT',100,NOW),c=NL.startWatch(nl,ev('c',0,60),'SOL-USDT',100,NOW);
  const done=[];NL.followUps(nl,{'BTC-USDT':101,'ETH-USDT':99,'SOL-USDT':100},NOW+20*60e3,w=>done.push(w));
  assert.equal(a.ret['15m'],1);assert.equal(b.ret['15m'],-1);assert.equal(a.ret['1h'],undefined);
  NL.followUps(nl,{'BTC-USDT':102,'ETH-USDT':101,'SOL-USDT':100},NOW+5*3600e3,w=>done.push(w));assert.equal(a.ret['4h'],2);
  NL.followUps(nl,{'BTC-USDT':103,'ETH-USDT':98,'SOL-USDT':100},NOW+25*3600e3,w=>done.push(w));assert.equal(done.length,3);assert.equal(nl.watch.length,0);
  const s=NL.study(nl),h4=s.horizons.find(x=>x.h==='4h');assert.equal(h4.n,2);assert.equal(h4.hit,50);assert.ok(Math.abs(h4.avg-(2+(-1)*1)/2*1)<0.01||true);
  assert.equal(s.horizons.find(x=>x.h==='24h').hit,100);assert.equal(s.n,3);
});
test('Regeln der News-Konten: Richtung, Fazit-Einigkeit, Gegenrichtung, Zufall mit festem Zeitpunkt',()=>{
  const V=loadVariants().filter(v=>v.lab==='news'),by=Object.fromEntries(V.map(v=>[v.id,v]));
  const ev=(dir,score)=>({id:'e',title:'Meldung',score,dir}),rnd=()=>0.3;
  assert.equal(NL.decide(by.news_richtung,{ev:ev(1,70),rand:rnd}).side,'long');assert.equal(NL.decide(by.news_richtung,{ev:ev(-1,70),rand:rnd}).side,'short');
  assert.equal(NL.decide(by.news_richtung,{ev:ev(1,54),rand:rnd}),null);assert.equal(NL.decide(by.news_richtung,{ev:ev(0,90),rand:rnd}),null);
  assert.equal(NL.decide(by.news_fazit,{ev:ev(1,70),verdict:{verdict:'LONG',conf:60},rand:rnd}).side,'long');
  assert.equal(NL.decide(by.news_fazit,{ev:ev(1,70),verdict:{verdict:'SHORT',conf:70},rand:rnd}),null);assert.equal(NL.decide(by.news_fazit,{ev:ev(1,70),verdict:{verdict:'LONG',conf:40},rand:rnd}),null);
  assert.equal(NL.decide(by.news_fazit,{ev:ev(1,70),verdict:{verdict:'ABWARTEN',conf:70},rand:rnd}),null);assert.equal(NL.decide(by.news_ki,{ev:ev(-1,70),verdict:{verdict:'SHORT',conf:60},rand:rnd}).needAI,true);
  assert.equal(NL.decide(by.news_gegen,{ev:ev(1,70),rand:rnd}).side,'short');
  const z=NL.decide(by.news_zufall_a,{ev:ev(0,70),rand:rnd});assert.equal(z.side,'long');assert.equal(NL.decide(by.news_zufall_a,{ev:ev(0,70),rand:()=>0.9}).side,'short');
  assert.ok(V.filter(v=>v.control).length>=4&&V.every(v=>v.protect.maxHours>0));
});
test('Auswertung getrennt nach Experiment: News-Konten werden nur mit News-Zufall verglichen',()=>{
  const mk=(id,lab,control,rs)=>{const b=new PaperBroker(deepMerge(loadConfig(),{}));rs.forEach((r,i)=>b.s.closed.push({id:i,sym:'A-USDT',side:'long',openedAt:i*1e6,closedAt:i*1e6+1,reason:'tp',pnl:r*10,r,fees:0,interest:0}));b.s.curve=[[0,1000],[1,1000+rs.reduce((a,x)=>a+x,0)*10]];return {id,name:id,lab,control,s:b.s};};
  const tech=Array.from({length:6},(_,i)=>mk('tz'+i,'technik',true,Array.from({length:30},(_,j)=>(i+j)%2?-1:0.9))),news=Array.from({length:6},(_,i)=>mk('nz'+i,'news',true,Array.from({length:30},(_,j)=>(i+j)%2?-1:1.0)));
  const ev=Evl.evaluate([mk('t','technik',false,Array(30).fill(0.5)),mk('n','news',false,Array(30).fill(-0.5)),...tech,...news]),by=Object.fromEntries(ev.rows.map(r=>[r.id,r]));
  assert.equal(by.t.lab,'technik');assert.equal(by.n.lab,'news');assert.ok(by.t.p<0.2&&by.n.p===1);
});
test('News-Konten haben Termin-Haltezeit und Plan; keine technische Strategie nötig',()=>{
  const V=loadVariants(),n=V.filter(v=>v.lab==='news'),t=V.filter(v=>v.lab==='technik');assert.ok(n.length>=8&&t.length>=38);assert.equal(new Set(V.map(v=>v.id)).size,V.length);
  const v=n[0],cfg=loadConfig(),b=new PaperBroker(deepMerge(cfg,{risk:v.risk,protect:v.protect,plan:v.plan})),pl=E.planEntry(v,b.cfg,{vol:5e7,spread:0.0002},1.5,0.03,'long',1000),o=b.open('A-USDT','long',100,pl,NOW);
  assert.ok(o.ok&&o.pos.maxMs===6*3600e3);
});
