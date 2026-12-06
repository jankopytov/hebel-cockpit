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
  const key=[base.sym,u.days,Math.round(base.price*1e4),base.an.score,base.an.confidence,JSON.stringify(L),JSON.stringify(S),state.s.liqPct].join('|');
  if(pgMemo.key===key)return pgMemo.res;
  const sd=base.an.sigmaDaily||0.03,span=sd*Math.sqrt(u.days)*3;
  const lv=base.levels.filter(l=>Math.abs(l.p/base.price-1)<span).slice(0,5).map(l=>({p:l.p,label:(l.kind==='Widerstand'?'Widerstand':'Unterstützung')}));
  const res=Prog.simulate({price:base.price,sigmaDaily:sd,tilt:base.tilt,days:u.days,n:4000,seed:17,hist:base.hist,liqPct:state.s.liqPct,fees:(state.s.feeOpen||0.1)/100,levels:lv,
    plans:[{id:'long',side:'long',stopPct:L.stopPct,tpPct:L.tpPct,lev:L.lev,margin:L.margin},{id:'short',side:'short',stopPct:S.stopPct,tpPct:S.tpPct,lev:S.lev,margin:S.margin}]});
  pgMemo={key,res,base};return res;
}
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
function pgPlanHtml(base,res,side){
  const p=res.plans.find(x=>x.id===side),u=pgPlan(base,side),name=side==='long'?'Long':'Short',cls=side==='long'?'pos':'neg';
  const best=res.plans[0].expectedPct>res.plans[1].expectedPct?'long':'short';
  const stopPrice=base.price*(1-(side==='long'?1:-1)*u.stopPct/100),tpPrice=base.price*(1+(side==='long'?1:-1)*u.tpPct/100);
  const inp=(k,l,suf)=>`<label class="pp-f"><span>${l}</span><input inputmode="decimal" data-pp="${side}.${k}" value="${String(u[k]).replace('.',',')}"><em>${suf}</em></label>`;
  return `<div class="pp ${side}${best===side?' best':''}"><div class="pp-h"><b class="${cls}">${name}</b>${best===side?'<span class="tag">besser</span>':''}</div>
    <div class="pp-in">${inp('margin','Einsatz','€')}${inp('lev','Hebel','x')}${inp('stopPct','Stop','%')}${inp('tpPct','Ziel','%')}</div>
    <div class="small mute">Stop ${px(stopPrice)} · Ziel ${px(tpPrice)} · Chance : Risiko ${(u.tpPct/u.stopPct).toFixed(1).replace('.',',')} : 1</div>
    <div class="pp-bar" role="img" aria-label="Ziel ${Math.round(p.tp)} Prozent, Stop ${Math.round(p.stop)} Prozent, Liquidation ${Math.round(p.liq)} Prozent"><i class="g" style="flex:${Math.max(p.tp,.5)}">${p.tp>=8?Math.round(p.tp)+' %':''}</i><i class="m" style="flex:${Math.max(p.end,.5)}">${p.end>=10?Math.round(p.end)+' %':''}</i><i class="r" style="flex:${Math.max(p.stop,.5)}">${p.stop>=8?Math.round(p.stop)+' %':''}</i>${p.liq>=0.5?`<i class="x" style="flex:${p.liq}">${p.liq>=6?Math.round(p.liq)+' %':''}</i>`:''}</div>
    <div class="plab"><span class="pos">Ziel ${Math.round(p.tp)} %</span><span>offen ${Math.round(p.end)} %</span><span class="neg">Stop ${Math.round(p.stop)} %</span>${p.liq>=0.5?`<span class="neg">Liquidation ${p.liq.toFixed(1).replace('.',',')} %</span>`:''}</div>
    <div class="pp-ev"><div><span>Erwartung</span><b class="mono ${pgCol(p.expectedPct)}">${pgEur(p.expectedEur||0)}</b><small>${pgPct(p.expectedPct,1)} auf den Einsatz</small></div><div><span>Im Plus</span><b class="mono">${Math.round(p.win)} %</b><small>der Verläufe</small></div></div>
    <button class="${best===side?'p':''}" style="width:100%;margin-top:8px" data-act="progticket" data-side="${side}">Ins Trade-Ticket</button></div>`;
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
    <div class="pg-top"><div><div class="k">${esc(u.sym)} in ${dayTxt}</div><div class="pg-big"><span class="pos">▲ ${Math.round(upP)} %</span> <span class="neg">▼ ${Math.round(100-upP)} %</span></div><div class="small mute">Wahrscheinlichkeit, dass der Kurs höher bzw. tiefer steht als jetzt (${px(P)} €)</div></div>
    ${dd?`<div class="pg-dec"><span class="vchip vc-${vcls(dd.verdict)}">${dd.verdict}</span><span class="small mute">${dd.conf} % sicher</span></div>`:''}</div>
    <div class="kv"><div><span>Mitte (Median)</span><b>${px(res.pct.p50)}</b><small>${mv(res.pct.p50)}</small></div><div><span>50 % liegen zwischen</span><b>${px(res.pct.p25)} – ${px(res.pct.p75)}</b></div><div><span>80 % liegen zwischen</span><b>${px(res.pct.p10)} – ${px(res.pct.p90)}</b></div><div><span>Extrem (5 % / 95 %)</span><b>${px(res.pct.p5)} / ${px(res.pct.p95)}</b></div></div>
    <canvas id="fanChart" aria-label="Prognose-Fächer"></canvas>
    <div class="small mute" style="margin-top:6px">Grundlage: Tendenz aus dem Lagebild (Score ${base.an.score>0?'+':''}${base.an.score}, Sicherheit ${base.an.confidence} %), gemessene Tagesschwankung ${(base.an.sigmaDaily*100).toFixed(1).replace('.',',')} % und die echte Verteilung der bisherigen Kursbewegungen dieses Marktes${base.hist?'':' (zu wenig Daten, Normalverteilung)'}. ${res.n.toLocaleString('de-DE')} simulierte Verläufe.</div></div>
  <h2 class="pg-h">Fünf Szenarien</h2><div class="sc-list">${pgScenarioHtml(base,res)}</div>
  <h2 class="pg-h">Long oder Short? Dein Plan durchgerechnet</h2><p class="small mute" style="margin:0 0 8px">Mit Stop, Ziel, Hebel, Gebühren und Liquidation über alle simulierten Verläufe. Du kannst Einsatz, Hebel, Stop und Ziel ändern (Eingabe mit Enter oder Tippen daneben).</p>
  <div class="pp-grid">${pgPlanHtml(base,res,'long')}${pgPlanHtml(base,res,'short')}</div>
  ${res.levels.length?`<h2 class="pg-h">Wichtige Marken</h2><div class="card"><div class="lvl">${res.levels.map(l=>`<div><span>${esc(l.label)} ${px(l.p)}</span><b class="mono">${Math.round(l.p>P?l.touchUp:l.touchDown)} %</b><small>Berührung in ${dayTxt}</small></div>`).join('')}</div></div>`:''}
  <p class="small mute" style="margin:10px 2px">Das ist eine Modellrechnung auf Basis der bisherigen Kursbewegung, der Analyse und der Nachrichtenlage. Sie zeigt Größenordnungen und Wahrscheinlichkeiten, keine Zusagen. Überraschungen wie Meldungen oder Kurslücken über Nacht sind nicht vorhersehbar. Keine Anlageberatung. Hebelprodukte können zum Totalverlust führen.</p>`;
  requestAnimationFrame(()=>drawFan(base,res));
}
function drawFan(base,res){
  const cv=document.getElementById('fanChart');if(!cv)return;
  const dpr=window.devicePixelRatio||1,W=cv.clientWidth,H=cv.clientHeight;if(!W||!H)return;
  cv.width=Math.round(W*dpr);cv.height=Math.round(H*dpr);
  const x=cv.getContext('2d');x.setTransform(dpr,0,0,dpr,0,0);
  const cs=getComputedStyle(document.documentElement),col=n=>cs.getPropertyValue(n).trim();
  x.font='11px '+col('--mono');x.textBaseline='middle';
  const u=pgUI(),P=base.price,days=u.days,sym=base.sym;
  const iv=days<=1?'15m':days<=3?'1h':'4h',cdl=(cc[sym+iv]&&cc[sym+iv].d)||(cc[sym+'1h']&&cc[sym+'1h'].d)||[];
  const histBars=60,hs=cdl.slice(-histBars),sd=base.an.sigmaDaily||0.03;
  const fanF=Prog.fan(P,sd,base.tilt,days,28);
  const L=8,R=70,T=12,B=22,pw=W-L-R,ph=H-T-B,histW=pw*0.55,futW=pw-histW;
  const vals=[...hs.map(k=>k.h),...hs.map(k=>k.l),...fanF.p10,...fanF.p90];
  const L1=[],pL=pgPlan(base,'long'),pS=pgPlan(base,'short');
  const best=res.plans[0].expectedPct>=res.plans[1].expectedPct?'long':'short',pl=best==='long'?pL:pS,dir=best==='long'?1:-1;
  const stopP=P*(1-dir*pl.stopPct/100),tpP=P*(1+dir*pl.tpPct/100);
  vals.push(stopP,tpP);
  let lo=Math.min(...vals),hi=Math.max(...vals);const pad=(hi-lo)*0.06;lo-=pad;hi+=pad;
  const Y=v=>T+(hi-v)/(hi-lo)*ph,Xh=i=>L+histW*(i/(Math.max(1,hs.length-1))),Xf=u2=>L+histW+futW*u2;
  x.clearRect(0,0,W,H);
  x.strokeStyle=col('--line');x.fillStyle=col('--mute');x.lineWidth=1;x.textAlign='left';
  for(let i=0;i<=4;i++){const v=lo+(hi-lo)*i/4,y=Y(v);x.beginPath();x.moveTo(L,y);x.lineTo(L+pw,y);x.stroke();x.fillText(px(v),L+pw+5,y);}
  /* Zukunftsbereich leicht getoent */
  x.fillStyle=col('--accent-bg');x.globalAlpha=.35;x.fillRect(L+histW,T,futW,ph);x.globalAlpha=1;
  const band=(a,b,alpha,color)=>{x.beginPath();fanF.t.forEach((t,k)=>{const px_=Xf(t),py=Y(fanF[a][k]);k?x.lineTo(px_,py):x.moveTo(px_,py);});for(let k=fanF.t.length-1;k>=0;k--)x.lineTo(Xf(fanF.t[k]),Y(fanF[b][k]));x.closePath();x.globalAlpha=alpha;x.fillStyle=color;x.fill();x.globalAlpha=1;};
  band('p10','p90',.16,col('--accent'));band('p25','p75',.22,col('--accent'));
  /* Niveaus */
  res.levels.forEach(l=>{if(l.p<lo||l.p>hi)return;const y=Y(l.p);x.strokeStyle=col('--mute');x.setLineDash([2,4]);x.beginPath();x.moveTo(L,y);x.lineTo(L+pw,y);x.stroke();x.setLineDash([]);x.fillStyle=col('--mute');x.textAlign='right';x.fillText(Math.round(l.p>P?l.touchUp:l.touchDown)+' %',L+pw-4,y-7);x.textAlign='left';});
  /* Stop und Ziel des besseren Plans */
  [[stopP,'--bad','Stop'],[tpP,'--good','Ziel']].forEach(([v,c,l])=>{if(v<lo||v>hi)return;const y=Y(v);x.strokeStyle=col(c);x.setLineDash([6,4]);x.beginPath();x.moveTo(L,y);x.lineTo(L+pw,y);x.stroke();x.setLineDash([]);x.fillStyle=col(c);x.fillText(`${l} ${best==='long'?'Long':'Short'}`,L+4,y-7);});
  /* Verlauf */
  x.strokeStyle=col('--ink');x.lineWidth=1.6;x.beginPath();hs.forEach((k,i)=>{const px_=Xh(i),py=Y(k.c);i?x.lineTo(px_,py):x.moveTo(px_,py);});x.stroke();x.lineWidth=1;
  /* Median */
  x.strokeStyle=col('--accent');x.lineWidth=2;x.beginPath();fanF.t.forEach((t,k)=>{const px_=Xf(t),py=Y(fanF.p50[k]);k?x.lineTo(px_,py):x.moveTo(px_,py);});x.stroke();x.lineWidth=1;
  /* Jetzt */
  const yN=Y(P);x.strokeStyle=col('--accent');x.setLineDash([2,3]);x.beginPath();x.moveTo(L,yN);x.lineTo(L+pw,yN);x.stroke();x.setLineDash([]);
  x.fillStyle=col('--accent');x.beginPath();x.arc(L+histW,yN,4,0,7);x.fill();
  /* Beschriftung rechts */
  x.fillStyle=col('--mute');x.textAlign='left';
  [['p90',res.pct.p90],['p50',res.pct.p50],['p10',res.pct.p10]].forEach(([k,v])=>{const y=Y(v);x.fillStyle=col('--accent');x.fillRect(L+pw+1,y-8,R-2,16);x.fillStyle=col('--accent-ink');x.fillText(px(v),L+pw+4,y);});
  x.fillStyle=col('--mute');x.textAlign='center';x.fillText('Verlauf',L+histW/2,H-8);x.fillText(`Prognose ${PG_DAYS.find(d=>d[0]===days)[1]}`,L+histW+futW/2,H-8);
}
function viewPrognose(){
  setTimeout(fillProg,0);
  return `<div id="progMain"></div>
  <details class="fold" style="margin-top:14px"><summary>Strategie-Vorlagen Plan A und B (SPCX)</summary><div style="padding-top:6px">${viewStrategien()}</div></details>`;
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
