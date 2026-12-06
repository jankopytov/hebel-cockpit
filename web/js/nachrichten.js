/* Nachrichten einordnen: grobe Stimmung je Schlagzeile (Wortlisten, Deutsch und Englisch) und Themen (Zinsen, Handel, Geopolitik ...).
   Reine Funktionen (Browser und Node). Das ist eine Wortzaehlung, kein Textverstaendnis: sie zeigt die Richtung der Berichterstattung, keine Kursprognose. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.Nach=factory();})(typeof self!=='undefined'?self:this,function(){
'use strict';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
/* Gewicht 2 = starkes Signal, 1 = normal. Treffer per Wortanfang. */
const POS={2:['rekordhoch','kurssprung','genehmig','zulassung','approv','surge','soar','rally','durchbruch','übertrifft','übertroffen','beats','upgrade','zinssenkung','rate cut','entspannung','waffenruhe','ceasefire','einigung','abkommen','friedens','kursexplosion'],
        1:['steigt','steigen','stieg','anstieg','gewinn','plus','erhol','wachstum','optimis','bullish','kaufempfehlung','kaufen','partnerschaft','auftrag','ausbau','stark','hebt prognose','raises','gain','jump','boost','record','profit','expands','erreicht','zuversicht','aufwärts']};
const NEG={2:['absturz','crash','einbruch','insolvenz','betrug','hack','razzia','invasion','eskalation','sanktion','zölle','zoelle','tariff','handelskrieg','verbot','klage','lawsuit','plunge','slump','default','gewinnwarnung','downgrade','zinserhöhung','rate hike','rezession','kriegs','angriff','blockade','pleite'],
        1:['fällt','fallen','fiel','verlust','sinkt','sinken','schwach','warnt','warnung','sorge','angst','unsicher','risiko','druck','bearish','verkauf','sell-off','selloff','entlass','untersuchung','probe','strafe','engpass','knappheit','drop','falls','declines','loses','streicht','senkt prognose','abwärts','rückgang','schwäche','verwässer','trust-verkäufe','gewinnmitnahmen','konflikt','krieg']};
