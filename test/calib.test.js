const test=require('node:test'),assert=require('node:assert');
const C=require('../bot/calib.js'),{seedRand}=require('../bot/engine.js');
function gauss(r){let u=0;while(!u)u=r();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*r());}
/* Ergebnis wird aus dem Modell gezogen: z = mu + scale*Normal. Richtig kalibriert bei scale=1 */
function synth(n,{scale=1,signal=1,seed=3}={}){
  const r=seedRand(seed),out=[];
  for(let i=0;i<n;i++){const mu=(r()-0.5)*1.2,z=signal*mu+scale*gauss(r);out.push({h:1,mu,z,up:z>0?1:0,pUp:C.Phi(mu),pF:C.Phi(mu),day:Math.floor(i/40)});}
  return out;
}
test('Normalverteilung stimmt',()=>{assert.ok(Math.abs(C.Phi(0)-0.5)<1e-6&&Math.abs(C.Phi(1.2816)-0.9)<1e-3&&Math.abs(C.Phi(-1.6449)-0.05)<1e-3);});
test('Kalibriertes Modell: Spannen treffen, Steigung nahe 1, keine Korrektur nötig',()=>{
  const ev=C.evaluate(synth(8000),{B:100})[1];
  assert.ok(Math.abs(ev.cov80-0.8)<0.03&&Math.abs(ev.cov50-0.5)<0.03);assert.ok(Math.abs(ev.k80-1)<0.08);
  assert.ok(ev.slope.b>0.6&&ev.slope.b<1.5,'b='+ev.slope.b);assert.ok(ev.skill>0);
  const c=C.corrections({1:ev});assert.ok(c.vol[1]>0.9&&c.vol[1]<1.1);assert.ok(c.tilt[1]>0.3);
});
test('Zu enge Spannen werden erkannt (Schwankung wirklich 1,5-mal größer)',()=>{
  const ev=C.evaluate(synth(8000,{scale:1.5}),{B:50})[1];assert.ok(ev.cov80<0.65);assert.ok(ev.k80>1.35&&ev.k80<1.65,'k80='+ev.k80);assert.ok(C.corrections({1:ev}).vol[1]>1.3);
});
test('Prognose ohne echten Zusammenhang: Steigung nahe 0, Tendenz wird auf 0 gedämpft, Güte nicht besser als 50:50',()=>{
  const ev=C.evaluate(synth(8000,{signal:0}),{B:100})[1];assert.ok(Math.abs(ev.slope.b)<0.35,'b='+ev.slope.b);assert.ok(ev.skill<0.01);
  const c=C.corrections({1:ev});assert.ok(c.tilt[1]<0.2,'tilt='+c.tilt[1]);assert.ok(ev.bins.every(b=>b.n===0||Math.abs(b.was-0.5)<0.1));
});
test('Zu wenig Daten wird nicht bewertet',()=>{assert.deepEqual(C.evaluate(synth(10),{})[1],{n:10});assert.deepEqual(C.corrections({1:{n:10}}),{vol:{},tilt:{},fazit:{perHorizon:{},all:0}});});
test('Zusatzmerkmal: echter Zusammenhang wird gefunden, Rauschen nicht',()=>{
  const r=seedRand(9),mk=(eff)=>Array.from({length:3000},(_,i)=>{const x=gauss(r);return {x,y:eff*x+gauss(r),day:Math.floor(i/30),grp:'m'+(i%5)};});
  const a=C.featureStudy(mk(0.3),{B:100}),b=C.featureStudy(mk(0),{B:100});
  assert.ok(a.sig&&a.ic>0.15&&a.quintiles[4].avg>a.quintiles[0].avg);assert.ok(!b.sig&&Math.abs(b.ic)<0.1);assert.equal(C.featureStudy([],{}).n,0);
  const neg=C.featureStudy(mk(-0.3),{B:100});assert.ok(neg.sig&&/gegenläufig/.test(neg.verdict));
});

test('App-Korrektur: Werte zwischen den geprüften Zeiträumen werden verbunden; Fazit-Prozente lassen sich dämpfen',()=>{
  const {kalibVal}=require('../web/js/kalib.js'),D=require('../web/js/entscheidung.js');
  const m={1:1.2,3:1.4,7:1.8};assert.equal(kalibVal(m,0.5,1),1.2);assert.equal(kalibVal(m,10,1),1.8);assert.ok(Math.abs(kalibVal(m,2,1)-1.3)<1e-9);assert.equal(kalibVal(null,2,1),1);
  const base=D.probs(60,70);D.setCalibration({shrink:0.5});const half=D.probs(60,70);D.setCalibration({shrink:1});
  assert.ok(half.up<base.up&&half.up>half.down&&half.down>base.down);assert.deepEqual(D.probs(60,70),base);
});
