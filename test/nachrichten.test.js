const test=require('node:test'),assert=require('node:assert');
const N=require('../web/js/nachrichten.js'),A=require('../web/js/analysis.js');
test('Stimmung: positive, negative und neutrale Schlagzeilen',()=>{
  assert.ok(N.scoreTitle('Bitcoin steigt auf Rekordhoch nach ETF-Zulassung')>0.5);
  assert.ok(N.scoreTitle('Krypto-Börse gehackt: Kurs fällt, Anleger verlieren Millionen')<-0.2);
  assert.ok(Math.abs(N.scoreTitle('Unternehmen stellt neue Webseite vor'))<0.1);
});
test('Verneinung dreht die Wirkung ab',()=>{
  assert.ok(N.scoreTitle('Kein Absturz an den Märkten')>N.scoreTitle('Absturz an den Märkten'));
});
test('Themen werden erkannt',()=>{
  assert.ok(N.themesOf('Trump weitet Handelskrieg aus: Neue Zölle gegen China').includes('handel'));
  assert.ok(N.themesOf('Fed senkt Leitzins überraschend').includes('zinsen'));
  assert.ok(N.themesOf('Waffenruhe in Nahost gehalten').includes('geo'));
});
test('Zusammenfassung zaehlt und beschreibt',()=>{
  const s=N.summarize([{title:'Aktie steigt kräftig nach starken Quartalszahlen'},{title:'Analysten heben Prognose, Kurs springt'},{title:'Klage gegen Konzern, Kurs fällt'}]);
  assert.equal(s.n,3);assert.ok(s.pos>=1&&s.neg>=1);assert.match(N.describe(s),/3 ausgewertet/);
  assert.equal(N.summarize([]).n,0);assert.equal(N.describe(N.summarize([])),'');
});
test('Politik und Wirtschaft: Gesamtstimmung und angespannte Themen',()=>{
  const bad=t=>({name:t,items:[{title:'Neue Zölle und Sanktionen: Handelskrieg eskaliert'},{title:'Zölle lassen Märkte einbrechen'},{title:'Sanktionen belasten, Kurse fallen'}]});
  const m=N.summarizeMacro({handel:bad('Handel'),zinsen:{name:'Zinsen',items:[{title:'Fed senkt Zinsen, Märkte erholen sich'},{title:'EZB bleibt bei Zinsen'}]}});
  assert.ok(m.hot.includes('Handel'));assert.ok(m.score<0.2);assert.ok(m.n>=5);
});
test('Analyse: Nachrichten und Politik verschieben Score und erscheinen als Gruende',()=>{
  const c=Array.from({length:120},(_,i)=>{const p=100+Math.sin(i/6)*3+i*0.02;return {t:i*3600000,o:p,h:p+0.6,l:p-0.6,c:p+0.1,v:10};});
  const base={price:c[119].c,tfs:{'1h':{c,pat:{patterns:[],levels:[]},bt:null},'4h':{c,pat:{patterns:[],levels:[]},bt:null}}};
  const r0=A.analyze(base);
  const micro={n:6,score:-0.7,pos:0,neg:5,themes:[{name:'Unternehmen',n:3,score:-0.6}],text:'Schlagzeilen: 6 ausgewertet'};
  const macro={n:20,score:-0.6,pos:1,neg:10,themes:[],hot:['Handel, Zölle, Sanktionen'],text:'Politik und Wirtschaft: angespannt'};
  const r1=A.analyze({...base,news:micro,macro});
  assert.ok(r1.score<r0.score);assert.ok(r0.score-r1.score<=14);
  assert.ok(r1.cons.some(f=>f.group==='Nachrichten')||r1.cons.some(f=>f.group==='Politik'));
  assert.ok(r1.caveats.some(x=>/Politik|angespannt/i.test(x)));assert.ok(r1.macroUsed);
});
