/* Lagebild: laedt vier Zeitebenen, rechnet die Analyse und zeigt sie im Terminal; ergaenzt das Ticket um die Trefferchance. */
'use strict';
const LAGE_IVS=['15m','1h','4h','1d'];
let lage={sym:'',sig:'',at:0,res:null,loading:false};

function lageInput(sym){
  const tfs={};let any=false;
  LAGE_IVS.forEach(iv=>{const c=cc[sym+iv];if(c&&c.d&&c.d.length>=60){tfs[iv]={c:c.d,pat:c.pat,bt:c.bt};any=true;}});
  if(!any)return null;
  const nc=newsCache&&newsCache[sym],items=nc&&nc.items&&nc.items.length?nc.items:null;
  let news=null,macro=null;
  if(items){const sm=Nach.summarize(items);news={n:sm.n,score:sm.score,pos:sm.pos,neg:sm.neg,themes:sm.themes,text:Nach.describe(sm,'Schlagzeilen zum Markt')};}
  const ms=typeof macroSum==='function'?macroSum():null;
  if(ms&&ms.n>=6)macro={n:ms.n,score:ms.score,pos:ms.pos,neg:ms.neg,hot:ms.hot,themes:ms.themes,text:Nach.describe(ms,'Politik und Wirtschaft')};
  return {price:priceOf(sym)||tfs[Object.keys(tfs)[0]].c.slice(-1)[0].c,tfs,news,macro};
}
function lageSig(sym){const nc=newsCache[sym];return sym+(nc&&nc.items?nc.items.length+':'+(nc.t||0):'')+(macroCache.t||0)+'|'+LAGE_IVS.map(iv=>{const c=cc[sym+iv];return c&&c.d?c.d.length+':'+c.d[c.d.length-1].t+(c.bt?'b':''):'-';}).join('|');}
function lageLoad(sym){
  if(lage.loading&&lage.sym===sym)return;
  lage.loading=true;lage.sym=sym;
  Promise.all(LAGE_IVS.map(iv=>candles(sym,iv).catch(()=>null))).then(()=>{lage.loading=false;lageCompute(true);});
  if(state.s.api)loadAll().then(()=>lageCompute(true));
}
function lageCompute(force){
  const sym=state.sel,sg=lageSig(sym);
  if(!force&&lage.sym===sym&&lage.sig===sg&&Date.now()-lage.at<5000)return lage.res;
  const inp=lageInput(sym);
  lage={sym,sig:sg,at:Date.now(),loading:lage.loading,res:inp?Analysis.analyze(inp):null,inp};
  lageRender();updateTradeOut();return lage.res;
}
const scoreTxt=s=>(s>0?'+':s<0?'−':'')+Math.abs(s);
function meter(conf){let h='';for(let i=0;i<10;i++)h+=`<i class="${i<Math.round(conf/10)?'on':''}"></i>`;return `<div class="meter" role="img" aria-label="Verlässlichkeit ${conf} Prozent">${h}</div>`;}
function rangeBar(p,b,label){
  if(!b)return '';const span=b.hi-b.lo,pos=(p-b.lo)/span*100;
  return `<div class="rng"><div class="rng-h"><span>${label}</span><span class="mono">${px(b.lo)} – ${px(b.hi)}</span></div><div class="rng-b"><i style="left:${pos}%"></i></div></div>`;
}
function lageRender(){
  const el=document.getElementById('dLage');if(!el||el.contains(document.activeElement))return;
  const r=lage.res,sym=state.sel;
  if(!r){el.innerHTML=`<div class="lage-h"><h3>Lagebild</h3></div><div class="empty">${lage.loading||!lage.at?'Zeitebenen werden geladen und ausgewertet …':'Für diesen Markt liegen keine Kerzendaten vor, daher keine Einordnung.'}</div>`;return;}
  const p=priceOf(sym)||lage.inp.price,pos=(r.score+100)/2;
  const fac=(f,cls)=>`<li class="${cls}"><span class="iv">${esc(f.iv)}</span><span>${esc(f.text)}</span></li>`;
  el.innerHTML=`<div class="lage-h"><h3>Lagebild · ${esc(sym)}</h3><span class="mute small">Stand ${new Date(lage.at).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})} · ${r.tf.length} von 4 Zeitebenen</span></div>
  <div class="lage-top">
    <div><div class="k">Tendenz</div><div class="bias ${r.bias}">${r.label}</div></div>
    <div><div class="k">Verlässlichkeit</div><div class="conf">${meter(r.confidence)}<b>${r.confLabel}</b><span class="mute"> · ${r.confidence} %</span></div></div>
    <div><div class="k">Einigkeit der Zeitebenen</div><div class="conf"><b class="mono">${r.agreement} %</b><span class="mute"> stimmen überein</span></div></div>
  </div>
  <div class="gauge" aria-hidden="true"><i class="neg"></i><i class="pos"></i><b style="left:${pos}%"></b></div>
  <div class="gauge-l"><span>−100 abwärts</span><span class="mono">Score ${scoreTxt(r.score)}</span><span>aufwärts +100</span></div>
  <div class="tfs">${r.tf.map(t=>`<div class="tf ${t.score>=20?'up':t.score<=-20?'down':''}"><span class="k">${t.name}</span><b class="mono">${scoreTxt(t.score)}</b><span class="mute small">RSI ${Math.round(t.rsi)} · ${t.regime}</span></div>`).join('')}</div>
  ${(()=>{const n=lage.inp&&lage.inp.news,m=lage.inp&&lage.inp.macro,c=x=>x>0.2?'pos':x<-0.2?'neg':'mute',l=(x,k)=>Nach.label(x,k);
    if(!n&&!m)return '<div class="small mute" style="margin:6px 0">Nachrichtenlage: noch keine Daten (Server-Adresse und Token in den Einstellungen prüfen).</div>';
    return `<div class="small" style="margin:6px 0">Nachrichtenlage: ${n?`Markt <b class="${c(n.score)}">${l(n.score,n.n)}</b> (${n.n} Schlagzeilen)`:'Markt keine Daten'} · ${m?`Politik und Wirtschaft <b class="${c(m.score)}">${l(m.score,m.n)}</b> (${m.n} Meldungen)${m.hot&&m.hot.length?` · <b class="neg">angespannt: ${esc(m.hot.join(', '))}</b>`:''}`:'Politik keine Daten'} <span class="mute">· <a href="#news">Details</a></span></div>`;})()}
  <div class="rngs">${rangeBar(p,r.day,'Typische Spanne 24 Std.')}${rangeBar(p,r.week,'Typische Spanne 7 Tage')}</div>
  <div class="small mute" style="margin:2px 0 10px">Die Spanne zeigt, wo der Kurs mit rund zwei Dritteln Wahrscheinlichkeit liegt, abgeleitet aus der Schwankung der letzten Wochen. Sie sagt nichts über die Richtung.</div>
  <div class="why"><div><div class="k">Spricht dafür</div><ul>${r.pros.length?r.pros.map(f=>fac(f,'pro')).join(''):'<li class="mute">Keine starken Argumente.</li>'}</ul></div>
  <div><div class="k">Spricht dagegen</div><ul>${r.cons.length?r.cons.map(f=>fac(f,'con')).join(''):'<li class="mute">Keine starken Gegenargumente.</li>'}</ul></div></div>
  ${r.caveats.length?`<ul class="cav">${r.caveats.map(c=>`<li>${esc(c)}</li>`).join('')}</ul>`:''}
  <p class="small mute" style="margin:8px 0 0">Eine Einordnung aus Trend, Schwung, Mustern, Niveaus${r.newsUsed?', Schlagzeilen zum Markt':''}${r.macroUsed?' und die Nachrichtenlage zu Politik und Wirtschaft':''}, gewichtet nach Zeitebene. Die Muster-Gewichtung stützt sich auf den Rückblick im jeweiligen Markt. Keine Prognose und keine Gewinnzusage.</p>`;
}

