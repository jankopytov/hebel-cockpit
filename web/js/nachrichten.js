/* Nachrichten einordnen: grobe Stimmung je Schlagzeile (Wortlisten, Deutsch und Englisch) und Themen (Zinsen, Handel, Geopolitik ...).
   Reine Funktionen (Browser und Node). Das ist eine Wortzaehlung, kein Textverstaendnis: sie zeigt die Richtung der Berichterstattung, keine Kursprognose. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.Nach=factory();})(typeof self!=='undefined'?self:this,function(){
'use strict';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
/* Gewicht 2 = starkes Signal, 1 = normal. Treffer per Wortanfang. */
const POS={2:['rekordhoch','kurssprung','genehmig','zulassung','approv','surge','soar','rally','durchbruch','übertrifft','übertroffen','beats','upgrade','zinssenkung','rate cut','entspannung','waffenruhe','ceasefire','einigung','abkommen','friedens','kursexplosion'],
        1:['steigt','steigen','stieg','anstieg','gewinn','plus','erhol','wachstum','optimis','bullish','kaufempfehlung','kaufen','partnerschaft','auftrag','ausbau','stark','hebt prognose','raises','gain','jump','boost','record','profit','expands','erreicht','zuversicht','aufwärts','springt','springen','klettert','klettern','legt zu','legen zu','senkt zinsen','senkt leitzins','zinsen gesenkt','steigerung']};
const NEG={2:['absturz','crash','einbruch','insolvenz','betrug','hack','razzia','invasion','eskalation','sanktion','zölle','zoelle','tariff','handelskrieg','verbot','klage','lawsuit','plunge','slump','default','gewinnwarnung','downgrade','zinserhöhung','rate hike','rezession','kriegs','angriff','blockade','pleite'],
        1:['fällt','fallen','fiel','verlust','sinkt','sinken','schwach','warnt','warnung','sorge','angst','unsicher','risiko','druck','bearish','verkauf','sell-off','selloff','entlass','untersuchung','probe','strafe','engpass','knappheit','drop','falls','declines','loses','streicht','senkt prognose','abwärts','rückgang','schwäche','verwässer','trust-verkäufe','gewinnmitnahmen','konflikt','krieg','bricht ein','rutscht ab','stürzt','sackt ab','verliert','hebt zinsen','erhöht zinsen','erhöht leitzins','einbrüche']};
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

/* ===== Wichtigkeit, Richtung und erwartete Wirkung =====
   IMPACT sind Erfahrungswerte (Faustregeln aus der Marktgeschichte), keine Messung und keine Prognose.
   Staerke 1 (gering) bis 5 (sehr hoch), getrennt fuer Krypto und Aktien. */
