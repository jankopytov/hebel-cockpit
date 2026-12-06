const test=require('node:test'),assert=require('node:assert');
const S=require('../web/js/scenarios.js'),T=require('../web/js/strategies.js');
const run=(st,wp,S0=111)=>S.runScenario(st,S0,{wp});
test('Plan A: Seitwaerts eroeffnet nur die Basis, Zinsen laufen',()=>{
  const r=run(T.planA(),[[0,0],[5,0]]);assert.deepEqual(r.opened,['basis']);assert.ok(r.interest>0);assert.ok(r.pnl<0,'Gebuehren und Zinsen kosten');
});
test('Plan A: Ausbruch eroeffnet Turbo und setzt Stop 112,25',()=>{
  const r=run(T.planA(),[[0,0],[1,2],[2,5],[4,8]]);assert.deepEqual(r.opened.sort(),['basis','turbo']);assert.ok(r.events.some(e=>e.type==='open'&&/112\.25/.test(e.text)));assert.ok(r.pnl>0);
});
test('Plan A: Nacht-Gap -12 % ueberspringt den Stop nicht ohne Position, liquidiert aber nicht bei 4x',()=>{
  const r=run(T.planA(),[[0,0],[1,2],[1.1,-10],[4,-10]]);assert.equal(r.liquidated,false);assert.ok(r.pnl<-1000);
});
test('Plan A: starker Absturz fuehrt zur Liquidation der 4x-Basis',()=>{
  const r=run(T.planA(),[[0,0],[1,-12],[2,-30]]);assert.equal(r.liquidated,true);
  assert.ok(Math.abs(r.pnl+0.8*6500)<400,'Verlust nahe 80 % des Einsatzes, war '+r.pnl);
});
test('Plan B: Ruecksetzer loest Nachkauf aus, Ausbruchstufen entfallen',()=>{
  const r=run(T.planB(),[[0,0],[1,-5],[2,-9],[4,-5],[7,2],[10,6]]);
  assert.ok(r.opened.includes('dip'));assert.ok(!r.opened.includes('brk1'));
});
test('Plan B: Ausbruch loest beide Ausbruchstufen aus',()=>{
  const r=run(T.planB(),[[0,0],[1,2],[2,5],[4,8]]);assert.ok(r.opened.includes('brk1')&&r.opened.includes('brk2'));assert.ok(!r.opened.includes('dip'));
});
test('Plan B zahlt in Seitwaertsphase weniger Zinsen als Plan A',()=>{
  const a=run(T.planA(),[[0,0],[10,0]]),b=run(T.planB(),[[0,0],[10,0]]);assert.ok(b.interest<a.interest*0.5);
});
test('Ziele ziehen den Stop nach und verkaufen Teile',()=>{
  const r=run(T.planA(),[[0,0],[1,5],[3,16],[6,31],[8,20]]);
  assert.ok(r.events.some(e=>e.type==='target'));assert.ok(r.targets>=2);
});
test('Monte Carlo ist reproduzierbar und liefert Anteile 0..100',()=>{
  const a=S.monteCarlo(T.planA(),111,{n:300,days:8,volDaily:3.5,seed:7}),b=S.monteCarlo(T.planA(),111,{n:300,days:8,volDaily:3.5,seed:7});
  assert.equal(a.mean,b.mean);[a.pStop,a.pLiq,a.pNever,a.pPlus].forEach(x=>assert.ok(x>=0&&x<=100));assert.ok(a.worst<=a.median&&a.median<=a.best);
});
test('Skalierung auf anderes Kapital',()=>{
  const s=T.scaleStrategy(T.planA(),20000);assert.equal(s.tranches[0].amount,13000);
});
test('Empfehlungen: Zone, ueber Obergrenze, Ausloeser',()=>{
  const st=T.planB();
  assert.equal(T.nextActions(st,{price:111,executed:{}})[0].lvl,'go');
  assert.equal(T.nextActions(st,{price:118,executed:{}})[0].lvl,'no');
  const a=T.nextActions(st,{price:101,executed:{sonde:true}});assert.equal(a.find(x=>x.id==='dip').lvl,'go');
  const b=T.nextActions(st,{price:101,executed:{sonde:true,dip:true}});assert.equal(b.find(x=>x.id==='brk1').lvl,'off');
});
