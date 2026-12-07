/* Szenarien-Seite: Prognose-Faecher, fuenf Szenarien mit Wahrscheinlichkeiten, Berührung von Niveaus und ein Planer fuer Long und Short.
   Rechnet mit prognose.js (Simulation) auf Basis des Lagebilds (Tendenz, Schwankung) und der echten Renditeverteilung des Marktes. */
'use strict';
const PG_DAYS=[[1,'24 Std'],[3,'3 Tage'],[7,'7 Tage']];
let pgMemo={key:'',res:null,base:null},pgBusy=false;
const pgUI=()=>{const u=state.ui;if(!u.prog)u.prog={sym:'',days:7,long:{},short:{}};return u.prog;};
const pgClamp=(x,a,b)=>Math.max(a,Math.min(b,x));

function pgBase(sym){
  const inp=lageInput(sym);if(!inp)return null;
  const an=Analysis.analyze(inp);if(!an)return null;
  const tilt=pgClamp(an.score/100*0.25*an.confidence/60,-0.25,0.25);
  const c4=cc[sym+'4h'],c1=cc[sym+'1h'],hist=Prog.standardized(c4&&c4.d&&c4.d.length>=150?c4.d:(c1&&c1.d)||null);
  const pat=(c4&&c4.pat)||(c1&&c1.pat)||null;
  return {sym,inp,an,tilt,hist,price:inp.price,levels:pat?pat.levels.slice(0,6):[]};
}
function pgDefaults(base,side){
  const v=side==='long'?'LONG':'SHORT',pl=Decide.plan({verdict:v,price:base.price,atrPct:base.an.atrPct,sigmaDaily:base.an.sigmaDaily,score:base.an.score,conf:base.an.confidence,settings:state.s});
  return {margin:Math.round(pl.margin),lev:pl.lev,stopPct:+pl.stopPct.toFixed(1),tpPct:+pl.tpPct.toFixed(1)};
}
function pgPlan(base,side){const u=pgUI(),o=u[side]||{},d=pgDefaults(base,side),n=k=>(o[k]!==''&&o[k]!=null&&isFinite(+o[k])&&+o[k]>0)?+o[k]:d[k];return {margin:n('margin'),lev:Math.min(n('lev'),100),stopPct:n('stopPct'),tpPct:n('tpPct'),custom:['margin','lev','stopPct','tpPct'].some(k=>o[k]!==''&&o[k]!=null)};}
function pgCompute(base){
  const u=pgUI(),L=pgPlan(base,'long'),S=pgPlan(base,'short');
  const key=[base.sym,u.days,Math.round(base.price*1e4),base.an.score,base.an.confidence,JSON.stringify(L),JSON.stringify(S),state.s.liqPct,typeof calibVol==='function'?calibVol(u.days)+'/'+calibTilt(u.days):''].join('|');
  if(pgMemo.key===key)return pgMemo.res;
  const sd=base.an.sigmaDaily||0.03,span=sd*Math.sqrt(u.days)*3;
  const lv=base.levels.filter(l=>Math.abs(l.p/base.price-1)<span).slice(0,5).map(l=>({p:l.p,label:(l.kind==='Widerstand'?'Widerstand':'Unterstützung')}));
  const kv=typeof calibVol==='function'?calibVol(u.days):1,kt=typeof calibTilt==='function'?calibTilt(u.days):1;
  const res=Prog.simulate({price:base.price,sigmaDaily:sd*kv,tilt:base.tilt*kt,days:u.days,n:4000,seed:17,bandPoints:28,hist:base.hist,liqPct:state.s.liqPct,fees:(state.s.feeOpen||0.1)/100,levels:lv,
    plans:[{id:'long',side:'long',stopPct:L.stopPct,tpPct:L.tpPct,lev:L.lev,margin:L.margin},{id:'short',side:'short',stopPct:S.stopPct,tpPct:S.tpPct,lev:S.lev,margin:S.margin}]});
  pgMemo={key,res,base};return res;
}
const pgPx=v=>v>=1000?Math.round(v).toLocaleString('de-DE'):v>=100?v.toLocaleString('de-DE',{minimumFractionDigits:1,maximumFractionDigits:1}):px(v);
const pgEur=n=>(n>=0?'+':'−')+Math.abs(n).toLocaleString('de-DE',{maximumFractionDigits:0})+' €';
const pgPct=(n,d=0)=>(n>=0?'+':'−')+Math.abs(n).toFixed(d).replace('.',',')+' %';
const pgCol=n=>n>0.5?'pos':n<-0.5?'neg':'mute';
const SC_COL={boom:'good',up:'good',side:'mute',down:'bad',crash:'bad'};

