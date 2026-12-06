#!/usr/bin/env node
/* Bericht: node report.js          zeigt die Kennzahlen im Terminal
           node report.js --html    schreibt data/report.html (Kurve und Tabellen, im Browser oeffnen) */
'use strict';
const fs=require('fs'),path=require('path');
const DATA=path.join(__dirname,'data');
function load(){try{return JSON.parse(fs.readFileSync(path.join(DATA,'state.json'),'utf8'));}catch(e){return null;}}
const f2=n=>(Math.round(n*100)/100).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2});
function stats(s){
  const c=s.closed,wins=c.filter(t=>t.pnl>0),loss=c.filter(t=>t.pnl<=0);
  const sum=a=>a.reduce((x,t)=>x+t.pnl,0),gw=sum(wins),gl=-sum(loss);
  let peak=s.start,dd=0;(s.curve||[]).forEach(([,e])=>{if(e>peak)peak=e;dd=Math.max(dd,(peak-e)/peak*100);});
  const last=(s.curve&&s.curve.length)?s.curve[s.curve.length-1][1]:s.cash;
  return {equity:last,ret:(last/s.start-1)*100,trades:c.length,win:c.length?wins.length/c.length*100:0,avgR:c.length?c.reduce((a,t)=>a+(t.r||0),0)/c.length:0,
    pf:gl>0?gw/gl:(gw>0?Infinity:0),fees:c.reduce((a,t)=>a+t.fees+t.interest,0),dd,best:c.length?Math.max(...c.map(t=>t.pnl)):0,worst:c.length?Math.min(...c.map(t=>t.pnl)):0};
}
function text(s){
  const st=stats(s),days=(Date.now()-s.created)/864e5;
  const L=[`Konto: ${f2(st.equity)} € (Start ${f2(s.start)} €, ${st.ret>=0?'+':''}${f2(st.ret)} %) nach ${f2(days)} Tagen`,
    `Trades: ${st.trades} · Trefferquote ${f2(st.win)} % · Ø Ergebnis ${f2(st.avgR)} R · Profitfaktor ${isFinite(st.pf)?f2(st.pf):'∞'}`,
    `Gebühren und Zinsen gesamt: ${f2(st.fees)} € · größter Rückgang: ${f2(st.dd)} % · bester/schlechtester Trade: ${f2(st.best)} € / ${f2(st.worst)} €`];
  if(s.halted)L.push('ACHTUNG: '+s.halted);
  L.push('',`Offene Positionen: ${s.positions.length}`);
  s.positions.forEach(p=>L.push(`  ${p.sym} ${p.side==='long'?'Long':'Short'} ${p.lev}x, Einsatz ${f2(p.margin)} €, Einstieg ${p.entry.toPrecision(6)}, Stop ${p.stop.toPrecision(6)}, Ziel ${p.tp.toPrecision(6)}${p.be?' (Stop auf Einstieg gezogen)':''}`));
  L.push('','Letzte Trades:');
  s.closed.slice(-10).reverse().forEach(t=>L.push(`  ${new Date(t.closedAt).toLocaleString('de-DE',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}  ${t.sym} ${t.side==='long'?'Long':'Short'} ${t.lev}x  ${t.pnl>=0?'+':''}${f2(t.pnl)} €  (${t.reason}, ${t.r==null?'':f2(t.r)+' R'})`));
  if(!s.closed.length)L.push('  noch keine');
  L.push('','Hinweis: Papiermodus mit virtuellem Geld. Eine kurze Laufzeit sagt wenig aus; erst ab etwa 30 Trades über mehrere Wochen wird das Bild belastbar.');
  return L.join('\n');
}
function html(s){
  const st=stats(s),c=s.curve||[],W=720,H=240,P=30;let svg='';
  if(c.length>1){const t0=c[0][0],t1=c[c.length-1][0],lo=Math.min(s.start,...c.map(x=>x[1]))*0.995,hi=Math.max(s.start,...c.map(x=>x[1]))*1.005;
    const X=t=>P+(W-2*P)*(t-t0)/Math.max(1,t1-t0),Y=v=>P/2+(H-P)*(1-(v-lo)/Math.max(1e-9,hi-lo));
    svg=`<svg viewBox="0 0 ${W} ${H}" width="100%"><line x1="${P}" x2="${W-P}" y1="${Y(s.start)}" y2="${Y(s.start)}" stroke="#999" stroke-dasharray="4"/><polyline fill="none" stroke="#0a7" stroke-width="2" points="${c.filter((_,i)=>i%Math.ceil(c.length/600)===0||i===c.length-1).map(x=>X(x[0]).toFixed(1)+','+Y(x[1]).toFixed(1)).join(' ')}"/><text x="${P}" y="14" font-size="12">${f2(hi)} €</text><text x="${P}" y="${H-4}" font-size="12">${f2(lo)} €</text></svg>`;}
  const rows=s.closed.slice().reverse().map(t=>`<tr><td>${new Date(t.closedAt).toLocaleString('de-DE')}</td><td>${t.sym}</td><td>${t.side==='long'?'Long':'Short'} ${t.lev}x</td><td>${t.reason}</td><td style="text-align:right;color:${t.pnl>=0?'#0a7':'#c33'}">${t.pnl>=0?'+':''}${f2(t.pnl)} €</td></tr>`).join('');
  return `<!doctype html><meta charset="utf-8"><title>Bot-Bericht</title><body style="font:15px system-ui;max-width:760px;margin:20px auto;padding:0 12px"><h1>Bot-Bericht (Papiermodus)</h1><pre style="white-space:pre-wrap">${text(s).replace(/</g,'&lt;')}</pre>${svg}<h2>Alle Trades</h2><table style="width:100%;border-collapse:collapse" cellpadding="6">${rows||'<tr><td>noch keine</td></tr>'}</table></body>`;
}
if(require.main===module){
  const s=load();if(!s){console.log('Noch kein Stand vorhanden. Starte zuerst: node bot.js');process.exit(0);}
  if(process.argv.includes('--html')){fs.writeFileSync(path.join(DATA,'report.html'),html(s));console.log('Geschrieben: '+path.join(DATA,'report.html'));}
  else console.log(text(s));
}
module.exports={stats,text,html};
