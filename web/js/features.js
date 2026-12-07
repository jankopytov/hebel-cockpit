/* Zusatzfunktionen: Server-Zugriff, Aktien, Chart mit Mustern, Strategien, News, Fragefeld.
   Laeuft nach app.js und nutzt dessen Zustand (state) und Helfer. */
'use strict';

/* ================= Server ================= */
const apiSleep=ms=>new Promise(r=>setTimeout(r,ms));
async function api(path,opt={}){
  const base=(state.s.api||'').trim().replace(/\/+$/,'');
  if(!base)throw new Error('Keine Server-Adresse in den Einstellungen');
  const post=(opt.method||'GET')!=='GET',attempts=opt.attempts||(post?1:2);
  let last=null;
  for(let n=0;n<attempts;n++){
    const ac=new AbortController(),to=setTimeout(()=>ac.abort(),opt.timeout||45000);
    try{
      const r=await fetch(base+path,{method:opt.method||'GET',headers:{'content-type':'application/json','x-app-token':state.s.token||''},body:opt.body?JSON.stringify(opt.body):undefined,signal:ac.signal});
      clearTimeout(to);
      let j=null;try{j=await r.json();}catch(e){}
      if(!r.ok){const er=new Error((j&&j.error)||('Server-Fehler '+r.status));er.http=r.status;
        if(r.status===401&&HOSTED&&!state.s.token&&!window.ZG_PENDING){SESS=false;er.message='Dein Zugang fehlt oder ist abgelaufen. Öffne deinen Einladungs-Link noch einmal oder bitte um einen neuen.';}
        if(r.status===429&&n<attempts-1){last=er;await apiSleep(4000+n*4000);continue;}
        throw er;}
      return j;
    }catch(e){
      clearTimeout(to);
      if(e.http)throw e;
      last=new Error(e&&e.name==='AbortError'?'Der Server antwortet zu langsam. Bitte noch einmal versuchen.':'Keine Verbindung zum Server. Prüfe das Internet und versuche es noch einmal.');
      if(n<attempts-1)await apiSleep(1500+n*1500);
    }
  }
  throw last||new Error('Keine Verbindung zum Server.');
}
/* Alle KI-Anfragen laufen hier durch: Verbrauchszähler pro Tag (nur auf diesem Gerät) */
function aiUsage(){
  const u=state.ui,day=new Date().toISOString().slice(0,10);
  if(!u.usage||u.usage.day!==day)u.usage={day,calls:0,in:0,out:0};
  return u.usage;
}
async function aiCall(body,opt={}){
  const j=await api('/api/ask',{method:'POST',attempts:opt.attempts||2,timeout:opt.timeout||90000,body});
  const us=aiUsage();us.calls++;if(j.usage){us.in+=j.usage.in||0;us.out+=j.usage.out||0;}
  try{localStorage.setItem(LS,JSON.stringify(state));}catch(e){}
  return j;
}
const aiUsageTxt=()=>{const u=aiUsage();return u.calls?`Heute: ${u.calls} KI-Anfragen, ${((u.in+u.out)/1000).toFixed(1).replace('.',',')} Tsd. Token`:'Heute noch keine KI-Anfrage';};
/* Wechselkurs Dollar -> Euro: US-Aktien kommen in Dollar, die App rechnet in Euro (wie die Anzeige bei deinem Broker). */
let fxUE=null;const stockCur={},stockVenue={};
async function fxLoad(){
  try{const f=JSON.parse(localStorage.getItem('hebel-fx')||'null');if(f&&f.r>0){if(!fxUE)fxUE=f.r;if(Date.now()-f.t<3600e3)return f.r;}}catch(e){}
  try{const j=await api('/api/fx?from=USD',{attempts:1,timeout:15000});if(j&&j.rate>0){fxUE=j.rate;try{localStorage.setItem('hebel-fx',JSON.stringify({r:j.rate,t:Date.now()}));}catch(e){}}}catch(e){}
  return fxUE;
}
async function serverCandles(sym,iv){
  const dv=typeof DERIVED!=='undefined'&&DERIVED[sym];
  if(dv){const j=await api(`/api/candles?symbol=${encodeURIComponent(dv.base)}&interval=${iv}&limit=300`);const a=live[sym]&&live[sym].p||dv.p0;return Array.isArray(j)&&j.length?derivedCandles(j,dv.lev,a):null;}
const j=await api(`/api/candles?symbol=${encodeURIComponent(sym)}&interval=${iv}&limit=300`);if(!Array.isArray(j)||!j.length)return null;
  if(j[0].cur==='EUR')return j;                                    // direkt von einer Euro-Börse
  if(stockCur[sym]&&stockCur[sym]!=='USD'&&!stockVenue[sym])return j; // Anbieter liefert schon Euro oder andere Währung
  const fx=await fxLoad();if(!fx)return null;return j.map(k=>({...k,o:k.o*fx,h:k.h*fx,l:k.l*fx,c:k.c*fx}));}
let lastPoll=0,lastCandle=0,stockErr='';
async function pollStocks(force){
  const now=Date.now();
  if(now-lastCandle>60000){lastCandle=now;if(tab==='terminal')candles(state.sel,state.ui.iv);}
  if(!state.s.api||!state.stocks.length)return;
  if(!force&&now-lastPoll<15000)return;lastPoll=now;
  try{
    const need=[...new Set(state.stocks.map(s=>DERIVED[s]?DERIVED[s].base:s))],j=await api('/api/quotes?symbols='+need.join(',')),fx=await fxLoad();stockErr='';
    state.stocks.filter(s=>DERIVED[s]).forEach(s=>{
      const d=DERIVED[s],q=j[d.base];if(!q||q.error)return;state.derived=state.derived||{};
      const r=derivedQuote(d,q,state.derived[s],new Date().toISOString().slice(0,10),state.prices[s]);state.derived[s]=r.anchor;const prev=live[s];
      live[s]={p:r.price,chg:r.chg,hi:r.hi,lo:r.lo,vol:0,at:Date.now(),srv:true,stock:true,derived:true,cur:'EUR',open:q.isOpen,dir:prev?(r.price>prev.p?1:r.price<prev.p?-1:prev.dir):0};
      if(typeof lvTok!=='undefined'){Object.keys(lvTok).filter(x=>lvTok[x].sym===s).forEach(x=>delete lvTok[x]);if(q.tick)lvTok[q.tick.s+'|'+s]={tok:q.tick.s,sym:s,ref:q.tick.ref,derived:{d,q}};else if(q.tickFh)lvTok['fh:'+q.tickFh.s+'|'+s]={fh:q.tickFh.s,sym:s,ref:q.tickFh.ref,derived:{d,q}};else Object.keys(lvTok).filter(x=>lvTok[x].sym===s).forEach(x=>delete lvTok[x]);}
    });
    Object.entries(j).forEach(([s,q])=>{if(!state.stocks.includes(s))return;
      if(q.error)return;const prev=live[s],usd=!q.currency||q.currency==='USD';stockCur[s]=q.currency||'USD';stockVenue[s]=!!q.venue;
      if(usd&&!fx){stockErr='Wechselkurs Dollar/Euro gerade nicht verfügbar';return;}
      const k=usd?fx:1;
      live[s]={venue:q.venue||null,night:q.night||null,p:q.price*k,chg:q.changePct,hi:q.high*k,lo:q.low*k,vol:(q.volume||0)*q.price*k,at:Date.now(),srv:true,stock:true,cur:usd?'EUR':q.currency,open:q.isOpen,dir:prev?(q.price*k>prev.p?1:q.price*k<prev.p?-1:prev.dir):0};
      if(typeof lvTok!=='undefined'){Object.keys(lvTok).filter(x=>lvTok[x].sym===s).forEach(x=>delete lvTok[x]);if(q.tick)lvTok[q.tick.s+'|'+s]={tok:q.tick.s,sym:s,ref:q.tick.ref,base:live[s].p};else if(q.tickFh)lvTok['fh:'+q.tickFh.s+'|'+s]={fh:q.tickFh.s,sym:s,ref:q.tickFh.ref,base:live[s].p};}
    });
  }catch(e){stockErr=e.message;}
}