/* Ticket: Passt der Plan zur Lage und wie wahrscheinlich ist das Ziel vor dem Stop? */
function oddsBlock(a){
  const r=lage.res;
  if(!a||!a.m||!r||!r.sigmaDaily)return '';
  const dir=a.tp>a.entry?1:-1,days=7;
  const base=Analysis.planOdds({price:a.entry,stop:a.stop,tp:a.tp,sigmaDaily:r.sigmaDaily,days,dir,tilt:0,n:2500,seed:7});
  const tilt=Math.max(-0.25,Math.min(0.25,r.score/100*0.25*r.confidence/60));
  const adj=Analysis.planOdds({price:a.entry,stop:a.stop,tp:a.tp,sigmaDaily:r.sigmaDaily,days,dir,tilt:tilt*dir,n:2500,seed:7});
  if(!base||!adj)return '';
  const align=(dir>0&&r.bias==='up')||(dir<0&&r.bias==='down')?'with':(r.bias==='side'?'side':'against');
  const msg={with:`Dein Plan läuft <b>mit</b> der aktuellen Tendenz (${r.label}).`,side:'Die Lage ist <b>seitwärts</b>. Gerichtete Wetten haben hier keinen Rückenwind.',against:`Dein Plan läuft <b>gegen</b> die aktuelle Tendenz (${r.label}). Das geht, braucht aber einen klaren Grund.`}[align];
  const ev=adj.evR;
  return `<div class="check"><div class="k">Analyse-Check</div>
    <p class="small" style="margin:4px 0 8px">${msg} Verlässlichkeit der Lage: ${r.confLabel}.</p>
    <div class="kv"><div><span>Ziel vor Stop (neutral)</span><b>${num(base.pTp,0)} %</b></div><div><span>Ziel vor Stop (mit Lage)</span><b>${num(adj.pTp,0)} %</b></div><div><span>Nötig zum Ausgleich</span><b>${num(base.breakEven,0)} %</b></div><div><span>Erwartung je 1 R</span><b class="${Math.abs(ev)<0.005?'':ev>0?'pos':'neg'}">${Math.abs(ev)<0.005?'±':ev>0?'+':'−'}${num(Math.abs(ev),2)} R</b></div></div>
    <p class="small mute" style="margin:2px 0 0">Simulation über ${days} Tage mit der gemessenen Schwankung. „Nötig zum Ausgleich“ ist die Trefferquote, ab der Chance und Risiko sich rechnen. Liegt „mit Lage“ darunter, trägt der Plan statistisch nicht.</p></div>`;
}
const _assist=assist;
function updateTradeOut(){
  const el=document.getElementById('tradeOut');if(!el||el.contains(document.activeElement))return;
  const a=_assist();el.innerHTML=a.html+oddsBlock(a);
}
let lageSym='';
function lageTick(){
  if(tab!=='terminal')return;
  if(lageSym!==state.sel){lageSym=state.sel;lageLoad(state.sel);lageRender();}
  else if(Date.now()-lage.at>5000)lageCompute(false);
}
setInterval(lageTick,1500);
