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
const DRV_ICON={Trend:'Trend',Schwung:'Schwung',Muster:'Muster',Niveaus:'Marken',Nachrichten:'News',Politik:'Politik'};
function driversHtml(r){
  const dr=r.drivers||[];if(!dr.length)return '<div class="small mute">Keine starken Einflüsse.</div>';
  return `<div class="drv-list">${dr.map(f=>{const v=Math.round(f.value*100),w=Math.min(100,Math.abs(v)),cl=v>=0?'pos':'neg';
    const st=w>=65?'stark':w>=35?'deutlich':'leicht';
    return `<div class="drv"><div class="drv-t"><span class="drv-g">${esc(DRV_ICON[f.group]||f.group)}<em class="${cl}">${st} ${v>=0?'dafür':'dagegen'}</em></span><span class="drv-x">${esc(f.text)}</span></div>
      <div class="drv-b" role="img" aria-label="${v>=0?'spricht dafür':'spricht dagegen'} ${Math.abs(v)} Prozent"><div class="l"><i style="width:${v<0?w:0}%"></i></div><div class="r"><i style="width:${v>0?w:0}%"></i></div></div></div>`;}).join('')}</div>
  <div class="drv-leg"><span class="neg">◀ spricht für fallende Kurse</span><span class="pos">für steigende Kurse ▶</span></div>`;
}
function lageRender(){
  const el=document.getElementById('dLage');if(!el||el.contains(document.activeElement))return;
  const r=lage.res,sym=state.sel;
  if(!r){el.innerHTML=`<div class="lage-h"><h3>Lagebild</h3></div><div class="empty">${lage.loading||!lage.at?'Zeitebenen werden geladen und ausgewertet …':'Für diesen Markt liegen keine Kerzendaten vor, daher keine Einordnung.'}</div>`;return;}
  const p=priceOf(sym)||lage.inp.price;
  let d=null;try{d=Decide.merge(Decide.ruleVerdict(r,{price:p,settings:state.s,macro:lage.inp.macro}),typeof decAiFor==='function'?decAiFor(sym):null);}catch(e){}
  const V=d?VTXT[d.verdict]:null,cl=d?vcls(d.verdict):'wait';
  const n=lage.inp&&lage.inp.news,m=lage.inp&&lage.inp.macro,c=x=>x>0.2?'pos':x<-0.2?'neg':'mute',l=(x,k)=>Nach.label(x,k);
  el.innerHTML=`<div class="lage-h"><h3>Lagebild · ${esc(sym)}</h3><span class="mute small">Stand ${new Date(lage.at).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})} · ${r.tf.length} von 4 Zeitebenen</span></div>
  ${d?`<div class="dc-v"><span class="vchip vc-${cl}">${V[0]}</span><span class="vsub">${V[1]}</span><span class="dc-conf"><b>${d.conf} %</b> sicher</span></div>${probBar(d.probs)}
  ${d.agree&&d.agree!=='ja'&&d.widerspruch?`<p class="small warn" style="margin:8px 0 0">${esc(d.widerspruch)}</p>`:''}<div class="small mute" style="margin:4px 0 0"><a href="#entscheidung">Alle Märkte im Überblick ›</a></div>`:`<div class="bias ${r.bias}">${r.label}</div>`}
  <div class="tfs">${r.tf.map(t=>`<div class="tf ${t.score>=20?'up':t.score<=-20?'down':''}"><span class="k">${t.name}</span><b class="mono">${scoreTxt(t.score)}</b><span class="mute small">RSI ${Math.round(t.rsi)} · ${t.regime}</span></div>`).join('')}</div>
  <h3 style="margin-top:14px">Was die Einschätzung bewegt</h3>${driversHtml(r)}
  <div class="small" style="margin:10px 0 6px">Nachrichtenlage: ${n?`Markt <b class="${c(n.score)}">${l(n.score,n.n)}</b> (${n.n})`:'Markt keine Daten'} · ${m?`Politik <b class="${c(m.score)}">${l(m.score,m.n)}</b> (${m.n})${m.hot&&m.hot.length?` · <b class="neg">angespannt: ${esc(m.hot.join(', '))}</b>`:''}`:'Politik keine Daten'} <span class="mute">· <a href="#news">Details</a></span></div>
  <div class="rngs">${rangeBar(p,r.day,'Typische Spanne 24 Std.')}${rangeBar(p,r.week,'Typische Spanne 7 Tage')}</div>
  ${r.caveats.length?`<ul class="cav">${r.caveats.map(c=>`<li>${esc(c)}</li>`).join('')}</ul>`:''}
  <p class="small mute" style="margin:8px 0 0">Spannen zeigen, wo der Kurs mit rund zwei Dritteln Wahrscheinlichkeit liegt, ohne Richtung. Eine Einordnung aus Trend, Schwung, Mustern, Niveaus${r.newsUsed?', Schlagzeilen':''}${r.macroUsed?' und Politik':''}. Keine Prognose und keine Gewinnzusage. Mehr dazu unter <a href="#strategien">Szenarien</a>.</p>`;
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
