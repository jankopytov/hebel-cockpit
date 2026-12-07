const test=require('node:test'),assert=require('node:assert');
const {tagesplanCalc,tpEfficiency}=require('../web/js/tagesplan.js');
const NOW=Date.UTC(2026,11,7,10,0,0),up=Array.from({length:80},(_,i)=>100+i*0.5),zig=Array.from({length:80},(_,i)=>100+(i%2?0.4:-0.4));
test('Tagesplan: Trend, Seitwärts, hohe Schwankung',()=>{
  assert.ok(tpEfficiency(up)>0.9&&tpEfficiency(zig)<0.1&&tpEfficiency([1,2])===null);
  const a=tagesplanCalc({closes1h:up,chg24:7.2,now:NOW}),b=tagesplanCalc({closes1h:zig,chg24:1,now:NOW});
  assert.equal(a.lage.text,'Aufwärtstrend');assert.ok(a.hinweise.some(h=>/24 Stunden/.test(h)));assert.match(b.lage.text,/Seitwärts/);assert.equal(b.hinweise.length,0);
  assert.equal(tagesplanCalc({closes1h:up.slice().reverse(),now:NOW}).lage.text,'Abwärtstrend');assert.equal(tagesplanCalc({now:NOW}).lage,null);
});
test('Tagesplan: Termine in 48 Stunden, Warnung unter 3 Stunden',()=>{
  const ev=[{t:'Zinsentscheid',ms:NOW+2*3600e3},{t:'Daten',ms:NOW+30*3600e3},{t:'Später',ms:NOW+80*3600e3},{t:'Vorbei',ms:NOW-3600e3}];
  const r=tagesplanCalc({events:ev,now:NOW});assert.deepEqual(r.termine.map(e=>e.t),['Zinsentscheid','Daten']);assert.ok(r.hinweise.some(h=>/3 Stunden/.test(h)));
  assert.equal(tagesplanCalc({events:[{t:'x',ms:NOW+10*3600e3}],now:NOW}).hinweise.length,0);
});
test('Tagesplan: Risiko der Positionen (Volumen, gleiche Richtung, Liquidation)',()=>{
  const pos=[{sym:'BTC',side:'long',margin:1000,lev:5,price:100,liq:95},{sym:'ETH',side:'long',margin:1000,lev:5},{sym:'SOL',side:'long',margin:500,lev:5},{sym:'XRP',side:'short',margin:100,lev:2}];
  const r=tagesplanCalc({pos,capital:4000,now:NOW});assert.equal(r.risiko.n,4);assert.equal(r.risiko.longs,3);assert.ok(Math.abs(r.risiko.exposurePct-(1000*5+1000*5+500*5+100*2)/4000*100)<1e-6);
  assert.ok(r.hinweise.some(h=>/Gesamtvolumen/.test(h)));assert.ok(r.hinweise.some(h=>/dieselbe Richtung/.test(h)));assert.ok(r.hinweise.some(h=>/Liquidation/.test(h)));
  assert.equal(tagesplanCalc({pos:[],capital:1,now:NOW}).risiko,null);
});
