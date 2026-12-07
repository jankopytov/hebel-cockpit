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

/* Verlaufslinie aus den Stundenkerzen (falls geladen) */
function dkSpark(sym,w,h,n){
  const e=cc[sym+'1h']||cc[sym+'15m'],d=e&&e.d;if(!d||d.length<12)return '';
  const v=d.slice(-(n||48)).map(k=>k.c),lo=Math.min(...v),hi=Math.max(...v),rg=(hi-lo)||1;
  const pts=v.map((x,i)=>`${(i/(v.length-1)*w).toFixed(1)},${(h-2-(x-lo)/rg*(h-4)).toFixed(1)}`).join(' ');
  const up=v[v.length-1]>=v[0],col=up?'var(--good)':'var(--bad)',chg=(v[v.length-1]/v[0]-1)*100;
  return `<svg class="dk-sp" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Verlauf ${num(chg,1)} Prozent"><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${w}" cy="${pts.split(' ').pop().split(',')[1]}" r="2.4" fill="${col}"/></svg>`;
}
function dkChg(sym){
  const e=cc[sym+'1h']||cc[sym+'15m'],d=e&&e.d;if(!d||d.length<12)return null;
  const v=d.slice(-24);return (v[v.length-1].c/v[0].c-1)*100;
}
function dkRing(pass,total,size,level){
  const r=size/2-4,c=2*Math.PI*r,f=total?pass/total:0,col=level==='klar'?'var(--accent)':level==='schwach'?'var(--warn)':'var(--mute)';
  return `<span class="dk-ring" style="width:${size}px;height:${size}px"><svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"><circle cx="${size/2}" cy="${size/2}" r="${r}" fill="none" stroke="var(--hair)" stroke-width="4"/><circle cx="${size/2}" cy="${size/2}" r="${r}" fill="none" stroke="${col}" stroke-width="4" stroke-linecap="round" stroke-dasharray="${(c*f).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 ${size/2} ${size/2})"/></svg><b style="font-size:${Math.round(size*0.3)}px">${pass}<small>/${total}</small></b></span>`;
}
const DK_ICON={up:'↗',down:'↘',chop:'↔',squeeze:'◎',wild:'⚡'};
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
      <div><span>Preis${live[it.sym]&&live[it.sym].night?' (Nacht)':''}</span><b class="mono">${price?px(price):'–'}</b>${live[it.sym]&&live[it.sym].night?`<small class="mute" style="display:block;font-size:11px">${esc(live[it.sym].night)}</small>`:(live[it.sym]&&live[it.sym].venue?`<small class="mute" style="display:block;font-size:11px">Börse ${esc(live[it.sym].venue)}</small>`:'')}</div>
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
    <button class="s" style="width:100%;margin-top:10px" data-act="openchart" data-sym="${esc(it.sym)}">Chart öffnen</button>
    ${p?`<button class="p" style="width:100%;margin-top:8px" data-act="decticket" data-sym="${esc(it.sym)}">Ins Trade-Ticket übernehmen</button>`:''}
  </div>`;
}
function deskRender(ctx){
  setTimeout(deskLive,0);
  const items=ctx.ents.map(dkItem),ready=items.filter(i=>i.d),ranked=typeof newsRanked==='function'?newsRanked():[];
  let tape=dkTapeLoad();const nt=Desk.tapeUpdate(tape,ready,Date.now());if(nt.length!==tape.length||JSON.stringify(nt[nt.length-1])!==JSON.stringify(tape[tape.length-1])){tape=nt;dkTapeSave(tape);}
  const sorted=items.slice().sort(Desk.rank),best=sorted[0]&&sorted[0].rec&&sorted[0].rec.level!=='wait'?sorted[0]:null;
  const nL=ready.filter(i=>i.d.verdict==='LONG').length,nS=ready.filter(i=>i.d.verdict==='SHORT').length,nW=ready.length-nL-nS,nK=ready.filter(i=>i.rec.level==='klar').length;
  const ov=ctx.ov;
  const strip=items.map(i=>`<button type="button" class="dk-t" data-act="openchart" data-sym="${esc(i.sym)}"><b>${esc(i.sym)}</b><small class="mono" data-lvp="${esc(i.sym)}">${priceOf(i.sym)?px(priceOf(i.sym)):''}</small><small class="mono" data-lvc="${esc(i.sym)}"></small><i class="dk-dot ${i.d?'d-'+vcls(i.d.verdict):''}"></i></button>`).join('');
  const regs=items.map(i=>{
    if(!i.reg)return `<button type="button" class="dk-reg g-none" data-act="openchart" data-sym="${esc(i.sym)}"><div class="dk-rh"><b>${esc(i.sym)}</b></div><div class="dk-rl mute">${ctx.busy?'Wird analysiert …':'Keine Daten'}</div><span class="dk-go">Chart ›</span></button>`;
    const ch=dkChg(i.sym);
    return `<button type="button" class="dk-reg g-${i.reg.key}" data-act="openchart" data-sym="${esc(i.sym)}"><div class="dk-rh"><b>${esc(i.sym)}</b><span class="dk-ic">${DK_ICON[i.reg.key]||''}</span></div><div class="dk-rl">${esc(i.reg.label)}</div>${dkSpark(i.sym,120,30)}<div class="dk-rf"><span class="dk-bar" title="${i.reg.shares.up} % hoch, ${i.reg.shares.flat} % flach, ${i.reg.shares.down} % runter"><i class="u" style="flex:${i.reg.shares.up||0.01}"></i><i class="f" style="flex:${i.reg.shares.flat||0.01}"></i><i class="d" style="flex:${i.reg.shares.down||0.01}"></i></span><small class="mono" data-lvc="${esc(i.sym)}" data-lvs="1"></small></div><span class="dk-go">Chart ›</span></button>`;
  }).join('');
  const rows=sorted.filter(i=>i.d).map((i,n)=>`<details class="dk-row r-${i.rec.level}" data-sym="${esc(i.sym)}"${dkOpen.has(i.sym)?' open':''}><summary>${dkRing(i.rec.pass,i.rec.total,44,i.rec.level)}<span class="dk-id"><span class="dk-l1"><b class="dk-sym">${esc(i.sym)}</b>${dkSide(i.d)}</span><span class="dk-l2">${dkChip(i.rec)}<small class="mute">${i.reg?esc(i.reg.short):''} · ${i.d.conf} % sicher</small></span></span>${dkSpark(i.sym,64,28)}<span class="dk-chev" aria-hidden="true">›</span></summary>${dkDetail(i,ranked)}</details>`).join('');
  const waiting=items.filter(i=>!i.d).map(i=>`<div class="dk-wait small mute"><b>${esc(i.sym)}</b>: ${isStock(i.sym)&&!srvOk()?'Aktien brauchen den Server.':ctx.busy?'Wird analysiert …':'Noch keine Kursdaten.'}</div>`).join('');
  const tp=tape.slice().reverse().slice(0,14).map(t=>`<li class="tl-${t.verdict==='LONG'?'long':t.verdict==='SHORT'?'short':'wait'}"><span class="mono mute">${new Date(t.t).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})}</span> <b>${esc(t.sym)}</b> ${t.verdict==='ABWARTEN'?'Abwarten':t.verdict==='LONG'?'Long':'Short'}${t.level==='klar'?' (klar)':t.level==='schwach'?' (schwach)':''} <span class="mute">· ${esc(t.reg||'–')} · ${t.conf} % sicher</span></li>`).join('');
  return `<div class="dk-root">${ctx.decErr?`<div class="banner red">${esc(ctx.decErr)}</div>`:''}
  ${typeof installHintHtml==='function'?installHintHtml():''}
  <div class="dk-head"><div><b class="dk-title">Desk</b><div class="dk-sub small mute">Stand ${new Date().toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})} · ${items.length} Favoriten</div></div>${deskToggle()}</div>
  <div class="dk-strip">${strip}</div>
  <div class="card dcsum dk-hero ${best?'h-'+best.rec.level:'h-wait'}">
    <div class="dk-hl">${best?dkRing(best.rec.pass,best.rec.total,76,best.rec.level):`<span class="dk-zero">◌</span>`}</div>
    <div class="dk-hr">
      <div class="k">Empfehlung heute</div>
      <p class="dk-hbig">${best?`${esc(best.sym)} · ${esc(best.rec.head)}`:(ready.length?'Heute kein klarer Hinweis':(ctx.busy?'Analysiere alle Märkte …':'Noch keine Daten.'))}</p>
      <p class="small dk-hs">${best?best.rec.why.map(esc).join(' '):(ready.length?'Abwarten ist auch eine Entscheidung.':'')}</p>
    </div>
  </div>
  <div class="card dk-sum2">
    ${ov&&ov.text&&!best?`<p class="small mute" style="margin:0 0 8px">${esc(ov.text)}</p>`:''}
    ${ctx.g&&ctx.g.fazit?`<p class="dc-ai" style="margin:0 0 8px"><b>KI-Fazit:</b> ${esc(ctx.g.fazit)}</p>`:''}
    <div class="dk-tiles"><div class="t-l"><b>${nL}</b><span>Long</span></div><div class="t-s"><b>${nS}</b><span>Short</span></div><div class="t-w"><b>${nW}</b><span>Abwarten</span></div><div class="t-k"><b>${nK}</b><span>klare Hinweise</span></div></div>
    ${ov&&ov.risk?`<div class="dc-adv red"><b>Achtung ${esc(ov.risk.sym)}:</b> die Analyse läuft gegen deine Position.</div>`:''}
    <div class="dc-status small mute">${ctx.status}${ctx.autoInfo}</div>
    <button class="p" data-act="decrefresh" style="width:100%;margin-top:8px" ${ctx.busy?'disabled':''}>${ctx.busy?'Analysiere …':'Jetzt neu analysieren'}</button>
  </div>
  <h3 class="dk-h">Zustand der Märkte</h3><div class="dk-regs">${regs}</div>
  <h3 class="dk-h">Rangliste mit Prüfliste</h3><div class="dk-rows">${rows||'<div class="empty">Noch keine Auswertung.</div>'}${waiting}</div>
  <h3 class="dk-h">Entscheidungsband</h3><div class="card dk-tape">${tp?`<ul>${tp}</ul>`:'<div class="mute small">Hier erscheint jede Änderung der Einschätzung mit Uhrzeit.</div>'}</div>
  <div class="card dk-note small"><b>Wie du das lesen musst.</b> Der <i>Zustand</i> beschreibt, wie sich der Kurs gerade verhält. Die <i>Empfehlung</i> ist ein Hinweis aus Technik, Nachrichten und KI und keine Vorhersage: Die Trefferprüfung dieser App hat gezeigt, dass die Spannen stimmen, die Richtung aber nicht verlässlich vorherzusagen ist. Die <i>Prüfliste</i> zeigt, wie gut die Signale zusammenpassen und was Kosten und Risiko sind. Bewusst fehlen hier erfundene Gewinnzahlen und Trefferquoten wie „+1.973 % in 14 Stunden": Solche Zahlen aus Videos lassen sich nicht prüfen und zeigen meist nur die Gewinner. Keine Anlageberatung. Hebelprodukte können zum Totalverlust führen.</div></div>`;
}

