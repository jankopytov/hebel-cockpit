const test=require('node:test'),assert=require('node:assert');
const P=require('../web/js/prognose.js');
test('Fächer: Median bleibt ohne Tendenz am Kurs, Bänder öffnen sich mit der Zeit',()=>{
  const f=P.fan(100,0.03,0,7);
  assert.ok(Math.abs(f.p50[24]-100)<0.5);assert.ok(f.p90[24]>f.p75[24]&&f.p75[24]>f.p50[24]&&f.p50[24]>f.p25[24]&&f.p25[24]>f.p10[24]);
  assert.ok(f.p90[24]-f.p10[24]>f.p90[6]-f.p10[6]);
  const up=P.fan(100,0.03,0.2,7);assert.ok(up.p50[24]>f.p50[24]);
});
test('Simulation: Wahrscheinlichkeiten ergeben 100, reproduzierbar, ohne Tendenz etwa 50 % hoch',()=>{
  const o={price:100,sigmaDaily:0.03,tilt:0,days:7,n:4000,seed:5};
  const a=P.simulate(o),b=P.simulate(o);
  assert.equal(a.upProb,b.upProb);
  assert.ok(Math.abs(a.scenarios.reduce((s,x)=>s+x.prob,0)-100)<0.01);
  assert.ok(a.upProb>45&&a.upProb<55,'up='+a.upProb);
  assert.ok(a.pct.p10<a.pct.p50&&a.pct.p50<a.pct.p90);
  const s=Object.fromEntries(a.scenarios.map(x=>[x.id,x.prob]));assert.ok(s.side>15&&s.side<45);assert.ok(Math.abs(s.boom-s.crash)<6);
});
test('Positive Tendenz erhöht Aufwärtswahrscheinlichkeit und Szenario "Anstieg"',()=>{
  const base=P.simulate({price:100,sigmaDaily:0.03,tilt:0,days:7,n:3000,seed:9}),up=P.simulate({price:100,sigmaDaily:0.03,tilt:0.25,days:7,n:3000,seed:9});
  assert.ok(up.upProb>base.upProb+5);
  const g=(r,id)=>r.scenarios.find(x=>x.id===id).prob;assert.ok(g(up,'boom')+g(up,'up')>g(base,'boom')+g(base,'up'));
});
test('Beruehrung von Niveaus: nahes Niveau wahrscheinlicher als fernes, Summe aus oben und unten plausibel',()=>{
  const r=P.simulate({price:100,sigmaDaily:0.03,tilt:0,days:7,n:3000,seed:3,levels:[{p:103,label:'nah'},{p:115,label:'fern'},{p:97,label:'unten'}]});
  const [n,f,u]=r.levels;assert.ok(n.touchUp>f.touchUp);assert.ok(f.touchUp<20);assert.ok(u.touchDown>50);assert.ok(n.touchUp>50);
});
test('Long und Short: Ergebnisse stimmig, Stop eng bedeutet häufiger Stop, Hebel erhöht Liquidationsrisiko',()=>{
  const plans=[{id:'L',side:'long',stopPct:3,tpPct:6,lev:3,margin:1000},{id:'S',side:'short',stopPct:3,tpPct:6,lev:3,margin:1000},{id:'Lx',side:'long',stopPct:30,tpPct:60,lev:10,margin:1000}];
  const r=P.simulate({price:100,sigmaDaily:0.03,tilt:0,days:7,n:3000,seed:7,plans,liqPct:80});
  const [L,S,X]=r.plans;
  [L,S,X].forEach(p=>assert.ok(Math.abs(p.tp+p.stop+p.liq+p.end-100)<0.01));
  assert.ok(L.stop>L.tp,'Stop häufiger als Ziel bei 2:1');assert.ok(Math.abs(L.tp-S.tp)<6);
  assert.ok(X.liq>0);assert.ok(L.expectedPct<2);
  /* Short gewinnt bei fallender Tendenz */
  const dn=P.simulate({price:100,sigmaDaily:0.03,tilt:-0.3,days:7,n:3000,seed:7,plans});
  assert.ok(dn.plans[1].expectedPct>dn.plans[0].expectedPct);
  assert.ok(r.scenarios.every(s=>s.plans.length===3));
});
test('Echte Renditen: standardisierte Reste haben Mittel 0 und Streuung 1; Simulation läuft damit',()=>{
  let p=100;const c=Array.from({length:400},(_,i)=>{const o=p;p*=1+Math.sin(i*1.3)*0.01+(i%37===0?-0.04:0);return {t:i*36e5,o,h:p,l:p,c:p};});
  const h=P.standardized(c);assert.ok(h&&h.length>300);
  const m=h.reduce((a,b)=>a+b,0)/h.length,sd=Math.sqrt(h.reduce((a,b)=>a+(b-m)**2,0)/(h.length-1));
  assert.ok(Math.abs(m)<1e-9&&Math.abs(sd-1)<1e-9);
  const r=P.simulate({price:100,sigmaDaily:0.03,tilt:0,days:3,n:1500,seed:2,hist:h});assert.ok(Math.abs(r.scenarios.reduce((s,x)=>s+x.prob,0)-100)<0.01);
  assert.equal(P.standardized(c.slice(0,20)),null);
});