const NEGATORS=['nicht','kein','keine','keinen','ohne','no','not','without','kaum'];
const THEMES=[
  {id:'zinsen',name:'Zinsen und Notenbanken',re:/\b(fed|ezb|ecb|notenbank|zins|inflation|powell|lagarde|leitzins|fomc|rate cut|rate hike)/i},
  {id:'handel',name:'Handel, Zölle, Sanktionen',re:/(zoll|zölle|tariff|handelskrieg|sanktion|exportkontroll|export controls|embargo|chip-verbot|chipverbot)/i},
  {id:'geo',name:'Geopolitik und Konflikte',re:/(krieg|konflikt|ukraine|russland|israel|iran|nahost|taiwan|china|angriff|invasion|nato|waffenruhe|ceasefire|militär)/i},
  {id:'politik',name:'Politik und Regulierung',re:/(regulier|sec\b|gesetz|kongress|regierung|trump|biden|wahl|etf|verbot|klage|lawsuit|steuer|behörde|eu-kommission|mica)/i},
  {id:'konjunktur',name:'Konjunktur und Arbeitsmarkt',re:/(konjunktur|rezession|arbeitsmarkt|arbeitslos|bip\b|gdp|jobs|payroll|einzelhandel|verbraucher|pmi\b)/i},
  {id:'energie',name:'Energie und Rohstoffe',re:/(öl|oel|opec|gaspreis|energie|rohstoff|brent|uran|lithium)/i},
  {id:'firma',name:'Unternehmen',re:/(quartal|earnings|umsatz|prognose|ausblick|übernahme|fusion|aktienrückkauf|dividende|entlass|chef|finanzchef|cfo|ceo|gewinnwarnung)/i}
];
function scoreTitle(title){
  const t=' '+String(title||'').toLowerCase().replace(/[“”„"']/g,' ')+' ';let s=0;
  const words=t.split(/[^a-zäöüß0-9\-]+/).filter(Boolean);
  const hit=(list,w)=>list.some(k=>k.indexOf(' ')>=0?false:w.startsWith(k));
  const negAt=i=>words.slice(Math.max(0,i-2),i).some(x=>NEGATORS.includes(x));
  words.forEach((w,i)=>{
    let v=0;
    if(hit(POS[2],w))v=2;else if(hit(POS[1],w))v=1;else if(hit(NEG[2],w))v=-2;else if(hit(NEG[1],w))v=-1;
    if(v&&negAt(i))v=-v*0.5;s+=v;
  });
  [...POS[2],...POS[1]].filter(k=>k.indexOf(' ')>=0&&t.includes(k)).forEach(()=>{s+=1.5;});
  [...NEG[2],...NEG[1]].filter(k=>k.indexOf(' ')>=0&&t.includes(k)).forEach(()=>{s-=1.5;});
  return clamp(s/3,-1,1);
}
function themesOf(title){return THEMES.filter(x=>x.re.test(title)).map(x=>x.id);}
/* Eine Liste von Schlagzeilen zusammenfassen. items: [{title,source,at,link}] */
function summarize(items){
  const list=(items||[]).filter(i=>i&&i.title).map(i=>({...i,s:scoreTitle(i.title),themes:themesOf(i.title)}));
  const n=list.length,sum=list.reduce((a,b)=>a+b.s,0);
  const pos=list.filter(i=>i.s>0.15).length,neg=list.filter(i=>i.s<-0.15).length;
  const score=n?clamp(sum/Math.max(3,n)*1.6,-1,1):0;
  const th={};list.forEach(i=>i.themes.forEach(id=>{const o=th[id]||(th[id]={id,name:(THEMES.find(x=>x.id===id)||{}).name||id,n:0,sum:0});o.n++;o.sum+=i.s;}));
  const themes=Object.values(th).map(o=>({id:o.id,name:o.name,n:o.n,score:o.sum/o.n})).sort((a,b)=>b.n-a.n);
  const top=[...list].sort((a,b)=>Math.abs(b.s)-Math.abs(a.s)).slice(0,3);
  return {n,score,pos,neg,themes,top,label:label(score,n)};
}
function label(score,n){if(!n)return 'keine Daten';return score>0.2?'überwiegend positiv':score<-0.2?'überwiegend negativ':'gemischt';}
/* Kurzer Text fuer die Analyse und das Fragefeld */
function describe(sum,kind){
  if(!sum||!sum.n)return '';
  const t=sum.themes.slice(0,2).map(x=>`${x.name} (${x.n}, ${label(x.score,x.n)})`).join('; ');
  return `${kind||'Schlagzeilen'}: ${sum.n} ausgewertet, ${sum.pos} positiv, ${sum.neg} negativ, insgesamt ${sum.label}${t?'. Häufigste Themen: '+t:''}.`;
}
/* Politik und Wirtschaft: Antwort von /api/macro in eine Gesamtstimmung und Themenliste verwandeln */
function summarizeMacro(themes){
  const all=[],per=[];
  Object.entries(themes||{}).forEach(([id,t])=>{
    const its=(t&&t.items)||[];const sm=summarize(its);
    per.push({id,name:(t&&t.name)||id,n:sm.n,score:sm.score,label:sm.label,top:sm.top,items:its});
    its.forEach(i=>all.push(i));
  });
  const sum=summarize(all);
  /* Gesamtstimmung: Mittel der Themenwerte, damit ein Thema mit vielen Meldungen nicht alles dominiert */
  const act=per.filter(p=>p.n>=2);
  const score=act.length?clamp(act.reduce((a,p)=>a+p.score,0)/act.length,-1,1):0;
  const hot=per.filter(p=>p.n>=3&&p.score<-0.25).map(p=>p.name);
  return {n:sum.n,score,pos:sum.pos,neg:sum.neg,themes:per,hot,label:label(score,sum.n),top:sum.top};
}
return {scoreTitle,themesOf,summarize,summarizeMacro,describe,label,THEMES};
});