const IMPACT={
  zinsen:{crypto:5,stock:4,dur:'Stunden bis 2 Tage',note:'Zinsentscheidungen und Inflationsdaten bewegen Krypto und Tech-Aktien erfahrungsgemäß stark, vor allem wenn sie von den Erwartungen abweichen.'},
  handel:{crypto:3,stock:5,dur:'1 bis 3 Tage, bei Eskalation länger',note:'Zölle und Exportkontrollen belasten vor allem Chip- und Tech-Werte. Krypto reagiert meist indirekt über die Risikostimmung.'},
  geo:{crypto:3,stock:3,dur:'Stunden bis 2 Tage',note:'Konflikte lösen oft kurze Ausverkäufe aus, die sich bei Entspannung meist schnell zurückbilden.'},
  politik:{crypto:5,stock:3,dur:'Stunden bis mehrere Tage',note:'Regulierung, ETF-Entscheidungen und Klagen der Behörden sind für Krypto oft kursbestimmend. Bei Aktien wirken politische Entscheidungen meist langsamer und branchenweit.'},
  konjunktur:{crypto:3,stock:4,dur:'1 bis 2 Tage',note:'Schwache Daten drücken Risikoanlagen, starke stützen sie, außer sie machen Zinssenkungen unwahrscheinlicher.'},
  energie:{crypto:2,stock:3,dur:'1 bis 3 Tage',note:'Ölpreissprünge wirken über Inflation und Zinserwartung auf Risikoanlagen, meist schwächer und verzögert.'},
  firma:{crypto:2,stock:5,dur:'ein bis mehrere Tage, oft mit Kurslücke',note:'Zahlen, Prognosen und Übernahmen bewegen Einzelaktien am stärksten, oft schon zur Eröffnung. Bei Krypto betreffen Projektmeldungen meist nur die einzelne Währung.'}
};
const LEVELS=[{min:70,id:'hot',name:'Sehr wichtig'},{min:50,id:'high',name:'Wichtig'},{min:30,id:'mid',name:'Beachten'},{min:0,id:'low',name:'Hintergrund'}];
const levelOf=score=>LEVELS.find(l=>score>=l.min);
const TRUSTED=/(reuters|bloomberg|tagesschau|handelsblatt|faz|frankfurter allgemeine|wsj|wall street journal|cnbc|financial times|ft\.com|dpa|börsen-zeitung|boersen-zeitung|wirtschaftswoche|zdf|spiegel|zeit online|nzz|sueddeutsche|süddeutsche|investing\.com|marketwatch|associated press|ap news|coindesk|btc-echo|the block)/i;
const PROMO=/(ad-?hoc|stock-world|börse express|boerse express|finanztrends|aktiencheck|tradingdesk|bitcoinist|ambcrypto|coin republic|the coin|newsbtc)/i;
const sourceBonus=src=>TRUSTED.test(src||'')?5:PROMO.test(src||'')?-5:0;
const STOP=new Set(['der','die','das','und','oder','mit','von','für','fuer','auf','den','dem','des','ein','eine','einer','ist','sind','wird','werden','nach','bei','aus','wie','was','wer','wegen','über','ueber','zum','zur','vor','im','in','an','am','the','and','for','with','from','that','this','are','will','has','have','its','new','say','says','aktie','aktien','kurs','news']);
const toks=t=>new Set(String(t||'').toLowerCase().replace(/[^a-zäöüß0-9\s-]/g,' ').split(/\s+/).filter(w=>w.length>=4&&!STOP.has(w)));
function similar(a,b){
  if(a.size<3||b.size<3)return false;let inter=0;a.forEach(w=>{if(b.has(w))inter++;});
  return inter/Math.min(a.size,b.size)>=0.6||inter/(a.size+b.size-inter)>=0.5;
}
function mentions(title,sym,name){
  const t=String(title||'').toLowerCase();
  if(sym&&new RegExp('(^|[^a-z0-9])'+String(sym).toLowerCase().replace(/[^a-z0-9]/g,'')+'([^a-z0-9]|$)').test(t))return true;
  const n=String(name||'').toLowerCase().replace(/\b(aktie|krypto|coin|networks?|inc\.?|corp\.?)\b/g,'').trim();
  return n.length>=4&&t.includes(n);
}
/* Eine Meldung bewerten: 0..100. ctx: {kind,sym,name,n,now} */
function rate(it,ctx){
  ctx=ctx||{};const now=ctx.now||Date.now(),kind=ctx.kind==='stock'?'stock':'crypto';
  const th=themesOf(it.title),s=scoreTitle(it.title);
  const tw=th.length?Math.max(...th.map(id=>(IMPACT[id]||{})[kind]||2)):1;
  const ageH=it.at?Math.max(0,(now-it.at)/36e5):48;
  const direct=!!ctx.sym&&mentions(it.title,ctx.sym,ctx.name);
  const parts={thema:tw*7,starkeWorte:Math.round(Math.abs(s)*20),frische:ageH<=3?15:ageH<=12?10:ageH<=24?6:ageH<=48?3:ageH<=96?0:-10,direkt:direct?15:0,quellen:Math.min(15,((ctx.n||1)-1)*5),quelle:sourceBonus(it.source)};
  const score=Math.round(clamp(Object.values(parts).reduce((a,b)=>a+b,0),0,100));
  return {score,level:levelOf(score),dir:s>0.15?1:s<-0.15?-1:0,s,themes:th,tw,ageH,direct,parts};
}
/* Alle Meldungen eines Laufs: gleiche Geschichten zusammenfassen, bewerten, sortieren.
   list: [{it:{title,source,at,link}, sym, name, kind, macro}] */