/* ---------- "Auf einen Blick": Karte oben auf der Chart-Seite ---------- */
let glSig='',glOpen=false;
document.addEventListener('toggle',e=>{const t=e.target;if(t&&t.classList&&t.classList.contains('gl-why'))glOpen=t.open;},true);
function fillGlance(){
  const elT=document.getElementById('dGlanceTop'),el=document.getElementById('dGlance');if(!el&&!elT)return;
  const sym=state.sel;
  if(!decRule[sym]&&typeof decComputeOne==='function'&&cc[sym+'1h']&&cc[sym+'1h'].d){try{decComputeOne(sym);}catch(e){}}
  let top,html;
  const e=decRule[sym]?decEntry(sym):null;
  if(!e||!e.d){top=`<div class="glt glt-none"><b>${esc(sym)}</b><span class="mute small"> · ${decBusy?'wird analysiert …':'Analyse folgt, sobald der Chart geladen ist'}</span></div>`;html='';}
  else{
    const it=dkItem(e),d=it.d,rec=it.rec,reg=it.reg,p=d.plan,cost=it.cost,cl=vcls(d.verdict);
    const ranked=typeof newsRanked==='function'?newsRanked():[],tn=ranked.find(n=>n.syms&&n.syms.includes(sym));
    const tiles=p?[
      ['Stop',px(p.stop),`<span class="neg">${p.dir>0?'−':'+'}${num(p.stopPct,1)} %</span>`],
      ['Ziel',px(p.tp),`<span class="pos">${p.dir>0?'+':'−'}${num(p.tpPct,1)} %</span>`],
      ['Chance',p.odds?Math.round(p.odds.hit)+' %':'–',p.odds?`<span class="mute">nötig ${Math.round(p.odds.breakEven)} %</span>`:'']
    ]:[
      ['Spanne 24 Std.',d.day?px(d.day.lo)+'–'+px(d.day.hi):'–',''],
      ['Sicherheit',d.conf+' %',''],
      ['Kosten',cost?num(cost.roundTrip,2)+' %':'–','<span class="mute">hin und zurück</span>']
    ];
    const why=it.checks.map(c=>`<li class="${c.pass?'ok':'no'}"><b>${c.pass?'✓':'✗'}</b> ${esc(c.text)}${c.detail?` <span class="mute">(${esc(c.detail)})</span>`:''}</li>`).join('');
    const li=a=>a&&a.length?`<ul>${a.slice(0,3).map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:'';
    const pos=e.adviceTop?`<div class="dc-adv ${e.adviceTop.kind}" style="margin:8px 0 0"><b>Deine Position:</b> ${esc(e.adviceTop.text)}</div>`:'';
    const head=rec.head.replace(/^(Long|Short) \([^)]*\): /,'');
    top=`<div class="glt gl-${rec.level}">${dkRing(rec.pass,rec.total,46,rec.level)}<span class="vchip vc-${cl} glt-v">${VTXT[d.verdict][0]}</span><span class="glt-t"><b>${esc(head)}</b><small class="mute">${d.conf} % sicher${reg?' · '+esc(reg.short):''}</small></span></div>`;
    html=`<div class="gl gl-${rec.level}">
      <div class="gl-k">${esc(sym)} · Auf einen Blick</div>
      <div class="gl-tiles">${tiles.map(t=>`<div><span>${t[0]}</span><b>${t[1]}</b><small>${t[2]}</small></div>`).join('')}</div>
      ${probBar(d.probs)}
      <div class="gl-row">${reg?`<span class="gl-reg g-${reg.key}">${DK_ICON[reg.key]||''} ${esc(reg.label)}</span>${dkCells(reg)}`:''}${cost&&cost.ofDay!=null?`<span class="gl-c small mute">Kosten ${cost.ofDay} % der Tagesbewegung</span>`:''}</div>
      ${tn?`<div class="gl-n small"><b>Meldung:</b> ${esc(tn.title.length>90?tn.title.slice(0,88)+'…':tn.title)} <span class="mute">· ${tn.dir>0?'stützend':tn.dir<0?'belastend':'unklar'}</span></div>`:''}
      ${pos}
      <details class="gl-why"${glOpen?' open':''}><summary>Warum? Prüfliste, Gründe, Risiken</summary><ul class="dk-chk">${why}</ul><div class="dc-cols"><div><div class="k">Gründe</div>${li(d.gruende)||'<div class="mute small">–</div>'}</div><div><div class="k">Risiken</div>${li(d.risiken)||'<div class="mute small">–</div>'}</div></div></details>
      ${p?`<button class="p gl-btn" data-act="decticket" data-sym="${esc(sym)}">Ins Trade-Ticket übernehmen</button>`:''}
      <div class="gl-f small mute">Hinweis aus Technik, Nachrichten und KI, keine Vorhersage.</div>
    </div>`;
  }
  const sig=top+'§'+html;
  if(sig!==glSig){glSig=sig;if(elT)elT.innerHTML=top;if(el)el.innerHTML=html;}
}

/* Jede Sekunde: Preise und 24-Stunden-Aenderung in Streifen und Kacheln mit dem Live-Kurs auffrischen (Zustand selbst rechnet alle 20 Sekunden neu) */
function dkRef24(sym){const e=cc[sym+'1h']||cc[sym+'15m'],d=e&&e.d;if(!d||d.length<26)return null;return d[d.length-25].c;}
function deskLive(){
  if(typeof tab==='undefined'||tab!=='entscheidung'||dkView()!=='desk')return;
  document.querySelectorAll('[data-lvp]').forEach(el=>{const p=priceOf(el.dataset.lvp),t=p?px(p):'';if(el.textContent!==t)el.textContent=t;});
  document.querySelectorAll('[data-lvc]').forEach(el=>{
    const sym=el.dataset.lvc,p=priceOf(sym),r=dkRef24(sym);let t='',c='mono';
    if(p&&r){const v=(p/r-1)*100;t=(v>=0?'+':'−')+num(Math.abs(v),1)+(el.dataset.lvs?' %':'%');c='mono '+(v>=0?'pos':'neg');}
    if(el.textContent!==t)el.textContent=t;if(el.className!==c)el.className=c;
  });
}
if(typeof document!=='undefined'&&typeof module==='undefined')setInterval(deskLive,1000);
