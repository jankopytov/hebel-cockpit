/* Labor-Ansichten im Reiter "Bot": Rangliste mit Ampel, Auswertung (alle Kurven, Rückgang, Aufteilung, Tagesbericht), Rückrechnung, Betrieb.
   Daten: /api/bot (Live-Stand), /api/bot?k=report|replay|search (vom Mac mini gesendet). Nur Anzeige. */
'use strict';
let botView='ueber',botCtl=false,botExp='technik';
const labVariants=snap=>snap.variants.filter(v=>botExp==='all'||(v.lab||'technik')===botExp);const xtra={},xtraAt={},xtraBusy={};
async function loadExtra(k,force){
  if(!srvOk()||xtraBusy[k]||(!force&&Date.now()-(xtraAt[k]||0)<5*60e3))return;xtraBusy[k]=true;
  try{const j=await api('/api/bot?k='+k);xtra[k]=j.snap;xtra[k+'At']=j.at;}catch(e){}
  xtraBusy[k]=false;xtraAt[k]=Date.now();if(tab==='bot')fillBot();
}
const lf=(n,d=2)=>n==null||!isFinite(n)?'–':n.toFixed(d).replace('.',',');
const lfs=(n,d=2)=>n==null||!isFinite(n)?'–':(n>=0?'+':'−')+Math.abs(n).toFixed(d).replace('.',',');
const AMP={gruen:'var(--good)',gelb:'var(--warn)',rot:'var(--bad)'};
const ampel=a=>a?`<span class="amp" style="background:${AMP[a.c]}" title="${esc(a.label+': '+a.why)}"></span>`:'';
const ampTxt=a=>a?`<span class="amp-t" style="color:${AMP[a.c]}">${esc(a.label)}</span>`:'';
/* Spannen-Balken: Mittelwert mit 95-%-Spanne auf einer Achse von -1,5 bis +1,5 R, Nulllinie markiert */
function ciBar(lo,hi,mid){
  const W=150,H=16,X=v=>Math.max(2,Math.min(W-2,(v+1.5)/3*W));
  if(lo==null||hi==null)return `<svg class="ci" viewBox="0 0 ${W} ${H}"><line x1="${X(0)}" x2="${X(0)}" y1="0" y2="${H}" stroke="var(--mute)" stroke-dasharray="2 2"/></svg>`;
  const c=lo>0?'var(--good)':hi<0?'var(--bad)':'var(--mute)';
  return `<svg class="ci" viewBox="0 0 ${W} ${H}" role="img" aria-label="Spanne ${lf(lo)} bis ${lf(hi)} R"><line x1="${X(0)}" x2="${X(0)}" y1="0" y2="${H}" stroke="var(--mute)" stroke-dasharray="2 2"/><line x1="${X(lo)}" x2="${X(hi)}" y1="${H/2}" y2="${H/2}" stroke="${c}" stroke-width="3" stroke-linecap="round"/><circle cx="${X(mid)}" cy="${H/2}" r="4" fill="${c}"/></svg>`;
}
const SUBS=[['ueber','Überblick'],['rang','Rangliste'],['auswertung','Auswertung'],['rueck','Rückrechnung'],['betrieb','Betrieb']];
function labSubnav(){return `<div class="chips lab-sub">${SUBS.map(([k,l])=>`<button class="chip ${botView===k?'on':''}" data-act="botview" data-v="${k}">${l}</button>`).join('')}</div>`;}
function expBar(snap){
  const ex=snap.experiments;if(!ex||!ex.length)return '';
  const cur=ex.find(e=>e.id===botExp);
  const chips=ex.map(e=>`<button class="chip ${botExp===e.id?'on':''}" data-act="botexp" data-v="${esc(e.id)}">${esc(e.kurz||e.name.replace(/ ·.*$/,''))}</button>`).join('')+`<button class="chip ${botExp==='all'?'on':''}" data-act="botexp" data-v="all">Alle</button>`;
  const blk=(t,x)=>x?`<div style="margin:8px 0"><div class="k">${t}</div><p class="small" style="margin:2px 0">${esc(x)}</p></div>`:'';
  const card=cur?`<div class="card" style="margin:0 0 10px"><h2 style="margin:0 0 4px;font-size:17px">${esc(cur.name)}</h2><div class="small" style="margin:4px 0 8px"><span class="pill caution">${esc(cur.status)}</span></div>
    ${blk('Die Frage',cur.frage)}${blk('Was passiert hier?',cur.wie||cur.vorab)}${blk('Woran erkennen wir Erfolg?',cur.erfolg)}${blk('Spielregeln',cur.regeln)}${blk('Stand',cur.stand||cur.ergebnisBisher)}</div>`:'';
  return `<div class="chips lab-sub">${chips}</div>${card}${botExp==='news'?newsCard(snap):''}${botExp==='fazit'?fazitCard(snap):''}${botExp==='grid'?gridCard(snap):''}`;
}
function fazitCard(snap){
  const f=snap.fazitNow;if(!f||!f.length)return '<div class="card small mute" style="margin-bottom:10px">Das Fazit-Konto sendet seinen Stand mit dem nächsten Durchlauf (alle 15 Minuten).</div>';
  return `<div class="card" style="margin:0 0 10px"><div class="k">Aktuelles Fazit, so wie das Konto es sieht</div>${f.map(x=>`<div class="bk"><span><b>${esc(x.base)}</b> <span class="small mute">${ago(x.at)}</span></span><span class="small mute">${x.news?'mit Nachrichten':'ohne Nachrichten'}${x.macro?', Politik':''}${x.ki?' · KI: '+esc(x.ki):''}</span><b class="${x.verdict==='LONG'?'pos':x.verdict==='SHORT'?'neg':'mute'}">${esc(x.verdict)} ${x.conf} %</b></div>`).join('')}
  <p class="small mute" style="margin:6px 0 0">Das Konto steigt bei LONG oder SHORT mit 1,5 % Risiko ein und folgt der Empfehlung bis Stop, Ziel oder Gegen-Empfehlung. Das ist dieselbe Rechnung wie auf der Fazit-Seite (ohne deine Positionen).</p></div>`;
}
function newsCard(snap){
  const n=snap.news;if(!n)return '<div class="card small mute" style="margin-bottom:10px">Das Nachrichten-Labor sendet seinen Stand mit dem nächsten Durchlauf.</div>';
  const H={'15m':'15 Min.','1h':'1 Std.','4h':'4 Std.','24h':'24 Std.'},st=n.study||{horizons:[],byLevel:[]};
  return `<div class="card" style="margin:0 0 10px"><div class="k">Datensammlung: Wie bewegt sich der Kurs nach einer Meldung?</div>
    <div class="pgk"><div><span>Meldungen vermessen</span><b>${n.count}</b><small>${n.watching} werden gerade gemessen</small></div><div><span>Trades ausgelöst</span><b>${n.traded}</b></div></div>
    ${st.horizons.some(h=>h.n)?`<div class="rk rk-h" style="grid-template-columns:minmax(0,1fr) 44px 60px 60px"><span>Nach</span><span>Fälle</span><span>Richtung stimmt</span><span>Ø Bewegung</span></div>
    ${st.horizons.map(h=>`<div class="rk" style="grid-template-columns:minmax(0,1fr) 44px 60px 60px"><span>${H[h.h]}</span><span class="mono">${h.n}</span><span class="mono">${h.hit==null?'–':Math.round(h.hit)+' %'}</span><span class="mono ${bCol(h.avg||0)}">${h.avg==null?'–':lfs(h.avg)+' %'}</span></div>`).join('')}
    <p class="small mute" style="margin:6px 0 0">„Richtung stimmt“: Anteil der Meldungen, nach denen der Kurs in die Richtung der Meldung lief. Um 50 % ist Zufall. „Ø Bewegung“ ist in Richtung der Meldung gerechnet (positiv = die Meldung hatte recht). Erst ab etwa 30 Fällen je Zeile sagt das etwas.</p>`:'<p class="small mute" style="margin:6px 0 0">Noch keine abgeschlossenen Messungen. Das Labor prüft alle 5 Minuten auf neue Meldungen zu den größten Märkten.</p>'}
    ${n.recent&&n.recent.length?`<div class="k" style="margin-top:10px">Letzte Meldungen</div>${n.recent.map(r=>`<div class="bk"><span class="small"><b>${esc(r.sym)}</b> ${esc((r.title||'').slice(0,70))}</span><span class="small mute">${r.score}/100 ${r.dir>0?'▲':r.dir<0?'▼':'•'}</span><b class="small mono">${r.ret&&r.ret['1h']!=null?lfs(r.ret['1h'])+' %':'…'}</b></div>`).join('')}`:''}</div>`;
}
/* ---------- Überblick: das Wichtigste auf einen Blick ---------- */
/* ---------- Test 4: Raster-Konten ---------- */
function gridCard(snap){
  const g=snap.grid||[];if(!g.length)return '<div class="card small mute" style="margin-bottom:10px">Die Raster-Konten senden ihren Stand mit dem nächsten Durchlauf.</div>';
  const hold=g[0].hold;
  return `<div class="card" style="margin:0 0 10px"><div class="k">Zum Vergleich: Gold einfach halten</div><p class="small" style="margin:4px 0 0">Seit Start der Konten: <b class="${bCol(hold||0)}">${hold==null?'–':lfs(hold,2)+' %'}</b>. Das Raster muss in dieser Zeit mehr bringen als nichts zu tun, nach allen Kosten.</p></div>`;
}
function gridHtml(snap){
  const g=snap.grid||[];if(!g.length)return '<div class="card small mute">Noch keine Raster-Konten gemeldet.</div>';
  return g.map(a=>`<div class="card" style="margin:0 0 10px"><div class="lb-row" style="border:0;padding:0;cursor:default;grid-template-columns:minmax(0,1fr) auto"><div class="lb-main"><b>${a.liquidated?'💥 ':''}${esc(a.name)}</b><div class="small mute">${esc(a.desc)}</div></div><div class="lb-r"><b class="mono ${bCol(a.ret)}">${bPct(a.ret,2)}</b><span class="small mute mono">${bEur(a.equity)}</span></div></div>
    ${a.liquidated?`<div class="dc-adv red" style="margin:8px 0">Dieses Konto wurde liquidiert (${ago(a.liqAt)}): Das ganze Spielgeld ist aufgebraucht.</div>`:''}
    ${curveSvg({curve:a.curve,start:a.capital,equity:a.equity})}
    <div class="pgk"><div><span>Größter Rückgang</span><b class="${a.maxDD>=20?'neg':''}">${lf(a.maxDD,1)} %</b></div><div><span>Offene Stufen</span><b>${a.openUnits}</b><small>${bEur(a.maxNotional,0)} größte Position</small></div>
    <div><span>Abgeschlossen</span><b>${a.closed}</b><small>${a.closed?Math.round(a.winRate)+' % im Plus':'noch keine'}</small></div><div><span>Offenes (schwebend)</span><b class="${bCol(a.floating)}">${bEurS(a.floating)}</b><small>noch nicht abgerechnet</small></div>
    <div><span>Gebühren und Zinsen</span><b>${bEur(a.fees+a.interest)}</b></div><div><span>Stufenabstand</span><b>${lf(a.spacingPct,2)} %</b><small>Mitte ${esc(String(Math.round(a.anchor)))}</small></div></div></div>`).join('')+`<p class="small mute" style="margin:6px 2px 12px">Die Trefferquote ist bei einem Raster fast immer 100 %, weil jede Stufe mit kleinem Gewinn schließt. Entscheidend ist der Gesamtstand inklusive der offenen Stufen: Fällt der Kurs lange, kaufen sich offene Verluste an.</p>`;
}
function expSummary(snap,ex){
  if(ex.id==='grid'){const g=snap.grid||[],worst=g.slice().sort((a,b)=>a.ret-b.ret)[0],best=g.slice().sort((a,b)=>b.ret-a.ret)[0],liq=g.filter(a=>a.liquidated).length;
    const days=g.length&&g[0].started?(Date.now()-g[0].started)/864e5:0;
    return {ex,n:Math.min(30,Math.round(days)),trades:g.reduce((a,x)=>a+x.closed,0),open:g.reduce((a,x)=>a+x.openUnits,0),amp:{g:0,y:0,r:0},best:null,cm:null,count:g.length,grid:true,days,txt:g.length?(liq?`${liq} von ${g.length} Konten sind schon liquidiert. `:'')+`Bisher ${lfs(best.ret,1)} % (bestes) bis ${lfs(worst.ret,1)} % (schwächstes). Zum Vergleich Gold einfach halten: ${g[0].hold==null?'–':lfs(g[0].hold,1)+' %'}.`:'Noch keine Daten.',cls:liq?'neg':'mute'};}
  const vs=snap.variants.filter(v=>(v.lab||'technik')===ex.id),real=vs.filter(v=>!v.control),ctl=vs.filter(v=>v.control);
  const n=Math.max(0,...real.map(v=>v.stats.trades)),trades=real.reduce((a,v)=>a+v.stats.trades,0),open=vs.reduce((a,v)=>a+v.positions.length,0);
  const amp={g:0,y:0,r:0};real.forEach(v=>{const c=v.ev&&v.ev.ampel&&v.ev.ampel.c;if(c==='gruen')amp.g++;else if(c==='rot')amp.r++;else amp.y++;});
  const best=real.filter(v=>v.stats.trades>=3).sort((a,b)=>b.stats.avgR-a.stats.avgR)[0];
  const ctlR=ctl.filter(v=>v.stats.trades>0);const cm=ctlR.length?ctlR.reduce((a,v)=>a+v.stats.avgR,0)/ctlR.length:null;
  let txt,cls;
  if(amp.g>0){txt='Mindestens ein Konto ist belastbar besser als Zufall: '+real.filter(v=>v.ev&&v.ev.ampel&&v.ev.ampel.c==='gruen').map(v=>v.name).join(', ')+'.';cls='pos';}
  else if(n<30){txt=`Noch zu früh für ein Urteil: Das aktivste Konto hat erst ${n} von 30 Trades. Bis dahin sagt das Ergebnis nichts aus.`;cls='mute';}
  else if(amp.r>=real.length*0.6){txt='Bisher ist kein Konto besser als Zufall.';cls='neg';}
  else{txt='Gemischtes Bild: Manche Konten sind vorn, aber noch nicht klar besser als Zufall.';cls='mute';}
  return {ex,n,trades,open,amp,best,cm,txt,cls,count:real.length};
}
function viewUeberblick(snap){
  const ex=(snap.experiments||[]).map(e=>expSummary(snap,e)),all=snap.variants,openAll=all.reduce((a,v)=>a+v.positions.length,0);
  const recent=all.flatMap(v=>(v.closed||[]).map(t=>({...t,acc:v.name}))).sort((a,b)=>b.closedAt-a.closedAt).slice(0,5);
  const cards=ex.map(s=>`<div class="card ov" data-act="botexp" data-v="${esc(s.ex.id)}" data-go="rang" tabindex="0" role="button" style="margin:0 0 10px;cursor:pointer">
    <div class="ov-h"><b>${esc(s.ex.name)}</b><span class="small mute">${s.count} Konten</span></div>
    ${s.grid?`<div class="small" style="margin:4px 0">Läuft seit <b>${lf(s.days,1)} Tagen</b>, ${s.trades} Stufen abgeschlossen. Ein Urteil braucht mehrere Wochen und unterschiedliche Marktphasen.</div>`:`<div class="small" style="margin:4px 0">Fortschritt bis zum Urteil (30 Trades): <b>${Math.min(30,s.n)} von 30</b></div>
    <div class="bt-prog"><i style="width:${Math.min(100,Math.round(s.n/30*100))}%"></i></div>`}
    <p style="margin:8px 0 4px" class="${s.cls}">${esc(s.txt)}</p>
    ${s.grid?`<div class="small mute">${s.open} Stufen offen</div>`:`<div class="small mute">Ampel: <b style="color:var(--good)">${s.amp.g} grün</b> · <b style="color:var(--warn)">${s.amp.y} gelb</b> · <b style="color:var(--bad)">${s.amp.r} rot</b> · ${s.trades} Trades gesamt · ${s.open} offen${s.best?` · bisher vorn: ${esc(s.best.name)} (${lfs(s.best.stats.avgR)} R)`:''}${s.cm!=null?` · Zufall im Schnitt ${lfs(s.cm)} R`:''}</div>`}
    <div class="small" style="margin-top:6px;color:var(--accent)">Tippen für Details ›</div></div>`).join('');
  return `${healthLine(snap)?`<div class="card" style="margin:0 0 10px">${healthLine(snap)}<div class="small mute" style="margin-top:4px">Stand ${ago(botAt||snap.at)} · ${snap.variants.length} Spielgeld-Konten laufen, ${openAll} Positionen offen.</div></div>`:''}
    <h2 class="pg-h" style="margin-top:4px">Die drei Tests im Überblick</h2>${cards}
    <h2 class="pg-h">Zuletzt abgeschlossen</h2>${recent.length?`<div class="card" style="padding:4px 14px">${recent.map(t=>`<div class="bt-tr"><div><b>${esc(t.sym.replace('-USDT',''))}</b> <span class="small mute">${t.side==='long'?'Long':'Short'} · ${esc(t.acc)} · ${ago(t.closedAt)}</span></div><b class="mono ${bCol(t.pnl)}">${bEurS(t.pnl)}</b></div>`).join('')}</div>`:'<div class="card small mute">Noch kein Trade abgeschlossen. Das dauert: Stop und Ziel liegen weit genug weg, dass ein Trade meist Stunden bis Tage läuft.</div>'}
    <div class="card small" style="margin:10px 0"><b>So liest du das:</b> Alle Konten handeln mit Spielgeld, nichts davon ist echtes Geld. Ein Konto zählt erst, wenn es nach allen Kosten im Plus ist <b>und</b> die Zufalls-Konten klar schlägt, belegt mit mindestens 30 Trades. Grün = belastbar, gelb = noch unklar, rot = nicht besser als Zufall.</div>`;
}
function labShell(snap){
  let body='';
  if(botView==='ueber')body=viewUeberblick(snap);
  else if(botView==='auswertung'){loadExtra('report');body=viewAuswertung(snap);}
  else if(botView==='rueck'){loadExtra('replay');loadExtra('search');body=viewRueck();}
  else if(botView==='betrieb')body=viewBetrieb(snap);
  else body=botExp==='grid'?gridHtml(snap):labHtml(snap);
  return labSubnav()+(botView==='rang'||botView==='auswertung'?expBar(snap):'')+body;
}
function healthLine(snap){
  const h=snap.health;if(!h)return '';
  const c=h.ok?'green':/Pause/.test(h.label)?'amber':'amber';
  return `<div class="bt-stat" style="margin-top:6px"><span class="bt-dot ${c}"></span><b>Labor ${h.ok?'gesund':esc(h.label)}</b><span class="small mute">· Kurse vor ${h.priceAgeSec==null?'–':h.priceAgeSec+' s'} · Durchlauf vor ${h.scanAgeSec==null?'–':Math.round(h.scanAgeSec/60)+' Min.'}${h.priceFails?` · ${h.priceFails} Abruffehler`:''}</span></div>`;
}
/* ---------- Auswertung ---------- */
const PAL=['#2a78d6','#d0541a','#13a37f','#a143c6','#c9a000','#e0457b','#4f6b8a','#7a8a1f'];
function eqChart(snap){
  const vs=labVariants(snap).filter(v=>v.curve&&v.curve.length>2),real=vs.filter(v=>!v.control).sort((a,b)=>b.ret-a.ret),ctl=vs.filter(v=>v.control);
  if(!real.length)return '<div class="empty">Die Kurven füllen sich in den nächsten Stunden.</div>';
  const show=real.slice(0,5).concat(real.length>7?real.slice(-2):real.slice(5)),W=640,H=240,P={l:44,r:10,t:10,b:22};
  const all=vs.flatMap(v=>v.curve),t0=Math.min(...all.map(x=>x[0])),t1=Math.max(...all.map(x=>x[0])),pc=v=>v.curve.map(x=>[x[0],(x[1]/v.start-1)*100]);
  const ys=vs.flatMap(v=>pc(v).map(x=>x[1])),lo=Math.min(0,...ys),hi=Math.max(0,...ys),rg=(hi-lo)||1,X=t=>P.l+(W-P.l-P.r)*(t-t0)/Math.max(1,t1-t0),Y=y=>P.t+(H-P.t-P.b)*(1-(y-lo)/rg);
  const line=(v,clr,w,op)=>`<polyline fill="none" stroke="${clr}" stroke-width="${w}" opacity="${op}" stroke-linejoin="round" points="${pc(v).map(x=>X(x[0]).toFixed(1)+','+Y(x[1]).toFixed(1)).join(' ')}"/>`;
  const ticks=[lo,0,hi].filter((v,i,a)=>a.indexOf(v)===i).map(v=>`<text x="${P.l-5}" y="${Y(v)+4}" font-size="11" fill="var(--mute)" text-anchor="end">${lfs(v,1)} %</text>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="bt-curve" role="img" aria-label="Alle Konten im Vergleich"><line x1="${P.l}" x2="${W-P.r}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--mute)" stroke-dasharray="4 5" opacity=".7"/>${ticks}
    ${ctl.map(v=>line(v,'var(--mute)',1,0.35)).join('')}${show.map((v,i)=>line(v,PAL[i%PAL.length],2.2,1)).join('')}</svg>
    <div class="leg">${show.map((v,i)=>`<span><i style="background:${PAL[i%PAL.length]}"></i>${esc(v.name)} <b class="${bCol(v.ret)}">${lfs(v.ret,1)} %</b></span>`).join('')}<span><i style="background:var(--mute);opacity:.5"></i>Zufalls-Konten (${ctl.length})</span></div>`;
}
function aggBy(snap,key){
  const m={};labVariants(snap).filter(v=>!v.control&&v.ev&&v.ev.by).forEach(v=>(v.ev.by[key]||[]).forEach(x=>{const o=m[x.k]=m[x.k]||{k:x.k,n:0,sr:0,pnl:0};o.n+=x.n;o.sr+=x.n*x.avgR;o.pnl+=x.pnl;}));
  return Object.values(m).filter(o=>o.n>0).map(o=>({k:o.k,n:o.n,avgR:o.sr/o.n,pnl:o.pnl}));
}
function bkTable(title,rows,map){
  if(!rows.length)return '';
  return `<div class="card" style="margin:10px 0"><div class="k">${title}</div>${rows.map(r=>`<div class="bk"><span>${esc(map?map(r.k):r.k)}</span><span class="mute small">${r.n} Trades</span><b class="mono ${bCol(r.avgR)}">${lfs(r.avgR)} R</b></div>`).join('')}</div>`;
}
function costCard(snap){
  const ci=snap.costInfo||{},rows=labVariants(snap).filter(v=>!v.control&&v.ev&&v.ev.costs&&v.ev.n>=3);
  const tot=rows.reduce((a,v)=>{const c=v.ev.costs;a.n+=v.ev.n;a.f+=c.fees||0;a.i+=c.interest||0;a.s+=c.slip||0;a.cr+=(c.avgCostR||0)*v.ev.n;return a;},{n:0,f:0,i:0,s:0,cr:0});
  const e2=x=>lf(x,2)+' €',pc=n=>n==null?'–':lf(n*100,2)+' %';
  const avg=tot.n?`<div class="pgk" style="margin:6px 0"><div><span>Gebühren je Trade</span><b>${e2(tot.f/tot.n)}</b></div><div><span>Zinsen je Trade</span><b>${e2(tot.i/tot.n)}</b></div><div><span>Schlupf und Spanne je Trade</span><b>${e2(tot.s/tot.n)}</b></div><div><span>Alle Kosten je Trade</span><b>${e2((tot.f+tot.i+tot.s)/tot.n)}</b><small>${lf(tot.cr/tot.n,2)} R</small></div></div>`:'<p class="small mute">Sobald die ersten Trades abgeschlossen sind, steht hier, was sie im Schnitt gekostet haben.</p>';
  const tbl=rows.sort((a,b)=>(b.ev.costs.grossAvgR)-(a.ev.costs.grossAvgR)).slice(0,14).map(v=>{const c=v.ev.costs;return `<div class="rk" style="grid-template-columns:minmax(0,1fr) 62px 62px 62px"><span>${esc(v.name)}</span><span class="mono">${lfs(c.grossAvgR)}</span><span class="mono neg">−${lf(c.avgCostR)}</span><span class="mono ${v.ev.avgR>0?'pos':'neg'}">${lfs(v.ev.avgR)}</span></div>`;}).join('');
  return `<div class="card" style="margin:10px 0"><div class="k">Alle Kosten wie bei echtem Handel auf KuCoin</div>
    <p class="small" style="margin:4px 0">Jeder Spielgeld-Trade zahlt dieselben Kosten, die du bei einem echten Trade hättest. Sie stecken in jedem Ergebnis, das du hier siehst.</p>${avg}
    ${tbl?`<div class="rk rk-h" style="grid-template-columns:minmax(0,1fr) 62px 62px 62px"><span>Konto (Ø R je Trade)</span><span>vor Kosten</span><span>Kosten</span><span>danach</span></div>${tbl}<p class="small mute" style="margin:4px 0 8px">1 R ist der Betrag, den ein Stop kostet. Steht links ein Plus, aber rechts ein Minus, haben die Kosten den Gewinn aufgefressen.</p>`:''}
    <div class="k" style="margin-top:8px">Was eingerechnet ist</div>
    <div class="bk"><span><b>Handelsgebühr</b> ${pc(ci.feeRate)} je Seite</span><span class="small mute">Ein- und Ausstieg</span><b class="small">${ci.source==='dein Konto'?'dein Konto':'Standard'}</b></div>
    <p class="small mute" style="margin:0 0 6px">${ci.source==='dein Konto'?'Von deinem KuCoin-Konto gelesen (deine Stufe, inklusive Rabatte).':'KuCoin-Grundstufe ohne Rabatt (mit KCS-Rabatt oder höherer Stufe ist es weniger). Für Margin gilt dieselbe Gebühr wie im Spot.'}</p>
    <div class="bk"><span><b>Leih-Zinsen</b> ${pc(ci.interestPerDay)} je Tag${ci.interestShortPerDay!=null?` (Short ${pc(ci.interestShortPerDay)})`:''}</span><span class="small mute">auf den geliehenen Teil</span><b class="small">${ci.source==='dein Konto'?'dein Konto':'geschätzt'}</b></div>
    <p class="small mute" style="margin:0 0 6px">${ci.source==='dein Konto'?'Aktueller Satz von KuCoin (alle 6 Stunden neu gelesen). Er schwankt stündlich, das Labor rechnet mit dem letzten Stand.':'KuCoin rechnet stündlich mit schwankenden Sätzen, die genauen Werte gibt es nur mit Konto. Die Schätzung ist eher zu hoch angesetzt, also vorsichtig. Mit einem Nur-Lese-Schlüssel rechnet das Labor mit den echten Sätzen (Anleitung in bot/README.md).'}</p>
    <div class="bk"><span><b>Spanne und Schlupf</b></span><span class="small mute">echte Spanne je Markt, wächst mit der Ordergröße</span><b class="small">Modell</b></div>
    <p class="small mute" style="margin:0 0 6px">Stop-Orders laufen als Markt-Order mit Schlupf, bei Kurslücken zum Eröffnungskurs. Ziele sind Limit-Orders ohne Schlupf.</p>
    <div class="bk"><span><b>Liquidation</b></span><span class="small mute">${esc(ci.liq||'')}</span><b class="small">vorsichtig</b></div>
    <p class="small mute" style="margin:0 0 6px">Bei Liquidation ist der ganze Einsatz weg (KuCoin gibt manchmal einen Rest zurück, abzüglich einer Liquidationsgebühr).</p>
    <div class="k" style="margin-top:6px">Nicht eingerechnet</div>
    <p class="small mute" style="margin:2px 0 0">Steuern, Ein- und Auszahlungsgebühren, abgelehnte oder nur teilweise ausgeführte Orders, Börsen-Ausfälle. Mindestgrößen und Leihbarkeit prüft der Probemodus, aber nur als Hinweis. Prüfe vor echtem Geld deine Gebührenstufe und die aktuellen Zinssätze direkt bei KuCoin.</p></div>`;
}
function viewAuswertung(snap){
  if(botExp==='grid')return gridHtml(snap);
  const real=labVariants(snap).filter(v=>!v.control&&v.ev),rep=xtra.report;
  const risk=real.filter(v=>v.stats.trades>=3).sort((a,b)=>(b.ev.sharpe==null?-9:b.ev.sharpe)-(a.ev.sharpe==null?-9:a.ev.sharpe));
  const mk=aggBy(snap,'market').sort((a,b)=>b.avgR-a.avgR);
  return `<div class="card"><div class="k">Alle Konten in einem Bild (Ergebnis in %)</div>${eqChart(snap)}</div>
  ${costCard(snap)}
  ${rep?`<div class="card" style="margin:10px 0"><div class="k">Tagesbericht · ${ago(rep.at)}</div>${rep.lines.map(l=>`<p class="small" style="margin:4px 0">${esc(l)}</p>`).join('')}
    ${rep.pause&&rep.pause.length?`<div class="dc-adv red" style="margin-top:8px"><b>Empfehlung: pausieren</b>${rep.pause.map(p=>`<div class="small">· ${esc(p.name)}: ${esc(p.why)}</div>`).join('')}</div>`:''}
    ${rep.promising&&rep.promising.length?`<div class="dc-adv green" style="margin-top:8px"><b>Sieht belastbar aus</b>${rep.promising.map(p=>`<div class="small">· ${esc(p.name)}: ${esc(p.why)}</div>`).join('')}</div>`:''}</div>`:'<div class="card small mute" style="margin:10px 0">Der Tagesbericht kommt, sobald das Labor ihn gesendet hat (alle 6 Stunden).</div>'}
  <div class="card" style="margin:10px 0"><div class="k">Risiko je Konto</div><div class="small mute" style="margin-bottom:6px">Rückgang = größter Verlust vom Höchststand. Sharpe und Sortino: Ertrag im Verhältnis zur Schwankung (über 1 ist gut, erst nach Wochen aussagekräftig). Calmar: Ertrag im Verhältnis zum Rückgang.</div>
    <div class="rk rk-h"><span>Konto</span><span>Rückg.</span><span>Sharpe</span><span>Sortino</span><span>Calmar</span></div>
    ${risk.map(v=>`<div class="rk"><span>${esc(v.name)}</span><span class="mono ${v.ev.dd>=15?'neg':''}">${lf(v.ev.dd,1)} %</span><span class="mono">${lf(v.ev.sharpe,1)}</span><span class="mono">${lf(v.ev.sortino,1)}</span><span class="mono">${lf(v.ev.calmar,1)}</span></div>`).join('')||'<div class="small mute">Noch zu wenige Daten.</div>'}</div>
  <p class="small mute" style="margin:4px 2px">Aufteilung über alle Strategie-Konten zusammen (Ø Ergebnis je Trade in R):</p>
  ${bkTable('Nach Richtung',aggBy(snap,'side'),k=>k==='long'?'Long':'Short')}${bkTable('Nach Tageszeit (UTC)',aggBy(snap,'hour'))}${bkTable('Nach Ausstiegsgrund',aggBy(snap,'reason'),k=>({tp:'Ziel erreicht',stop:'Stop',breakeven:'Stop auf Einstieg',liq:'Liquidation',teil:'Teilgewinn',zeit:'Zeitausstieg',umkehr:'Gegensignal',notbremse:'Notbremse'}[k]||k))}
  ${bkTable('Beste Märkte',mk.slice(0,4))}${bkTable('Schwächste Märkte',mk.slice(-4).reverse())}`;
}
/* ---------- Rückrechnung ---------- */
function viewRueck(){
  const r=xtra.replay,s=xtra.search;
  if(!r)return `<div class="card"><h2>Rückrechnung</h2><p class="small mute" style="margin:0">${xtraAt.replay?'Noch keine Rückrechnung gesendet.':'Lade …'} Auf dem Mac mini starten mit <span class="mono">cd ~/Projekte/trading/bot &amp;&amp; node replay.js</span>. Das spielt alle Strategien auf den echten Kursen der letzten sechs Monate durch (dauert etwa 10 Minuten).</p></div>`;
  const p=r.period,d=t=>new Date(t).toLocaleDateString('de-DE',{day:'2-digit',month:'2-digit',year:'2-digit'}),c=r.control;
  const rows=r.variants.slice().sort((a,b)=>(b.avgR)-(a.avgR));
  return `<div class="card"><div class="k">Rückrechnung · ${d(p.from)} bis ${d(p.to)} · ${r.markets} Märkte</div>
    <div class="pgk"><div><span>Zeitraum</span><b>${p.days} Tage</b><small>gesendet ${ago(r.at)}</small></div><div><span>Bitcoin einfach gehalten</span><b class="${bCol(r.btcRet||0)}">${r.btcRet==null?'–':lfs(r.btcRet,1)+' %'}</b></div>
    <div><span>Zufalls-Konten (${c.n})</span><b>${lfs(c.avgR.mid)} R</b><small>90 % zwischen ${lfs(c.avgR.lo)} und ${lfs(c.avgR.hi)}</small></div><div><span>Ergebnis der Zufalls-Konten</span><b>${lfs(c.ret.lo,0)} bis ${lfs(c.ret.hi,0)} %</b></div></div>
    <p class="small mute" style="margin:6px 0 0">Eingerechnet: Gebühren, Zinsen, echte Geld-Brief-Spanne, größenabhängiger Schlupf, ${p.delayMin} Minuten Verzögerung bis zum Einstieg, KuCoin-Liquidation, Leihbarkeit (${r.blockedBorrow&&r.blockedBorrow.length?r.blockedBorrow.length+' Märkte ohne Short':'alle Märkte leihbar'}). „Übung“ ist die erste Zeit, „Test“ der spätere Teil, der nie zum Einstellen diente.</p></div>
  <div class="rp-h small mute"><span>Konto · Ø R mit 95-%-Spanne</span><span>Übung / Test</span></div>
  ${rows.map(v=>`<div class="rp"><div class="rp-a"><b>${ampel(v.ampel)}${esc(v.name)}</b> ${ampTxt(v.ampel)}<div class="small mute">${v.n} Trades · Ergebnis ${lfs(v.ret,1)} % · Rückgang ${lf(v.dd,1)} %${v.sharpe!=null?' · Sharpe '+lf(v.sharpe,1):''}</div>
    <div class="small mute">${esc(v.ampel?v.ampel.why:'')}</div></div>
    <div class="rp-b">${ciBar(v.ciLo,v.ciHi,v.avgR)}<div class="small mono"><b>${lfs(v.avgR)} R</b><div class="mute">${lfs(v.retIs,1)} % / <span class="${bCol(v.retOos)}">${lfs(v.retOos,1)} %</span></div></div></div></div>`).join('')}
  ${s?viewSearch(s):''}
  <p class="small mute" style="margin:12px 2px">Ampel: <b style="color:var(--good)">belastbar</b> = Gewinn nach allen Kosten, 95-%-Spanne über null, klar besser als die Zufalls-Konten (nach Korrektur für die vielen gleichzeitigen Tests) und im Testzeitraum ebenfalls im Plus. <b style="color:var(--warn)">unsicher</b> = zu wenige Trades oder eine Bedingung fehlt. <b style="color:var(--bad)">Zufall</b> = kein Gewinn oder nicht besser als Zufall. Die Vergangenheit sagt nichts Sicheres über die Zukunft. Keine Anlageberatung.</p>`;
}
function viewSearch(s){
  const d=t=>new Date(t).toLocaleDateString('de-DE',{day:'2-digit',month:'2-digit'}),k=c=>c?`${c.minConf} % / Stop ${c.stopAtr} / Ziel ${c.rr}:1`:'–';
  return `<h2 class="pg-h">Einstellungen prüfen (Vorwärts-Test)</h2><div class="card"><p class="small" style="margin:0 0 8px">${esc(s.verdict)}</p>
    ${s.folds.map(f=>`<div class="bk"><span class="small">Üben ${d(f.trainFrom)}–${d(f.trainTo)}: <b>${k(f.chosen)}</b></span><span class="small mute">Test ${f.chosen?f.testN+' Trades':'–'}</span><b class="mono ${bCol(f.testAvgR||0)}">${f.chosen?lfs(f.testAvgR)+' R':'–'}</b></div>`).join('')}
    <p class="small mute" style="margin:8px 0 0">Ø im Test mit gewählter Einstellung: <b>${lfs(s.oosChosen)} R</b> · alle Einstellungen im Schnitt: <b>${lfs(s.oosAll)} R</b>.${s.robust&&s.robust[0]?` Stabilste Gegend im Raster: ${k(s.robust[0].c)} (${lfs(s.robust[0].avgR)} R, mit Nachbarn ${lfs(s.robust[0].around)} R).`:''}</p></div>`;
}
/* ---------- Betrieb ---------- */
function viewBetrieb(snap){
  const h=snap.health,a=snap.ai,dr=snap.dry;
  return `<div class="card"><div class="k">Zustand des Labors</div>${h?`${healthLine(snap)}<div class="pgk"><div><span>Läuft seit</span><b>${h.uptimeH<48?lf(h.uptimeH,1)+' Std.':lf(h.uptimeH/24,1)+' Tage'}</b></div><div><span>Kurs-Abruffehler</span><b>${h.priceFails}</b><small>in Folge</small></div><div><span>Unplausible Kurse</span><b>${h.anomalies}</b><small>abgewiesen</small></div><div><span>Durchlauf-Fehler</span><b>${h.scanFails}</b></div></div>
    ${h.errors&&h.errors.length?`<div class="small mute">Letzte Hinweise:${h.errors.map(e=>`<div>· ${ago(e[0])}: ${esc(e[1])}</div>`).join('')}</div>`:'<div class="small mute">Keine Fehler gemeldet.</div>'}`:'<div class="small mute">Noch keine Angaben (das Labor sendet sie mit dem nächsten Stand).</div>'}
    <p class="small mute" style="margin:8px 0 0">Bei veralteten Kursen oder wiederholten Abruffehlern steigt das Labor nirgends neu ein, offene Positionen werden weiter überwacht. Kurssprünge über 25 % werden erst nach drei Bestätigungen geglaubt. Not-Aus: Datei <span class="mono">bot/data/STOP</span> anlegen. Täglich eine Sicherung des Standes, jeder Trade zusätzlich in <span class="mono">trades.jsonl</span>.</p></div>
  <div class="card" style="margin:10px 0"><div class="k">KI-Konto</div>${a?`<div class="pgk"><div><span>Heute ausgegeben</span><b>${lf(a.spent,3)} €</b><small>Budget ${lf(a.budget,2)} €</small></div><div><span>Fragen heute</span><b>${a.calls}</b><small>von höchstens ${a.maxCalls}</small></div><div><span>Gesamt</span><b>${lf(a.total,2)} €</b><small>${a.totalCalls} Fragen</small></div><div><span>Wissensdatei</span><b>${a.knowledge?'aktiv':'leer'}</b><small>bot/wissen.md</small></div></div>
    ${(a.log||[]).map(l=>`<div class="bk"><span class="small">${ago(l.t)} · <b>${esc(l.sym)}</b></span><span class="small mute">Regeln ${esc(l.rule)} / KI ${esc(l.ai||'?')}</span><b class="small">${esc(l.final)}</b></div>`).join('')}`:'<div class="small mute">Noch keine Angaben.</div>'}
    <p class="small mute" style="margin:8px 0 0">Die Regeln liefern Kandidaten, die KI prüft sie mit deinem Wissen aus <span class="mono">bot/wissen.md</span>. Ist das Tagesbudget aufgebraucht, fragt das Konto nicht mehr und steigt nicht ein. Kosten sind geschätzt.</p></div>
  <div class="card" style="margin:10px 0"><div class="k">Laufende Trefferprüfung der Prognosen</div>${snap.calibLive?`<div class="small mute" style="margin-bottom:6px">${snap.calibLive.n} Prognosen sind schon gegen den echten Kurs geprüft, ${snap.calibLive.open} warten noch auf ihr Ergebnis.</div>${Object.entries(snap.calibLive.h).map(([h,e])=>e.cov80==null?`<div class="bk"><span>${h} Tag${h>1?'e':''}</span><span class="small mute">${e.n||0} Fälle, noch zu wenig</span><b class="mono mute">–</b></div>`:`<div class="bk"><span>${h} Tag${h>1?'e':''}</span><span class="small mute">80 %-Bereich trifft · Tendenz-Treffer ${e.hit==null?'–':Math.round(e.hit*100)+' %'}</span><b class="mono ${Math.abs(e.cov80-0.8)<0.05?'pos':'neg'}">${Math.round(e.cov80*100)} %</b></div>`).join('')}`:'<div class="small mute">Das Labor hält jede Stunde die Prognosen aller Märkte fest und prüft sie nach 1 und 3 Tagen. Die ersten Ergebnisse kommen morgen.</div>'}
    <p class="small mute" style="margin:6px 0 0">Das ist die Prüfung in Echtzeit. Sie ergänzt die Prüfung auf den letzten 180 Tagen (Szenarien-Seite, ganz unten).</p></div>
  <div class="card"><div class="k">Probemodus für echte Orders</div>${dr?`<p class="small" style="margin:0">${dr.n} Aufträge berechnet, <b>${dr.sent} gesendet</b>${dr.bad?`, bei ${dr.bad} wäre die Börse auf Probleme gestoßen (z. B. Mindestmenge)`:''}.</p>`:'<p class="small mute" style="margin:0">Noch nichts berechnet.</p>'}
    <p class="small mute" style="margin:8px 0 0">Das Labor rechnet für das Konto „Aktiv“ aus, welche Aufträge bei KuCoin nötig wären, und prüft sie auf Mindestgröße, Leihbarkeit und Hebel. Es werden <b>keine</b> Aufträge gesendet, es gibt keine Schlüssel und keine Verbindung zu einem Börsenkonto. Das ist nur Vorbereitung für später.</p></div>`;
}
