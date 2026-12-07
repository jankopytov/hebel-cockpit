/* Tagesplan auf der Startseite: das, was ein erfahrener Trader vor dem ersten Trade prueft.
   1) Marktlage (Bitcoin als Leitwert): Trend oder Seitwaerts, Schwankung gegenueber dem Ueblichen
   2) Termine mit hoher Schwankung in den naechsten 48 Stunden
   3) Risiko der offenen Positionen: Anteil des Kontos, gleiche Richtung, nahe Liquidation
   Reine Anzeige aus vorhandenen Daten, keine neue Abfrage. */
'use strict';
function tpEfficiency(closes,n=48){
  if(!closes||closes.length<n+1)return null;const a=closes.slice(-n-1);let path=0;for(let i=1;i<a.length;i++)path+=Math.abs(a[i]-a[i-1]);
  return path>0?Math.abs(a[a.length-1]-a[0])/path:0;
}
/* Reine Rechnung (testbar): input {closes1h, chg24, atrPct, sigmaDaily, events:[{t,ms}], pos:[{sym,side,margin,lev,price,entry}], capital} */
function tagesplanCalc(o){
  const out={lage:null,termine:[],risiko:null,hinweise:[]};
  const er=tpEfficiency(o.closes1h);
  if(er!=null){
    const trend=er>=0.3,up=o.closes1h[o.closes1h.length-1]>o.closes1h[o.closes1h.length-49];
    out.lage={er,text:trend?(up?'Aufwärtstrend':'Abwärtstrend'):'Seitwärts, kein klarer Trend',trend,up,
      hinweis:trend?'In Trendphasen funktionieren Einstiege in Trendrichtung besser, Gegenläufiges ist riskant.':'Seitwärts: Ausbrüche sind oft Fehlsignale, kleinere Ziele sind realistischer.'};
    if(o.chg24!=null&&Math.abs(o.chg24)>=6)out.hinweise.push(`Bitcoin hat sich in 24 Stunden um ${o.chg24>0?'+':'−'}${Math.abs(o.chg24).toFixed(1).replace('.',',')} % bewegt: Schwankung ist hoch, Positionen kleiner halten.`);
  }
  const now=o.now||Date.now();
  out.termine=(o.events||[]).filter(e=>e.ms>now&&e.ms-now<=48*3600e3).sort((a,b)=>a.ms-b.ms).slice(0,3).map(e=>({t:e.t,in:e.ms-now}));
  if(out.termine.some(e=>e.in<=3*3600e3))out.hinweise.push('In weniger als 3 Stunden steht ein Termin an. Keine neuen Hebel-Einstiege davor, offene Positionen mit Stop sichern.');
  const pos=o.pos||[];
  if(pos.length){
    const cap=o.capital||0,margin=pos.reduce((a,p)=>a+(p.margin||0),0),exposure=pos.reduce((a,p)=>a+(p.margin||0)*(p.lev||1),0);
    const longs=pos.filter(p=>p.side!=='short').length,shorts=pos.length-longs;
    const near=pos.filter(p=>p.liq&&p.price&&Math.abs(p.price/p.liq-1)<0.08);
    out.risiko={n:pos.length,margin,exposure,marginPct:cap?margin/cap*100:null,exposurePct:cap?exposure/cap*100:null,longs,shorts};
    if(cap&&exposure/cap>3)out.hinweise.push(`Das Gesamtvolumen deiner Positionen beträgt das ${(exposure/cap).toFixed(1).replace('.',',')}-Fache des Kontos. Ein einziger schneller Rückgang kann viel kosten.`);
    if(longs>=3||shorts>=3)out.hinweise.push(`${Math.max(longs,shorts)} Positionen in dieselbe Richtung: Krypto-Märkte laufen oft gemeinsam, das ist ein einziges großes Risiko.`);
    near.forEach(p=>out.hinweise.push(`${p.sym} liegt nahe an der Liquidation (unter 8 % Abstand).`));
  }
  return out;
}
function tagesplanHtml(){
  const btc=typeof cc!=='undefined'&&cc['BTC1h']&&cc['BTC1h'].d,l=typeof live!=='undefined'&&live.BTC;
  const ev=(state.events||[]).map(e=>{const d=bDate(e.at);return d?{t:e.t,ms:d.getTime()}:null;}).filter(Boolean);
  const pos=(state.pos||[]).map(p=>{const l2=live[p.asset];return {sym:p.asset,side:p.side,margin:p.margin,lev:p.lev,entry:p.entry,price:l2?l2.p:null,liq:null};});
  const r=tagesplanCalc({closes1h:btc?btc.map(k=>k.c):null,chg24:l?l.chg:null,events:ev,pos,capital:+state.s.capital||0});
  if(!r.lage&&!r.termine.length&&!r.risiko&&!(typeof stimmungHtml==='function'&&stimmungHtml('BTC')))return '';
  const f=n=>n==null?'–':n.toFixed(0).replace('.',',');
  return `<div class="card tpl"><div class="k">Tagesplan</div>
    ${r.lage?`<div class="tpl-r"><span class="tpl-l">Marktlage</span><span><b>${esc(r.lage.text)}</b><div class="small mute">${esc(r.lage.hinweis)}</div></span></div>`:''}
    ${r.termine.length?`<div class="tpl-r"><span class="tpl-l">Termine</span><span>${r.termine.map(e=>`<div><b>${esc(e.t)}</b> <span class="small mute">in ${esc(dur(e.in))}</span></div>`).join('')}</span></div>`:''}
    ${r.risiko?`<div class="tpl-r"><span class="tpl-l">Risiko</span><span><b>${r.risiko.n} Position${r.risiko.n>1?'en':''}</b> <span class="small mute">· ${r.risiko.longs} Long, ${r.risiko.shorts} Short${r.risiko.marginPct!=null?` · Einsatz ${f(r.risiko.marginPct)} % des Kontos, Volumen ${f(r.risiko.exposurePct)} %`:''}</span></span></div>`:''}
    ${typeof stimmungHtml==='function'?stimmungHtml('BTC'):''}
    ${r.hinweise.map(h=>`<div class="dc-adv red" style="margin-top:8px">${esc(h)}</div>`).join('')}</div>`;
}
if(typeof module==='object'&&module.exports)module.exports={tagesplanCalc,tpEfficiency};
