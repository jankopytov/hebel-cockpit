/* Reiter "Bot": zeigt den Stand des Papier-Bots (Konto, Kurve, Positionen, Entscheidungen, Trades). Daten kommen vom Server (/api/bot). */
'use strict';
let botSnap=null,botAt=0,botErr='',botBusy=false,botLoadedOnce=false,botRetry=0,botSnap2=null,botAt2=0;
const bEur=(n,d=2)=>(n<0?'−':'')+Math.abs(n).toLocaleString('de-DE',{minimumFractionDigits:d,maximumFractionDigits:d})+' €';
const bEurS=(n,d=2)=>(n>=0?'+':'−')+Math.abs(n).toLocaleString('de-DE',{minimumFractionDigits:d,maximumFractionDigits:d})+' €';
const bPct=(n,d=1)=>(n>=0?'+':'−')+Math.abs(n).toFixed(d).replace('.',',')+' %';
const bCol=n=>n>0.005?'pos':n<-0.005?'neg':'mute';
async function botLoad(){
  if(botBusy||!srvOk())return;botBusy=true;
  try{const [j,j2]=await Promise.all([api('/api/bot'),api('/api/bot?k=bot2').catch(()=>null)]);botSnap=j.snap;botAt=j.at;botSnap2=(j2&&j2.snap)||null;botAt2=(j2&&j2.at)||0;botErr='';}
  catch(e){botErr=e.message;if(!botSnap&&(botRetry=(botRetry||0)+1)<=4)setTimeout(botLoad,5000*botRetry);}
  if(botSnap)botRetry=0;
  botBusy=false;botLoadedOnce=true;fillBot();
}
function curveSvg(s){
  const c=s.curve||[];if(c.length<2)return '<div class="empty">Die Kurve füllt sich in den nächsten Minuten.</div>';
  const W=600,H=170,P=8,t0=c[0][0],t1=c[c.length-1][0],vals=c.map(x=>x[1]),lo=Math.min(s.start,...vals),hi=Math.max(s.start,...vals),rg=(hi-lo)||1;
  const X=t=>P+(W-2*P)*(t-t0)/Math.max(1,t1-t0),Y=v=>P+(H-2*P)*(1-(v-lo)/rg),up=s.equity>=s.start,clr=up?'var(--good)':'var(--bad)';
  const pts=c.map(x=>X(x[0]).toFixed(1)+','+Y(x[1]).toFixed(1)).join(' ');
  return `<svg viewBox="0 0 ${W} ${H}" class="bt-curve" role="img" aria-label="Kontoverlauf"><line x1="${P}" x2="${W-P}" y1="${Y(s.start).toFixed(1)}" y2="${Y(s.start).toFixed(1)}" stroke="var(--mute)" stroke-dasharray="4 5" opacity=".7"/>
    <polygon points="${P},${Y(s.start).toFixed(1)} ${pts} ${X(t1).toFixed(1)},${Y(s.start).toFixed(1)}" fill="${clr}" opacity=".12"/><polyline fill="none" stroke="${clr}" stroke-width="2.5" stroke-linejoin="round" points="${pts}"/>
    <circle cx="${X(t1).toFixed(1)}" cy="${Y(vals[vals.length-1]).toFixed(1)}" r="4.5" fill="${clr}"/>
    <text x="${P+2}" y="14" font-size="12" fill="var(--mute)">${bEur(hi)}</text><text x="${P+2}" y="${H-5}" font-size="12" fill="var(--mute)">${bEur(lo)}</text><text x="${W-P-2}" y="${Math.max(14,Y(s.start)-5).toFixed(1)}" font-size="11" fill="var(--mute)" text-anchor="end">Start ${bEur(s.start,0)}</text></svg>`;
}
function botPosHtml(p){
  const f=Math.max(0,Math.min(1,(p.price-p.stop)/((p.tp-p.stop)||1))),fe=Math.max(0,Math.min(1,(p.entry-p.stop)/((p.tp-p.stop)||1)));
  const long=p.side==='long';
  return `<div class="bt-pos ${p.pnl>=0?'up':'down'}"><div class="bt-ph"><b>${esc(p.sym.replace('-USDT',''))}</b><span class="tag ${long?'':'th'}" style="${long?'':'background:var(--bad-bg);color:var(--bad)'}">${long?'Long':'Short'} ${p.lev}x</span><span class="bt-pp mono ${bCol(p.pnl)}">${bEurS(p.pnl)} <small>${bPct(p.pnlPct,1)}</small></span></div>
    <div class="bt-bar" aria-hidden="true"><i class="e" style="left:${(fe*100).toFixed(1)}%"></i><i class="m" style="left:${(f*100).toFixed(1)}%"></i></div>
    <div class="bt-bl"><span class="neg">Stop ${px(p.stop)}</span><span class="mute">Einstieg ${px(p.entry)}</span><span class="pos">Ziel ${px(p.tp)}</span></div>
    <div class="small mute">Einsatz ${bEur(p.margin)} · jetzt ${px(p.price)}${p.be?' · Stop auf Einstieg gezogen':''} · seit ${ago(p.openedAt)}</div></div>`;
}
function botVerdict(s){
  const n=s.stats.trades;
  if(n<10)return {cls:'mute',t:'Zu früh für eine Bewertung. Einzelne Gewinne oder Verluste sagen noch nichts aus.'};
  const pf=s.stats.pf==null?99:s.stats.pf;
  if(n<30)return {cls:'mute',t:`Tendenz: ${pf>1.2&&s.stats.avgR>0?'bisher positiv':pf<0.9?'bisher negativ':'bisher offen'}, aber noch nicht belastbar.`};
  if(pf>1.2&&s.stats.avgR>0&&s.stats.dd<15)return {cls:'pos',t:'Bisher gut: Gewinne überwiegen nach allen Kosten, der Rückgang blieb klein. Noch ein paar Wochen weiter beobachten, bevor echtes Geld infrage kommt.'};
  if(pf<1||s.stats.avgR<=0)return {cls:'neg',t:'Bisher nicht überzeugend: Nach Gebühren bleibt kein Vorteil. Kein echtes Geld einsetzen.'};
  return {cls:'mute',t:'Gemischtes Bild. Weiter beobachten, noch kein klarer Vorteil.'};
}
function botDetailInto(el,s0){
  if(!srvOk()){el.innerHTML='<div class="banner amber"><span><b>Dieses Gerät ist noch nicht mit dem Server verbunden.</b> Der Bot-Stand kommt über den Server. Verbinde das Gerät unter <a href="#einstellungen">Einstellungen</a> mit dem Kopplungs-Code.</span></div>';return;}
  const s=s0;
  if(!s){el.innerHTML=`${botErr?`<div class="banner red">${esc(botErr)}</div>`:''}<div class="card"><h2>Bot</h2><p class="small" style="margin:0">${botLoadedOnce?'Der Bot hat noch keinen Stand gesendet.':'Lade …'}</p><p class="small mute">Starte den Bot auf dem Mac mini: <span class="mono">cd ~/Projekte/trading/bot &amp;&amp; ./start.sh</span>. Nach ein bis zwei Minuten erscheint hier sein Stand.</p></div>`;return;}
  const age=Date.now()-(botAt||s.at),stale=age>25*60e3,st=stale?'offline':(/Notbremse/.test(s.status)?'red':/Pause/.test(s.status)?'amber':'green');
  const stTxt=stale?`Bot offline? Letzter Stand ${ago(botAt)}`:s.status==='läuft'?'Bot läuft':s.status;
  const v=botVerdict(s),bm=s.benchRet!=null?s.benchRet:(s.bench&&s.bench.p0?(s.bench.price/s.bench.p0-1)*100:null),fut=Math.min(100,Math.round(s.stats.trades/30*100));
  el.innerHTML=`${botErr?`<div class="banner red">${esc(botErr)}</div>`:''}
  <div class="card bt-top">
    <div class="bt-stat"><span class="bt-dot ${st}"></span><b>${esc(stTxt)}</b><span class="small mute">· Papiermodus, kein echtes Geld · Stand ${ago(botAt||s.at)}</span></div>
    <div class="bt-eq"><span class="mono">${bEur(s.equity)}</span><span class="chg ${s.ret>0.005?'up':s.ret<-0.005?'down':''}">${bPct(s.ret,2)}</span></div>
    <div class="small mute">Start ${bEur(s.start,0)} · heute <b class="${bCol(s.day.pnl)}">${bEurS(s.day.pnl)}</b>${bm!=null?` · BTC einfach gehalten: <b class="${bCol(bm)}">${bPct(bm,1)}</b>`:''}</div>
    ${s.halted?`<div class="dc-adv red" style="margin-top:8px">${esc(s.halted)}</div>`:''}
    ${curveSvg(s)}
  </div>
  <div class="card" style="margin:12px 0"><div class="k">Fortschritt zur Bewertung</div><div class="bt-prog"><i style="width:${fut}%"></i></div><div class="small"><b>${s.stats.trades}</b> von 30 Trades · ${esc(v.t)}</div>
    <div class="pgk" style="margin-top:12px"><div><span>Trefferquote</span><b>${s.stats.trades?Math.round(s.stats.win)+' %':'–'}</b></div><div><span>Profitfaktor</span><b>${s.stats.pf==null?(s.stats.trades?'∞':'–'):s.stats.pf.toFixed(2).replace('.',',')}</b><small>über 1,2 ist gut</small></div><div><span>Ø Ergebnis je Trade</span><b class="${bCol(s.stats.avgR)}">${s.stats.trades?s.stats.avgR.toFixed(2).replace('.',',')+' R':'–'}</b></div><div><span>Gebühren und Zinsen</span><b>${bEur(s.stats.fees)}</b></div><div><span>Größter Rückgang</span><b>${s.stats.dd.toFixed(1).replace('.',',')} %</b></div><div><span>Bester / schlechtester</span><b>${s.stats.trades?bEurS(s.stats.best)+' / '+bEurS(s.stats.worst):'–'}</b></div></div></div>
  <h2 class="pg-h">Offene Positionen</h2>${s.positions.length?s.positions.map(botPosHtml).join(''):'<div class="card"><div class="small mute">Gerade keine Position. Der Bot wartet auf ein Signal mit mindestens '+s.cfg.minConfidence+' % Sicherheit.</div></div>'}
  <h2 class="pg-h">Aktuelle Einschätzung der Märkte</h2><div class="bt-decs">${(s.decisions||[]).map(d=>{const c=d.verdict==='LONG'?'long':d.verdict==='SHORT'?'short':'wait';return `<div class="bt-dec"><div><b>${esc(d.sym.replace('-USDT',''))}</b><span class="sg sg-${c}">${d.verdict==='ABWARTEN'?'WARTEN':d.verdict}</span></div><div class="small mute">${d.conf} % sicher · ▲ ${d.up} % ▼ ${d.down} %</div>${d.note?`<div class="small">${esc(d.note)}</div>`:''}<div class="small mute">${ago(d.at)}</div></div>`;}).join('')||'<div class="small mute">Noch keine Einschätzung.</div>'}</div>
  <h2 class="pg-h">Letzte Trades</h2>${s.closed.length?`<div class="card" style="padding:4px 14px">${s.closed.slice(0,12).map(t=>`<div class="bt-tr"><div><b>${esc(t.sym.replace('-USDT',''))}</b> <span class="small mute">${t.side==='long'?'Long':'Short'} ${t.lev}x${t.fee!=null?` · Kosten ${(Math.round(((t.fee||0)+(t.int||0)+(t.slip||0))*100)/100).toLocaleString('de-DE')} € (Gebühr ${(Math.round((t.fee||0)*100)/100).toLocaleString('de-DE')}, Zinsen ${(Math.round((t.int||0)*100)/100).toLocaleString('de-DE')}, Schlupf ${(Math.round((t.slip||0)*100)/100).toLocaleString('de-DE')})`:''} · ${esc({tp:'Ziel erreicht',stop:'Stop',breakeven:'Stop auf Einstieg',liq:'liquidiert',notbremse:'Notbremse',teil:'Teilgewinn',zeit:'Zeitausstieg',umkehr:'Gegensignal'}[t.reason]||t.reason)} · ${ago(t.closedAt)}</span></div><div class="mono ${bCol(t.pnl)}">${bEurS(t.pnl)}${t.r!=null?` <small class="mute">${t.r.toFixed(1).replace('.',',')} R</small>`:''}</div></div>`).join('')}</div>`:'<div class="card"><div class="small mute">Noch kein Trade abgeschlossen.</div></div>'}
  <p class="small mute" style="margin:12px 2px">Der Bot handelt mit Spielgeld nach den Empfehlungen des Cockpits, mit echten KuCoin-Kursen sowie Gebühren, Zinsen und Schlupf. Regeln: Sicherheit mindestens ${s.cfg.minConfidence} %, Hebel ${s.cfg.minLev} bis ${s.cfg.maxLev}x, höchstens ${s.cfg.riskPct} % Risiko je Trade, ${s.cfg.maxOpen} Positionen, ${s.cfg.maxTradesPerDay} Trades pro Tag. Keine Anlageberatung.</p>`;
}
let botSel=null,botSort='ret';
function labDetail(snap,id){
  const v=snap.variants.find(x=>x.id===id);if(!v)return null;
  return {...v,created:snap.created,decisions:(snap.decisions||[]).map(d=>({...d,note:''})),benchRet:snap.bench&&snap.bench.btc?snap.bench.btc.ret:null,
    cfg:{minConfidence:v.cfg.minConf||0,riskPct:snap.cfg.riskPct,minLev:snap.cfg.minLev,maxLev:snap.cfg.maxLev,maxOpen:v.cfg.maxOpen,maxTradesPerDay:v.cfg.maxTradesPerDay}};
}
function labHtml(snap){
  const vsAll=(typeof labVariants==='function'?labVariants(snap):snap.variants).slice(),vs=vsAll.filter(v=>!v.control||botCtl),ctl=vsAll.filter(v=>v.control&&v.stats.trades>0),ctlR=ctl.length?ctl.reduce((a,v)=>a+v.stats.avgR,0)/ctl.length:null;
  const keys={ret:v=>v.ret,avgR:v=>v.stats.trades>=3?v.stats.avgR:-99,trades:v=>v.stats.trades};vs.sort((a,b)=>keys[botSort](b)-keys[botSort](a));
  const age=Date.now()-(botAt||snap.at),stale=age>25*60e3,days=(Date.now()-snap.created)/864e5;
  const bt=snap.bench&&snap.bench.btc,ew=snap.bench&&snap.bench.ew;
  const chip=(k,l)=>`<button class="chip ${botSort===k?'on':''}" data-act="botsort" data-v="${k}">${l}</button>`;
  return `${botErr?`<div class="banner red">${esc(botErr)}</div>`:''}
  <div class="card bt-top"><div class="bt-stat"><span class="bt-dot ${stale?'offline':'green'}"></span><b>${stale?`Labor offline? Letzter Stand ${ago(botAt)}`:'Labor läuft'}</b><span class="small mute">· Spielgeld, kein echtes Geld · Stand ${ago(botAt||snap.at)}</span></div>
    <div class="pgk"><div><span>Konten</span><b>${vsAll.length}</b><small>je ${bEur(snap.start,0)} Spielgeld</small></div><div><span>Märkte</span><b>${snap.markets}</b><small>${snap.counts?snap.counts.signals+' mit Signal':''}</small></div>
    <div><span>Läuft seit</span><b>${days<1?Math.round(days*24)+' Std.':days.toFixed(1).replace('.',',')+' Tage'}</b><small>${snap.scans} Durchläufe</small></div>
    <div><span>Zum Vergleich</span><b class="${bt?bCol(bt.ret):''}">${bt?'BTC '+bPct(bt.ret,1):'–'}</b><small>${ew?'alle Märkte '+bPct(ew.ret,1):''}</small></div></div>
    ${healthLine(snap)}<p class="small mute" style="margin:8px 0 0">Jedes Konto folgt einer anderen Strategie, alle auf denselben Kursen mit denselben Kosten. Die Zufalls-Konten (Kontrolle) steigen ohne Grund ein: Nur wer sie klar schlägt, hat mehr als Glück. Der Punkt zeigt die Ampel: grün belastbar, gelb unsicher, rot Zufall.</p></div>
  <div class="chips" style="margin:12px 0 8px"><span class="small mute" style="align-self:center">Sortieren:</span>${chip('ret','Ergebnis')}${chip('avgR','Ø je Trade')}${chip('trades','Trades')}</div>
  <div class="lb">${vs.map((v,i)=>{
    const n=v.stats.trades,adv=(ctlR!=null&&!v.control&&n>=5)?v.stats.avgR-ctlR:null,tag=n>=30?'belastbar':n>=10?'Tendenz':'zu früh';
    return `<div class="lb-row ${v.control?'ctl':''}" data-act="botsel" data-id="${esc(v.id)}" tabindex="0" role="button"><div class="lb-rank">${i+1}</div>
      <div class="lb-main"><b>${ampel(v.ev&&v.ev.ampel)}${v.control?'★ ':''}${esc(v.name)}</b><div class="small mute">${n} Trades${n?` · Treffer ${Math.round(v.stats.win)} % · PF ${v.stats.pf==null?'∞':v.stats.pf.toFixed(2).replace('.',',')}`:''} · <span class="lb-t">${tag}</span>${v.positions.length?` · ${v.positions.length} offen`:''}${v.status!=='läuft'?` · <b class="neg">${esc(v.status)}</b>`:''}</div>
      ${adv!=null?`<div class="small ${bCol(adv)}">${adv>=0?'+':'−'}${Math.abs(adv).toFixed(2).replace('.',',')} R je Trade gegenüber Zufall</div>`:''}</div>
      <div class="lb-r"><b class="mono ${bCol(v.ret)}">${bPct(v.ret,2)}</b><span class="small mute mono">${bEur(v.equity)}</span></div></div>`;}).join('')}</div>
  <button class="s" data-act="botctl" style="margin:10px 0">${botCtl?'Zufalls-Konten ausblenden':`Zufalls-Konten anzeigen (${vsAll.filter(v=>v.control).length}${ctlR!=null?', Ø '+(ctlR>=0?'+':'−')+Math.abs(ctlR).toFixed(2).replace('.',',')+' R':''})`}</button>
  <p class="small mute" style="margin:12px 2px">Ø je Trade in R: 1 R ist der Betrag, den ein Stop kostet. Positiv nach Kosten heißt: Die Strategie verdient im Schnitt mehr, als sie an Gebühren, Zinsen und Schlupf zahlt. Belastbar wird das erst ab etwa 30 Trades je Konto und mehreren Wochen. Keine Anlageberatung.</p>`;
}
function fillBot(){
  const el=document.getElementById('botMain');if(!el)return;
  if(!srvOk()){el.innerHTML='<div class="banner amber"><span><b>Dieses Gerät ist noch nicht mit dem Server verbunden.</b> Der Bot-Stand kommt über den Server. Verbinde das Gerät unter <a href="#einstellungen">Einstellungen</a> mit dem Kopplungs-Code.</span></div>';return;}
  const s=botSnap;
  if(s&&s.v===2){
    if(botSel){const d=labDetail(s,botSel);if(d){botDetailInto(el,d);el.insertAdjacentHTML('afterbegin',`<button class="s" data-act="botback" style="margin-bottom:10px">‹ Zurück zur Rangliste</button><h2 style="margin:0 0 10px">${esc(d.name)}</h2><p class="small mute" style="margin:0 0 10px">${esc(d.desc||'')}</p>`);return;}botSel=null;}
    el.innerHTML=labShell(s);return;
  }
  botDetailInto(el,s);
}
function viewBot(){setTimeout(()=>{fillBot();botLoad();},0);return '<div id="botMain"></div>';}
Object.assign(VIEWS,{bot:viewBot});
setInterval(()=>{if(tab==='bot'&&document.visibilityState==='visible')botLoad();},30000);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&tab==='bot')botLoad();});
