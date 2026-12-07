/* Desk: fasst je Favorit Zustand (Regime), Empfehlung, Kosten und Pruefliste zusammen. Reine Funktionen (Browser und Node).
   Wichtig: Das Regime BESCHREIBT, wie sich der Kurs gerade verhaelt. Es sagt nichts voraus. Die eigene Trefferpruefung der App
   hat gezeigt, dass die Richtung nicht verlaesslich vorhersagbar ist; deshalb steht die Empfehlung immer als Hinweis da. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.Desk=factory();})(typeof self!=='undefined'?self:this,function(){
'use strict';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const REG={
  up:{key:'up',label:'Trend nach oben',short:'Aufwärts',hint:'Mehrere Zeitebenen steigen. Mit nachgezogenem Stop lassen sich Gewinne sichern.'},
  down:{key:'down',label:'Trend nach unten',short:'Abwärts',hint:'Mehrere Zeitebenen fallen. Nachkaufen gegen den Trend ist riskant.'},
  chop:{key:'chop',label:'Seitwärts',short:'Seitwärts',hint:'Der Kurs pendelt hin und her. Trendregeln geben hier oft Fehlsignale.'},
  squeeze:{key:'squeeze',label:'Ruhe vor dem Ausbruch',short:'Enge Spanne',hint:'Die Schwankung ist klein geworden. Ein Ausbruch ist möglich, die Richtung bleibt offen.'},
  wild:{key:'wild',label:'Unruhig',short:'Unruhig',hint:'Der Kurs schwankt stark. Kleinere Einsätze und weitere Stops sind üblich.'}
};
/* Zustand aus der Analyse (Analysis.analyze): Zeitebenen-Scores, Einigkeit, Schwankungsklasse */
function regimeOf(an){
  if(!an||!an.tf||!an.tf.length)return null;
  const tf=an.tf,n=tf.length,s=an.score||0,ag=an.agreement||0;
  const up=tf.filter(t=>t.score>=15).length,down=tf.filter(t=>t.score<=-15).length,flat=n-up-down;
  const shares={up:Math.round(up/n*100),down:Math.round(down/n*100),flat:Math.round(flat/n*100)};
  let key='chop';
  if(s>=25&&up>=Math.ceil(n/2))key='up';
  else if(s<=-25&&down>=Math.ceil(n/2))key='down';
  else if(Math.abs(s)<25&&an.regime==='ruhig')key='squeeze';
  else if(an.regime==='unruhig'&&Math.abs(s)<40)key='wild';
  const strength=key==='up'||key==='down'?clamp(Math.round((Math.abs(s)+ag)/2),0,100):key==='chop'?clamp(100-Math.abs(s)*2,0,100):50;
  return {...REG[key],shares,strength,cells:tf.map(t=>({name:t.name||t.iv,score:t.score}))};
}
/* Kosten einer Hin- und Rueckfahrt in Prozent des Handelswerts. spreadPct ist je Seite geschaetzt. */
function costs(opt){
  const S=opt.settings||{},fee=(+S.feeOpen||0)+(+S.feeClose||0),spread=2*(opt.spreadPct!=null?opt.spreadPct:0.03);
  const roundTrip=+(fee+spread).toFixed(3),sig=opt.sigmaDaily?opt.sigmaDaily*100:null,lev=Math.max(1,opt.lev||1);
  return {roundTrip,onMargin:+(roundTrip*lev).toFixed(2),ofDay:sig?Math.round(roundTrip/sig*100):null,lev};
}
/* Pruefliste: sechs einfache Fragen. Sie zeigt, wie gut die Signale zusammenpassen, nicht ob der Kurs steigt. */
function checklist(d,cost){
  if(!d)return [];
  const ok=(id,text,pass,detail)=>({id,text,pass:!!pass,detail:detail||''});
  const odds=d.plan&&d.plan.odds;
  return [
    ok('einig','Regeln und KI sind einig',d.agree==='ja',d.agree==='nein'?'widersprechen sich':d.agree==='teilweise'?'nur teilweise':d.source==='regeln'?'KI noch nicht gefragt':''),
    ok('sicher','Sicherheit mindestens 60 %',d.conf>=60,d.conf+' %'),
    ok('zeit','Zeitebenen sind sich einig (ab 60 %)',d.agreement>=60,d.agreement+' %'),
    ok('kosten','Kosten unter 25 % der typischen Tagesbewegung',cost&&cost.ofDay!=null&&cost.ofDay<25,cost&&cost.ofDay!=null?cost.ofDay+' %':'unbekannt'),
    ok('chance','Ziel kommt öfter als nötig vor dem Stop',odds&&odds.hit>odds.breakEven+3,odds?Math.round(odds.hit)+' % statt nötig '+Math.round(odds.breakEven)+' %':'kein Plan'),
    ok('ruhig','Keine Warnhinweise',!(d.caveats&&d.caveats.length),d.caveats&&d.caveats.length?d.caveats.length+' Hinweis'+(d.caveats.length>1?'e':''):'')
  ];
}
/* Empfehlung in Klartext. Immer als Hinweis formuliert, nie als Zusage. */
function recommend(d,checks,reg){
  if(!d)return null;
  const pass=checks.filter(c=>c.pass).length,total=checks.length||6;
  const v=d.verdict;
  let level,head,why=[];
  if(v==='ABWARTEN'){
    level='wait';head='Abwarten';
    const fails=checks.filter(c=>!c.pass).slice(0,2).map(c=>c.text.toLowerCase());
    why.push(d.conf<40?'Die Signale widersprechen sich.':'Kein ausreichend klares Bild.');
    if(fails.length)why.push('Offen: '+fails.join('; ')+'.');
  }else{
    const dir=v==='LONG'?'Long (auf steigende Kurse)':'Short (auf fallende Kurse)';
    if(d.agree==='nein'){level='wait';head='Lieber abwarten';why.push(dir+' wäre möglich, aber Regeln und KI widersprechen sich.');}
    else if(pass>=5){level='klar';head=dir+': klarer Hinweis';}
    else if(pass>=3){level='schwach';head=dir+': nur schwacher Hinweis';}
    else{level='wait';head='Lieber abwarten';why.push(dir+' wäre möglich, aber nur '+pass+' von '+total+' Prüfpunkten stimmen.');}
    if(level!=='wait'&&reg)why.push('Zustand: '+reg.label+'.');
    if(level!=='wait')why.push(pass+' von '+total+' Prüfpunkten erfüllt.');
  }
  return {level,head,why,pass,total};
}
/* Rangfolge: erst echte Hinweise, dann nach Prueflistenpunkten, dann Sicherheit */
function rank(a,b){
  const ra=a.rec?(a.rec.level==='klar'?3:a.rec.level==='schwach'?2:a.rec.level==='wait'&&a.d&&a.d.verdict!=='ABWARTEN'?1:0):-1;
  const rb=b.rec?(b.rec.level==='klar'?3:b.rec.level==='schwach'?2:b.rec.level==='wait'&&b.d&&b.d.verdict!=='ABWARTEN'?1:0):-1;
  return rb-ra||((b.rec&&b.rec.pass)||0)-((a.rec&&a.rec.pass)||0)||((b.d&&b.d.conf)||0)-((a.d&&a.d.conf)||0);
}
/* Entscheidungsband: nur Aenderungen festhalten (neuer Zustand oder neue Empfehlung je Markt) */
function tapeUpdate(tape,items,now,max){
  tape=Array.isArray(tape)?tape.slice():[];max=max||40;
  const last={};tape.forEach(t=>{last[t.sym]=t;});
  items.forEach(it=>{
    if(!it||!it.d)return;
    const key=it.d.verdict+'|'+(it.reg?it.reg.key:'-')+'|'+(it.rec?it.rec.level:'-'),l=last[it.sym];
    if(l&&l.key===key)return;
    tape.push({t:now,sym:it.sym,key,verdict:it.d.verdict,reg:it.reg?it.reg.label:'',level:it.rec?it.rec.level:'',conf:it.d.conf,pass:it.rec?it.rec.pass:null});
    last[it.sym]=tape[tape.length-1];
  });
  return tape.slice(-max);
}
return {REG,regimeOf,costs,checklist,recommend,rank,tapeUpdate};
});
