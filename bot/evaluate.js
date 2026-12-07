/* Auswertung der Live-Konten: Kennzahlen mit Spannen, Vergleich mit den Zufalls-Konten, Ampel, Aufteilung, Tagesbericht mit Empfehlung. */
'use strict';
const St=require('./stats');
/* accounts: [{id,name,control,s:Brokerzustand}] */
function evaluate(accounts,o={}){
  const rows=accounts.map(a=>{
    const s=a.s,tr=St.merge(s.closed),sm=St.summarize(tr,{B:o.B||800}),cs=St.curveStats(s.curve,s.start),last=s.curve&&s.curve.length?s.curve[s.curve.length-1][1]:s.cash;
    return {id:a.id,name:a.name,lab:a.lab||'technik',control:!!a.control,n:sm.n,avgR:sm.avgR,ciLo:sm.ciLo==null?null:sm.ciLo,ciHi:sm.ciHi==null?null:sm.ciHi,pf:isFinite(sm.pf)?sm.pf:null,win:sm.win,pnl:sm.pnl,fees:sm.fees,
      ret:(last/s.start-1)*100,dd:cs.dd,sharpe:cs.sharpe,sortino:cs.sortino,calmar:cs.calmar,expectancy:sm.expectancy,by:tr.length?St.breakdown(tr):null,costs:{fees:sm.feesOnly,interest:sm.intSum,slip:sm.slipSum,avgCostR:sm.avgCostR,grossAvgR:sm.avgGrossR},halted:s.halted||null};
  });
  /* Jedes Experiment wird nur mit den eigenen Zufalls-Konten verglichen */
  const labs=[...new Set(rows.map(r=>r.lab))],controlBy={};
  for(const lab of labs){
    const ctl=rows.filter(r=>r.lab===lab&&r.control&&r.n>=3).map(r=>r.avgR).sort((a,b)=>a-b),real=rows.filter(r=>r.lab===lab&&!r.control);
    controlBy[lab]=ctl;
    real.forEach(r=>{r.p=ctl.length>=4?St.pVsControls(r.avgR,ctl):null;});
    const q=St.benjaminiHochberg(real.map(r=>r.p));real.forEach((r,i)=>{r.q=q[i];r.ampel=St.ampel({n:r.n,avgR:r.avgR,ciLo:r.ciLo,ret:r.ret,p:r.p,q:r.q,oosAvgR:null});});
  }
  rows.filter(r=>r.control).forEach(r=>{r.ampel=null;});
  const ctl=controlBy.technik||[];
  return {rows,control:ctl.length?{n:ctl.length,lo:St.quantile(ctl,0.05),mid:St.quantile(ctl,0.5),hi:St.quantile(ctl,0.95)}:null};
}
/* Tagesbericht: kurzer Text und Empfehlung, welche Konten pausiert werden sollten (nur Empfehlung, es wird nichts automatisch abgeschaltet) */
function dailyReport(ev,o={}){
  const f2=n=>(Math.round(n*100)/100).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2}),real=ev.rows.filter(r=>!r.control),lines=[],pause=[],promising=[];
  for(const r of real){
    if(r.n>=30&&r.avgR<0&&r.ampel&&r.ampel.c==='rot')pause.push({id:r.id,name:r.name,why:`${r.n} Trades, im Schnitt ${f2(r.avgR)} R je Trade, nicht besser als Zufall`});
    else if(r.dd>=20)pause.push({id:r.id,name:r.name,why:`Rückgang von ${f2(r.dd)} % – sehr hoch`});
    else if(r.ampel&&r.ampel.c==='gruen')promising.push({id:r.id,name:r.name,why:`${r.n} Trades, ${f2(r.avgR)} R je Trade, Spanne ${f2(r.ciLo)} bis ${f2(r.ciHi)}`});
  }
  const enough=real.filter(r=>r.n>=30).length;
  lines.push(`${real.length} Strategie-Konten, davon ${enough} mit mindestens 30 Trades.`);
  if(ev.control)lines.push(`Zufalls-Konten (${ev.control.n}): Ø ${f2(ev.control.mid)} R je Trade (90 % liegen zwischen ${f2(ev.control.lo)} und ${f2(ev.control.hi)}).`);
  const best=real.filter(r=>r.n>=10).sort((a,b)=>b.avgR-a.avgR)[0],worst=real.filter(r=>r.n>=10).sort((a,b)=>a.avgR-b.avgR)[0];
  if(best)lines.push(`Bestes Konto nach Ø R: ${best.name} (${f2(best.avgR)} R bei ${best.n} Trades).`);
  if(worst&&worst!==best)lines.push(`Schwächstes: ${worst.name} (${f2(worst.avgR)} R bei ${worst.n} Trades).`);
  if(!promising.length)lines.push('Noch keine Strategie ist belastbar besser als Zufall. Das ist bei wenigen Trades normal. Weiter beobachten.');
  return {at:o.now||Date.now(),lines,pause,promising,health:o.health||null};
}
module.exports={evaluate,dailyReport};
