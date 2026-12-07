const test=require('node:test'),assert=require('node:assert');
const {DERIVED,derivedCandles,derivedQuote,flipNews}=require('../web/js/derived.js');
const T0=Date.UTC(2026,11,7);
const base=Array.from({length:30},(_,i)=>{const c=100*(1+0.01*Math.sin(i/3)),o=i?100*(1+0.01*Math.sin((i-1)/3)):c;return {t:T0+i*36e5,o,h:Math.max(o,c)*1.002,l:Math.min(o,c)*0.998,c,v:5};});
test('Nachbau: Schluss der letzten Kerze = Ankerkurs, Bewegung -3-fach und gespiegelt',()=>{
  const d=derivedCandles(base,-3,1.81);assert.equal(d.length,30);assert.ok(Math.abs(d[29].c-1.81)<1e-9);
  for(let i=1;i<30;i++){const rb=base[i].c/base[i-1].c-1,rd=d[i].c/d[i-1].c-1;assert.ok(Math.abs(rd-(-3*rb))<1e-9,'Kerze '+i);}
  assert.ok(d.every(k=>k.h>=Math.max(k.o,k.c)-1e-12&&k.l<=Math.min(k.o,k.c)+1e-12&&k.l>0));
  const up=derivedCandles(base,3,10);assert.ok(Math.abs(up[10].c/up[9].c-1-3*(base[10].c/base[9].c-1))<1e-9);assert.equal(derivedCandles([],-3,1),null);
});
test('Kurs: Start mit deinem Preis, folgt -3-fach dem Basiswert, Tageswechsel setzt neu an, manueller Preis setzt neu an',()=>{
  const d=DERIVED['3QSS'],q=p=>({price:p,changePct:(p/100-1)*100,high:Math.max(p,100)*1.001,low:Math.min(p,100)*0.999});
  const a=derivedQuote(d,q(100),null,'2026-12-07',null);assert.ok(Math.abs(a.price-1.81)<1e-9);
  const b=derivedQuote(d,q(101),a.anchor,'2026-12-07',null);assert.ok(Math.abs(b.price-1.81*(1-0.03))<1e-9);assert.ok(Math.abs(b.chg+3)<1e-9);assert.ok(b.lo<=b.price&&b.price<=b.hi);
  const c=derivedQuote(d,q(102),b.anchor,'2026-12-08',null);assert.equal(c.anchor.day,'2026-12-08');assert.ok(Math.abs(c.anchor.p0-1.81*(1-3*0.02))<1e-9);
  const e=derivedQuote(d,q(101),c.anchor,'2026-12-08',{p:2.0,at:Date.now()});assert.ok(Math.abs(e.price-2.0)<1e-9);
});
test('Nachrichten: gute Meldung für den Basiswert ist schlecht für das Short-Produkt',()=>{
  const n=flipNews({n:5,score:0.6,pos:4,neg:1});assert.equal(n.score,-0.6);assert.equal(n.pos,1);assert.equal(n.neg,4);assert.equal(flipNews(null),null);
});
