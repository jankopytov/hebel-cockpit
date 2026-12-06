const test=require('node:test'),assert=require('node:assert');
const D=require('../web/js/entscheidung.js');
const an=(o={})=>({score:55,confidence:70,agreement:80,regime:'normal',atrPct:2,sigmaDaily:0.03,pros:[{text:'Trend steigt'},{text:'Muster bestätigt'}],cons:[{text:'RSI hoch'}],caveats:[],day:null,week:null,...o});
const S={capital:10000,riskPct:2,maxLev:10,liqPct:80};
test('Wahrscheinlichkeiten ergeben 100 und sind vorsichtig',()=>{
  const p=D.probs(100,85);assert.equal(p.up+p.side+p.down,100);assert.ok(p.up<=62&&p.up>p.down);
  const n=D.probs(0,50);assert.ok(Math.abs(n.up-n.down)<=1);
  const dn=D.probs(-60,70);assert.ok(dn.down>dn.up);
});
test('Entscheidung: klares Signal ergibt LONG, schwaches oder unsicheres ABWARTEN',()=>{
  assert.equal(D.ruleVerdict(an(),{price:100,settings:S}).verdict,'LONG');
  assert.equal(D.ruleVerdict(an({score:-60}),{price:100,settings:S}).verdict,'SHORT');
  assert.equal(D.ruleVerdict(an({score:10}),{price:100,settings:S}).verdict,'ABWARTEN');
  assert.equal(D.ruleVerdict(an({confidence:30}),{price:100,settings:S}).verdict,'ABWARTEN');
  assert.equal(D.ruleVerdict(an({confidence:50}),{price:100,settings:S,macro:{hot:['Zölle']}}).verdict,'ABWARTEN');
  assert.equal(D.ruleVerdict(an({confidence:45,regime:'unruhig'}),{price:100,settings:S}).verdict,'ABWARTEN');
});
test('Vorschlag: Stop, Ziel 2:1, Hebel begrenzt, Risiko eingehalten',()=>{
  const r=D.ruleVerdict(an(),{price:100,settings:S}),p=r.plan;
  assert.equal(p.dir,1);assert.ok(p.stop<100&&p.tp>100);assert.ok(Math.abs((p.tp-100)/(100-p.stop)-2)<0.01);
  assert.ok(p.lev>=1&&p.lev<=10);assert.ok(p.maxLoss<=10000*0.02+1);assert.ok(p.margin<=5000+1);assert.ok(p.odds&&p.odds.hit>0&&p.odds.hit<100);
  const s=D.ruleVerdict(an({score:-55}),{price:100,settings:S}).plan;assert.ok(s.stop>100&&s.tp<100);
  const wild=D.ruleVerdict(an({atrPct:9}),{price:100,settings:S}).plan;assert.ok(wild.lev<=D.ruleVerdict(an({atrPct:1}),{price:100,settings:S}).plan.lev);
});
test('KI-Antwort wird robust gelesen, auch mit Text drumherum und Fehlern',()=>{
  const txt='Hier das Ergebnis:\n```json\n{"gesamt":{"fazit":"Vorsichtig","marktlage":"neutral"},"maerkte":[{"symbol":"btc","entscheidung":"long","hoch":50,"seitwaerts":30,"runter":30,"sicherheit":72,"fazit":"Trend stützt","gruende":["a","b"],"risiken":["x"],"aendert_meinung":"Bruch unter 40000","widerspruch":"keiner"},{"symbol":"XRP","entscheidung":"unsinn","hoch":0,"seitwaerts":0,"runter":0,"sicherheit":999}]}\n```';
  const r=D.parseAI(txt);assert.equal(r.gesamt.fazit,'Vorsichtig');
  assert.equal(r.items.BTC.verdict,'LONG');assert.equal(r.items.BTC.probs.up+r.items.BTC.probs.side+r.items.BTC.probs.down,100);
  assert.equal(r.items.XRP.verdict,'ABWARTEN');assert.ok(r.items.XRP.conf<=95);
  assert.equal(D.parseAI('kein json'),null);assert.equal(D.parseAI('{kaputt'),null);
});
test('Zusammenführung: Einigkeit gibt Signal, Widerspruch gibt ABWARTEN',()=>{
  const rule=D.ruleVerdict(an(),{price:100,settings:S});
  const ai=(v)=>({verdict:v,probs:{up:55,side:25,down:20},conf:70,fazit:'f',gruende:['g'],risiken:['r'],aendert:'',widerspruch:'keiner'});
  const a=D.merge(rule,ai('LONG'));assert.equal(a.verdict,'LONG');assert.equal(a.agree,'ja');assert.ok(a.conf>=70);assert.ok(a.plan);
  const b=D.merge(rule,ai('SHORT'));assert.equal(b.verdict,'ABWARTEN');assert.equal(b.agree,'nein');assert.ok(!b.plan);assert.match(b.widerspruch,/widersprechen/);
  const c=D.merge(rule,ai('ABWARTEN'));assert.equal(c.verdict,'ABWARTEN');assert.equal(c.agree,'teilweise');
  const d=D.merge(rule,null);assert.equal(d.verdict,'LONG');assert.equal(d.source,'regeln');
  assert.equal(a.probs.up+a.probs.side+a.probs.down,100);
});
test('Rat zur Position und Gesamtfazit',()=>{
  const long={verdict:'LONG',conf:70},short={verdict:'SHORT',conf:70};
  assert.equal(D.advise({side:'long',entry:100,price:105,lev:3},long).kind,'green');
  const ag=D.advise({side:'long',entry:100,price:95,lev:3},short);assert.equal(ag.kind,'red');assert.ok(ag.pnlLevPct<-14&&ag.pnlLevPct>-16);
  assert.equal(D.advise({side:'short',entry:100,price:99,lev:2},{verdict:'LONG',conf:40}).kind,'amber');
  const o=D.overall([{sym:'BTC',d:long,advice:null},{sym:'XRP',d:{verdict:'ABWARTEN',conf:30},advice:{kind:'red'}}]);
  assert.equal(o.longs,1);assert.equal(o.wait,1);assert.match(o.text,/BTC Long/);assert.match(o.text,/XRP/);
  assert.equal(D.overall([]),null);
});

test('Abgeschnittene KI-Antwort: vollständige Märkte werden gerettet',()=>{
  const full='{"maerkte":[{"symbol":"BTC","entscheidung":"LONG","hoch":50,"seitwaerts":30,"runter":20,"sicherheit":60,"fazit":"a","gruende":["x"],"risiken":["y"],"aendert_meinung":"z","widerspruch":"keiner"},{"symbol":"ETH","entscheidung":"ABWARTEN","hoch":30,"seitwaerts":40,"runter":30,"sicherheit":40,"fazit":"b","gruende":["x"],"risiken":["y"],"aendert_meinung":"z","widerspruch":"keiner"},{"symbol":"XRP","entscheidung":"SHORT","hoch":20,"seitwaerts":3';
  const r=D.parseAI(full);assert.ok(r);assert.deepEqual(Object.keys(r.items),['BTC','ETH']);assert.equal(r.items.ETH.verdict,'ABWARTEN');
  assert.equal(D.parseAI('{"maerkte":[{"symbol":"BTC"'),null);
});
