/* Startseite "Entscheidung": analysiert alle Maerkte selbst und sagt das Ergebnis (LONG, SHORT, ABWARTEN) mit Prozenten.
   Regelanalyse laeuft lokal und kostenlos, die KI-Gegenpruefung ueber den Server (gemeinsam gespeichert, damit nicht jeder neu bezahlt). */
'use strict';
const DEC_MIN=20*60*1000,DEC_MAXAGE=12*3600*1000,DEC_REFRESH=8*3600*1000,BATCH=4;
const decRule={};let decBusy=false,decStep='',decErr='',decTimer=null,decLoadedAt=0;
const decSleep=ms=>new Promise(r=>setTimeout(r,ms));
const decSyms=()=>favs().slice(0,8);

async function decLoadCandles(sym){
  const stock=isStock(sym),ivs=stock?['1h','1d']:['15m','1h','4h','1d'];
  for(const iv of ivs){await candles(sym,iv).catch(()=>null);if(stock)await decSleep(1200);}
}
function decComputeOne(sym){
  const inp=lageInput(sym);
  if(!inp){decRule[sym]=null;return;}
  const an=Analysis.analyze(inp);
  decRule[sym]=an?{an,inp,t:Date.now(),rule:Decide.ruleVerdict(an,{price:inp.price,settings:state.s,macro:inp.macro})}:null;
}
function decCompute(){decSyms().forEach(decComputeOne);}
function decAiAge(){return state.dec&&state.dec.t?Date.now()-state.dec.t:Infinity;}
const decPartial={};
function decItemAge(it){return Date.now()-((it&&it.t)||(state.dec&&state.dec.t)||0);}
function decAiFor(sym){if(decPartial[sym])return decPartial[sym];const it=state.dec&&state.dec.items&&state.dec.items[sym];return it&&decItemAge(it)<DEC_MAXAGE?it:null;}
/* Fingerabdruck eines Marktes: aendert er sich nicht wesentlich, wird die KI nicht erneut gefragt */
function decSig(e,ranked){
  const top=(ranked||[]).find(n=>n.syms&&n.syms.includes(e.sym));
  return [e.r.rule.verdict,Math.round(e.r.an.score/12),Math.round(e.r.an.confidence/15),top?top.title.toLowerCase().slice(0,30):'',e.pos.length].join('|');
}
function decNeedsAI(e,ranked){const it=state.dec&&state.dec.items&&state.dec.items[e.sym];return !it||decItemAge(it)>DEC_REFRESH||it.sig!==decSig(e,ranked);}
function decTodo(force,syms){
  const ranked=typeof newsRanked==='function'?newsRanked():[];
  return (syms||decSyms()).map(decEntry).filter(e=>e.r&&(force||decNeedsAI(e,ranked)));
}
function decEntry(sym){
  const r=decRule[sym],ai=decAiFor(sym),d=r?Decide.merge(r.rule,ai):(ai?Decide.merge(null,ai):null);
  const pos=state.pos.filter(p=>p.asset===sym);
  const advice=d&&pos.length?pos.map(p=>({p,a:Decide.advise({side:p.side,entry:p.entry,price:priceOf(sym),lev:p.lev},d)})).filter(x=>x.a):[];
  const worst=advice.find(x=>x.a.kind==='red')||advice[0]||null;
  return {sym,d,r,pos,advice,adviceTop:worst?worst.a:null,ai};
}
function decEntries(){return decSyms().map(decEntry);}
/* Eingabe fuer die KI: alles Berechnete je Markt, kompakt. Pro Markt eine kurze Anfrage (schnell, robust am Handy). */
function decMarketInput(e,ranked){
  const a=e.r.an,top=ranked.filter(n=>n.syms&&n.syms.includes(e.sym)).slice(0,3).map(n=>{const rc=reactionFor(n);return {titel:n.title,wichtigkeit:n.score,richtung:n.dir>0?'stützend':n.dir<0?'belastend':'unklar',alterStd:Math.round(n.ageH),kursSeitMeldungProzent:rc?+rc.movePct.toFixed(2):null};});
  return {symbol:e.sym,name:alias(e.sym),art:isStock(e.sym)?'Aktie':'Krypto',preis:e.r.inp.price,
    technik:{score:a.score,sicherheit:a.confidence,einigkeitZeitebenenProzent:a.agreement,zeitebenen:a.tf.map(t=>({ebene:t.name,score:t.score,rsi:Math.round(t.rsi),regime:t.regime})),schwankungTagProzent:a.sigmaDaily?+(a.sigmaDaily*100).toFixed(2):null,
      spanne24h:a.day?[+a.day.lo.toPrecision(5),+a.day.hi.toPrecision(5)]:null,gruendeDafuer:a.pros.slice(0,3).map(f=>f.text),gruendeDagegen:a.cons.slice(0,3).map(f=>f.text),warnungen:a.caveats},
    regelentscheidung:{entscheidung:e.r.rule.verdict,wahrscheinlichkeitenProzent:e.r.rule.probs},
    nachrichtenMarkt:e.r.inp.news?{stimmung:Nach.label(e.r.inp.news.score,e.r.inp.news.n),anzahl:e.r.inp.news.n,wichtigste:top}:{hinweis:'keine Daten'},
    offenePositionen:e.pos.map(p=>({seite:p.side,hebel:p.lev,einstieg:p.entry,ergebnisProzent:(()=>{const pr=priceOf(e.sym);return pr&&p.entry?+(((pr/p.entry-1)*(p.side==='short'?-1:1))*100).toFixed(2):null;})()}))};
}
function decHead(){
  const ms=typeof macroSum==='function'?macroSum():null;
  return {datum:new Date().toISOString(),regeln:{kapital:state.s.capital,maxVerlustProTradeProzent:state.s.riskPct,maxHebel:state.s.maxLev},
    politikUndWirtschaft:ms?{gesamt:Nach.describe(ms,'Politik und Wirtschaft'),stimmung:ms.label,angespannt:ms.hot,themen:ms.themes.map(t=>({thema:t.name,stimmung:t.label,meldungen:t.n,beispiele:t.items.slice(0,2).map(i=>i.title)}))}:null};
}
const DEC_Q='Kreuze alle Signale (Technik, Nachrichten, Politik, Regelentscheidung, Positionen) und entscheide für jeden Markt in der Liste maerkte. Antworte nur mit dem JSON nach Schema und fasse dich kurz.';
async function decAI(force,only){
  const todo=decTodo(force,only);if(!todo.length)return 0;
  const ranked=typeof newsRanked==='function'?newsRanked():[],results={},errs=[];let done=0,model='';
  const batches=[];for(let i=0;i<todo.length;i+=BATCH)batches.push(todo.slice(i,i+BATCH));
  let idx=0;
  async function worker(){
    while(idx<batches.length){
      const bt=batches[idx++];
      try{
        const j=await aiCall({format:'json',tier:'fast',max_tokens:340*bt.length+160,question:DEC_Q,context:{...decHead(),maerkte:bt.map(e=>decMarketInput(e,ranked))}},{attempts:3,timeout:70000});
        const r=Decide.parseAI(j.answer);model=j.model||model;
        bt.forEach(e=>{const it=r&&r.items[e.sym];if(it){it.sig=decSig(e,ranked);it.t=Date.now();it.by=(state.s.me||'').trim()||'Ich';it.model=j.model||'';results[e.sym]=it;decPartial[e.sym]=it;}else errs.push(`${e.sym}: Antwort unvollständig`);});
      }catch(err){bt.forEach(e=>errs.push(`${e.sym}: ${err.message}`));}
      done+=bt.length;decStep=`KI prüft die Märkte … ${Math.min(done,todo.length)} von ${todo.length}`;fillDecision();
    }
  }
  await Promise.all([worker(),worker()]);
  if(!Object.keys(results).length)throw new Error(errs[0]||'Die KI-Prüfung hat keine Antwort geliefert.');
  const keep=(state.dec&&state.dec.items)||{};
  state.dec={t:Date.now(),by:(state.s.me||'').trim()||'Ich',model,items:{...keep,...results},gesamt:null};
  Object.keys(decPartial).forEach(k=>delete decPartial[k]);
  save();
  if(errs.length)decErr=`Für ${errs.length} von ${todo.length} Märkten kam keine KI-Antwort (${errs[0]}). Die Regelanalyse gilt trotzdem.`;
  return Object.keys(results).length;
}
async function decRefresh(force){
  if(decBusy)return;decBusy=true;decErr='';
  try{
    decStep='Nachrichten laden …';fillDecision();
    if(srvOk())await loadAll(!!force).catch(()=>null);
    decStep='Kurse und Charts laden …';fillDecision();
    const syms=decSyms(),cr=syms.filter(s=>!isStock(s)),st=syms.filter(isStock);
    await Promise.all(cr.map(decLoadCandles));
    for(const s of st){await decLoadCandles(s);}
    decCompute();decLoadedAt=Date.now();decStep='';fillDecision();
    const want=srvOk()&&(state.s.autoAI!==false||force)&&(force||(decAiAge()>DEC_MIN&&decTodo(false).length>0));
    if(want){decStep='KI prüft die Märkte …';fillDecision();try{const n=await decAI(!!force);if(force&&n===0)decErr='';}catch(e){decErr=e.message;}}
  }catch(e){decErr=e.message||'Fehler';}
  finally{decBusy=false;decStep='';decCompute();fillDecision();}
}
/* ===== Anzeige ===== */
const VTXT={LONG:['LONG','auf steigende Kurse setzen'],SHORT:['SHORT','auf fallende Kurse setzen'],ABWARTEN:['ABWARTEN','kein Trade jetzt']};
const vcls=v=>v==='LONG'?'long':v==='SHORT'?'short':'wait';
function probBar(p){
  const seg=(c,v,l)=>`<i class="${c}" style="flex:${Math.max(v,6)}" title="${l}">${v} %</i>`;
  return `<div class="pbar" role="img" aria-label="Steigt ${p.up} Prozent, seitwärts ${p.side} Prozent, fällt ${p.down} Prozent">${seg('up',p.up,'steigt')}${seg('side',p.side,'seitwärts')}${seg('down',p.down,'fällt')}</div><div class="plab"><span class="pos">▲ steigt</span><span>● seitwärts</span><span class="neg">▼ fällt</span></div>`;
}
function planHtml(d){
  const p=d.plan;if(!p)return '';
  const f=n=>px(n),pc=n=>n.toFixed(1).replace('.',',')+' %';
  return `<div class="dc-plan"><div class="k">Vorschlag bei ${d.verdict==='LONG'?'Long':'Short'}</div><div class="kv">
    <div><span>Stop</span><b>${f(p.stop)}</b><small class="neg">${p.dir>0?'−':'+'}${pc(p.stopPct)}</small></div>
    <div><span>Ziel (2 : 1)</span><b>${f(p.tp)}</b><small class="pos">${p.dir>0?'+':'−'}${pc(p.tpPct)}</small></div>
    <div><span>Hebel</span><b>${p.lev}x</b></div><div><span>Einsatz</span><b>${money(p.margin)}</b></div>
    <div><span>Max. Verlust</span><b class="neg">${money(p.maxLoss)}</b></div>${p.odds?`<div><span>Ziel vor Stop</span><b>${Math.round(p.odds.hit)} %</b><small>nötig: ${Math.round(p.odds.breakEven)} %</small></div>`:''}</div></div>`;
}
function ageTxt(){const a=decAiAge();return a===Infinity?'':a<6e4?'gerade eben':ago(state.dec.t);}
function cardHtml(e){
  const d=e.d,price=priceOf(e.sym);
  if(!d)return `<article class="dc v-wait"><div class="dc-h"><b class="dc-sym">${esc(e.sym)}</b><span class="mute small">${esc(alias(e.sym))}</span></div><div class="empty">${isStock(e.sym)&&!srvOk()?'Aktien brauchen den Server (Einstellungen).':decBusy?'Wird analysiert …':'Noch keine Kursdaten für diesen Markt.'}</div></article>`;
  const v=VTXT[d.verdict],cl=vcls(d.verdict),agree=d.agree==='ja'?'<span class="pos">Regeln und KI sind einig</span>':d.agree==='teilweise'?'<span class="warn">Regeln und KI nicht ganz einig</span>':d.agree==='nein'?'<span class="neg">Regeln und KI widersprechen sich</span>':d.source==='regeln'?'<span class="mute">Nur Regelanalyse</span>':'';
  const adv=e.adviceTop?`<div class="dc-adv ${e.adviceTop.kind}"><b>Deine Position${e.pos.length>1?'en':''}:</b> ${esc(e.adviceTop.text)}${e.adviceTop.pnlLevPct!=null?` <span class="mono">(${Nach.fmtPct(e.adviceTop.pnlLevPct)} mit Hebel)</span>`:''}</div>`:'';
  const li=a=>a&&a.length?`<ul>${a.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:'<div class="mute small">–</div>';
  return `<article class="dc v-${cl}">
    <div class="dc-h"><b class="dc-sym">${esc(e.sym)}</b><span class="mute small dc-name">${esc(alias(e.sym))}</span><span class="dc-price mono">${price?px(price)+(typeof src!=='undefined'&&src==='KuCoin'&&!isStock(e.sym)?' USDT':' €'):''}</span><button class="s dc-chart" data-act="openchart" data-sym="${esc(e.sym)}">Chart</button></div>
    <div class="dc-v"><span class="vchip vc-${cl}">${v[0]}</span><span class="vsub">${v[1]}</span><span class="dc-conf" title="Sicherheit der Einschätzung"><b>${d.conf} %</b> sicher</span></div>
    ${probBar(d.probs)}
    ${d.agree&&d.agree!=='ja'?`<p class="dc-f">${esc(d.widerspruch||'Regeln und KI sind sich nicht einig. Ohne Einigkeit lieber abwarten.')}</p>${d.fazit?`<p class="dc-ai"><b>KI-Einschätzung:</b> ${esc(d.fazit)}</p>`:''}`:(d.fazit?`<p class="dc-f">${esc(d.fazit)}</p>`:'')}
    <div class="dc-ag small">${agree}</div>
    ${adv}
    <details class="dc-more"><summary>Gründe, Risiken und Vorschlag</summary>
      <div class="dc-cols"><div><div class="k">Gründe</div>${li(d.gruende)}</div><div><div class="k">Risiken</div>${li(d.risiken)}</div></div>
      ${d.aendert?`<div class="small" style="margin:6px 0"><b>Was die Einschätzung kippen würde:</b> ${esc(d.aendert)}</div>`:''}
      ${d.agree==='ja'&&d.widerspruch?`<div class="small warn" style="margin:6px 0">${esc(d.widerspruch)}</div>`:''}
      ${d.caveats&&d.caveats.length?`<ul class="cav">${d.caveats.map(c=>`<li>${esc(c)}</li>`).join('')}</ul>`:''}
      ${planHtml(d)}
      <div class="small mute" style="margin-top:8px">Technik: Score ${d.score>0?'+':''}${d.score} von ±100, Einigkeit der Zeitebenen ${d.agreement} %. ${d.day?`Typische Spanne 24 Std.: ${px(d.day.lo)} bis ${px(d.day.hi)}.`:''}</div>
      ${d.plan?`<button class="p" style="width:100%;margin-top:10px" data-act="decticket" data-sym="${esc(e.sym)}">Ins Trade-Ticket übernehmen</button>`:''}
    </details>
  </article>`;
}
function fillDecision(){
  const el=document.getElementById('decMain');if(!el)return;
  const ents=decEntries(),ov=Decide.overall(ents.filter(e=>e.d).map(e=>({sym:e.sym,d:e.d,advice:e.adviceTop}))),g=state.dec&&state.dec.gesamt&&decAiAge()<DEC_MAXAGE?state.dec.gesamt:null;
  const order=ents.slice().sort((a,b)=>{const ra=a.d?(a.d.verdict!=='ABWARTEN'?2:1):0,rb=b.d?(b.d.verdict!=='ABWARTEN'?2:1):0;return rb-ra||((b.d&&b.d.conf)||0)-((a.d&&a.d.conf)||0);});
  const ai=decAiAge()<DEC_MAXAGE;
  const status=decBusy?`<span class="spin"></span> ${esc(decStep||'Analysiere …')}`:(ai?`KI-Prüfung ${ageTxt()}${state.dec.by?` (von ${esc(state.dec.by)})`:''} · ${esc(aiUsageTxt())}`:srvOk()?'KI-Prüfung steht aus':'Nur Regelanalyse. Server verbinden für die KI-Prüfung.');
  const autoInfo=srvOk()?` · Nachrichten ${allT?ago(allT):'…'}, aktualisiert sich selbst`:'';
  const lage=g&&g.lage?`<span class="tag">${esc(g.lage)}</span>`:'';
  if(typeof deskRender==='function'&&dkView()==='desk'){el.innerHTML=deskRender({ents,ov,g,status,autoInfo,decErr,busy:decBusy});return;}
  el.innerHTML=`${decErr?`<div class="banner red">${esc(decErr)}</div>`:''}
  ${typeof installHintHtml==='function'?installHintHtml():''}
  ${typeof tagesplanHtml==='function'?tagesplanHtml():''}
  ${typeof deskToggle==='function'?deskToggle():''}
  <div class="card dcsum">
    <div class="k">Fazit heute</div>
    <p class="dc-big">${esc(ov?ov.text:(decBusy?'Analysiere alle Märkte …':'Noch keine Daten.'))}</p>
    ${g&&g.fazit?`<p class="dc-ai"><b>KI-Fazit:</b> ${esc(g.fazit)}</p>`:''}
    ${ov?`<div class="cnt"><span class="c-long"><b>${ov.longs}</b> Long</span><span class="c-short"><b>${ov.shorts}</b> Short</span><span class="c-wait"><b>${ov.wait}</b> Abwarten</span>${lage}</div>`:''}
    ${ov&&ov.risk?`<div class="dc-adv red"><b>Achtung ${esc(ov.risk.sym)}:</b> die Analyse läuft gegen deine Position.</div>`:''}
    <div class="dc-status small mute">${status}${autoInfo}</div>
    <button class="p" data-act="decrefresh" style="width:100%;margin-top:8px" ${decBusy?'disabled':''}>${decBusy?'Analysiere …':'Jetzt neu analysieren'}</button>
  </div>
  ${order.map(cardHtml).join('')}
  <p class="small mute" style="margin:10px 2px">So entsteht die Entscheidung: Die App wertet Charts auf vier Zeitebenen, Muster, wichtige Meldungen und die politische Lage aus und berechnet daraus Wahrscheinlichkeiten. Eine KI prüft dieselben Daten unabhängig und kreuzt die Quellen. Nur wenn beide übereinstimmen, gibt es ein klares Signal, sonst lautet das Ergebnis Abwarten. Die Prozente sind Modellschätzungen für die nächsten 1 bis 7 Tage, keine Zusagen. Keine Anlageberatung. Hebelprodukte können zum Totalverlust führen.</p>`;
}
function viewDecision(){
  setTimeout(()=>{decCompute();fillDecision();decStart();},0);
  return `${srvOk()?'':'<div class="banner amber"><span><b>'+(HOSTED?'Dein Zugang fehlt oder ist abgelaufen.':'Dieses Gerät ist noch nicht mit dem Server verbunden.')+'</b>'+(HOSTED?' Öffne den Einladungs-Link, den du bekommen hast, oder gib unter Einstellungen den Code daraus ein. Sonst bitte um einen neuen Link.':'')+' Ohne Server gibt es nur die Regelanalyse für Krypto, keine News, keine Aktien und keine KI-Prüfung. Unter <a href="#einstellungen">Einstellungen</a> geht es mit "Mit Code verbinden". War das Gerät schon einmal verbunden? Dann hat Safari die gespeicherten Daten nach einigen Tagen gelöscht. Dauerhaft hält die Verbindung, wenn du die App über Teilen → Zum Home-Bildschirm installierst.</span></div>'}<div id="decMain"></div>`;
}
const decRules=()=>decSyms().some(s=>decRule[s]);
function decStart(){
  if(decBusy)return;
  const aiDue=srvOk()&&state.s.autoAI!==false&&decAiAge()>DEC_MIN&&decRules()&&decTodo(false).length>0;
  if(Date.now()-decLoadedAt>5*60000||aiDue)decRefresh(false);
}
Object.assign(VIEWS,{entscheidung:viewDecision});
clearInterval(decTimer);
decTimer=setInterval(()=>{
  if(tab!=='entscheidung'||document.visibilityState!=='visible')return;
  decCompute();fillDecision();           // Kurse laufen live, die Regelanalyse rechnet alle 20 Sekunden neu
  decStart();                             // Kerzen alle 5 Minuten, KI alle 30 Minuten
},20000);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&tab==='entscheidung'){decCompute();fillDecision();decStart();}});

function decTicket(sym){
  const e=decEntries().find(x=>x.sym===sym);if(!e||!e.d||!e.d.plan)return;
  const p=e.d.plan;
  state.sel=sym;state.t.side=p.dir>0?'long':'short';state.t.lev=Math.max(1,Math.min(20,Math.round(p.lev)));state.t.stopPct='auto';state.t.rr=2;state.t.margin='';state.t.entry='';
  state.ui.mp='trade';save();location.hash='#terminal';
}