function pgScenarioHtml(base,res){
  const P=base.price,days=pgUI().days,volDen=(base.an.sigmaDaily||0.03)*Math.sqrt(days);
  const L=pgPlan(base,'long'),S=pgPlan(base,'short');
  const ms=typeof macroSum==='function'?macroSum():null;
  return res.scenarios.map((s,i)=>{
    const def=Prog.SCEN[i],lo=isFinite(def.min)?P*Math.exp(def.min*volDen):null,hi=isFinite(def.max)?P*Math.exp(def.max*volDen):null;
    const range=lo==null?`unter ${px(hi)}`:hi==null?`über ${px(lo)}`:`${px(lo)} bis ${px(hi)}`;
    const up=s.id==='boom'||s.id==='up',dn=s.id==='down'||s.id==='crash';
    const lv=res.levels.filter(l=>up?l.p>P:dn?l.p<P:false).sort((a,b)=>up?a.p-b.p:b.p-a.p)[0];
    const hint=[];
    if(lv)hint.push(`${lv.label} bei ${px(lv.p)} wird in ${Math.round(up?lv.touchUp:lv.touchDown)} % der Fälle berührt`);
    if(dn&&ms&&ms.hot&&ms.hot.length)hint.push(`Politik angespannt (${ms.hot.slice(0,2).join(', ')}): Auslöser möglich`);
    if(up&&base.an.pros[0])hint.push(base.an.pros[0].text);if(dn&&base.an.cons[0])hint.push(base.an.cons[0].text);
    const lp=s.plans[0],sp=s.plans[1];
    return `<div class="sc sc-${SC_COL[s.id]}"><div class="sc-h"><b>${esc(s.name)}</b><span class="sc-p mono">${s.prob.toFixed(0)} %</span></div>
      <div class="sc-bar"><i style="width:${Math.max(2,s.prob)}%"></i></div>
      <div class="small mute">${esc(range)} · im Schnitt ${pgPct(s.avgMove,1)}</div>
      ${hint.length?`<div class="small sc-hint">${hint.map(esc).join(' · ')}</div>`:''}
      <div class="sc-pos"><div><span>Long</span><b class="mono ${pgCol(lp.avgPnl)}">${pgPct(lp.avgPnl)}</b><small>${pgEur(lp.avgPnl/100*L.margin)}${lp.stop>=50?' · meist Stop':lp.tp>=50?' · meist Ziel':''}</small></div>
      <div><span>Short</span><b class="mono ${pgCol(sp.avgPnl)}">${pgPct(sp.avgPnl)}</b><small>${pgEur(sp.avgPnl/100*S.margin)}${sp.stop>=50?' · meist Stop':sp.tp>=50?' · meist Ziel':''}</small></div></div></div>`;
  }).join('');
}
function pgTopHtml(base,res){
  const t=res.top;if(!t)return '';
  const P=base.price,days=pgUI().days,volDen=(base.an.sigmaDaily||0.03)*(typeof calibVol==='function'?calibVol(days):1)*Math.sqrt(days),def=Prog.SCEN.find(x=>x.id===t.id);
  const lo=isFinite(def.min)?P*Math.exp(def.min*volDen):null,hi=isFinite(def.max)?P*Math.exp(def.max*volDen):null,
    range=lo==null?`unter ${px(hi)}`:hi==null?`über ${px(lo)}`:`zwischen ${px(lo)} und ${px(hi)}`;
  const L=pgPlan(base,'long'),S=pgPlan(base,'short'),up=t.id==='boom'||t.id==='up',dn=t.id==='down'||t.id==='crash';
  const why=[];if(up&&base.an.pros[0])why.push(base.an.pros[0].text);if(dn&&base.an.cons[0])why.push(base.an.cons[0].text);
  const ms=typeof macroSum==='function'?macroSum():null;if(dn&&ms&&ms.hot&&ms.hot.length)why.push(`Politik angespannt (${ms.hot.slice(0,2).join(', ')}): Auslöser möglich`);
  const lp=t.plans[0],sp=t.plans[1],end=t.path?t.path[t.path.length-1].p:null;
  return `<div class="sc sc-${SC_COL[t.id]}"><div class="sc-h"><b>${esc(t.name)}, ${esc(t.text)}</b><span class="sc-p mono">${Math.round(t.prob)} %</span></div>
    <div class="sc-bar"><i style="width:${Math.max(2,t.prob)}%"></i></div>
    <p style="margin:6px 0 4px">Am Ende der Zeit liegt der Kurs ${esc(range)}${end?`, typischerweise bei ${px(end)}`:''} (im Schnitt ${pgPct(t.avgMove,1)}). Der Weg dorthin ist als gestrichelte Linie im Bild oben eingezeichnet.</p>
    ${why.length?`<div class="small sc-hint">${why.map(esc).join(' · ')}</div>`:''}
    ${typeof calibTilt==='function'&&calibData&&calibTilt(days)<0.2?'<p class="small" style="margin:8px 0 0"><b>Wichtig:</b> Die Trefferprüfung zeigt, dass sich die Richtung mit den vorhandenen Daten nicht verlässlich vorhersagen lässt. Hoch und runter sind deshalb etwa gleich wahrscheinlich. Dieses Szenario beschreibt die häufigste Form des Verlaufs, nicht eine sichere Richtung.</p>':''}
    <p class="small mute" style="margin:8px 0 0">Die Simulation spielt tausende mögliche Verläufe durch und sortiert sie in 15 Gruppen (5 Endbereiche, je 3 Wege dorthin). Das hier ist die größte Gruppe. Sie trifft trotzdem nur in etwa ${Math.round(t.prob)} von 100 Fällen genau so ein: Wichtiger ist die Richtung oben (▲ ${Math.round(res.upProb)} % / ▼ ${Math.round(100-res.upProb)} %). Keine Zusage.</p></div>`;
}
function pgPlanHtml(base,res,side,solo){
  const p=res.plans.find(x=>x.id===side),u=pgPlan(base,side),name=side==='long'?'Long':'Short',cls=side==='long'?'pos':'neg';
  const best=res.plans[0].expectedPct>res.plans[1].expectedPct?'long':'short';
  const stopPrice=base.price*(1-(side==='long'?1:-1)*u.stopPct/100),tpPrice=base.price*(1+(side==='long'?1:-1)*u.tpPct/100);
  const inp=(k,l,suf)=>`<label class="pp-f"><span>${l}</span><input inputmode="decimal" data-pp="${side}.${k}" value="${String(u[k]).replace('.',',')}"><em>${suf}</em></label>`;
  return `<div class="pp ${side}${(solo||best===side)?' best':''}"><div class="pp-h"><b class="${cls}">${name}</b>${(!solo&&best===side)?'<span class="tag">besser</span>':''}</div>
    <div class="pp-in">${inp('margin','Einsatz','€')}${inp('lev','Hebel','x')}${inp('stopPct','Stop','%')}${inp('tpPct','Ziel','%')}</div>
    <div class="small mute">Stop ${px(stopPrice)} · Ziel ${px(tpPrice)} · Chance : Risiko ${(u.tpPct/u.stopPct).toFixed(1).replace('.',',')} : 1</div>
    <div class="pp-bar" role="img" aria-label="Ziel ${Math.round(p.tp)} Prozent, Stop ${Math.round(p.stop)} Prozent, Liquidation ${Math.round(p.liq)} Prozent"><i class="g" style="flex:${Math.max(p.tp,.5)}">${p.tp>=8?Math.round(p.tp)+' %':''}</i><i class="m" style="flex:${Math.max(p.end,.5)}">${p.end>=10?Math.round(p.end)+' %':''}</i><i class="r" style="flex:${Math.max(p.stop,.5)}">${p.stop>=8?Math.round(p.stop)+' %':''}</i>${p.liq>=0.5?`<i class="x" style="flex:${p.liq}">${p.liq>=6?Math.round(p.liq)+' %':''}</i>`:''}</div>
    <div class="plab"><span class="pos">Ziel ${Math.round(p.tp)} %</span><span>offen ${Math.round(p.end)} %</span><span class="neg">Stop ${Math.round(p.stop)} %</span>${p.liq>=0.5?`<span class="neg">Liquidation ${p.liq.toFixed(1).replace('.',',')} %</span>`:''}</div>
    <div class="pp-ev"><div><span>Erwartung</span><b class="mono ${pgCol(p.expectedPct)}">${pgEur(p.expectedEur||0)}</b><small>${pgPct(p.expectedPct,1)} auf den Einsatz</small></div><div><span>Im Plus</span><b class="mono">${Math.round(p.win)} %</b><small>der Verläufe</small></div></div>
    <button class="${(solo||best===side)?'p':''}" style="width:100%;margin-top:8px" data-act="progticket" data-side="${side}">Ins Trade-Ticket</button></div>`;
}