/* ================= Chart mit Mustern ================= */
const IVTXT={'5m':5,'15m':15,'1h':60,'4h':240,'1d':1440};
(function(){
  const mv=e=>{const cv=e.target;if(!cv||cv.id!=='chart')return;const r=cv.getBoundingClientRect(),t=e.touches?e.touches[0]:e;cv._hx=t.clientX-r.left;cv._hy=t.clientY-r.top;drawChart();};
  document.addEventListener('mousemove',mv);document.addEventListener('touchmove',mv,{passive:true});document.addEventListener('touchstart',mv,{passive:true});
  document.addEventListener('mouseout',e=>{if(e.target&&e.target.id==='chart'){e.target._hx=null;e.target._hy=null;drawChart();}});
})();

/* ================= Muster-Panel ================= */
const BTNAME={double_top:'Doppel-Top',double_bottom:'Doppel-Boden'};
function patternStop(asset,dir,entry){
  const c=cc[asset+state.ui.iv];if(!c||!c.pat)return null;
  const want=dir>0?'bull':'bear',cand=c.pat.patterns.filter(p=>p.invalid!=null&&p.dir===want).sort((a,b)=>b.quality-a.quality);
  if(!cand.length)return null;
  const s=cand[0].invalid-dir*0.2*c.pat.ind.atr;return dir*(entry-s)>0?s:null;
}
function agoTxt(c,at){const bars=c.d.length-1-at,m=bars*IVTXT[state.ui.iv];return bars<=0?'aktuelle Kerze':m<60?m+' Min':m<1440?Math.round(m/60)+' Std':Math.round(m/1440)+' T';}
function updatePatterns(force){
  const el=document.getElementById('dPat');if(!el)return;
  const iv=state.ui.iv,c=cc[state.sel+iv];
  const sig=state.sel+iv+state.ui.pat+(c&&c.pat?c.pat.patterns.map(p=>p.type+p.at+p.status).join(','):'')+(c&&c.bt?'bt':'')+(c&&c.d?c.d.length:0);
  if(!force&&el.dataset.sig===sig)return;if(el.contains(document.activeElement))return;el.dataset.sig=sig;
  if(!c||!c.pat){el.innerHTML=`<h3 style="margin-top:12px">Muster</h3><div class="empty">${c&&!c.pend&&!c.d?'Ohne Kerzendaten keine Mustererkennung.':'Muster werden berechnet …'}</div>`;return;}
  const P=c.pat,ind=P.ind,bt=c.bt;
  const stat=p=>{if(p.dir==='neutral')return '';if(bt===null||bt===undefined)return '<span class="mute">Rückblick wird berechnet …</span>';const s=bt[p.type];
    if(!s)return '<span class="mute">Rückblick: in diesen Daten noch nie bestätigt, keine Aussage möglich.</span>';
    return `Rückblick (${s.horizon} Kerzen nach Bestätigung): ${s.n} Fälle, ${num(s.hit,0)} % im Plus, Ø ${s.avg>=0?'+':''}${num(s.avg,2)} %${s.n<10?' <b class="neg">(zu wenige Fälle, nicht belastbar)</b>':''}`;};
  el.innerHTML=`<div class="row" style="justify-content:space-between;align-items:center;margin-top:12px"><h3 style="margin:0">Muster und Niveaus · ${iv}</h3><button class="chip ${state.ui.pat?'on':''}" data-act="togglepat">im Chart zeigen</button></div>
  <div class="small mute" style="margin:4px 0 6px">ATR ${num(ind.atrPct,2)} % · RSI ${ind.rsi!=null?Math.round(ind.rsi):'–'} · SMA20 ${ind.sma20&&ind.sma50?(ind.sma20>ind.sma50?'über':'unter'):'–'} SMA50</div>
  ${P.levels.length?`<div class="chips" style="margin-bottom:4px">${P.levels.map(l=>`<span class="chip" style="cursor:default">${l.kind} ${px(l.p)} · ${l.touches}×</span>`).join('')}</div>`:''}
  ${P.patterns.length?P.patterns.slice(0,8).map(p=>`<div class="pat"><div class="top"><span class="pill ${p.dir==='bull'?'go':p.dir==='bear'?'no':'wait'}">${p.dir==='bull'?'Bullisch':p.dir==='bear'?'Bärisch':'Neutral'}</span><b>${esc(p.name)}</b><span class="grade ${p.grade}" title="Qualität ${p.quality}/100">${p.grade}</span><span class="small mute">${p.status==='confirmed'?'bestätigt vor '+agoTxt(c,p.at):'bildet sich noch'}</span></div>
    <div class="small" style="margin-top:3px">${esc(p.note||'')}</div>
    ${p.level!=null||p.invalid!=null||p.target!=null?`<div class="kv" style="margin:4px 0 0">${p.level!=null?`<div><span>Auslöser</span><b>${px(p.level)}</b></div>`:''}${p.invalid!=null?`<div><span>Ungültig bei</span><b class="neg">${px(p.invalid)}</b></div>`:''}${p.target!=null?`<div><span>Rechnerisches Ziel</span><b class="pos">${px(p.target)}</b></div>`:''}</div>`:''}
    <div class="small" style="margin-top:3px">${stat(p)}</div></div>`).join(''):'<div class="empty">Im gewählten Zeitraum erkenne ich gerade kein Muster. Das ist normal: Die meiste Zeit gibt es keins.</div>'}
  <p class="small mute" style="margin:8px 0 0">Muster sind Wahrscheinlichkeiten, keine Vorhersagen. Der Rückblick gilt nur für diesen Markt und diese Kerzenlänge, vergangene Treffer sichern nichts. Stufe A, B, C beschreibt, wie sauber das Muster geformt ist.</p>`;
}

