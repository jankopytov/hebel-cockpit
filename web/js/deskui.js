/* Desk-Ansicht: alle Favoriten auf einen Blick mit Zustand, Empfehlung, Pruefliste, Kosten und Entscheidungsband.
   Rechenlogik steht in desk.js. Hier nur die Anzeige. */
'use strict';
const DK_TAPE='hebel-desk-tape';
function dkTapeLoad(){try{return JSON.parse(localStorage.getItem(DK_TAPE)||'[]')||[];}catch(e){return [];}}
function dkTapeSave(t){try{localStorage.setItem(DK_TAPE,JSON.stringify(t));}catch(e){}}
const dkView=()=>(state.ui&&state.ui.dv)||'desk';
const dkOpen=new Set();
document.addEventListener('toggle',e=>{const t=e.target;if(t&&t.classList&&t.classList.contains('dk-row')){const k=t.dataset.sym;if(t.open)dkOpen.add(k);else dkOpen.delete(k);}},true);
function deskToggle(){
  const v=dkView();
  return `<div class="dk-tog" role="group" aria-label="Ansicht"><button class="${v==='desk'?'on':''}" data-act="deskview" data-v="desk">Desk</button><button class="${v==='cards'?'on':''}" data-act="deskview" data-v="cards">Karten</button></div>`;
}
function dkItem(e){
  const r=e.r,reg=r&&r.an?Desk.regimeOf(r.an):null,d=e.d;
  const spread=isStock(e.sym)?0.03:0.05;
  const cost=d?Desk.costs({settings:state.s,spreadPct:spread,sigmaDaily:r&&r.an?r.an.sigmaDaily:null,lev:d.plan?d.plan.lev:1}):null;
  const checks=d?Desk.checklist(d,cost):[],rec=d?Desk.recommend(d,checks,reg):null;
  return {sym:e.sym,e,d,reg,cost,checks,rec};
}
const dkChip=rec=>!rec?'':`<span class="dk-rec r-${rec.level}">${rec.level==='klar'?'Klarer Hinweis':rec.level==='schwach'?'Schwacher Hinweis':'Abwarten'}</span>`;
const dkSide=d=>!d?'':`<span class="vchip vc-${vcls(d.verdict)} dk-v">${VTXT[d.verdict][0]}</span>`;
function dkCells(reg){
  if(!reg)return '';
  return `<span class="dk-cells" title="Zeitebenen">${reg.cells.map(c=>{const a=Math.min(1,Math.abs(c.score)/60);return `<i style="background:var(${c.score>=15?'--good':c.score<=-15?'--bad':'--mute'});opacity:${(0.25+0.75*a).toFixed(2)}" title="${esc(c.name)}: ${c.score>0?'+':''}${c.score}"></i>`;}).join('')}</span>`;
}
function dkDetail(it,ranked){
  const {d,e,reg,cost,checks,rec}=it,price=priceOf(it.sym);
  const top=ranked.find(n=>n.syms&&n.syms.includes(it.sym)),nw=e.r&&e.r.inp&&e.r.inp.news;
  const p=d.plan,li=a=>a&&a.length?`<ul>${a.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:'<div class="mute small">–</div>';
  const adv=e.adviceTop?`<div class="dc-adv ${e.adviceTop.kind}"><b>Deine Position${e.pos.length>1?'en':''}:</b> ${esc(e.adviceTop.text)}${e.adviceTop.pnlLevPct!=null?` <span class="mono">(${Nach.fmtPct(e.adviceTop.pnlLevPct)} mit Hebel)</span>`:''}</div>`:'';
  return `<div class="dk-det">
    ${probBar(d.probs)}
    <div class="dk-grid">
      <div><span>Zustand</span><b>${reg?esc(reg.label):'–'}</b></div>
      <div><span>Preis</span><b class="mono">${price?px(price):'–'}</b></div>
      <div><span>Spanne 24 Std.</span><b class="mono">${d.day?px(d.day.lo)+' – '+px(d.day.hi):'–'}</b></div>
      <div><span>Sicherheit</span><b>${d.conf} %</b></div>
    </div>
    ${reg?`<p class="small mute dk-hint">${esc(reg.hint)} <i>(beschreibt den Zustand, sagt nichts voraus)</i></p>`:''}
    <div class="k">Prüfliste: ${rec.pass} von ${rec.total}</div>
    <ul class="dk-chk">${checks.map(c=>`<li class="${c.pass?'ok':'no'}"><b>${c.pass?'✓':'✗'}</b> ${esc(c.text)}${c.detail?` <span class="mute">(${esc(c.detail)})</span>`:''}</li>`).join('')}</ul>
    ${cost?`<div class="small dk-cost"><b>Kosten:</b> Hin und zurück etwa ${num(cost.roundTrip,2)} %${cost.lev>1?` (bei ${cost.lev}x Hebel ${num(cost.onMargin,1)} % vom Einsatz)`:''}${cost.ofDay!=null?`, das sind ${cost.ofDay} % der typischen Tagesbewegung`:''}.</div>`:''}
    ${p?`<div class="dk-grid"><div><span>Stop</span><b class="mono">${px(p.stop)}</b><small class="neg">${p.dir>0?'−':'+'}${num(p.stopPct,1)} %</small></div><div><span>Ziel</span><b class="mono">${px(p.tp)}</b><small class="pos">${p.dir>0?'+':'−'}${num(p.tpPct,1)} %</small></div><div><span>Max. Verlust</span><b class="neg">${money(p.maxLoss)}</b></div><div><span>Hebel</span><b>${p.lev}x</b></div></div>`:''}
    ${top?`<div class="small dk-news"><b>Wichtigste Meldung:</b> ${esc(top.title)} <span class="mute">(${Math.round(top.ageH)} Std. alt, ${top.dir>0?'stützend':top.dir<0?'belastend':'unklar'}, Wichtigkeit ${top.score})</span></div>`:(nw?`<div class="small mute">Nachrichten: ${esc(Nach.label(nw.score,nw.n))} (${nw.n} Meldungen)</div>`:'')}
    ${d.fazit?`<p class="dc-f">${esc(d.fazit)}</p>`:''}
    ${adv}
    <div class="dc-cols"><div><div class="k">Gründe</div>${li(d.gruende)}</div><div><div class="k">Risiken</div>${li(d.risiken)}</div></div>
    ${p?`<button class="p" style="width:100%;margin-top:10px" data-act="decticket" data-sym="${esc(it.sym)}">Ins Trade-Ticket übernehmen</button>`:''}
  </div>`;
}
function deskRender(ctx){
  const items=ctx.ents.map(dkItem),ready=items.filter(i=>i.d),ranked=typeof newsRanked==='function'?newsRanked():[];
  let tape=dkTapeLoad();const nt=Desk.tapeUpdate(tape,ready,Date.now());if(nt.length!==tape.length||JSON.stringify(nt[nt.length-1])!==JSON.stringify(tape[tape.length-1])){tape=nt;dkTapeSave(tape);}
  const sorted=items.slice().sort(Desk.rank),best=sorted[0]&&sorted[0].rec&&sorted[0].rec.level!=='wait'?sorted[0]:null;
  const nL=ready.filter(i=>i.d.verdict==='LONG').length,nS=ready.filter(i=>i.d.verdict==='SHORT').length,nW=ready.length-nL-nS,nK=ready.filter(i=>i.rec.level==='klar').length;
  const ov=ctx.ov;
  const strip=items.map(i=>`<span class="dk-t"><b>${esc(i.sym)}</b>${priceOf(i.sym)?`<small class="mono">${px(priceOf(i.sym))}</small>`:''}<i class="dk-dot ${i.d?'d-'+vcls(i.d.verdict):''}"></i></span>`).join('');
  const regs=items.map(i=>i.reg?`<div class="dk-reg g-${i.reg.key}"><div class="dk-rh"><b>${esc(i.sym)}</b>${dkCells(i.reg)}</div><div class="dk-rl">${esc(i.reg.label)}</div><div class="dk-rs small">${i.reg.shares.up} % hoch · ${i.reg.shares.flat} % flach · ${i.reg.shares.down} % runter</div></div>`:`<div class="dk-reg g-none"><div class="dk-rh"><b>${esc(i.sym)}</b></div><div class="dk-rl mute">${ctx.busy?'Wird analysiert …':'Keine Daten'}</div></div>`).join('');
  const rows=sorted.filter(i=>i.d).map((i,n)=>`<details class="dk-row r-${i.rec.level}" data-sym="${esc(i.sym)}"${dkOpen.has(i.sym)?' open':''}><summary><span class="dk-n">${n+1}</span><b class="dk-sym">${esc(i.sym)}</b>${dkSide(i.d)}<span class="dk-mid">${dkChip(i.rec)}<small class="mute">${i.reg?esc(i.reg.short):''}</small></span><span class="dk-sc"><b>${i.rec.pass}/${i.rec.total}</b><small class="mute">${i.d.conf} % sicher</small></span></summary>${dkDetail(i,ranked)}</details>`).join('');
  const waiting=items.filter(i=>!i.d).map(i=>`<div class="dk-wait small mute"><b>${esc(i.sym)}</b>: ${isStock(i.sym)&&!srvOk()?'Aktien brauchen den Server.':ctx.busy?'Wird analysiert …':'Noch keine Kursdaten.'}</div>`).join('');
  const tp=tape.slice().reverse().slice(0,14).map(t=>`<li><span class="mono mute">${new Date(t.t).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})}</span> <b>${esc(t.sym)}</b> ${t.verdict==='ABWARTEN'?'Abwarten':t.verdict==='LONG'?'Long':'Short'}${t.level==='klar'?' (klar)':t.level==='schwach'?' (schwach)':''} <span class="mute">· ${esc(t.reg||'–')} · ${t.conf} % sicher</span></li>`).join('');
  return `${ctx.decErr?`<div class="banner red">${esc(ctx.decErr)}</div>`:''}
  ${typeof installHintHtml==='function'?installHintHtml():''}
  <div class="dk-head"><b class="dk-title">Desk</b>${deskToggle()}</div>
  <div class="dk-strip">${strip}</div>
  <div class="card dcsum dk-sum">
    <div class="k">Empfehlung heute</div>
    <p class="dc-big">${best?`${esc(best.sym)}: ${esc(best.rec.head)}`:(ready.length?'Heute kein klarer Hinweis. Abwarten ist auch eine Entscheidung.':(ctx.busy?'Analysiere alle Märkte …':'Noch keine Daten.'))}</p>
    ${best?`<p class="small">${best.rec.why.map(esc).join(' ')}</p>`:''}
    ${ov&&ov.text&&!best?`<p class="small mute">${esc(ov.text)}</p>`:''}
    ${ctx.g&&ctx.g.fazit?`<p class="dc-ai"><b>KI-Fazit:</b> ${esc(ctx.g.fazit)}</p>`:''}
    <div class="dk-tiles"><div class="t-l"><b>${nL}</b><span>Long</span></div><div class="t-s"><b>${nS}</b><span>Short</span></div><div class="t-w"><b>${nW}</b><span>Abwarten</span></div><div class="t-k"><b>${nK}</b><span>klare Hinweise</span></div></div>
    ${ov&&ov.risk?`<div class="dc-adv red"><b>Achtung ${esc(ov.risk.sym)}:</b> die Analyse läuft gegen deine Position.</div>`:''}
    <div class="dc-status small mute">${ctx.status}${ctx.autoInfo}</div>
    <button class="p" data-act="decrefresh" style="width:100%;margin-top:8px" ${ctx.busy?'disabled':''}>${ctx.busy?'Analysiere …':'Jetzt neu analysieren'}</button>
  </div>
  <h3 class="dk-h">Zustand der Märkte</h3><div class="dk-regs">${regs}</div>
  <h3 class="dk-h">Rangliste mit Prüfliste</h3><div class="dk-rows">${rows||'<div class="empty">Noch keine Auswertung.</div>'}${waiting}</div>
  <h3 class="dk-h">Entscheidungsband</h3><div class="card dk-tape">${tp?`<ul>${tp}</ul>`:'<div class="mute small">Hier erscheint jede Änderung der Einschätzung mit Uhrzeit.</div>'}</div>
  <div class="card dk-note small"><b>Wie du das lesen musst.</b> Der <i>Zustand</i> beschreibt, wie sich der Kurs gerade verhält. Die <i>Empfehlung</i> ist ein Hinweis aus Technik, Nachrichten und KI und keine Vorhersage: Die Trefferprüfung dieser App hat gezeigt, dass die Spannen stimmen, die Richtung aber nicht verlässlich vorherzusagen ist. Die <i>Prüfliste</i> zeigt, wie gut die Signale zusammenpassen und was Kosten und Risiko sind. Bewusst fehlen hier erfundene Gewinnzahlen und Trefferquoten wie „+1.973 % in 14 Stunden": Solche Zahlen aus Videos lassen sich nicht prüfen und zeigen meist nur die Gewinner. Keine Anlageberatung. Hebelprodukte können zum Totalverlust führen.</div>`;
}