/* Ein Szenario, ein Plan: das wahrscheinlichste Szenario und so, wie ich es handeln wuerde (oder Abwarten, wenn nichts nach Kosten einen Vorteil hat) */
function pgOneHtml(base,res,dd,sym){
  const L=res.plans.find(x=>x.id==='long'),S=res.plans.find(x=>x.id==='short');
  const bySigned=dd&&dd.verdict==='LONG'?'long':dd&&dd.verdict==='SHORT'?'short':null;
  const bestEv=(L.expectedPct>=S.expectedPct)?'long':'short';
  const side=bySigned||bestEv,p=res.plans.find(x=>x.id===side);
  const ev=p.expectedPct,wait=!bySigned||ev<=0;
  const name=side==='long'?'Long (auf steigende Kurse)':'Short (auf fallende Kurse)';
  let head,txt;
  if(!bySigned){head='Ich würde abwarten';txt=`Die Analyse gibt für ${esc(sym)} gerade kein klares Signal. Wenn du trotzdem einsteigen willst, wäre ${name} rechnerisch die bessere Seite.`;}
  else if(ev<=0){head='Eher abwarten';txt=`Die Analyse zeigt ${name}, aber nach Gebühren, Zinsen und Stop bleibt im Durchschnitt nichts übrig (Erwartung ${pgPct(ev,1)} auf den Einsatz). Ein Einstieg lohnt sich nur, wenn du mehr siehst als die Rechnung.`;}
  else{head=`So würde ich handeln: ${name}`;txt=`Passt zum wahrscheinlichsten Szenario und rechnet sich nach Kosten im Durchschnitt (Erwartung ${pgPct(ev,1)} auf den Einsatz, in ${Math.round(p.win)} % der Verläufe im Plus).`;}
  return `<h2 class="pg-h">Mein Plan für ${esc(sym)}</h2><div class="card pg-one ${wait?'wait':''}"><div class="pg-oh"><b>${esc(head)}</b></div><p class="small" style="margin:6px 0 10px">${txt}</p>${pgPlanHtml(base,res,side,true)}</div>`;
}
function fillProg(){
  const el=document.getElementById('progMain');if(!el)return;
  const u=pgUI(),syms=favs().slice(0,10);if(!u.sym||!syms.includes(u.sym))u.sym=syms.includes(state.sel)?state.sel:syms[0];
  const chipRow=`<div class="chips">${syms.map(s=>`<button class="chip ${s===u.sym?'on':''}" data-act="progsym" data-v="${esc(s)}">${esc(s)}</button>`).join('')}</div><div class="chips" style="margin-top:6px">${PG_DAYS.map(([d,l])=>`<button class="chip ${u.days===d?'on':''}" data-act="progdays" data-v="${d}">${l}</button>`).join('')}</div>`;
  const base=pgBase(u.sym);
  if(!base){
    el.innerHTML=`<div class="card"><h2>Prognose und Szenarien</h2>${chipRow}<div class="empty" style="margin-top:10px">${pgBusy?'Kursdaten werden geladen …':'Für diesen Markt liegen noch keine Kerzen vor.'}</div></div>`;
    if(!pgBusy&&(!isStock(u.sym)||srvOk())){pgBusy=true;decLoadCandles(u.sym).finally(()=>{pgBusy=false;if(tab==='strategien')fillProg();});}
    return;
  }
  const res=pgCompute(base),P=base.price,d=pgUI().days,dayTxt=PG_DAYS.find(x=>x[0]===d)[1];
  const upP=res.upProb,mv=(x)=>pgPct((x/P-1)*100,1);
  const dd=(()=>{try{return Decide.merge(Decide.ruleVerdict(base.an,{price:P,settings:state.s}),decAiFor(u.sym));}catch(e){return null;}})();
  el.innerHTML=`<div class="card pg-head"><h2>Prognose und Szenarien</h2>${chipRow}
    <div class="pg-top"><div><div class="k">${esc(u.sym)} in ${dayTxt}</div><div class="pg-big"><span class="pos">▲ ${Math.round(upP)} %</span> <span class="neg">▼ ${Math.round(100-upP)} %</span></div><div class="small mute">Wahrscheinlichkeit, dass der Kurs höher bzw. tiefer steht als jetzt (${pgPx(P)} €)</div></div>
    ${dd?`<div class="pg-dec"><span class="vchip vc-${vcls(dd.verdict)}">${dd.verdict}</span><span class="small mute">${dd.conf} % sicher</span></div>`:''}</div>
    <div class="pgk"><div><span>Mitte</span><b>${pgPx(res.pct.p50)}</b><small class="${res.pct.p50>=P?'pos':'neg'}">${mv(res.pct.p50)}</small></div>
      <div><span>50 % liegen zwischen</span><b>${pgPx(res.pct.p25)} bis ${pgPx(res.pct.p75)}</b><small>${mv(res.pct.p25)} bis ${mv(res.pct.p75)}</small></div>
      <div><span>80 % liegen zwischen</span><b>${pgPx(res.pct.p10)} bis ${pgPx(res.pct.p90)}</b><small>${mv(res.pct.p10)} bis ${mv(res.pct.p90)}</small></div>
      <div><span>Extrem (5 % / 95 %)</span><b>${pgPx(res.pct.p5)} / ${pgPx(res.pct.p95)}</b><small>${mv(res.pct.p5)} / ${mv(res.pct.p95)}</small></div></div>
    <canvas id="fanChart" aria-label="Prognose-Fächer, antippen für Werte"></canvas>
    <div class="clg" style="margin-top:8px"><span><i style="background:var(--accent);opacity:.35"></i>80 % der Verläufe</span><span><i style="background:var(--accent);opacity:.7"></i>50 % der Verläufe</span><span><i style="background:var(--warn)"></i>wahrscheinlichstes Szenario (gestrichelt)</span><span><i style="background:var(--accent)"></i>Mitte</span><span><i style="background:var(--ink)"></i>bisheriger Kurs</span></div>
    <div class="small mute" style="margin-top:6px">Grundlage: Tendenz aus dem Lagebild (Score ${base.an.score>0?'+':''}${base.an.score}, Sicherheit ${base.an.confidence} %), gemessene Tagesschwankung ${(base.an.sigmaDaily*100).toFixed(1).replace('.',',')} % und die echte Verteilung der bisherigen Kursbewegungen dieses Marktes${base.hist?'':' (zu wenig Daten, Normalverteilung)'}. ${res.n.toLocaleString('de-DE')} simulierte Verläufe.</div></div>
  <h2 class="pg-h">Das wahrscheinlichste Szenario</h2>${pgTopHtml(base,res)}
  ${typeof stimmungHtml==='function'&&stimmungHtml(u.sym)?`<div class="card tpl" style="margin-top:12px"><div class="k">Stimmung am Markt</div>${stimmungHtml(u.sym)}</div>`:''}
  ${pgOneHtml(base,res,dd,u.sym)}
  ${res.levels.length?`<h2 class="pg-h">Wichtige Marken</h2><div class="card"><div class="lvl">${res.levels.map(l=>`<div><span>${esc(l.label)} ${px(l.p)}</span><b class="mono">${Math.round(l.p>P?l.touchUp:l.touchDown)} %</b><small>Berührung in ${dayTxt}</small></div>`).join('')}</div></div>`:''}
  <details class="fold" style="margin-top:12px"><summary>Trefferprüfung: Wie zuverlässig sind diese Zahlen?</summary><div style="padding-top:6px">${typeof kalibHtml==='function'?kalibHtml(d):''}</div></details>
  <p class="small mute" style="margin:10px 2px">Das ist eine Modellrechnung auf Basis der bisherigen Kursbewegung, der Analyse und der Nachrichtenlage. Sie zeigt Größenordnungen und Wahrscheinlichkeiten, keine Zusagen. Überraschungen wie Meldungen oder Kurslücken über Nacht sind nicht vorhersehbar. Keine Anlageberatung. Hebelprodukte können zum Totalverlust führen.</p>`;
  requestAnimationFrame(()=>drawFan(base,res));
}
function niceTicks(lo,hi,n){
  const raw=(hi-lo)/n,pw10=Math.pow(10,Math.floor(Math.log10(raw))),f=raw/pw10,st=(f<=1?1:f<=2?2:f<=5?5:10)*pw10,out=[];
  for(let v=Math.ceil(lo/st)*st;v<=hi+st*1e-9;v+=st)out.push(+v.toFixed(10));
  return {ticks:out,step:st};
}
const fmtAx=(v,st)=>v.toLocaleString('de-DE',{minimumFractionDigits:0,maximumFractionDigits:st>=1?0:st>=0.1?1:st>=0.01?2:4});
function fanGeom(cv,base,res){
  const W=cv.clientWidth,H=cv.clientHeight,narrow=W<520,u=pgUI(),days=u.days,B=res.bands,P=base.price;
  const iv=days<=1?'15m':days<=3?'1h':'4h',cdl=(cc[base.sym+iv]&&cc[base.sym+iv].d)||(cc[base.sym+'1h']&&cc[base.sym+'1h'].d)||[];
  const M=narrow?36:48,hs=cdl.slice(-M).map(k=>({...k}));
  /* Die Linie endet immer genau beim aktuellen Kurs (Kerzen im Speicher können einige Minuten alt sein) */
  if(hs.length){const lk=hs[hs.length-1];lk.c=P;lk.h=Math.max(lk.h,P);lk.l=Math.min(lk.l,P);}
  const L=6,R=narrow?58:68,T=14,BT=30,pw=W-L-R,ph=H-T-BT,histW=pw*0.3,futW=pw-histW;
  let lo=Math.min(...hs.map(k=>k.l),...B.p5),hi=Math.max(...hs.map(k=>k.h),...B.p95);
  const rg=hi-lo||hi*0.02;
  /* Stop und Ziel des besseren Plans nur, wenn sie nahe genug liegen */
  const best=res.plans[0].expectedPct>=res.plans[1].expectedPct?'long':'short',pl=best==='long'?pgPlan(base,'long'):pgPlan(base,'short'),dir=best==='long'?1:-1;
  const lines=[{p:P*(1-dir*pl.stopPct/100),c:'--bad',l:`Stop ${best==='long'?'Long':'Short'}`},{p:P*(1+dir*pl.tpPct/100),c:'--good',l:`Ziel ${best==='long'?'Long':'Short'}`}];
  lines.forEach(l=>{l.out=!(l.p>=lo-0.25*rg&&l.p<=hi+0.25*rg);if(!l.out){lo=Math.min(lo,l.p);hi=Math.max(hi,l.p);}});
  const pad=(hi-lo)*0.06;lo-=pad;hi+=pad;
  return {W,H,narrow,days,B,P,hs,L,R,T,BT,pw,ph,histW,futW,lo,hi,lines,best,Y:v=>T+(hi-v)/(hi-lo)*ph,Xh:i=>L+histW*(i/Math.max(1,hs.length-1)),Xf:d=>L+histW+futW*(d/days)};
}
function drawFan(base,res){
  const cv=document.getElementById('fanChart');if(!cv)return;
  const dpr=window.devicePixelRatio||1,W=cv.clientWidth,H=cv.clientHeight;if(!W||!H)return;
  cv.width=Math.round(W*dpr);cv.height=Math.round(H*dpr);
  const x=cv.getContext('2d');x.setTransform(dpr,0,0,dpr,0,0);x.clearRect(0,0,W,H);
  const cs=getComputedStyle(document.documentElement),col=n=>cs.getPropertyValue(n).trim(),MONO=col('--mono'),font=(s2,w)=>`${w||500} ${s2}px ${MONO}`;
  const G=fanGeom(cv,base,res),{narrow,days,B,P,hs,L,R,T,BT,pw,ph,histW,futW,lo,hi,Y,Xh,Xf}=G,right=L+pw;
  const rr=(a,b2,c,d2,r)=>{x.beginPath();if(x.roundRect)x.roundRect(a,b2,c,d2,r);else x.rect(a,b2,c,d2);};
  x.textBaseline='middle';
  /* Hintergrund: Verlauf und Zukunft */
  x.fillStyle=col('--accent-bg');x.globalAlpha=.35;x.fillRect(L+histW,T,futW,ph);x.globalAlpha=1;
  /* waagerechte Preismarken mit runden Zahlen */
  const nt=niceTicks(lo,hi,5);x.lineWidth=1;x.strokeStyle=col('--hair');x.fillStyle=col('--mute');x.font=font(11);x.textAlign='left';
  nt.ticks.forEach(v=>{const y=Y(v);if(y<T||y>T+ph)return;x.beginPath();x.moveTo(L,y);x.lineTo(right,y);x.stroke();x.fillText(fmtAx(v,nt.step),right+6,y);});
  /* senkrechte Zeitmarken */
  const now=Date.now(),wd=d=>new Date(now+d*864e5).toLocaleDateString('de-DE',{weekday:'short'}).replace('.','');
  const ticks=days<=1?(narrow?[[.5,'+12 Std.'],[1,'+24 Std.']]:[[.25,'+6 Std.'],[.5,'+12 Std.'],[.75,'+18 Std.'],[1,'+24 Std.']]):days<=3?(narrow?[[1.5,`+1,5 T`],[3,`+3 T`]]:[[1,`+1 T · ${wd(1)}`],[2,`+2 T · ${wd(2)}`],[3,`+3 T · ${wd(3)}`]]):(narrow?[[3.5,`+3,5 T`],[7,`+7 T`]]:[[1,`+1 T`],[3,`+3 T · ${wd(3)}`],[5,`+5 T`],[7,`+7 T · ${wd(7)}`]]);
  x.textAlign='center';x.font=font(10);
  ticks.forEach(([d,lab])=>{
    const xx=days<=1?Xf(d*days):Xf(d);x.strokeStyle=col('--hair');x.beginPath();x.moveTo(xx,T);x.lineTo(xx,T+ph);x.stroke();
    x.fillStyle=col('--mute');x.fillText(lab,Math.min(Math.max(xx,L+histW+34),right-(narrow?16:20)),T+ph+14);});
  /* Zeitmarke im Verlauf */
  if(hs.length>2){const fm=t=>new Date(t).toLocaleDateString('de-DE',{day:'2-digit',month:'2-digit'});x.fillStyle=col('--mute');x.textAlign='left';x.fillText(fm(hs[0].t),L,T+ph+14);}
  x.textAlign='center';x.fillStyle=col('--ink');x.font=font(10.5,700);x.fillText('JETZT',L+histW,T+ph+14);
  /* Bänder aus der Simulation */
  const band=(a,b2,al)=>{x.beginPath();B.t.forEach((t,k)=>{const X_=Xf(t),Y_=Y(B[a][k]);k?x.lineTo(X_,Y_):x.moveTo(X_,Y_);});for(let k=B.t.length-1;k>=0;k--)x.lineTo(Xf(B.t[k]),Y(B[b2][k]));x.closePath();x.globalAlpha=al;x.fillStyle=col('--accent');x.fill();x.globalAlpha=1;};
  band('p5','p95',.09);band('p10','p90',.16);band('p25','p75',.3);
  /* Ausgangskurs */
  x.strokeStyle=col('--mute');x.setLineDash([2,4]);x.beginPath();x.moveTo(L,Y(P));x.lineTo(right,Y(P));x.stroke();x.setLineDash([]);
  /* Marken (Widerstand/Unterstützung) mit Berührungswahrscheinlichkeit */
  res.levels.forEach(l=>{if(l.p<lo||l.p>hi)return;const y=Y(l.p),pr=Math.round(l.p>P?l.touchUp:l.touchDown);x.strokeStyle=col('--mute');x.globalAlpha=.8;x.setLineDash([3,4]);x.beginPath();x.moveTo(L,y);x.lineTo(right,y);x.stroke();x.setLineDash([]);x.globalAlpha=1;
    const t=`${l.p>P?'W':'U'} ${pr} %`;x.font=font(10,700);const w=x.measureText(t).width+10;x.fillStyle=col('--card');rr(L+2,y-8,w,16,4);x.fill();x.fillStyle=col('--mute');x.textAlign='left';x.fillText(t,L+7,y);});
  /* Stop und Ziel */
  G.lines.forEach(l=>{const clr=col(l.c);let y=Y(l.p),txt=l.l;if(l.out){const up=l.p>hi;y=up?T+9:T+ph-9;txt+=up?' ▲':' ▼';}
    if(!l.out){x.strokeStyle=clr;x.lineWidth=1.3;x.setLineDash([6,4]);x.beginPath();x.moveTo(L,y);x.lineTo(right,y);x.stroke();x.setLineDash([]);x.lineWidth=1;}
    x.font=font(10,700);const w=x.measureText(txt).width+10;x.fillStyle=clr;rr(right-w-4,y-8,w,16,4);x.fill();x.fillStyle='#fff';x.textAlign='left';x.fillText(txt,right-w+1,y);});
  /* wahrscheinlichstes Szenario (gestrichelt) */
  if(res.top&&res.top.path){x.strokeStyle=col('--warn');x.lineWidth=2.2;x.setLineDash([7,5]);x.beginPath();res.top.path.forEach((q,k)=>{const X_=Xf(q.t),Y_=Y(q.p);k?x.lineTo(X_,Y_):x.moveTo(X_,Y_);});x.stroke();x.setLineDash([]);x.lineWidth=1;}
  /* Mitte */
  x.strokeStyle=col('--accent');x.lineWidth=2.2;x.beginPath();B.t.forEach((t,k)=>{const X_=Xf(t),Y_=Y(B.p50[k]);k?x.lineTo(X_,Y_):x.moveTo(X_,Y_);});x.stroke();x.lineWidth=1;
  /* bisheriger Kurs */
  x.strokeStyle=col('--ink');x.lineWidth=1.8;x.lineJoin='round';x.beginPath();hs.forEach((k,i)=>{const X_=Xh(i),Y_=Y(k.c);i?x.lineTo(X_,Y_):x.moveTo(X_,Y_);});x.stroke();x.lineWidth=1;
  x.fillStyle=col('--card');x.beginPath();x.arc(L+histW,Y(P),5.5,0,7);x.fill();x.fillStyle=col('--accent');x.beginPath();x.arc(L+histW,Y(P),3.6,0,7);x.fill();
  /* Endwerte rechts: Preis und Veränderung, ohne Überlappung */
  const ends=[['p90',col('--good')],['p50',col('--accent')],['p10',col('--bad')]].map(([k,c])=>({k,c,v:B[k][B[k].length-1]})).sort((a,b2)=>Y(a.v)-Y(b2.v));
  const PH2=30;ends.forEach((e,i)=>{e.y=Y(e.v);if(i&&e.y<ends[i-1].y+PH2)e.y=ends[i-1].y+PH2;});
  for(let i=ends.length-1;i>=0;i--){const mx=T+ph-PH2/2-(ends.length-1-i)*PH2;if(ends[i].y>mx)ends[i].y=mx;}
  ends.forEach(e=>{const ch=(e.v/P-1)*100;x.fillStyle=e.c;rr(right+2,e.y-14,R-4,28,4);x.fill();x.fillStyle='#fff';x.textAlign='left';x.font=font(10.5,700);x.fillText(pgPx(e.v),right+6,e.y-5);x.font=font(10,600);x.fillText((ch>=0?'+':'−')+Math.abs(ch).toFixed(1).replace('.',',')+' %',right+6,e.y+7);});
  /* Antippen: Werte zu einem Zeitpunkt */
  if(cv._fx!=null&&cv._fx>=L+histW&&cv._fx<=right){
    const d=(cv._fx-(L+histW))/futW*days;let k=0;for(let j=0;j<B.t.length;j++)if(B.t[j]<=d)k=j;
    const xx=Xf(B.t[k]);x.strokeStyle=col('--ink');x.setLineDash([3,3]);x.beginPath();x.moveTo(xx,T);x.lineTo(xx,T+ph);x.stroke();x.setLineDash([]);
    [['p90',col('--good')],['p50',col('--accent')],['p10',col('--bad')]].forEach(([q,c])=>{x.fillStyle=c;x.beginPath();x.arc(xx,Y(B[q][k]),3.5,0,7);x.fill();});
    const tm=B.t[k],lab=days<=1?`+${Math.round(tm*24)} Std.`:`+${tm.toFixed(tm%1?1:0).replace('.',',')} T · ${wd(tm)}`;
    const ch=v=>{const c2=(v/P-1)*100;return (c2>=0?'+':'−')+Math.abs(c2).toFixed(1).replace('.',',')+' %';};
    const rows=[lab,`Mitte ${pgPx(B.p50[k])} (${ch(B.p50[k])})`,`50 %: ${pgPx(B.p25[k])} – ${pgPx(B.p75[k])}`,`80 %: ${pgPx(B.p10[k])} – ${pgPx(B.p90[k])}`,`Über jetzt: ${Math.round(B.up[k])} %`];
    x.font=font(10.5,600);const tw=Math.max(...rows.map(r=>x.measureText(r).width))+14,th=rows.length*15+8,bx=Math.min(Math.max(xx-tw-8,L+2),right-tw-2),by=T+4;
    x.fillStyle=col('--card');x.globalAlpha=.97;rr(bx,by,tw,th,6);x.fill();x.globalAlpha=1;x.strokeStyle=col('--line');rr(bx,by,tw,th,6);x.stroke();
    x.textAlign='left';rows.forEach((r,i)=>{x.fillStyle=i===0?col('--ink'):col('--mute');x.font=font(10.5,i===0?700:600);x.fillText(r,bx+7,by+12+i*15);});
  }
}
(function(){
  const mv=e=>{const cv=e.target;if(!cv||cv.id!=='fanChart')return;const r=cv.getBoundingClientRect(),t=e.touches?e.touches[0]:e;cv._fx=t.clientX-r.left;if(pgMemo.res)drawFan(pgMemo.base,pgMemo.res);};
  document.addEventListener('mousemove',mv);document.addEventListener('touchmove',mv,{passive:true});document.addEventListener('touchstart',mv,{passive:true});
  document.addEventListener('mouseout',e=>{if(e.target&&e.target.id==='fanChart'){e.target._fx=null;if(pgMemo.res)drawFan(pgMemo.base,pgMemo.res);}});
})();
function viewPrognose(){
  setTimeout(fillProg,0);
  return `<div id="progMain"></div>`;
}
Object.assign(VIEWS,{strategien:viewPrognose});
document.addEventListener('change',e=>{
  const el=e.target;if(!el||!el.dataset||!el.dataset.pp)return;
  const [side,k]=el.dataset.pp.split('.'),v=String(el.value).replace(',','.').trim(),n=parseFloat(v),u=pgUI();
  u[side]=u[side]||{};u[side][k]=isFinite(n)&&n>0?n:'';save();fillProg();
});
window.addEventListener('resize',()=>{if(tab==='strategien'&&pgMemo.res)drawFan(pgMemo.base,pgMemo.res);});
function pgTicket(side){
  const base=pgMemo.base;if(!base)return;const p=pgPlan(base,side);
  state.sel=base.sym;state.t.side=side;state.t.lev=Math.max(1,Math.min(20,Math.round(p.lev)));state.t.stopPct=p.stopPct;state.t.rr=+(p.tpPct/p.stopPct).toFixed(1);state.t.margin=p.margin;state.t.entry='';
  state.ui.mp='trade';save();location.hash='#terminal';
}