/* ================= Strategien ================= */
function scalePrices(p,k){
  if(k===1)return p;
  p.entryZone=p.entryZone.map(v=>v*k);p.noBuyAbove*=k;
  p.tranches.forEach(t=>{if(t.trigger.v)t.trigger.v*=k;if(t.stopAfter!=null)t.stopAfter*=k;t.hint='';});
  p.targets.forEach(t=>{t.price*=k;if(t.stopTo!=null)t.stopTo*=k;});return p;
}
function stratPlans(){
  const S=state.s,st=state.strat,cap=N(st.cap)||S.capital,price=priceOf(st.asset),start=N(st.start)||price||111,k=st.scale?start/111:1;
  const mk=f=>{const p=scalePrices(f(cap),k);p.asset=st.asset;p.interestDaily=N(st.interest)??0.18;p.liqPct=S.liqPct;p.feeOpen=S.feeOpen;p.feeClose=S.feeClose;return p;};
  return {A:mk(Strat.planA),B:mk(Strat.planB),start,price,cap};
}
const trigTxt=t=>t.trigger.kind==='start'?'Start (Zone)':t.trigger.kind==='priceBelow'?`Kurs ≤ ${px(t.trigger.v)}`:`Kurs ≥ ${px(t.trigger.v)}`;
function tgtTxt(t,i){return `${i+1}. Etappe bei ${px(t.price)}${t.stopTo!=null?`: Stop auf ${px(t.stopTo)}`:''}${t.takePct?`${t.stopTo!=null?',':':'} ${t.takePct} % verkaufen`:''}`;}
function maxCredit(p){const pick=list=>{const got=[];list.forEach(t=>{if(!got.some(g=>(g.excludes||[]).includes(t.id)||(t.excludes||[]).includes(g.id)))got.push(t);});return got.reduce((a,t)=>a+t.amount*(t.lev-1),0);};return Math.max(pick(p.tranches),pick([...p.tranches].reverse()));}
function bar(v,max){const w=Math.min(100,Math.abs(v)/max*100)/2;return `<div class="bar"><i style="${v>=0?`left:50%;width:${w}%;background:var(--good)`:`right:50%;width:${w}%;background:var(--bad)`}"></i></div>`;}
function viewStrategien(){
  const S=state.s,st=state.strat,P=stratPlans(),sims={},mc={};
  ['A','B'].forEach(id=>{mc[id]=Scen.monteCarlo(P[id],P.start,{n:800,days:N(st.days)||10,volDaily:N(st.vol)||3.5,seed:11});});
  const rows=Strat.SCENARIOS.map(sc=>({sc,A:Scen.runScenario(P.A,P.start,sc),B:Scen.runScenario(P.B,P.start,sc)}));
  const max=Math.max(1,...rows.flatMap(r=>[Math.abs(r.A.pnl),Math.abs(r.B.pnl)]));
  const cur=P.price||P.start;
  const planCard=id=>{
    const p=P[id],ex=st.executed[id]||{},acts=Strat.nextActions(p,{price:cur,executed:ex}),tg=Strat.targetActions(p,cur);
    return `<div class="card"><h2>${esc(p.name)}</h2><p class="small mute" style="margin:0 0 6px">${esc(p.summary)}</p>
      ${acts.map((a,i)=>{const t=p.tranches[i];return `<div class="act ${a.lvl==='go'?'green':a.lvl==='no'||a.lvl==='caution'?'red':'amber'}" style="${a.lvl==='done'||a.lvl==='off'?'opacity:.6;':''}${a.lvl==='wait'?'background:var(--neutral-bg);color:var(--ink)':''}"><span><b>${esc(t.name)}</b> · ${money(t.amount)} × ${t.lev}x · ${trigTxt(t)}${t.stopAfter!=null?` · Stop ${px(t.stopAfter)}`:''}<br><span class="small" style="font-weight:400">${esc(a.head)}: ${esc(a.text)}</span></span>${a.lvl==='go'||a.lvl==='caution'?`<button class="s p" data-act="exec" data-plan="${id}" data-tr="${t.id}">Eintragen</button>`:a.lvl==='done'?`<button class="s" data-act="unexec" data-plan="${id}" data-tr="${t.id}">Zurück</button>`:''}</div>`;}).join('')}
      <h3 style="margin-top:12px">Etappenziele</h3><ul class="tl">${tg.map((t,i)=>`<li style="${t.reached?'color:var(--good)':''}">${esc(tgtTxt(p.targets[i],i))} <span class="mute">(${t.distPct!=null?(t.distPct>=0?'+':'')+num(t.distPct)+' %':''})</span></li>`).join('')}</ul>
      <p class="small mute" style="margin:8px 0 0">Zins ${num(p.interestDaily,2)} % pro Tag auf den Kredit: bei vollem Ausbau etwa ${money(maxCredit(p)*p.interestDaily/100)} pro Tag.</p></div>`;
  };
  const mcCard=id=>{const m=mc[id],hmax=Math.max(...m.hist.bins);return `<div class="card"><h2>${esc(P[id].name.split(' · ')[0])}: ${m.n} Zufallsverläufe</h2>
    <div class="hist" aria-hidden="true">${m.hist.bins.map((v,i)=>{const mid=m.hist.lo+(i+.5)*m.hist.w;return `<i class="${mid>=0?'pos':'neg'}" style="height:${Math.max(2,v/hmax*100)}%"></i>`;}).join('')}</div>
    <div class="small mute" style="display:flex;justify-content:space-between"><span>${money(m.worst)}</span><span>0 €</span><span>${money(m.best)}</span></div>
    <div class="kv"><div><span>Stop ausgelöst</span><b>${num(m.pStop,0)} %</b></div><div><span>Liquidiert</span><b class="${m.pLiq>3?'neg':''}">${num(m.pLiq,1)} %</b></div><div><span>Im Plus</span><b>${num(m.pPlus,0)} %</b></div><div><span>Ziel erreicht</span><b>${num(m.pTarget,0)} %</b></div>
    <div><span>Typisch (Median)</span><b class="${sgn(m.median)}">${money(m.median)}</b></div><div><span>Schlechte 5 %</span><b class="neg">${money(m.p5)}</b></div><div><span>Gute 5 %</span><b class="pos">${money(m.p95)}</b></div><div><span>Ø Zinsen</span><b>${money(m.avgInterest)}</b></div></div></div>`;};
  return `<div class="card" style="margin-bottom:12px"><h2>Strategien und Szenarien</h2>
    <p class="small mute" style="margin-top:0">Zwei Pläne für denselben Markt, durchgerechnet mit Zinsen, Gebühren, Zusammenlegung, Stop, Kurssprüngen und Liquidation. Das sind Rechenbeispiele, keine Prognosen.</p>
    <div class="row">${inp('strat.asset','Markt',{type:'text',w:'w1'})}${inp('strat.cap','Kapital € (leer = '+money(S.capital)+')',{w:'w3'})}${inp('strat.start','Startkurs (leer = '+(P.price?px(P.price):'111')+')',{w:'w2'})}${inp('strat.days','Tage',{w:'w1'})}${inp('strat.vol','Schwankung %/Tag',{w:'w2'})}${inp('strat.interest','Zins % pro Tag',{w:'w2'})}
    <label class="chk" style="padding-bottom:6px"><input type="checkbox" data-path="strat.scale" ${st.scale?'checked':''}><span class="small">Preise der Vorlage auf den Startkurs umrechnen (für andere Märkte)</span></label></div>
    ${P.price?'':`<p class="small mute" style="margin:8px 0 0">Kein Live-Kurs für ${esc(st.asset)}. Empfehlungen und Szenarien nutzen den Startkurs ${px(P.start)}.</p>`}</div>
  <div class="g2" style="margin-bottom:12px">${planCard('A')}${planCard('B')}</div>
  <div class="card" style="margin-bottom:12px"><h2>Szenarien nebeneinander</h2><div class="small mute" style="margin-bottom:4px">Ergebnis nach Zinsen und Gebühren auf ${money(P.cap)} Kapital. Klick auf eine Zeile zeigt den Ablauf.</div>
    <div class="barrow" style="cursor:default;font-size:12px;color:var(--mute)"><span>Szenario</span><span>Plan A</span><span>Plan B</span></div>
    ${rows.map(r=>`<div class="barrow" data-act="scen" data-id="${r.sc.id}"><div class="cell"><b>${esc(r.sc.name)}</b><small>${esc(r.sc.desc)}</small></div>
      <div class="cell">${bar(r.A.pnl,max)}<b class="mono ${sgn(r.A.pnl)}">${money(r.A.pnl)}</b><small>${esc(r.A.status)}</small></div><div class="cell">${bar(r.B.pnl,max)}<b class="mono ${sgn(r.B.pnl)}">${money(r.B.pnl)}</b><small>${esc(r.B.status)}</small></div></div>
      ${st.open===r.sc.id?`<div class="g2" style="padding:6px 0 10px">${['A','B'].map(id=>`<div><b class="small">Plan ${id}</b><ul class="tl">${(r[id].events.length?r[id].events:[{day:0,text:'Keine Aktion'}]).map(e=>`<li>Tag ${num(e.day,1)}: ${esc(e.text)}</li>`).join('')}</ul><div class="small mute">Zinsen ${money(r[id].interest)} · Gebühren ${money(r[id].fees)} · größter Rückgang ${money(r[id].maxDD)}</div></div>`).join('')}</div>`:''}`).join('')}</div>
  <div class="g2"><div>${mcCard('A')}</div><div>${mcCard('B')}</div></div>
  <p class="small mute">Modell: ${P.A.liqPct} % Verlust des Einsatzes bis zur Liquidation, Zinsen auf den geliehenen Teil für jeden Tag, vier Kursschritte pro Tag, ein Stop füllt nahe der Marke, außer der Kurs springt mehr als 3 % darüber hinweg. Zufallsverläufe mit der eingestellten Tagesschwankung und seltenen Sprüngen; reale Märkte können stärker ausschlagen.</p>`;
}
function execTranche(planId,trId){
  const P=stratPlans(),p=P[planId],t=p.tranches.find(x=>x.id===trId),price=P.price||P.start;
  const free=state.s.capital-usedMargin();
  if(!t||t.amount>free+0.01){alertBanner(`Nicht genug freies Kapital für ${t?t.name:trId}: frei ${money(free)}, nötig ${money(t?t.amount:0)}.`);return false;}
  const ex=state.t.ex||'Bitpanda',key=[ex,p.asset,'long'].join('|');
  state.pos.push({id:uid(),ex,asset:p.asset,side:'long',margin:t.amount,lev:t.lev,entry:price,at:Date.now()});
  if(!state.watch.some(w=>w.sym===p.asset))state.watch.push({sym:p.asset});
  state.stops[key]=state.stops[key]||{};if(t.stopAfter!=null)state.stops[key].stop=rp(t.stopAfter);
  state.strat.executed[planId][trId]=true;return true;
}
function alertBanner(msg){alerts.push({id:'m'+Date.now(),msg,l:'amber'});checkAlerts();}