function rankAll(list,now){
  now=now||Date.now();
  const items=(list||[]).filter(x=>x&&x.it&&x.it.title).map(x=>({...x,tk:toks(x.it.title)}));
  const groups=[];
  items.forEach(x=>{const g=groups.find(g=>similar(g.rep.tk,x.tk));if(g)g.members.push(x);else groups.push({rep:x,members:[x]});});
  const out=groups.map(g=>{
    const best=g.members.slice().sort((a,b)=>(sourceBonus(b.it.source)-sourceBonus(a.it.source))||((b.it.at||0)-(a.it.at||0)))[0];
    const syms=[...new Set(g.members.filter(m=>m.sym).map(m=>m.sym))];
    const srcs=new Set(g.members.map(m=>String(m.it.source||'').toLowerCase()));
    const direct=g.members.find(m=>m.sym);
    const ctx={kind:(direct||best).kind,sym:direct&&direct.sym,name:direct&&direct.name,n:srcs.size,now};
    const r=rate(best.it,ctx);
    return {...best.it,syms,macro:!syms.length,kind:ctx.kind,n:srcs.size,...r,key:best.it.title.slice(0,40)};
  });
  return out.sort((a,b)=>b.score-a.score||(b.at||0)-(a.at||0));
}
/* Kursreaktion seit der Meldung (aus Kerzen, aufsteigend). Gibt null zurueck, wenn die Meldung vor den Kerzen liegt. */
function reaction(candles,at,now){
  const c=candles||[];if(c.length<30||!at)return null;now=now||Date.now();
  let i=-1;for(let k=0;k<c.length;k++){if(c[k].t<=at)i=k;else break;}
  if(i<0||i>=c.length-1)return i===c.length-1?{movePct:0,bars:0,hours:(now-at)/36e5,z:0,sigmaPct:0}:null;
  const p0=c[i].o,last=c[c.length-1].c,bars=c.length-1-i;
  const r=[];for(let k=Math.max(1,c.length-200);k<c.length;k++)r.push(Math.log(c[k].c/c[k-1].c));
  const m=r.reduce((a,b)=>a+b,0)/r.length,sd=Math.sqrt(r.reduce((a,b)=>a+(b-m)**2,0)/Math.max(1,r.length-1));
  const sig=sd*Math.sqrt(Math.max(1,bars))*100,move=(last/p0-1)*100;
  return {movePct:move,bars,hours:(now-at)/36e5,z:sig?move/sig:0,sigmaPct:sig};
}
const IMPACT_NAMES=['gering','gering','gering bis mittel','mittel','hoch','sehr hoch'];
const fmtPct=v=>(v>=0?'+':'−')+Math.abs(v).toFixed(Math.abs(v)<10?1:0).replace('.',',')+' %';
/* Einschaetzung in Worten. e: bewertete Meldung (aus rankAll), react: Ergebnis von reaction() oder null */
function assess(e,react){
  const kind=e.kind==='stock'?'stock':'crypto',kn=kind==='stock'?'Aktien':'Krypto';
  const th=e.themes&&e.themes.length?e.themes.slice().sort((a,b)=>((IMPACT[b]||{})[kind]||0)-((IMPACT[a]||{})[kind]||0))[0]:null;
  const imp=th?IMPACT[th]:null;
  /* Wirkung = Themenstaerke (Erfahrungswert) skaliert mit der Wichtigkeit der einzelnen Meldung, alte Meldungen eine Stufe weniger */
  const base=imp?imp[kind]:1,sc=e.score==null?60:e.score;
  let lvl=Math.round(base*(0.4+sc/100*0.75));if(e.ageH>36)lvl-=1;lvl=Math.max(1,Math.min(5,lvl));
  const dirTxt=e.dir>0?'Eher stützend':e.dir<0?'Eher belastend':'Richtung unklar';
  const sent=[];
  sent.push(`${dirTxt} für ${e.syms&&e.syms.length?e.syms.slice(0,3).join(', '):kn}. Erwartete Wirkung auf den Kurs: ${IMPACT_NAMES[Math.min(5,lvl)]}${imp?`, meist ${imp.dur}`:''}.`);
  if(imp)sent.push(imp.note);
  if(react){
    const same=e.dir===0||Math.sign(react.movePct)===e.dir,z=Math.abs(react.z),h=react.hours<1?'unter 1 Std.':`${Math.round(react.hours)} Std.`;
    if(z>=1.5&&same)sent.push(`Seit der Meldung (${h}) hat sich der Kurs um ${fmtPct(react.movePct)} bewegt, das ist ${z.toFixed(1).replace('.',',')}-mal die übliche Schwankung. Ein großer Teil dürfte schon eingepreist sein.`);
    else if(z>=1.5)sent.push(`Der Kurs läuft seit der Meldung (${h}) mit ${fmtPct(react.movePct)} gegen deren Richtung. Der Markt nimmt sie entweder nicht ernst oder anderes dominiert.`);
    else if(z<0.7)sent.push(`Seit der Meldung (${h}) kaum Reaktion: ${fmtPct(react.movePct)}, üblich sind etwa ±${react.sigmaPct.toFixed(1).replace('.',',')} %. Entweder ist sie nicht kursrelevant oder die Reaktion steht noch aus.`);
    else sent.push(`Seit der Meldung (${h}) ${fmtPct(react.movePct)}, im Rahmen der normalen Schwankung.`);
  }
  return {level:lvl,levelName:IMPACT_NAMES[Math.min(5,lvl)],dirText:dirTxt,theme:th,horizon:imp?imp.dur:'',text:sent};
}
/* Gesamtbild fuer einen Markt: gewichtete Stimmung und Hitze (Wichtigkeit der wichtigsten Meldungen) */
function briefing(entries){
  const es=(entries||[]).filter(e=>e&&e.score!=null);if(!es.length)return null;
  const w=es.reduce((a,e)=>a+e.score,0)||1,net=es.reduce((a,e)=>a+e.dir*e.score,0)/w;
  const top=es.slice().sort((a,b)=>b.score-a.score);
  const heat=Math.round(top.slice(0,3).reduce((a,e)=>a+e.score,0)/Math.min(3,top.length));
  return {net,heat,level:levelOf(heat),label:net>0.2?'überwiegend stützend':net<-0.2?'überwiegend belastend':'gemischt',top:top[0],n:es.length};
}
return {scoreTitle,themesOf,summarize,summarizeMacro,describe,label,THEMES,IMPACT,LEVELS,levelOf,rate,rankAll,reaction,assess,briefing,fmtPct};
});
