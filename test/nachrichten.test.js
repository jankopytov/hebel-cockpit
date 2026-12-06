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
const mkC=(n,step,drift)=>{let p=100;return Array.from({length:n},(_,i)=>{const o=p;p*=1+drift+Math.sin(i*1.7)*0.002;return {t:i*step,o,h:Math.max(o,p),l:Math.min(o,p),c:p,v:1};});};
test('Wichtigkeit: frische, direkte, mehrfach gemeldete Zins-Meldung schlägt alte Randmeldung',()=>{
  const now=1e12,h=36e5;
  const big={title:'Fed senkt Zinsen überraschend: Bitcoin springt',source:'Reuters',at:now-1*h};
  const small={title:'Unternehmen stellt neue Webseite vor',source:'ad-hoc-news',at:now-60*h};
  const a=N.rate(big,{kind:'crypto',sym:'BTC',name:'Bitcoin',n:3,now}),b=N.rate(small,{kind:'crypto',now});
  assert.ok(a.score>=70,'a='+a.score);assert.equal(a.level.id,'hot');assert.ok(b.score<30,'b='+b.score);assert.equal(b.level.id,'low');assert.equal(a.dir,1);
});
test('Gleiche Geschichte aus mehreren Quellen wird zusammengefasst und höher bewertet',()=>{
  const now=1e12,h=36e5;
  const L=[{it:{title:'Trump kündigt neue Zölle gegen China an',source:'tagesschau.de',at:now-2*h},sym:null,kind:'stock',macro:true},
    {it:{title:'Neue Zölle gegen China: Trump kündigt Maßnahmen an',source:'Reuters',at:now-3*h},sym:null,kind:'stock',macro:true},
    {it:{title:'Arista Networks Aktie: Finanzchefin bestätigt Ausblick',source:'AD HOC NEWS',at:now-5*h},sym:'ANET',name:'Arista Networks',kind:'stock'}];
  const r=N.rankAll(L,now);assert.equal(r.length,2);
  const z=r.find(x=>x.macro);assert.equal(z.n,2);assert.equal(r[0].key,z.key);
});
test('Kursreaktion: Bewegung und Vielfaches der üblichen Schwankung',()=>{
  const c=mkC(120,9e5,0.0006),at=c[60].t+1000,r=N.reaction(c,at,c[119].t);
  assert.ok(r.movePct>2&&r.bars===59);assert.ok(r.z>1);
  assert.equal(N.reaction(c,-5,0),null);assert.equal(N.reaction(c.slice(0,10),at),null);
});
test('Einschätzung: Wirkung, Richtung und Reaktion in Worten',()=>{
  const e={title:'Fed senkt Zinsen',kind:'crypto',themes:['zinsen'],dir:1,syms:[],ageH:2,n:2,direct:false,score:80};
  const a=N.assess(e,{movePct:3.2,bars:10,hours:3,z:2.4,sigmaPct:1.3});
  assert.equal(a.level,5);assert.match(a.text[0],/stützend/);assert.match(a.text.join(' '),/eingepreist/);
  const b=N.assess({...e,dir:-1},{movePct:3.2,bars:10,hours:3,z:2.4,sigmaPct:1.3});assert.match(b.text.join(' '),/gegen deren Richtung/);
  const c=N.assess(e,{movePct:0.1,bars:10,hours:3,z:0.2,sigmaPct:1.3});assert.match(c.text.join(' '),/kaum Reaktion/);
  assert.ok(N.assess({...e,ageH:50},null).level<5);
});
test('Gesamtbild: belastende Meldungen ergeben belastend und Hitze',()=>{
  const es=[{score:80,dir:-1},{score:60,dir:-1},{score:30,dir:1}];
  const b=N.briefing(es);assert.equal(b.label,'überwiegend belastend');assert.ok(b.heat>=55);assert.equal(N.briefing([]),null);
});
