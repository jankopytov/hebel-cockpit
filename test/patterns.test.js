const test=require('node:test'),assert=require('node:assert');
const P=require('../web/js/patterns.js');
function mk(closes,wick=0.003){return closes.map((c,i)=>{const o=i?closes[i-1]:c;return {t:i,o,h:Math.max(o,c)*(1+wick),l:Math.min(o,c)*(1-wick),c};});}
function seg(from,to,n){const a=[];for(let i=1;i<=n;i++)a.push(from+(to-from)*i/n);return a;}
test('Indikatoren liefern plausible Werte',()=>{
  const up=mk(seg(100,130,60));assert.ok(P.rsi(up.map(k=>k.c))[59]>90);
  assert.ok(P.atr(up)>0);
});
test('Doppel-Top wird bestaetigt',()=>{
  const cl=[...seg(100,130,20),...seg(130,118,8),...seg(118,130.3,8),...seg(130.3,112,12),...seg(112,108,5)];
  const r=P.detect(mk(cl));const d=r.patterns.find(p=>p.type==='double_top');
  assert.ok(d,'Doppel-Top fehlt: '+r.patterns.map(p=>p.type));assert.equal(d.status,'confirmed');assert.equal(d.dir,'bear');assert.ok(d.target<d.level);
});
test('Doppel-Boden wird erkannt (Spiegelung)',()=>{
  const cl=[...seg(130,100,20),...seg(100,112,8),...seg(112,99.7,8),...seg(99.7,118,12),...seg(118,122,5)];
  const r=P.detect(mk(cl));const d=r.patterns.find(p=>p.type==='double_bottom');
  assert.ok(d,'Doppel-Boden fehlt: '+r.patterns.map(p=>p.type));assert.equal(d.dir,'bull');assert.ok(d.target>d.level);
});
test('Schulter-Kopf-Schulter',()=>{
  const cl=[...seg(100,120,12),...seg(120,112,5),...seg(112,130,8),...seg(130,112,8),...seg(112,120.5,5),...seg(120.5,108,10),...seg(108,104,4)];
  const r=P.detect(mk(cl));const d=r.patterns.find(p=>p.type==='head_shoulders');
  assert.ok(d,'SKS fehlt: '+r.patterns.map(p=>p.type));assert.equal(d.status,'confirmed');
});
test('Aufsteigendes Dreieck mit Ausbruch',()=>{
  const cl=[];let lo=100;
  for(let k=0;k<4;k++){cl.push(...seg(lo,120,6),...seg(120,lo+4,6));lo+=4;}
  cl.push(...seg(lo,120,5),...seg(120,126,4));
  const r=P.detect(mk(cl,0.002));const t=r.patterns.find(p=>p.type==='tri_asc'||p.type==='tri_sym');
  assert.ok(t,'Dreieck fehlt: '+r.patterns.map(p=>p.type));
});
test('Widerstaende werden gefunden',()=>{
  const cl=[];for(let k=0;k<4;k++)cl.push(...seg(100,120,6),...seg(120,102,6));cl.push(...seg(102,110,4));
  const r=P.detect(mk(cl));assert.ok(r.levels.some(l=>l.kind==='Widerstand'&&Math.abs(l.p-120)<2),JSON.stringify(r.levels));
});
test('Zu wenig Daten ergibt nichts, kein Absturz',()=>{assert.deepEqual(P.detect([]).patterns,[]);assert.deepEqual(P.detect(mk([1,2,3])).patterns,[]);});
test('Rueckblick liefert Statistik ohne Fehler',()=>{
  const cl=[];let x=100,s=7;for(let i=0;i<300;i++){s=(s*9301+49297)%233280;x*=1+((s/233280)-0.5)*0.03;cl.push(x);}
  const b=P.backtest(mk(cl),{horizon:8});assert.equal(typeof b,'object');
  Object.values(b).forEach(v=>{assert.ok(v.n>0);assert.ok(v.hit>=0&&v.hit<=100);});
});
