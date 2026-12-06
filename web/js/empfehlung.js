/* Anzeige-Bausteine: Messuhr fuer die Tendenz und die Empfehlung im Trade-Bereich (mit Grundlage und Zeitstempeln). */
'use strict';
const ageS=ms=>{if(!ms)return 'noch nie';const s=Math.max(0,Math.round((Date.now()-ms)/1000));return s<5?'gerade eben':s<60?`vor ${s} Sek.`:s<3600?`vor ${Math.round(s/60)} Min.`:s<86400?`vor ${Math.round(s/3600)} Std.`:`vor ${Math.round(s/86400)} T.`;};
const fmtT=ms=>ms?new Date(ms).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit',second:'2-digit'}):'';

/* ===== Messuhr: -100 (stark fallend) bis +100 (stark steigend) ===== */
function gaugeAngle(score){return 180-(Math.max(-100,Math.min(100,score))+100)*0.9;}
function gaugeSvg(score){
  const cx=100,cy=98,R=76,P=(v,r=R)=>{const t=gaugeAngle(v)*Math.PI/180;return [cx+r*Math.cos(t),cy-r*Math.sin(t)];};
  const seg=(a,b,cls)=>{const [x1,y1]=P(a+1.5),[x2,y2]=P(b-1.5);return `<path class="gs ${cls}" d="M${x1.toFixed(1)} ${y1.toFixed(1)} A${R} ${R} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}"/>`;};
  const [nx,ny]=P(score,R-14);
  return `<svg class="gauge-svg" viewBox="0 0 200 120" role="img" aria-label="Tendenz ${score>0?'steigend':score<0?'fallend':'neutral'}, Score ${score}">
    ${seg(-100,-60,'g1')}${seg(-60,-20,'g2')}${seg(-20,20,'g3')}${seg(20,60,'g4')}${seg(60,100,'g5')}
    <line class="gneedle" x1="${cx}" y1="${cy}" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}"/><circle class="ghub" cx="${cx}" cy="${cy}" r="6"/>
    <text class="gl" x="22" y="112" text-anchor="middle">FÄLLT</text><text class="gl" x="178" y="112" text-anchor="middle">STEIGT</text></svg>`;
}
function tendenzHtml(an,d){
  const sc=an.score,cl=d?vcls(d.verdict):'wait',V=d?VTXT[d.verdict]:null,pr=d?d.probs:Decide.probs(sc,an.confidence);
  return `<div class="tz">
    <div class="tz-g">${gaugeSvg(sc)}<div class="tz-v"><span class="vchip vc-${cl}">${V?V[0]:(sc>=20?'STEIGEND':sc<=-20?'FALLEND':'NEUTRAL')}</span><span class="tz-s mono">Score ${sc>0?'+':''}${sc}</span></div></div>
    <div class="tz-r"><div class="ptiles"><div class="pt up"><b>${pr.up} %</b><span>▲ steigt</span></div><div class="pt side"><b>${pr.side} %</b><span>● seitwärts</span></div><div class="pt down"><b>${pr.down} %</b><span>▼ fällt</span></div></div>
    <div class="tz-c small mute"><b class="mono">${d?d.conf:an.confidence} %</b> sicher · nächste 1 bis 7 Tage</div></div>
  </div>
  <div class="tfs2">${an.tf.map(t=>{const c=t.score>=20?'up':t.score<=-20?'down':'flat';return `<div class="tf2 ${c}"><span>${esc(t.name)}</span><b>${c==='up'?'▲':c==='down'?'▼':'●'}</b><em class="mono">${t.score>0?'+':''}${t.score}</em></div>`;}).join('')}</div>`;
}