/* ================= News und Fragefeld ================= */
const newsCache={};
const ago=t=>{if(!t)return '';const m=Math.round((Date.now()-t)/60000);return m<1?'gerade eben':m<60?`vor ${m} Min`:m<1440?`vor ${Math.round(m/60)} Std`:`vor ${Math.round(m/1440)} T`;};
const favs=()=>{const s=new Set([...state.watch.map(w=>w.sym),...state.pos.map(p=>p.asset)]);return [...s];};
const alias=s=>state.alias[s]||(isStock(s)?s+' Aktie':s+' Krypto');
const queryOf=s=>{if(typeof DERIVED!=='undefined'&&DERIVED[s])return DERIVED[s].news;const a=alias(s);return /aktie|krypto|kurs|coin/i.test(a)?a:a+(isStock(s)?' Aktie':' Krypto');};
const macroCache={t:0,pend:false,themes:null,sum:null,err:''};
let allT=0,allPend=false,allErr='';
const macroSum=()=>macroCache.themes?Nach.summarizeMacro(macroCache.themes):null;
/* Alle gespeicherten Maerkte plus Politik und Wirtschaft in zwei Aufrufen laden */
async function loadAll(force){
  if(!srvOk()||allPend)return;
  if(!force&&Date.now()-allT<180000)return;
  allPend=true;allT=Date.now();
  const syms=favs().slice(0,20),items=syms.map(s=>({s,q:queryOf(s)}));
  syms.forEach(s=>{const c=newsCache[s];newsCache[s]={t:Date.now(),pend:true,items:(c&&c.items)||[],err:''};});
  macroCache.pend=true;fillNews();
  const [a,m]=await Promise.allSettled([api('/api/newsall?limit=6&items='+encodeURIComponent(JSON.stringify(items))),api('/api/macro?limit=6')]);
  allErr=a.status==='rejected'?a.reason.message:'';
  syms.forEach(s=>{
    const r=a.status==='fulfilled'&&a.value.items&&a.value.items[s];
    newsCache[s]={t:Date.now(),items:r?r.items||[]:[],err:a.status==='rejected'?a.reason.message:(r&&r.error)||''};
  });
  macroCache.pend=false;macroCache.t=Date.now();
  if(m.status==='fulfilled'){macroCache.themes=m.value.themes;macroCache.err='';}else macroCache.err=m.reason.message;
  allPend=false;fillNews();
  try{if(tab==='terminal'&&typeof lageCompute==='function')lageCompute(true);}catch(e){}
}
async function loadNews(sym,force){
  const c=newsCache[sym];if(c&&(c.pend||(!force&&Date.now()-c.t<180000)))return;
  newsCache[sym]={t:Date.now(),pend:true,items:(c&&c.items)||[],err:''};
  try{const j=await api('/api/news?limit=6&q='+encodeURIComponent(queryOf(sym)));newsCache[sym]={t:Date.now(),items:j.items,err:''};}
  catch(e){newsCache[sym]={t:Date.now(),items:[],err:e.message};}
  fillNews();
}
const dot=s=>s>0.15?'<b class="pos" title="eher positiv">▲</b>':s<-0.15?'<b class="neg" title="eher negativ">▼</b>':'<span class="mute" title="neutral">●</span>';
function macroHtml(){
  if(!srvOk())return needSetup;
  if(macroCache.pend&&!macroCache.themes)return '<div class="empty">Politik und Wirtschaft laden …</div>';
  if(macroCache.err&&!macroCache.themes)return `<div class="banner red">${esc(macroCache.err)}</div>`;
  const m=macroSum();if(!m)return '';
  const col=m.score>0.2?'pos':m.score<-0.2?'neg':'mute';
  return `<div class="small" style="margin:0 0 8px">Gesamtstimmung: <b class="${col}">${esc(m.label)}</b> · ${m.n} Meldungen${m.hot.length?` · <b class="neg">angespannt: ${esc(m.hot.join(', '))}</b>`:''}</div>
  <div class="pgrid">${m.themes.map(t=>`<div class="card news"><h2 style="margin:0 0 4px">${esc(t.name)} ${dot(t.score)}</h2>${t.items.length?`<ul>${t.items.slice(0,4).map(i=>`<li>${dot(Nach.scoreTitle(i.title))} <a href="${esc(i.link)}" target="_blank" rel="noopener noreferrer">${esc(i.title)}</a><div class="small mute">${esc(i.source)} · ${ago(i.at)}</div></li>`).join('')}</ul>`:'<div class="empty">Keine Meldungen.</div>'}</div>`).join('')}</div>`;
}
function feedHtml(){
  const all=[];favs().forEach(s=>{const c=newsCache[s];if(c&&c.items)c.items.forEach(i=>all.push({...i,sym:s}));});
  all.sort((a,b)=>(b.at||0)-(a.at||0));
  const seen=new Set(),list=all.filter(i=>{const k=i.title.toLowerCase().slice(0,60);if(seen.has(k))return false;seen.add(k);return true;}).slice(0,40);
  if(!list.length)return srvOk()?'<div class="empty">Noch keine Meldungen.</div>':needSetup;
  return `<ul>${list.map(i=>`<li>${dot(Nach.scoreTitle(i.title))} <span class="chip on" style="padding:1px 6px;font-size:11.5px">${esc(i.sym)}</span> <a href="${esc(i.link)}" target="_blank" rel="noopener noreferrer">${esc(i.title)}</a><div class="small mute">${esc(i.source)} · ${ago(i.at)}</div></li>`).join('')}</ul>`;
}
/* ===== Wichtigste Meldungen: bewertet, farbig, mit Einschätzung und gemessener Kursreaktion ===== */
let nwFilter='wichtig',nwSort='wichtig',nwMax=10,briefBusy=false,briefHtml='';
const nwKind=s=>isStock(s)?'stock':'crypto';
function newsRanked(){
  const list=[];
  favs().forEach(sym=>{const c=newsCache[sym];if(c&&c.items)c.items.forEach(it=>list.push({it,sym,name:alias(sym),kind:nwKind(sym)}));});
  const k=nwKind(state.sel);
  if(macroCache.themes)Object.values(macroCache.themes).forEach(t=>(t.items||[]).forEach(it=>list.push({it,sym:null,kind:k,macro:true})));
  return Nach.rankAll(list);
}
const reactPend=new Set();
function reactionFor(e){
  if(!e.at)return null;
  const sym=(e.syms&&e.syms[0])||state.sel,iv=e.ageH<=60?'15m':'1h',key=sym+iv,c=cc[key];
  if(c&&c.d&&c.d.length>=30){const r=Nach.reaction(c.d,e.at,Date.now());return r?{...r,sym}:null;}
  if(!isStock(sym)&&!reactPend.has(key)&&typeof candles==='function'){reactPend.add(key);candles(sym,iv).catch(()=>null).then(()=>{setTimeout(()=>reactPend.delete(key),60000);if(tab==='news')fillTop();});}
  return null;
}
/* Vorfilter: nur Meldungen zu deinen Favoriten (oder wirklich wichtige Politik), je Markt höchstens 2 in der Kurzliste */
let nwSym=null;
function nwRelevant(all){
  const fav=new Set(favs());
  return all.filter(e=>(e.syms&&e.syms.some(x=>fav.has(x)))||(e.macro&&e.score>=60));
}
function nwFiltered(all){
  let r=nwRelevant(all);
  if(nwSym)r=r.filter(e=>nwSym==='Politik'?e.macro:(e.syms&&e.syms.includes(nwSym)));
  if(nwFilter==='wichtig'){
    const cnt={},out=[];
    r.slice().sort((a,b)=>b.score-a.score||(b.at||0)-(a.at||0)).forEach(e=>{
      if(e.score<50||(e.ageH!=null&&e.ageH>60))return;const k=(e.syms&&e.syms[0])||'Politik';cnt[k]=(cnt[k]||0)+1;if(cnt[k]<=2)out.push(e);
    });
    return out.slice(0,5);
  }
  return r.slice().sort((a,b)=>(b.at||0)-(a.at||0));
}
function newsCardHtml(e){
  const react=reactionFor(e),as=Nach.assess(e,react),lv=e.level,cls=e.dir>0?'up':e.dir<0?'down':'flat';
  const who=(e.syms&&e.syms.length?e.syms.slice(0,2).map(x=>`<b class="nc-sym">${esc(x)}</b>`).join(''):'<b class="nc-sym pol">Politik</b>');
  const dir=e.dir>0?'▲ stützend':e.dir<0?'▼ belastend':'● unklar';
  const body=`<b>Wirkung auf den Kurs: ${esc(as.levelName)}</b>${react?` <span class="rx ${react.movePct>=0?'pos':'neg'} mono">${esc(react.sym)} seit Meldung ${Nach.fmtPct(react.movePct)}</span>`:''}${as.text.map(t=>`<p>${esc(t)}</p>`).join('')}`;
  return `<article class="nc nc-${cls} nc-lv-${lv.id}">
    <div class="nc-top">${who}<span class="nc-dir ${cls}">${dir}</span><span class="nc-lv">${esc(lv.name)}</span><span class="nc-age small mute">${ago(e.at)}</span></div>
    <a class="nc-title" href="${esc(e.link)}" target="_blank" rel="noopener noreferrer">${esc(e.title)}</a>
    <div class="nc-foot small mute">${esc(e.source||'')}${e.n>1?` · ${e.n} Quellen`:''}</div>
    <details class="nc-why"><summary>Was heißt das?</summary><div class="nc-body small">${body}</div></details>
  </article>`;
}
function briefingHtml(all){
  const rows=[];
  favs().slice(0,8).forEach(sym=>{const b=Nach.briefing(all.filter(e=>e.syms&&e.syms.includes(sym)));if(b)rows.push({sym,b});});
  const pol=Nach.briefing(all.filter(e=>e.macro));if(pol)rows.push({sym:'Politik',b:pol});
  if(!rows.length)return '';
  rows.sort((a,b)=>b.b.heat-a.b.heat);
  return `<div class="brief">${rows.map(({sym,b})=>{const c=b.net>0.2?'up':b.net<-0.2?'down':'flat';return `<div class="bf lv-${b.level.id} d-${c}"><b>${esc(sym)}</b><span class="bf-l">${b.net>0.2?'▲':b.net<-0.2?'▼':'●'} ${esc(b.label)}</span><span class="lvb lvb-${b.level.id}">${b.level.name}</span></div>`;}).join('')}</div>`;
}
function nwStrip(all){
  const rel=nwRelevant(all),rows=[];
  favs().slice(0,8).forEach(sym=>{const b=Nach.briefing(rel.filter(e=>e.syms&&e.syms.includes(sym)));rows.push({sym,b});});
  const pol=Nach.briefing(rel.filter(e=>e.macro));if(pol)rows.push({sym:'Politik',b:pol});
  return `<div class="nw-strip">${rows.map(({sym,b})=>{const net=b?b.net:0,c=net>0.2?'up':net<-0.2?'down':'flat';return `<button type="button" class="nw-st ${c}${nwSym===sym?' on':''}" data-act="nwsym" data-v="${esc(sym)}"><b>${esc(sym)}</b><i>${b?(net>0.2?'▲':net<-0.2?'▼':'●'):'–'}</i></button>`;}).join('')}</div>`;
}
function fillTop(){
  const el=document.getElementById('newsTop');if(!el)return;
  if(!srvOk()){el.innerHTML='';return;}
  const all=newsRanked(),shown=nwFiltered(all),list=nwFilter==='wichtig'?shown:shown.slice(0,nwMax);
  const loading=(allPend||macroCache.pend)&&!all.length,imp=nwFilter==='wichtig';
  el.innerHTML=`${allErr?`<div class="banner red">${esc(allErr)}${/token/i.test(allErr)?' Trage unter Einstellungen das App-Token ein.':''}</div>`:''}
  <div class="nw-head"><div><h2 style="margin:0;font-size:22px;letter-spacing:-.02em">News für deine Favoriten</h2><div class="small mute" id="autoLine2">${allT?'Aktualisiert '+ago(allT)+', läuft von selbst':'lädt …'}</div></div><button class="s" data-act="newsrefresh" aria-label="Aktualisieren">⟳</button></div>
  ${nwStrip(all)}
  <div class="nw-seg" role="group" aria-label="Auswahl"><button class="${imp?'on':''}" data-act="nwfilter" data-v="wichtig">Das Wichtigste</button><button class="${imp?'':'on'}" data-act="nwfilter" data-v="alle">Alle Meldungen</button></div>
  ${nwSym?`<div class="small" style="margin:0 2px 8px">Nur <b>${esc(nwSym)}</b>. <a href="#" data-act="nwsym" data-v="${esc(nwSym)}">Alle Märkte zeigen</a></div>`:''}
  ${loading?'<div class="empty">Meldungen werden geladen …</div>':list.length?list.map(newsCardHtml).join(''):`<div class="card nw-calm"><b>Gerade ruhig.</b><span class="small mute">Keine wichtigen Meldungen zu deinen Favoriten${nwSym?' ('+esc(nwSym)+')':''}. ${imp?'Unter „Alle Meldungen“ siehst du auch die weniger wichtigen.':''}</span></div>`}
  ${!imp&&shown.length>nwMax?`<button style="width:100%" data-act="nwmore">Mehr anzeigen (${shown.length-nwMax} weitere)</button>`:''}
  <button class="s nw-ai" data-act="claudebrief" ${briefBusy?'disabled':''}>${briefBusy?'Claude denkt nach …':'KI-Einschätzung zu den Top-Meldungen'}</button>
  <div id="briefout">${briefHtml}</div>
  <p class="small mute" style="margin:10px 2px">Gefiltert auf deine Favoriten und die wichtigsten politischen Themen. Wichtigkeit = Themengewicht, Wortwahl, Frische, Marktbezug, Zahl der Quellen. Die Einordnung ist eine Faustregel, keine Prognose und keine Anlageberatung.</p>`;
}
function leanContext(){
  const S=state.s,ms=typeof macroSum==='function'?macroSum():null;
  return {datum:new Date().toISOString(),regeln:{kapital:S.capital,maxVerlustProTradeProzent:S.riskPct,maxHebel:S.maxLev},
    positionen:groups().map(g=>({markt:g.asset,richtung:g.side,hebel:+g.m.lev.toFixed(1),kurs:g.m.price,durchschnittskurs:g.m.avg,stop:g.m.stop,ergebnisJetzt:g.m.now})),
    watchlist:favs().slice(0,10),politikUndWirtschaft:ms?{gesamt:Nach.describe(ms,'Politik und Wirtschaft'),angespannt:ms.hot}:null};
}
async function claudeBrief(){
  if(briefBusy||!srvOk())return;briefBusy=true;briefHtml='<div class="answer mute">Claude prüft die wichtigsten Meldungen. Das dauert bis zu einer Minute …</div>';fillTop();
  try{
    const all=newsRanked().slice(0,8).map(e=>{const r=reactionFor(e),as=Nach.assess(e,r);return {meldung:e.title,quelle:e.source,alter:ago(e.at),maerkte:e.syms&&e.syms.length?e.syms:['Politik/Markt allgemein'],wichtigkeit:e.score+' von 100 ('+e.level.name+')',richtungWortzaehlung:as.dirText,regelbasierteWirkung:as.levelName,kursSeitMeldungProzent:r?+r.movePct.toFixed(2):null,uebliche:r?+r.sigmaPct.toFixed(2):null};});
    if(!all.length)throw new Error('Es gibt noch keine Meldungen zum Einordnen. Warte kurz, bis die News geladen sind.');
    const ctx=leanContext();ctx.wichtigsteMeldungen=all.slice(0,6);
    const q='Ordne die wichtigsten aktuellen Meldungen (Liste wichtigsteMeldungen, dazu politikUndWirtschaft) für meine Positionen und Watchlist ein. Nenne je Meldung knapp: Richtung, wie stark und wie lange sie den Kurs wahrscheinlich beeinflusst, und ob das schon eingepreist wirkt (kursSeitMeldungProzent im Vergleich zu uebliche). Beginne mit einem Fazit in zwei Sätzen. Sage klar, wo du unsicher bist. Antworte in höchstens 220 Wörtern.';
    const j=await aiCall({question:q,context:ctx,tier:'fast',max_tokens:1100},{timeout:100000});
    state.chat.push({id:uid(),t:Date.now(),me:(state.s.me||'').trim()||'Ich',q:'Nachrichten-Einschätzung zu den Top-Meldungen',a:j.answer,model:j.model||''});state.chat=state.chat.slice(-200);save();
    briefHtml=`<div class="answer">${esc(j.answer)}</div><div class="small mute" style="margin-top:4px">Modell: ${esc(j.model||'')} · ${new Date().toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})} Uhr · Erklärung auf Basis der App-Daten, keine Anlageberatung. Gespeichert im Fragen-Verlauf.</div>`;
  }catch(e){briefHtml=`<div class="banner red" style="margin-top:8px">${esc(e.message||'Fehler')}</div>`;}
  briefBusy=false;fillTop();if(typeof fillChat==='function')fillChat();
}
function fillNews(){
  const mb=document.getElementById('macroBox');if(mb)mb.innerHTML=macroHtml();
  fillTop();
  const el=document.getElementById('newsList');if(!el)return;
  el.innerHTML=favs().map(s=>{const c=newsCache[s];return `<div class="card news"><div class="row" style="justify-content:space-between;align-items:flex-end"><h2 style="margin:0">${esc(s)} <span class="small mute" style="font-weight:400">${live[s]?px(priceOf(s))+' €':''}</span></h2>
    <div class="f w3"><label for="al-${esc(s)}">Suchbegriff</label><input id="al-${esc(s)}" data-path="alias.${esc(s)}" data-t="text" value="${esc(alias(s))}"></div></div>
    ${!srvOk()?needSetup:!c||c.pend?'<div class="empty">Lädt …</div>':c.err?`<div class="banner red" style="margin-top:8px">${esc(c.err)}</div>`:c.items.length?`<ul>${c.items.map(i=>`<li><a href="${esc(i.link)}" target="_blank" rel="noopener noreferrer">${esc(i.title)}</a><div class="small mute">${esc(i.source)} · ${ago(i.at)}</div></li>`).join('')}</ul>`:'<div class="empty">Keine aktuellen Meldungen gefunden. Probiere einen anderen Suchbegriff.</div>'}</div>`;}).join('');
}
const srvOk=()=>!!((state.s.api||'').trim()&&(state.s.token||(HOSTED&&SESS!==false)));
const needSetup='<div class="empty">Auf diesem Gerät fehlen Server-Adresse und App-Token. Trage sie unter <a href="#einstellungen">Einstellungen</a> ein oder öffne den Einrichtungs-Link, den dir dein Partner schickt.</div>';
function viewNews(){
  const ok=srvOk();
  setTimeout(()=>{if(ok)loadAll();fillNews();fillChat();},0);
  return `${ok?'':`<div class="banner amber"><span><b>Dieses Gerät ist noch nicht mit dem Server verbunden.</b> Server-Adresse und App-Token gelten pro Gerät und werden nicht über die Synchronisierung geteilt. Öffne unter <a href="#einstellungen">Einstellungen</a> "Mit Code verbinden" und gib den Kopplungs-Code deines Partners ein, oder nimm seinen Einrichtungs-Link. Danach erscheinen News, Politik und das Fragefeld.</span></div>`}
  <div id="newsTop"></div>
  <details class="fold"><summary>Politik und Wirtschaft nach Themen</summary><p class="small mute" style="margin:6px 0 10px">Zinsen, Zölle, Konflikte, Regulierung, Konjunktur und Energie. Die Stimmung fließt in das Lagebild ein.</p><div id="macroBox"></div></details>
  <details class="fold"><summary>News nach Markt</summary><div class="row" style="justify-content:flex-end;margin:6px 0"><button class="s" data-act="newsrefresh">Aktualisieren</button></div><div class="pgrid" id="newsList"></div></details>
  <details class="fold" style="margin:12px 0"><summary>Frag den Experten</summary><div class="card" style="margin-top:8px">
    <p class="small mute" style="margin-top:0">Claude bekommt automatisch deine Positionen, den gewählten Markt (${esc(state.sel)}), Muster, Strategien, Risikoregeln, Schlagzeilen und die Nachrichtenlage. Antworten sind Erklärungen und Rechnungen, keine Anlageberatung.</p>
    <textarea class="q" id="askq" aria-label="Frage" placeholder="z. B. Was passiert mit meiner Position, wenn der Kurs auf 98 € fällt?"></textarea>
    <div class="row" style="margin-top:8px"><button class="p" data-act="ask" ${ok?'':'disabled'}>Fragen</button></div>
    <div class="chips" style="margin-top:8px">${['Was passiert bei einem Rückgang um 10 %?','Fasse die News zu meinen Favoriten zusammen. Was betrifft meine Positionen?','Welche Muster sind aktiv und wie belastbar sind sie?','Was bedeutet die wichtigste Meldung für meine Positionen?'].map(q=>`<button class="chip" data-act="askex" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
    <div id="askout"></div></div></details>
  <details class="fold" style="margin-bottom:12px"><summary>Fragen-Verlauf${state.s.sync?' (gemeinsam)':''}</summary><div class="card" style="margin-top:8px"><div id="chathist"></div></div></details>`;
}
function askContext(){
  const S=state.s,sym=state.sel,c=cc[sym+state.ui.iv];
  const gs=groups().map(g=>({markt:g.asset,boerse:g.ex,richtung:g.side,einsatz:Math.round(g.m.margin),volumen:Math.round(g.m.vol),hebel:+g.m.lev.toFixed(2),durchschnittskurs:g.m.avg,kurs:g.m.price,liquidation:g.m.liq,stop:g.m.stop,ziel:g.m.tp,ergebnisJetzt:g.m.now,verlustBisStop:g.m.lossStop,empfehlung:advise(g).t}));
  const pats=c&&c.pat?c.pat.patterns.slice(0,6).map(p=>({name:p.name,richtung:p.dir,status:p.status,stufe:p.grade,ausloeser:p.level,ungueltigBei:p.invalid,ziel:p.target,rueckblick:c.bt&&c.bt[p.type]?{faelle:c.bt[p.type].n,trefferProzent:Math.round(c.bt[p.type].hit)}:null})):[];
  let empf=null;try{const e=typeof decEntry==='function'&&decRule[sym]?decEntry(sym):null;if(e&&e.d){const it=typeof dkItem==='function'?dkItem(e):null;empf={entscheidung:e.d.verdict,sicherheitProzent:e.d.conf,pruefpunkte:it?it.rec.pass+' von '+it.rec.total:null,zustand:it&&it.reg?it.reg.label:null,vorschlag:e.d.plan?{hebel:e.d.plan.lev,stop:e.d.plan.stop,ziel:e.d.plan.tp}:null};}}catch(x){}
  const bot=typeof botSnap!=='undefined'&&botSnap&&botSnap.mode==='meinbot'?{konto:botSnap.equity,start:botSnap.start,offen:botSnap.open.map(p=>({markt:p.sym,richtung:p.side,hebel:p.lev,ergebnis:p.pnl})),abgeschlosseneTrades:botSnap.stats.n}:null;
  const news={};favs().slice(0,8).forEach(s=>{const n=newsCache[s];if(n&&n.items&&n.items.length)news[s]=n.items.slice(0,4).map(i=>`${i.title} (${i.source}, ${ago(i.at)})`);});
  return {datum:new Date().toISOString(),waehrung:'EUR',regeln:{kapital:S.capital,maxVerlustProTradeProzent:S.riskPct,maxHebel:S.maxLev,liquidationBeiVerlustProzentDesEinsatzes:S.liqPct,zinsProTagProzent:state.strat.interest},
    gewaehlterMarkt:{symbol:sym,kurs:priceOf(sym),intervall:state.ui.iv,atrProzent:c&&c.pat?c.pat.ind.atrPct:null,rsi:c&&c.pat?c.pat.ind.rsi:null,niveaus:c&&c.pat?c.pat.levels.map(l=>({art:l.kind,preis:l.p,beruehrungen:l.touches})):[]},
    positionen:gs,muster:pats,empfehlungDerApp:empf,meinBotSpielgeld:bot,nachrichten:news,
    nachrichtenStimmung:(()=>{const o={};favs().slice(0,8).forEach(s=>{const n=newsCache[s];if(n&&n.items&&n.items.length)o[s]=Nach.describe(Nach.summarize(n.items),'Schlagzeilen');});return o;})(),
    politikUndWirtschaft:(()=>{const m=macroSum();if(!m)return null;return {gesamt:Nach.describe(m,'Politik und Wirtschaft'),angespannt:m.hot,themen:m.themes.map(t=>({thema:t.name,stimmung:t.label,schlagzeilen:t.items.slice(0,3).map(i=>`${i.title} (${i.source}, ${ago(i.at)})`)}))};})()};
}
function fillChat(){
  const el=document.getElementById('chathist');if(!el)return;
  const c=(state.chat||[]).slice().reverse();
  el.innerHTML=c.length?c.map(x=>`<div style="padding:8px 0;border-top:1px solid var(--line,#2a2f3a)"><div class="small mute"><b>${esc(x.me||'')}</b> · ${ago(x.t)}</div><div style="margin:2px 0"><b>${esc(x.q)}</b></div><div class="answer">${esc(x.a)}</div></div>`).join(''):'<div class="small mute">Noch keine Fragen.</div>';
}
async function doAsk(){
  const q=(document.getElementById('askq').value||'').trim(),out=document.getElementById('askout');if(!q)return;
  out.innerHTML='<div class="answer mute">Claude denkt nach …</div>';
  try{const best=!!state.s.bestQA;const j=await aiCall({question:q,context:askContext(),tier:best?'best':'fast',max_tokens:best?5000:1500},{timeout:best?150000:90000});
    state.chat.push({id:uid(),t:Date.now(),me:(state.s.me||'').trim()||'Ich',q,a:j.answer,model:j.model||''});state.chat=state.chat.slice(-200);save();fillChat();
    out.innerHTML=`<div class="answer">${esc(j.answer)}</div><div class="small mute" style="margin-top:4px">Modell: ${esc(j.model||'')} · Erklärung auf Basis deiner App-Daten, keine Anlageberatung.</div>`;}
  catch(e){out.innerHTML=`<div class="banner red" style="margin-top:8px">${esc(e.message)}</div>`;}
}

/* Vorschlaege: Aktien aus dem Umfeld von Arista (KI-Netzwerke, Chips, Rechenzentren). Kurse nur ueber den Server. */
const STOCK_PRESETS=[['ANET','Arista Networks'],['NVDA','Nvidia'],['AVGO','Broadcom'],['AMD','AMD'],['MRVL','Marvell'],['CSCO','Cisco'],['SMCI','Super Micro'],['VRT','Vertiv'],['CLS','Celestica'],['PLTR','Palantir'],['TSLA','Tesla'],['SPCX','SpaceX Aktie']];
function stockPresetsHtml(){
  const open=STOCK_PRESETS.filter(x=>!state.stocks.includes(x[0]));
  if(!open.length)return '<div class="small mute" style="margin-bottom:8px">Alle Vorschläge sind in deiner Liste.</div>';
  return `<div class="small mute" style="margin-bottom:4px">Vorschläge (Umfeld Arista):</div><div class="chips" style="margin-bottom:8px">${open.map(([t,n])=>`<button class="chip" data-act="addpreset" data-v="${t}" title="${n}">+ ${t}</button>`).join('')}<button class="chip" data-act="addallpresets">Alle</button></div>`;
}

/* ================= Klick-Aktionen ================= */
function featureClick(a,b,i){
  if(a==='addstock'||a==='addpreset'||a==='addallpresets'){
    const list=a==='addstock'?[(document.getElementById('newstock').value||'').trim().toUpperCase()]:a==='addpreset'?[b.dataset.v]:STOCK_PRESETS.map(x=>x[0]);
    const ok=list.filter(v=>/^[A-Z0-9._-]{1,12}$/.test(v));if(!ok.length)return true;
    ok.forEach(v=>{
      if(!state.stocks.includes(v))state.stocks.push(v);
      if(!state.watch.some(w=>w.sym===v))state.watch.push({sym:v});
      const pr=STOCK_PRESETS.find(x=>x[0]===v);if(pr&&!state.alias[v])state.alias[v]=pr[1];
    });
    save();
    if(!state.s.api){alertBanner('Aktie gemerkt. Den Kurs gibt es erst, wenn du in den Einstellungen die Server-Adresse einträgst.');checkAlerts();render();return true;}
    pollStocks(true).then(()=>{updateMarket();header();});render();return true;
  }
  if(a==='togglepat'){state.ui.pat=!state.ui.pat;save();updatePatterns(true);drawChart();return true;}
  if(a==='health'){
    const el=document.getElementById('healthmsg');el.textContent='Prüfe …';
    api('/api/health').then(j=>{el.innerHTML=`Verbunden. Aktienkurse: ${j.quotes?'ja':'<b class="neg">Schlüssel fehlt</b>'} · Fragefeld: ${j.ask?'ja ('+esc(j.model)+')':'<b class="neg">Schlüssel fehlt</b>'} · Token-Schutz: ${j.auth?'an':'aus'}`;}).catch(e=>{el.innerHTML=`<span class="neg">${esc(e.message)}</span>`;});return true;
  }
  if(a==='exec'){if(execTranche(b.dataset.plan,b.dataset.tr)){save();render();}else{checkAlerts();}return true;}
  if(a==='unexec'){delete state.strat.executed[b.dataset.plan][b.dataset.tr];save();render();return true;}
  if(a==='scen'){state.strat.open=state.strat.open===b.dataset.id?'':b.dataset.id;save();render();return true;}
  if(a==='newsrefresh'){loadAll(true);return true;}
  if(a==='nwfilter'){nwFilter=b.dataset.v;nwMax=10;fillTop();return true;}
  if(a==='nwsort'){nwSort=b.dataset.v;fillTop();return true;}
  if(a==='nwsym'){nwSym=nwSym===b.dataset.v?null:b.dataset.v;nwMax=10;fillTop();return true;}
  if(a==='nwmore'){nwMax+=15;fillTop();return true;}
  if(a==='claudebrief'){claudeBrief();return true;}
  if(a==='ask'){doAsk();return true;}
  if(a==='syncnow'){syncNow();return true;}
  if(a==='setuplink'){makeSetupLink();return true;}
  if(a==='decrefresh'){decRefresh(true);return true;}
  if(a==='openchart'){openChart(b.dataset.sym);return true;}
  if(a==='botsw'){state.ui.bw=b.dataset.v==='2'?'2':'1';save();if(typeof fillBot==='function')fillBot();return true;}
  if(a==='zoom'){state.ui.zc=Math.max(0,Math.min(4,(state.ui.zc==null?2:state.ui.zc)+(+b.dataset.v)));save();drawChart();return true;}
  if(a==='deskview'){state.ui.dv=b.dataset.v==='cards'?'cards':'desk';save();if(typeof fillDecision==='function')fillDecision();return true;}
  if(a==='botsel'){botSel=b.dataset.id;fillBot();window.scrollTo(0,0);return true;}
  if(a==='botback'){botSel=null;fillBot();window.scrollTo(0,0);return true;}
  if(a==='botsort'){botSort=b.dataset.v;fillBot();return true;}
  if(a==='botview'){botView=b.dataset.v;fillBot();window.scrollTo(0,0);return true;}
  if(a==='botexp'){botExp=b.dataset.v;botSel=null;if(b.dataset.go)botView=b.dataset.go;fillBot();window.scrollTo(0,0);return true;}
  if(a==='hidehint'){state.s.hintHome=true;save();render();return true;}
  if(a==='botctl'){botCtl=!botCtl;fillBot();return true;}
  if(a==='recrefresh'){recEnsure(state.sel,true);return true;}
  if(a==='recai'){recEnsure(b.dataset.sym,true);return true;}
  if(a==='recticket'){recTicket(b.dataset.sym);return true;}
  if(a==='chartmode'){state.ui.cm=b.dataset.v;save();buildDetail();drawChart();return true;}
  if(a==='progsym'){pgUI().sym=b.dataset.v;fillProg();return true;}
  if(a==='progdays'){pgUI().days=+b.dataset.v;save();fillProg();return true;}
  if(a==='progticket'){pgTicket(b.dataset.side);return true;}
  if(a==='decticket'){decTicket(b.dataset.sym);return true;}
  if(a==='paircreate'){makePairCode();return true;}
  if(a==='pairredeem'){redeemPairCode();return true;}
  if(a==='askex'){document.getElementById('askq').value=b.dataset.q;return true;}
  return false;
}
Object.assign(VIEWS,{strategien:viewStrategien,news:viewNews});

/* News regelmaessig im Hintergrund laden, damit das Lagebild sie nutzt */
setTimeout(()=>{if(srvOk())loadAll();},2500);
setInterval(()=>{if(document.visibilityState==='visible'&&srvOk())loadAll();},600000);
