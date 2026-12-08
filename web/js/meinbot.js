/* Reiter "Bot": EIN Papierkonto mit 1000 Euro Spielgeld, das den Empfehlungen der App folgt (kauft mit Hebel, Stop-Loss und Take-Profit)
   und zeigt, ob am Ende Gewinn bleibt. Der Bot laeuft auf dem Mac mini (bot/meinbot.js); diese Seite zeigt nur seinen Stand. */
'use strict';
const mbSide=s=>s==='long'?'Long':'Short';
const mbAgo=t=>t?ago(t):'–';
const mbPx=n=>px(n);
function mbVerdict(s){
  const n=s.stats.n,res=s.equity-s.start;
  if(n<10)return {cls:'wait',head:'Noch zu früh für ein Urteil',txt:`Erst ${n} abgeschlossene Trade${n===1?'':'s'}. Ab etwa 30 Trades sagt das Ergebnis etwas aus. Bis dahin kann Gewinn wie Verlust reiner Zufall sein.`};
  const holdTxt=s.hold!=null?` Zum Vergleich: alle beobachteten Märkte einfach gehalten (ohne Hebel): ${bPct(s.hold,1)}.`:'';
  if(res>0&&s.stats.sum>0)return {cls:'good',head:'Bisher im Plus',txt:`${bEurS(res)} nach allen Kosten (Gebühren ${bEur(s.stats.fees)}, Zinsen ${bEur(s.stats.interest)}). ${n<30?`Bei ${n} Trades ist das noch nicht belastbar.`:'Das ist ein erstes Zeichen, noch kein Beweis: erst über Wochen und verschiedene Marktphasen zählt es.'}${holdTxt}`};
  return {cls:'bad',head:'Bisher im Minus',txt:`${bEurS(res)} nach allen Kosten (Gebühren ${bEur(s.stats.fees)}, Zinsen ${bEur(s.stats.interest)}). Die Empfehlungen allein tragen die Kosten bisher nicht.${holdTxt}`};
}
function mbPosHtml(p){
  const span=p.tp-p.stop,f=v=>span?Math.max(0,Math.min(1,(v-p.stop)/span)):0.5,fp=f(p.price),fe=f(p.entry);
  return `<button type="button" class="mb-pos ${p.pnl>=0?'up':'down'}" data-act="openchart" data-sym="${esc(p.sym)}">
    <div class="mb-ph"><b>${esc(p.sym)}</b><span class="vchip vc-${p.side==='long'?'long':'short'} mb-chip">${mbSide(p.side)} ${p.lev}x</span><span class="mb-pnl ${bCol(p.pnl)}">${bEurS(p.pnl)} <small>${bPct(p.pnlPct,1)}</small></span></div>
    <div class="mb-bar" aria-hidden="true"><i class="mb-fill ${p.pnl>=0?'g':'r'}" style="left:${Math.min(fe,fp)*100}%;width:${Math.abs(fp-fe)*100}%"></i><i class="mb-e" style="left:${fe*100}%"></i><i class="mb-now" style="left:${fp*100}%"></i></div>
    <div class="mb-lbl small"><span class="neg">Stop ${mbPx(p.stop)}</span><span class="mute">Einstieg ${mbPx(p.entry)} · jetzt ${mbPx(p.price)}</span><span class="pos">Ziel ${mbPx(p.tp)}</span></div>
    <div class="small mute mb-why">${bEur(p.margin)} Einsatz · seit ${mbAgo(p.openedAt)}${p.be?' · Stop auf Einstieg gezogen':''}${p.why?' · '+esc(p.why):''}</div></button>`;
}
/* Kurve mit Mindestspanne (1 % vom Startwert), damit kleine Schwankungen nicht dramatisch aussehen */
function mbCurve(s){
  const c=s.curve||[];if(c.length<2)return '<div class="empty">Die Kurve füllt sich in den nächsten Minuten.</div>';
  const W=600,H=150,P=8,t0=c[0][0],t1=c[c.length-1][0],vals=c.map(x=>x[1]),mid=(Math.min(s.start,...vals)+Math.max(s.start,...vals))/2,half=Math.max((Math.max(s.start,...vals)-Math.min(s.start,...vals))/2*1.1,s.start*0.005);
  const lo=mid-half,hi=mid+half,X=t=>P+(W-2*P)*(t-t0)/Math.max(1,t1-t0),Y=v=>P+(H-2*P)*(1-(v-lo)/(hi-lo)),up=s.equity>=s.start,clr=up?'var(--good)':'var(--bad)';
  const pts=c.map(x=>X(x[0]).toFixed(1)+','+Y(x[1]).toFixed(1)).join(' ');
  return `<svg viewBox="0 0 ${W} ${H}" class="bt-curve" role="img" aria-label="Kontoverlauf"><line x1="${P}" x2="${W-P}" y1="${Y(s.start).toFixed(1)}" y2="${Y(s.start).toFixed(1)}" stroke="var(--mute)" stroke-dasharray="4 5" opacity=".7"/><polygon points="${P},${Y(s.start).toFixed(1)} ${pts} ${X(t1).toFixed(1)},${Y(s.start).toFixed(1)}" fill="${clr}" opacity=".12"/><polyline fill="none" stroke="${clr}" stroke-width="2.5" stroke-linejoin="round" points="${pts}"/><circle cx="${X(t1).toFixed(1)}" cy="${Y(vals[vals.length-1]).toFixed(1)}" r="4.5" fill="${clr}"/><text x="${W-P-2}" y="${Math.max(14,Y(s.start)-5).toFixed(1)}" font-size="11" fill="var(--mute)" text-anchor="end">Start ${bEur(s.start,0)}</text></svg>`;
}
/* Umschalter und Vergleich: zwei Konten nebeneinander, Antippen wählt das Konto */
/* Der Bot sendet seinen Stand nur alle paar Minuten. Offene Positionen und Kontostand rechnet die App deshalb mit den Live-Kursen selbst nach (gleiche Rechnung wie der Bot, ohne neue Kosten). */
function mbLive(s){
  if(!s||s.mode!=='meinbot')return s;
  let delta=0;
  const open=(s.open||[]).map(p=>{
    if(!isStock(p.sym)&&typeof src!=='undefined'&&src!=='KuCoin')return p;          // Krypto-Preise nur vergleichbar, wenn die App auch KuCoin (USDT) nutzt
    const pr=priceOf(p.sym);if(!(pr>0))return p;
    const dir=p.side==='long'?1:-1,pnl=dir*(pr/p.entry-1)*p.margin*p.lev;delta+=pnl-p.pnl;
    return {...p,price:pr,pnl:Math.round(pnl*100)/100,pnlPct:Math.round(pnl/p.margin*1000)/10};
  });
  const eq=s.equity+delta;
  return {...s,open,equity:Math.round(eq*100)/100,ret:Math.round((eq/s.start-1)*10000)/100};
}
function mbSwitch(which){
  const one=(k,s0,t,label)=>{const s=mbLive(s0);const on=which===k,ok=s&&s.mode==='meinbot',res=ok?s.ret:null;return `<button type="button" class="mb-sw${on?' on':''}" data-act="botsw" data-v="${k}"><span class="mb-sn">${label}</span><b class="${res==null?'mute':bCol(res)}">${ok?bEur(s.equity):'–'}</b><small class="${res==null?'mute':bCol(res)}">${ok?bPct(s.ret,1):'wartet'}</small></button>`;};
  return `<div class="mb-switch">${one('1',botSnap,botAt,'Bot 1 · Standard')}${one('2',botSnap2,botAt2,'Bot 2 · Daytrading')}</div>`;
}
function mbRules(s){
  const c=s.cfg||{},tail='Gebühr 0,1 % je Seite, Zinsen für den geliehenen Teil und Spanne sind eingerechnet. Krypto in USDT wird 1:1 als Euro gerechnet. Keine Anlageberatung.';
  if(c.rules)return c.rules+' '+tail;
  return `Einstieg ab „${c.minLevel==='klar'?'klarer Hinweis':'schwacher Hinweis'}“, Risiko je Trade ${c.riskPct||2} % des Kontos, höchstens ${c.maxOpen||3} Positionen, Hebel bis ${c.maxLev||10}x. Dreht die Empfehlung klar ins Gegenteil, schließt der Bot. ${tail}`;
}
function fillMeinBot(){
  const el=document.getElementById('botMain');if(!el)return;
  if(!srvOk()){el.innerHTML='<div class="banner amber"><span><b>Dieses Gerät ist noch nicht mit dem Server verbunden.</b> Der Bot-Stand kommt über den Server. Verbinde das Gerät unter <a href="#einstellungen">Einstellungen</a>.</span></div>';return;}
  const which=(state.ui&&state.ui.bw)==='2'?'2':'1',s0=which==='2'?botSnap2:botSnap,at=which==='2'?botAt2:botAt;
  if(!s0||s0.mode!=='meinbot'){el.innerHTML=`${mbSwitch(which)}<div class="card"><h2 style="margin:0 0 6px">${which==='2'?'Daytrading-Bot':'Mein Bot'}</h2><p class="small" style="margin:0">${botErr?esc(botErr):(botLoadedOnce?(which==='2'?'Der Daytrading-Bot hat sich noch nicht gemeldet. Er muss auf dem Mac mini mit ./daybot.sh gestartet werden.':'Der Bot hat sich noch nicht gemeldet. Er startet auf dem Mac mini und sendet seinen Stand innerhalb weniger Minuten.'):'Lädt …')}</p></div>`;return;}
  const s=mbLive(s0),stale=at&&Date.now()-at>25*60e3,res=s.equity-s.start,V=mbVerdict(s),st=s.stats;
  el.innerHTML=`${mbSwitch(which)}${stale?`<div class="banner red"><span><b>Der Bot meldet sich nicht.</b> Letzter Stand vor ${mbAgo(botAt)}. Läuft er noch auf dem Mac mini?</span></div>`:''}${s.halted?`<div class="banner red"><span><b>Bot gestoppt:</b> ${esc(s.halted)}</span></div>`:''}
  <div class="card mb-hero">
    <div class="k">${esc(s.name||'Mein Bot')} · ${bEur(s.start,0)} Spielgeld</div>
    <div class="mb-eq"><b class="${bCol(res)}">${bEur(s.equity)}</b><span class="${bCol(res)}">${bEurS(res)} · ${bPct(s.ret,1)}</span></div>
    ${mbCurve(s)}
    <div class="mb-v ${V.cls}"><b>${esc(V.head)}</b><span>${esc(V.txt)}</span></div>
    <p class="small mute" style="margin:8px 0 0">Der Bot folgt den Empfehlungen dieser App: Sobald bei einem deiner Favoriten ein Long oder Short empfohlen wird, kauft er mit dem vorgeschlagenen Hebel und Betrag ein und setzt Stop-Loss und Take-Profit. Alles ist Spielgeld.</p>
  </div>
  <div class="mb-tiles">
    <div><span>Trades</span><b>${st.n}</b><small>${st.winRate!=null?st.winRate+' % im Plus':'noch keine'}</small></div>
    <div><span>Kosten</span><b>${bEur(st.fees+st.interest)}</b><small>Gebühren + Zinsen, abgeschlossen</small></div>
    <div><span>Größter Rückgang</span><b>${st.maxDD>0?'−'+String(st.maxDD).replace('.',',')+' %':'–'}</b><small>vom Höchststand</small></div>
    <div><span>Bester / schlechtester</span><b class="small-b">${st.best!=null?bEurS(st.best,0)+' / '+bEurS(st.worst,0):'–'}</b><small>Trade</small></div>
  </div>
  <h3 class="dk-h">Offene Positionen (${s.open.length})</h3>
  ${s.open.length?s.open.map(mbPosHtml).join(''):`<div class="card small mute">Gerade keine Position. Der Bot wartet auf eine Empfehlung ab Stufe „${s.cfg&&s.cfg.minLevel==='klar'?'klarer Hinweis':'schwacher Hinweis'}".${s.block?` Zuletzt abgelehnt: ${esc(s.block.sym)} (${esc(s.block.why)}).`:''}</div>`}
  <h3 class="dk-h">Das sieht der Bot gerade</h3>
  <div class="mb-watch">${s.watching.map(w=>`<button type="button" class="mb-w" data-act="openchart" data-sym="${esc(w.sym)}"><b>${esc(w.sym)}</b><span class="vchip vc-${w.verdict==='LONG'?'long':w.verdict==='SHORT'?'short':'wait'} mb-chip">${w.verdict==='ABWARTEN'?'ABWARTEN':w.verdict}</span><span class="small mute">${esc(w.level==='klar'?'klarer Hinweis':w.level==='schwach'?'schwacher Hinweis':'kein Hinweis')} · ${w.pass}/${w.total} · ${esc(w.regime||'')}${w.hasPos?' · Position offen':''}</span><span class="mono mb-wp">${mbPx(w.price)}</span></button>`).join('')||'<div class="small mute">Noch keine Auswertung.</div>'}</div>
  <h3 class="dk-h">Letzte Trades</h3>
  ${s.closed.length?`<div class="card mb-closed">${s.closed.map(r=>`<div class="mb-c"><span><b>${esc(r.sym)}</b> <span class="small mute">${mbSide(r.side)} ${r.lev}x · ${esc(r.reason)}</span></span><span class="${bCol(r.pnl)}">${bEurS(r.pnl)}</span><span class="small mute mb-cd">${mbAgo(r.closedAt)}</span></div>`).join('')}</div>`:'<div class="card small mute">Noch kein abgeschlossener Trade.</div>'}
  <div class="card small mute" style="margin-top:12px"><b>Regeln:</b> ${esc(mbRules(s))}</div>
  <p class="small mute" style="margin:8px 2px">Stand ${mbAgo(at)} · aktualisiert sich selbst.</p>`;
}
function viewMeinBot(){setTimeout(()=>{fillMeinBot();botLoad();},0);return '<div id="botMain"></div>';}
Object.assign(VIEWS,{bot:viewMeinBot});
window.fillBot=fillMeinBot;

setInterval(()=>{if(typeof tab!=='undefined'&&tab==='bot'&&document.visibilityState==='visible'&&typeof fillBot==='function')fillBot();},5000);
