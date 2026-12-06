const test=require('node:test'),assert=require('node:assert');
const A=require('../web/js/analysis.js'),P=require('../web/js/patterns.js');
function mk(closes,wick=0.004,seedN=0){let s=11+seedN;return closes.map((c,i)=>{const o=i?closes[i-1]:c;s=(s*9301+49297)%233280;const w=1+wick*(s/233280);return {t:i*3600000,o,h:Math.max(o,c)*w,l:Math.min(o,c)/w,c};});}
function walk(n,drift,vol,seed=3,start=100){let s=seed,x=start;const a=[];for(let i=0;i<n;i++){s=(s*9301+49297)%233280;const u=s/233280-0.5;x*=1+drift+u*vol;a.push(x);}return a;}
const tf=(cl,iv='4h')=>{const c=mk(cl);return {c,pat:P.detect(c),bt:null};};
test('Klarer Aufwaertstrend ergibt Aufwaerts',()=>{
  const r=A.analyze({price:200,tfs:{'4h':tf(walk(200,0.004,0.01)),'1d':tf(walk(200,0.004,0.01,5)),'1h':tf(walk(200,0.004,0.01,8))}});
  assert.equal(r.bias,'up');assert.ok(r.score>20);assert.ok(r.pros.length>0);assert.ok(r.confidence<=85);
});
test('Klarer Abwaertstrend ergibt Abwaerts',()=>{
  const r=A.analyze({price:50,tfs:{'4h':tf(walk(200,-0.004,0.01)),'1d':tf(walk(200,-0.004,0.01,5))}});assert.equal(r.bias,'down');assert.ok(r.score<-20);
});
test('Seitwaertsmarkt ergibt keine starke Richtung und niedrige Konfidenz',()=>{
  const cl=[];for(let i=0;i<200;i++)cl.push(100+Math.sin(i/6)*3+Math.sin(i/2.3));
  const r=A.analyze({price:100,tfs:{'4h':tf(cl),'1d':tf(cl)}});assert.ok(Math.abs(r.score)<45,'Score '+r.score);
});
test('Konfidenz ist begrenzt, bei einer Zeitebene hoechstens 55',()=>{
  const r=A.analyze({price:200,tfs:{'4h':tf(walk(200,0.01,0.002))}});assert.ok(r.confidence<=55);assert.ok(r.caveats.some(x=>/Zeitebenen/.test(x)));
});
test('Zu wenig Daten ergibt null',()=>{assert.equal(A.analyze({price:1,tfs:{}}),null);assert.equal(A.analyze({price:1,tfs:{'4h':tf([1,2,3])}}),null);});
test('Erwartete Spanne waechst mit der Zeit',()=>{
  const r=A.analyze({price:100,tfs:{'1d':tf(walk(200,0,0.02))}});assert.ok(r.week.hi-r.week.lo>r.day.hi-r.day.lo);assert.ok(r.day.lo<100&&r.day.hi>100);
});
test('Ziel-vor-Stop: 1:1 ist etwa 50 %, 2:1 etwa 33 %',()=>{
  const base={price:100,sigmaDaily:0.03,days:30,n:4000};
  const a=A.planOdds({...base,stop:97,tp:103}),b=A.planOdds({...base,stop:97,tp:106});
  assert.ok(Math.abs(a.pTp-50)<6,'1:1 war '+a.pTp);assert.ok(Math.abs(b.pTp-33)<6,'2:1 war '+b.pTp);assert.ok(Math.abs(b.breakEven-33.3)<0.5);
});
test('Positive Tendenz erhoeht die Trefferchance fuer Long, Short spiegelt',()=>{
  const base={price:100,sigmaDaily:0.03,days:10,n:3000,stop:97,tp:106};
  const n=A.planOdds(base),t=A.planOdds({...base,tilt:0.4});assert.ok(t.pTp>n.pTp);
  const s=A.planOdds({price:100,sigmaDaily:0.03,days:10,n:3000,stop:103,tp:94,dir:-1});assert.ok(s.pTp>20&&s.pTp<45);
});
test('Schlagzeilen-Zaehlung',()=>{
  assert.ok(A.headlineScore(['Aktie steigt auf Rekord','Genehmigt: neue ETF-Zulassung','Anleger feiern']).score>0.2);
  assert.ok(A.headlineScore(['Klage gegen Börse','Kurs fällt nach Hack','Absturz']).score<-0.2);
});

test('Einflüsse: eine Zeile je Themenbereich, sortiert nach Stärke',()=>{
  const r=A.analyze({price:200,tfs:{'4h':tf(walk(200,0.004,0.01)),'1d':tf(walk(200,0.004,0.01,5)),'1h':tf(walk(200,0.004,0.01,8))},news:{n:6,score:-0.6,pos:0,neg:4,text:'Schlagzeilen'}});
  const g=r.drivers.map(d=>d.group);assert.equal(new Set(g).size,g.length);assert.ok(g.includes('Trend')&&g.includes('Schwung'));assert.ok(g.includes('Nachrichten'));
  for(let i=1;i<r.drivers.length;i++)assert.ok(Math.abs(r.drivers[i-1].value)>=Math.abs(r.drivers[i].value)-1e-9);
  assert.ok(r.drivers.every(d=>d.value>=-1&&d.value<=1&&d.text));
});
