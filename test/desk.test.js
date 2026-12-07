'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const D=require('../web/js/desk.js');
const an=(score,reg,tfs,ag)=>({score,regime:reg||'normal',agreement:ag||70,tf:tfs.map((s,i)=>({iv:'x'+i,name:'T'+i,score:s}))});
test('Regime: Trend, Seitwärts, Enge Spanne, Unruhig',()=>{
  assert.equal(D.regimeOf(an(50,'normal',[40,50,30,20])).key,'up');
  assert.equal(D.regimeOf(an(-45,'normal',[-40,-50,-30,10])).key,'down');
  assert.equal(D.regimeOf(an(5,'normal',[5,-10,8,2])).key,'chop');
  assert.equal(D.regimeOf(an(5,'ruhig',[5,-10,8,2])).key,'squeeze');
  assert.equal(D.regimeOf(an(10,'unruhig',[5,-10,8,2])).key,'wild');
  assert.equal(D.regimeOf(null),null);
  const r=D.regimeOf(an(50,'normal',[40,50,30,-20]));assert.equal(r.shares.up,75);assert.equal(r.shares.down,25);
});
test('Kosten: Hin- und Rückweg, auf Einsatz mit Hebel, Anteil an der Tagesbewegung',()=>{
  const c=D.costs({settings:{feeOpen:0.1,feeClose:0.1},spreadPct:0.03,sigmaDaily:0.03,lev:5});
  assert.equal(c.roundTrip,0.26);assert.equal(c.onMargin,1.3);assert.equal(c.ofDay,9);
  assert.equal(D.costs({settings:{feeOpen:0.1,feeClose:0.1}}).ofDay,null);
});
const dec=(o)=>({verdict:'LONG',conf:70,agree:'ja',agreement:80,caveats:[],plan:{odds:{hit:45,breakEven:35}},...o});
test('Prüfliste und Empfehlung: klar, schwach, abwarten',()=>{
  const cost={ofDay:10};
  const c=D.checklist(dec(),cost);assert.equal(c.length,6);assert.ok(c.every(x=>x.pass));
  assert.equal(D.recommend(dec(),c,{label:'Trend nach oben'}).level,'klar');
  const c2=D.checklist(dec({conf:50,agree:'nein',caveats:['x']}),cost);
  const r2=D.recommend(dec({conf:50,agree:'nein',caveats:['x']}),c2,null);assert.ok(['wait'].includes(r2.level));
  const d3=dec({conf:50,caveats:['x']}),c3=D.checklist(d3,cost);assert.equal(D.recommend(d3,c3,null).level,'schwach');
  const w=D.recommend(dec({verdict:'ABWARTEN',conf:30}),D.checklist(dec({verdict:'ABWARTEN',conf:30}),cost),null);
  assert.equal(w.level,'wait');assert.equal(w.head,'Abwarten');assert.equal(D.recommend(null,[],null),null);
});
test('Rangfolge: klare Hinweise zuerst',()=>{
  const a={sym:'A',d:{verdict:'ABWARTEN',conf:50},rec:{level:'wait',pass:2}},b={sym:'B',d:{verdict:'LONG',conf:60},rec:{level:'klar',pass:6}},c={sym:'C',d:{verdict:'LONG',conf:80},rec:{level:'schwach',pass:4}};
  assert.deepEqual([a,c,b].sort(D.rank).map(x=>x.sym),['B','C','A']);
});
test('Entscheidungsband: nur Änderungen, begrenzt',()=>{
  const it=(v)=>({sym:'XRP',d:{verdict:v,conf:60},reg:{key:'up',label:'Trend nach oben'},rec:{level:'klar',pass:5}});
  let t=D.tapeUpdate([],[it('LONG')],1);assert.equal(t.length,1);
  t=D.tapeUpdate(t,[it('LONG')],2);assert.equal(t.length,1);
  t=D.tapeUpdate(t,[it('ABWARTEN')],3);assert.equal(t.length,2);
  let big=[];for(let i=0;i<60;i++)big=D.tapeUpdate(big,[{sym:'S'+i,d:{verdict:'LONG',conf:1},rec:null,reg:null}],i);
  assert.equal(big.length,40);
});