/* ===== Empfehlung im Trade-Bereich ===== */
let recBusy=false,recStep='',recErr='',recLast={},recSimMemo={key:'',res:null};
const recFav=sym=>favs().includes(sym);
function recSim(sym,d){
  if(!d||!d.plan||typeof pgBase!=='function')return null;
  const base=pgBase(sym);if(!base)return null;
  const pl=d.plan,key=[sym,Math.round(base.price*1e4),pl.stopPct.toFixed(2),pl.tpPct.toFixed(2),pl.lev,Math.round(pl.margin),base.an.score].join('|');
  if(recSimMemo.key===key)return recSimMemo.res;
  const r=Prog.simulate({price:base.price,sigmaDaily:base.an.sigmaDaily||0.03,tilt:base.tilt,days:7,n:1500,seed:5,hist:base.hist,liqPct:state.s.liqPct,fees:(state.s.feeOpen||0.1)/100,
    plans:[{id:'x',side:pl.dir>0?'long':'short',stopPct:pl.stopPct,tpPct:pl.tpPct,lev:pl.lev,margin:pl.margin}]});
  recSimMemo={key,res:r.plans[0]};return r.plans[0];
}
const modelName=m=>{if(!m)return 'KI';const p=String(m).replace(/^claude-/,'').split('-');const n=p.shift();return n.charAt(0).toUpperCase()+n.slice(1)+(p.length?' '+p.join('.'):'');};
function effArrow(v,th=0.15){return v>th?'<b class="pos">▲</b>':v<-th?'<b class="neg">▼</b>':'<span class="mute">●</span>';}
function recProvenance(sym,e){
  const r=e.r,rows=[],lv=live[sym],srcN=typeof src!=='undefined'?src:'';
  if(r){
    const an=r.an,ci=['15m','1h','4h','1d'].map(iv=>cc[sym+iv]).filter(c=>c&&c.t);const candT=ci.length?Math.max(...ci.map(c=>c.t)):0;
    rows.push({k:'Technik',v:`${an.tf.length} Zeitebenen, Score ${an.score>0?'+':''}${an.score}, Einigkeit ${an.agreement} %`,t:`gerechnet ${ageS(r.t)} · Kerzen geladen ${ageS(candT)}`,e:effArrow(an.score/100,0.2)});
    const n=r.inp.news,m=r.inp.macro,nc=newsCache[sym];
    rows.push({k:'Nachrichten zum Markt',v:n?`${n.n} Schlagzeilen, ${Nach.label(n.score,n.n)}`:'keine Daten',t:`geladen ${ageS(nc&&nc.t)}`,e:n?effArrow(n.score):'<span class="mute">–</span>'});
    rows.push({k:'Politik und Wirtschaft',v:m?`${m.n} Meldungen, ${Nach.label(m.score,m.n)}${m.hot&&m.hot.length?' · angespannt: '+m.hot.slice(0,2).join(', '):''}`:'keine Daten',t:`geladen ${ageS(macroCache.t)}`,e:m?effArrow(m.score):'<span class="mute">–</span>'});
  }
  const it=e.ai;
  rows.push({k:'KI-Prüfung',v:it?`${modelName(it.model)}: ${it.verdict==='LONG'?'Long':it.verdict==='SHORT'?'Short':'Abwarten'}, ${it.conf} % sicher${e.d&&e.d.agree?` · Regeln ${e.d.agree==='ja'?'stimmen überein':e.d.agree==='teilweise'?'nur teilweise einig':'widersprechen'}`:''}`:'noch nicht geprüft',t:it?`${ageS(it.t)}${it.by?' von '+it.by:''}`:(srvOk()?'wird bei Änderung automatisch geprüft':'Server nicht verbunden'),e:it?(it.verdict==='LONG'?'<b class="pos">▲</b>':it.verdict==='SHORT'?'<b class="neg">▼</b>':'<span class="mute">●</span>'):'<span class="mute">–</span>'});
  if(e.pos.length)rows.push({k:'Deine Position',v:e.pos.map(p=>`${p.side==='short'?'Short':'Long'} ${p.lev}x`).join(', '),t:e.adviceTop?e.adviceTop.text:'',e:'<span class="mute">●</span>'});
  rows.push({k:'Kurs',v:lv?`live${srcN?' ('+srcN+')':''}`:'kein Live-Kurs',t:lv?ageS(lv.at):'',e:'<span class="mute">●</span>'});
  rows.push({k:'Deine Regeln',v:`max. ${state.s.riskPct} % Kapital Risiko, Hebel höchstens ${state.s.maxLev}x`,t:'',e:'<span class="mute">●</span>'});
  return `<details class="rec-prov"><summary>Grundlage und Stand der Empfehlung</summary><div class="prov">${rows.map(x=>`<div class="pv"><span class="pv-e">${x.e}</span><div><b>${esc(x.k)}</b><div class="small">${esc(x.v)}</div>${x.t?`<div class="small mute">${esc(x.t)}</div>`:''}</div></div>`).join('')}</div></details>`;
}
function recHtml(sym){
  const e=decEntry(sym),d=e.d;
  const head=`<div class="rec-h"><h2>Empfehlung · ${esc(sym)}</h2><button class="s" data-act="recrefresh" ${recBusy?'disabled':''}>${recBusy?'prüft …':'Neu prüfen'}</button></div>`;
  if(!d){
    return `<div class="rec">${head}<div class="empty">${recBusy?esc(recStep||'Daten werden geladen und ausgewertet …'):(isStock(sym)&&!srvOk()?'Aktien brauchen den Server (Einstellungen).':'Noch keine Kursdaten für diese Empfehlung.')}</div>${recErr?`<div class="banner red">${esc(recErr)}</div>`:''}</div>`;
  }
  const cl=vcls(d.verdict),V=VTXT[d.verdict],sim=recSim(sym,d),pl=d.plan;
  const when=[`Technik ${ageS(e.r&&e.r.t)}`,e.ai?`KI ${ageS(e.ai.t)}`:'KI offen'].join(' · ');
  const uniq=a=>[...new Set((a||[]).filter(Boolean))];
  const why=uniq(d.gruende&&d.gruende.length?d.gruende:d.pros).slice(0,3);
  const pro=uniq(d.pros).slice(0,2),con=uniq(d.cons).slice(0,2),risks=uniq(d.risiken).slice(0,2);
  const need=!e.ai&&!recFav(sym)&&srvOk();
  const plan=pl?`<div class="rec-plan"><div class="k">Konkreter Vorschlag</div><div class="kv">
      <div><span>Richtung</span><b class="${pl.dir>0?'pos':'neg'}">${pl.dir>0?'Long':'Short'}</b></div><div><span>Einstieg</span><b>${px(priceOf(sym))}</b><small>aktueller Kurs</small></div>
      <div><span>Stop</span><b class="neg">${px(pl.stop)}</b><small>${pl.dir>0?'−':'+'}${pl.stopPct.toFixed(1).replace('.',',')} %</small></div><div><span>Ziel</span><b class="pos">${px(pl.tp)}</b><small>${pl.dir>0?'+':'−'}${pl.tpPct.toFixed(1).replace('.',',')} %</small></div>
      <div><span>Hebel</span><b>${pl.lev}x</b></div><div><span>Einsatz</span><b>${money(pl.margin)}</b></div>
      <div><span>Max. Verlust</span><b class="neg">${money(pl.maxLoss)}</b><small>${(state.s.riskPct)} % vom Kapital</small></div>
      ${sim?`<div><span>Ziel vor Stop</span><b>${Math.round(sim.tp)} %</b><small>Stop ${Math.round(sim.stop)} %</small></div><div><span>Erwartung</span><b class="${sim.expectedPct>=0?'pos':'neg'}">${sim.expectedPct>=0?'+':'−'}${Math.abs(sim.expectedEur||0).toFixed(0)} €</b><small>7 Tage, Mittel</small></div>`:''}
    </div><button class="p" style="width:100%;margin-top:10px" data-act="recticket" data-sym="${esc(sym)}">Empfehlung ins Ticket übernehmen</button></div>`:'';
  return `<div class="rec rec-${cl}">${head}
    <div class="dc-v"><span class="vchip vc-${cl}">${d.verdict==='ABWARTEN'?'KEIN TRADE':V[0]}</span><span class="vsub">${d.verdict==='ABWARTEN'?'abwarten':V[1]}</span><span class="dc-conf"><b>${d.conf} %</b> sicher</span></div>
    ${probBar(d.probs)}
    ${d.agree&&d.agree!=='ja'&&d.widerspruch?`<p class="dc-f">${esc(d.widerspruch)}</p>`:''}
    ${d.fazit?`<p class="${d.agree&&d.agree!=='ja'?'dc-ai':'dc-f'}">${d.agree&&d.agree!=='ja'?'<b>KI-Einschätzung:</b> ':''}${esc(d.fazit)}</p>`:''}
    ${d.verdict==='ABWARTEN'?`<div class="rec-pc">${pro.length?`<div><div class="k">Dafür</div><ul>${pro.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div>`:''}${(con.length||risks.length)?`<div><div class="k">Dagegen</div><ul>${[...con,...risks].slice(0,3).map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div>`:''}</div>`:(why.length?`<div class="k" style="margin-top:6px">Gründe</div><ul class="rec-why">${why.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>${risks.length?`<div class="k">Risiko</div><ul class="rec-why">${risks.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:''}`:'')}
    ${d.verdict==='ABWARTEN'&&d.aendert?`<div class="small" style="margin:6px 0"><b>Was sich ändern müsste:</b> ${esc(d.aendert)}</div>`:''}
    ${plan}
    ${e.adviceTop?`<div class="dc-adv ${e.adviceTop.kind}"><b>Deine Position:</b> ${esc(e.adviceTop.text)}</div>`:''}
    <div class="rec-when small mute">Stand: ${esc(when)}${recBusy?` · <span class="spin"></span> ${esc(recStep||'prüft …')}`:''}</div>
    ${need?`<button style="width:100%;margin-top:6px" data-act="recai" data-sym="${esc(sym)}">Mit KI prüfen (rund 1.300 Token)</button>`:''}
    ${recErr?`<div class="banner red" style="margin-top:6px">${esc(recErr)}</div>`:''}
    ${recProvenance(sym,e)}
  </div>`;
}
function fillRec(){const el=document.getElementById('recBox');if(!el||el.contains(document.activeElement))return;const open=el.querySelector('details.rec-prov')&&el.querySelector('details.rec-prov').open;el.innerHTML=recHtml(state.sel);if(open){const dd=el.querySelector('details.rec-prov');if(dd)dd.open=true;}}
async function recEnsure(sym,force){
  if(recBusy)return;recBusy=true;recErr='';recStep='Kurse und Charts laden …';fillRec();
  try{
    if(srvOk())await loadAll(false).catch(()=>null);
    await decLoadCandles(sym);decComputeOne(sym);fillRec();
    const e=decEntry(sym),ranked=typeof newsRanked==='function'?newsRanked():[];
    const ageAI=e.ai?Date.now()-e.ai.t:Infinity;
    if(srvOk()&&e.r&&(force||(state.s.autoAI!==false&&recFav(sym)&&decNeedsAI(e,ranked)&&ageAI>5*60000))){recStep='KI prüft '+sym+' …';fillRec();await decAI(true,[sym]);}
    recLast[sym]=Date.now();
  }catch(err){recErr=err.message||'Fehler';}
  finally{recBusy=false;recStep='';decComputeOne(sym);fillRec();}
}
function recTicket(sym){
  const e=decEntry(sym);if(!e.d||!e.d.plan)return;const p=e.d.plan;
  state.sel=sym;state.t.side=p.dir>0?'long':'short';state.t.lev=Math.max(1,Math.min(20,Math.round(p.lev)));state.t.stopPct=+p.stopPct.toFixed(1);state.t.rr=2;state.t.margin=Math.round(p.margin);state.t.entry='';
  save();buildTradeIn();updateTradeOut();
  const el=document.getElementById('tradeIn');if(el&&el.scrollIntoView)el.scrollIntoView({behavior:'smooth',block:'start'});
}
function recOnSelect(){setTimeout(()=>{fillRec();if(Date.now()-(recLast[state.sel]||0)>5*60000)recEnsure(state.sel,false);},0);}
setInterval(()=>{
  if(tab!=='terminal'||document.visibilityState!=='visible')return;
  const sym=state.sel;if(!recBusy){decComputeOne(sym);fillRec();}
  if(!recBusy&&Date.now()-(recLast[sym]||0)>5*60000)recEnsure(sym,false);
},10000);
