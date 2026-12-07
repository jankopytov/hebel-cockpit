/* Entscheidung: fasst Technik, Nachrichten, Politik und Positionen zu einer Aussage je Markt zusammen.
   Ergebnis: LONG, SHORT oder ABWARTEN mit Wahrscheinlichkeiten in Prozent, Sicherheit, Vorschlag (Stop, Ziel, Hebel, Einsatz)
   und einer Gegenpruefung durch die KI. Reine Funktionen (Browser und Node). Wahrscheinlichkeiten sind Modellschaetzungen, keine Zusagen. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory(require('./analysis.js'));else root.Decide=factory(root.Analysis);})(typeof self!=='undefined'?self:this,function(Analysis){
'use strict';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const VERDICTS=['LONG','SHORT','ABWARTEN'];
function norm3(up,side,down){
  const t=(up+side+down)||1;let u=Math.round(up/t*100),d=Math.round(down/t*100);
  return {up:u,side:100-u-d,down:d};
}
/* Aus Score (-100..100) und Sicherheit (10..85) die Wahrscheinlichkeiten fuer die naechsten Tage ableiten.
   Absichtlich vorsichtig: auch bei klarem Signal liegt die beste Seite selten ueber 60 %. */
let CAL={shrink:1};
function setCalibration(c){CAL={...CAL,...c};}
function probs(score,conf){
  const s=clamp(score/100,-1,1),k=clamp(conf/85,0,1);
  const d=s*(0.15+0.25*k)*CAL.shrink,side=0.36-0.12*Math.abs(s)*k;
  return norm3((1-side)/2+d/2,side,(1-side)/2-d/2);
}
function plan(o){
  const dir=o.verdict==='LONG'?1:-1,S=o.settings||{},price=o.price;
  const stopPct=clamp(1.5*(o.atrPct||2),1.5,12),tpPct=2*stopPct;
  const liqPct=S.liqPct||80,maxLev=S.maxLev||10;
  const lev=Math.max(1,Math.floor(Math.min(maxLev,liqPct/(stopPct*2))));
  const cap=S.capital||10000,risk=cap*(S.riskPct||2)/100;
  let volume=risk/(stopPct/100),margin=volume/lev;
  if(margin>cap*0.5){margin=cap*0.5;volume=margin*lev;}
  const maxLoss=volume*stopPct/100;
  const stop=price*(1-dir*stopPct/100),tp=price*(1+dir*tpPct/100);
  const tilt=clamp(((o.score||0)/100)*0.25*((o.conf||50)/60),-0.25,0.25);
  const odds=Analysis&&o.sigmaDaily?Analysis.planOdds({price,stop,tp,sigmaDaily:o.sigmaDaily,days:7,dir,tilt:tilt*dir,n:2000,seed:11}):null;
  return {dir,stopPct,tpPct,stop,tp,lev,margin,volume,maxLoss,odds:odds?{hit:odds.pTp,stopped:odds.pSl,breakEven:odds.breakEven,ev:odds.evR}:null};
}
/* Regelbasierte Entscheidung aus dem Lagebild (Analysis.analyze) */
function ruleVerdict(an,o){
  o=o||{};if(!an)return null;
  const s=an.score,c=an.confidence,p=probs(s,c),why=[];
  let verdict='ABWARTEN';
  if(c<40)why.push(`Sicherheit nur ${c} %, die Signale widersprechen sich`);
  else if(Math.abs(s)<20)why.push(`Kein klares Signal (Score ${s})`);
  else verdict=s>0?'LONG':'SHORT';
  if(verdict!=='ABWARTEN'){
    if(o.macro&&o.macro.hot&&o.macro.hot.length&&c<55){verdict='ABWARTEN';why.push('Politik und Wirtschaft angespannt bei nur mittlerer Sicherheit');}
    else if(an.regime==='unruhig'&&c<50){verdict='ABWARTEN';why.push('Markt ungewöhnlich unruhig bei nur mittlerer Sicherheit');}
  }
  const out={verdict,score:s,conf:c,probs:p,agreement:an.agreement,regime:an.regime,reasons:why,pros:an.pros.slice(0,3).map(f=>f.text),cons:an.cons.slice(0,3).map(f=>f.text),caveats:an.caveats||[],atrPct:an.atrPct,price:o.price,sigmaDaily:an.sigmaDaily,day:an.day,week:an.week};
  if(verdict!=='ABWARTEN')out.plan=plan({verdict,price:o.price,atrPct:an.atrPct,sigmaDaily:an.sigmaDaily,score:s,conf:c,settings:o.settings});
  return out;
}
const clip=(s,n)=>String(s==null?'':s).replace(/\s+/g,' ').trim().slice(0,n);
/* Antwort der KI (Text mit JSON) robust einlesen und auf gueltige Werte begrenzen */
function parseAI(text){
  let t=String(text||'').replace(/```(?:json)?/gi,'');
  const i=t.indexOf('{');if(i<0)return null;
  let depth=0,j=-1,inStr=false,esc=false;
  for(let k=i;k<t.length;k++){const ch=t[k];
    if(inStr){if(esc)esc=false;else if(ch==='\\')esc=true;else if(ch==='"')inStr=false;continue;}
    if(ch==='"')inStr=true;else if(ch==='{')depth++;else if(ch==='}'){depth--;if(depth===0){j=k;break;}}}
  let o=null;
  if(j>=0){try{o=JSON.parse(t.slice(i,j+1));}catch(e){o=null;}}
  if(!o){
    /* Antwort abgeschnitten oder fehlerhaft: alle vollstaendigen Marktobjekte einzeln retten */
    const m=t.indexOf('"maerkte"');if(m<0)return null;
    const arr=t.indexOf('[',m);if(arr<0)return null;
    const list=[];let d=0,st=-1,sq=false,es=false;
    for(let k=arr+1;k<t.length;k++){const ch=t[k];
      if(sq){if(es)es=false;else if(ch==='\\')es=true;else if(ch==='"')sq=false;continue;}
      if(ch==='"')sq=true;else if(ch==='{'){if(d===0)st=k;d++;}else if(ch==='}'){d--;if(d===0&&st>=0){try{list.push(JSON.parse(t.slice(st,k+1)));}catch(e){}st=-1;}}}
    if(!list.length)return null;o={maerkte:list};
  }
  const items={};
  (Array.isArray(o.maerkte)?o.maerkte:[]).forEach(m=>{
    const sym=clip(m&&m.symbol,14).toUpperCase();if(!sym)return;
    let v=String(m.entscheidung||'').toUpperCase().trim();if(!VERDICTS.includes(v))v='ABWARTEN';
    const pr=norm3(+m.hoch||0,+m.seitwaerts||0,+m.runter||0);
    items[sym]={verdict:v,probs:pr,conf:clamp(Math.round(+m.sicherheit||0),0,95),fazit:clip(m.fazit,220),gruende:(Array.isArray(m.gruende)?m.gruende:[]).slice(0,4).map(x=>clip(x,200)),risiken:(Array.isArray(m.risiken)?m.risiken:[]).slice(0,3).map(x=>clip(x,200)),aendert:clip(m.aendert_meinung,220),widerspruch:clip(m.widerspruch,220),position:clip(m.position,200)};
  });
  const g=o.gesamt||{};
  return {items,gesamt:{fazit:clip(g.fazit,400),lage:clip(g.marktlage,40)}};
}
/* Regeln und KI zusammenfuehren: nur bei Uebereinstimmung gibt es ein klares Signal, sonst ABWARTEN */
function merge(rule,ai){
  if(!rule&&!ai)return null;
  if(!ai)return {...rule,source:'regeln',agree:null,fazit:rule.reasons[0]||'',gruende:rule.pros,risiken:rule.cons,aendert:'',widerspruch:''};
  if(!rule)return {verdict:ai.verdict,probs:ai.probs,conf:ai.conf,source:'ki',agree:null,fazit:ai.fazit,gruende:ai.gruende,risiken:ai.risiken,aendert:ai.aendert,widerspruch:ai.widerspruch,reasons:[],caveats:[]};
  const rv=rule.verdict,av=ai.verdict;
  const agree=rv===av?'ja':(rv==='ABWARTEN'||av==='ABWARTEN')?'teilweise':'nein';
  const verdict=agree==='ja'?rv:'ABWARTEN';
  const pr=norm3((rule.probs.up+ai.probs.up)/2,(rule.probs.side+ai.probs.side)/2,(rule.probs.down+ai.probs.down)/2);
  const conf=clamp(Math.round((rule.conf+ai.conf)/2)+(agree==='ja'?5:agree==='teilweise'?-5:-15),10,90);
  const note=agree==='ja'?'':agree==='teilweise'?`Regeln: ${rv}, KI: ${av}. Ohne Einigkeit lieber abwarten.`:`Regeln: ${rv}, KI: ${av}. Die Quellen widersprechen sich direkt.`;
  const out={...rule,verdict,probs:pr,conf,source:'beide',agree,fazit:ai.fazit||(rule.reasons[0]||''),gruende:ai.gruende.length?ai.gruende:rule.pros,risiken:ai.risiken.length?ai.risiken:rule.cons,aendert:ai.aendert,widerspruch:[note,ai.widerspruch&&ai.widerspruch.toLowerCase()!=='keiner'?ai.widerspruch:''].filter(Boolean).join(' '),ruleVerdict:rv,aiVerdict:av};
  if(verdict==='ABWARTEN')delete out.plan;
  else if(!out.plan&&rule.price)out.plan=plan({verdict,price:rule.price,atrPct:rule.atrPct,sigmaDaily:rule.sigmaDaily,score:rule.score,conf,settings:null});
  return out;
}
/* Rat fuer eine offene Position */
function advise(pos,d){
  if(!d)return null;
  const dir=pos.side==='short'?-1:1,pnl=pos.price&&pos.entry?(pos.price/pos.entry-1)*dir*100:null,lev=pos.lev||1;
  const aligned=(dir===1&&d.verdict==='LONG')||(dir===-1&&d.verdict==='SHORT'),against=(dir===1&&d.verdict==='SHORT')||(dir===-1&&d.verdict==='LONG');
  let act,kind;
  if(against&&d.conf>=50){act='Gegen die Analyse: Stop eng nachziehen oder Position verkleinern.';kind='red';}
  else if(against){act='Die Analyse dreht gegen die Position, ist aber unsicher: Stop prüfen, nicht aufstocken.';kind='amber';}
  else if(aligned){act='Passt zur Analyse: halten und den Stop nachziehen. Nicht aus Gier aufstocken.';kind='green';}
  else{act='Analyse neutral: bestehenden Stop halten, nicht aufstocken.';kind='amber';}
  return {text:act,kind,pnlPct:pnl,pnlLevPct:pnl==null?null:pnl*lev};
}
/* Gesamtfazit ueber alle Maerkte */
function overall(list){
  const L=list.filter(x=>x&&x.d);if(!L.length)return null;
  const act=L.filter(x=>x.d.verdict!=='ABWARTEN').sort((a,b)=>b.d.conf-a.d.conf);
  const longs=L.filter(x=>x.d.verdict==='LONG').length,shorts=L.filter(x=>x.d.verdict==='SHORT').length,wait=L.length-longs-shorts;
  const best=act[0]||null,risk=L.filter(x=>x.advice&&x.advice.kind==='red')[0]||null;
  let text;
  if(!act.length)text=`Aktuell kein klares Signal in ${L.length} Märkten. Abwarten ist die Entscheidung.`;
  else text=`${act.length} von ${L.length} Märkten mit Signal: ${act.slice(0,3).map(x=>`${x.sym} ${x.d.verdict==='LONG'?'Long':'Short'} (${x.d.conf} %)`).join(', ')}.`;
  if(risk)text+=` Achtung bei ${risk.sym}: die Analyse läuft gegen deine Position.`;
  return {longs,shorts,wait,best,risk,text};
}
return {setCalibration,probs,plan,ruleVerdict,parseAI,merge,advise,overall,norm3,VERDICTS};
});
