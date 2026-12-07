const test=require('node:test'),assert=require('node:assert');
const G=require('../bot/grid.js');
function series(n,fn){const t=new Float64Array(n),o=new Float64Array(n),h=new Float64Array(n),l=new Float64Array(n),c=new Float64Array(n);for(let i=0;i<n;i++){const a=fn(i),b=fn(i+1);t[i]=i*300e3;o[i]=a;c[i]=b;h[i]=Math.max(a,b)*1.0003;l[i]=Math.min(a,b)*0.9997;}return {t,o,h,l,c,n};}
const free={fee:0,halfSpread:0,interestDay:0,minSpacingPct:0.004,k:0.6};
test('Seitwärts-Markt: Raster sammelt viele kleine Gewinne, nie Liquidation, alle geschlossenen Trades im Plus',()=>{
  const c=series(288*40,i=>1000*(1+0.02*Math.sin(i/40)));
  const r=G.simulate(c,{...free,capital:5000,unit:500});
  assert.ok(r.closed>50,'Trades '+r.closed);assert.equal(r.liquidated,false);assert.ok(r.winRate>=99);assert.ok(r.ret>0,'ret '+r.ret);
});
test('Gleichmäßiger Absturz: viele Käufe, großer schwebender Verlust; kleines Konto wird liquidiert, großes übersteht es mit kleinem Verlust',()=>{
  const c=series(288*40,i=>1000*(1-0.55*i/(288*40)));
  const small=G.simulate(c,{...free,capital:1000,unit:500}),big=G.simulate(c,{...free,capital:100000,unit:500});
  assert.equal(small.liquidated,true);assert.ok(small.ret<-50);assert.equal(big.liquidated,false);assert.ok(big.ret<0&&big.ret>-10);
  assert.ok(big.maxNotional<=8*500*1.01,'Obergrenze je Richtung wirkt '+big.maxNotional);
});
test('Kosten fressen den Rasterertrag: mit Gebühr und Spanne ist dasselbe Seitwärts-Ergebnis schlechter',()=>{
  const c=series(288*40,i=>1000*(1+0.02*Math.sin(i/40)));
  const a=G.simulate(c,{...free,capital:5000,unit:500}),b=G.simulate(c,{...free,capital:5000,unit:500,fee:0.001,halfSpread:0.0003});
  assert.ok(b.ret<a.ret);assert.ok(b.fees>0);
});