test('Bänder über die Zeit: wachsen, bleiben geordnet und passen zum Endergebnis',()=>{
  const r=P.simulate({price:100,sigmaDaily:0.03,tilt:0,days:7,n:3000,seed:4,bandPoints:14});
  const b=r.bands;assert.equal(b.t.length,15);assert.equal(b.t[0],0);assert.ok(Math.abs(b.t[14]-7)<1e-9);
  assert.equal(b.p50[0],100);
  for(let k=1;k<b.t.length;k++){assert.ok(b.p5[k]<=b.p10[k]&&b.p10[k]<=b.p25[k]&&b.p25[k]<=b.p50[k]&&b.p50[k]<=b.p75[k]&&b.p75[k]<=b.p90[k]&&b.p90[k]<=b.p95[k]);assert.ok(b.p90[k]-b.p10[k]>=b.p90[k-1]-b.p10[k-1]-0.2);}
  assert.ok(Math.abs(b.p50[14]-r.pct.p50)<1e-6);assert.ok(Math.abs(b.p90[14]-r.pct.p90)<1e-6);
  assert.ok(Math.abs(b.up[14]-r.upProb)<0.01);
});
test('Wahrscheinlichstes Szenario: 15 Gruppen, Summe 100 %, die größte wird gezeigt, mit typischem Weg',()=>{
  const r=P.simulate({price:100,sigmaDaily:0.03,tilt:0,days:3,n:3000,seed:5,bandPoints:12,plans:[{id:'long',side:'long',stopPct:4,tpPct:8,lev:3,margin:100},{id:'short',side:'short',stopPct:4,tpPct:8,lev:3,margin:100}]});
  assert.ok(r.clusters.length<=15&&r.clusters.length>=9);assert.ok(Math.abs(r.clusters.reduce((s,c)=>s+c.prob,0)-100)<0.01);
  assert.equal(r.top,r.clusters[0]);assert.ok(r.clusters.every(c=>c.prob<=r.top.prob+1e-9));assert.ok(r.top.text&&r.top.name);
  assert.equal(r.top.path.length,13);assert.equal(r.top.path[0].p,100);assert.equal(r.top.plans.length,2);
  const keys=new Set(r.clusters.map(c=>c.id+c.shape));assert.equal(keys.size,r.clusters.length);
  const up=P.simulate({price:100,sigmaDaily:0.03,tilt:0.6,days:3,n:3000,seed:5,bandPoints:12});
  const upProb=up.clusters.filter(c=>c.id==='boom'||c.id==='up').reduce((s,c)=>s+c.prob,0),dnProb=up.clusters.filter(c=>c.id==='down'||c.id==='crash').reduce((s,c)=>s+c.prob,0);assert.ok(upProb>dnProb);
  const e=P.simulate({price:100,sigmaDaily:0.03,tilt:0,days:3,n:500,seed:1});assert.equal(e.top.path,null);
});
