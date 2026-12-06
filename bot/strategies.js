/* Strategien: jede bekommt dieselben Marktdaten (ctx) und liefert {side,conf,why} oder null.
   Alle Strategien nutzen danach dieselben Regeln fuer Risiko und Ausstieg, damit der Vergleich fair ist. */
'use strict';
const Patterns=require('../web/js/patterns.js');
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const tfScore=(ctx,iv)=>{const t=ctx.an.tf.find(x=>x.iv===iv);return t?t.score:null;};
const last=a=>a[a.length-1];

/* Analyse des Cockpits: nimmt die Entscheidung (LONG/SHORT) ab einer Mindest-Sicherheit */
function analysis(ctx,p){
  const r=ctx.rule;if(r.verdict==='ABWARTEN'||r.conf<p.minConf)return null;
  const side=r.verdict==='LONG'?'long':'short';if(p.only&&p.only!==side)return null;
  return {side,conf:r.conf,why:`Analyse ${r.verdict==='LONG'?'Long':'Short'} ${r.conf} %`};
}
/* Trend: 4 Std. und Tag zeigen klar in dieselbe Richtung, 1 Std. widerspricht nicht */
function trend(ctx,p){
  const a=tfScore(ctx,'4h'),d=tfScore(ctx,'1d'),h=tfScore(ctx,'1h'),m=p.min||25;
  if(a==null||d==null)return null;
  let side=null;if(a>=m&&d>=m&&(h==null||h>-15))side='long';else if(a<=-m&&d<=-m&&(h==null||h<15))side='short';
  if(!side||(p.only&&p.only!==side))return null;
  return {side,conf:Math.round(clamp((Math.abs(a)+Math.abs(d))/2+25,0,90)),why:`Trend 4 Std. ${a} und Tag ${d}`};
}
/* Muster: bestaetigtes, gutes Muster, das in diesem Markt frueher haeufig aufging */
function pattern(ctx,p){
  let best=null;
  for(const iv of ['1h','4h']){
    const pat=ctx.pats[iv],bt=ctx.bts[iv],c=ctx.byIv[iv];if(!pat||!c)continue;
    for(const x of pat.patterns){
      if(x.dir==='neutral'||x.status!=='confirmed'||x.quality<(p.minQuality||60))continue;
      if((x.at??x.i1)<c.length-(p.maxAge||24))continue;
      const st=bt&&bt[x.type];if(!st||st.n<(p.minN||8)||st.hit<(p.minHit||52))continue;
      const side=x.dir==='bull'?'long':'short';if(p.only&&p.only!==side)continue;
      if(!best||x.quality>best.q)best={q:x.quality,side,why:`${x.name} (${iv}), früher ${Math.round(st.hit)} % im Plus (${st.n} Fälle)`};
    }
  }
  return best?{side:best.side,conf:Math.round(clamp(best.q,40,90)),why:best.why}:null;
}
/* Ausbruch: Schluss jenseits des 24-Stunden-Hochs/Tiefs mit mehr Volumen, Tagestrend dagegen nicht */
function breakout(ctx,p){
  const c=ctx.byIv['1h'];if(!c||c.length<40)return null;
  const n=p.lookback||24,prev=c.slice(-n-1,-1),k=last(c),atr=ctx.an.atrPct/100*ctx.price*0.5||0;
  const hi=Math.max(...prev.map(x=>x.h)),lo=Math.min(...prev.map(x=>x.l)),av=prev.slice(-20).reduce((s,x)=>s+x.v,0)/20,d=tfScore(ctx,'1d');
  const volOk=av>0&&k.v>=1.3*av;
  if(k.c>hi+0.2*atr&&volOk&&(d==null||d>-20)&&(!p.only||p.only==='long'))return {side:'long',conf:70,why:`Ausbruch über ${hi.toPrecision(5)} mit Volumen`};
  if(k.c<lo-0.2*atr&&volOk&&(d==null||d<20)&&(!p.only||p.only==='short'))return {side:'short',conf:70,why:`Ausbruch unter ${lo.toPrecision(5)} mit Volumen`};
  return null;
}
/* Gegenlaeufig: stark ueberverkauft nahe Unterstuetzung (Long) bzw. ueberkauft nahe Widerstand (Short) */
function meanrev(ctx,p){
  const c=ctx.byIv['1h'],pat=ctx.pats['1h'];if(!c||!pat)return null;
  const rsi=last(Patterns.rsi(c.map(x=>x.c),14)),atr=ctx.an.atrPct/100*ctx.price*0.5,d=tfScore(ctx,'1d');
  const near=kind=>pat.levels.some(l=>l.kind===kind&&Math.abs(l.p-ctx.price)<=(p.nearAtr||1)*atr);
  if(rsi!=null&&rsi<=(p.rsiLow||25)&&near('Unterstützung')&&(d==null||d>-40)&&(!p.only||p.only==='long'))return {side:'long',conf:65,why:`RSI ${Math.round(rsi)} überverkauft an Unterstützung`};
  if(rsi!=null&&rsi>=(p.rsiHigh||75)&&near('Widerstand')&&(d==null||d<40)&&(!p.only||p.only==='short'))return {side:'short',conf:65,why:`RSI ${Math.round(rsi)} überkauft an Widerstand`};
  return null;
}
/* Zufall: Kontrolle. Steigt ohne Grund ein, mit denselben Regeln fuer Risiko und Ausstieg. Zeigt, ob echte Strategien mehr als Glueck sind. */
function random(ctx,p){
  if(ctx.rand()>(p.prob||0.02))return null;
  return {side:ctx.rand()<0.5?'long':'short',conf:100,why:'Zufall (Kontrolle)'};
}
/* Kombi: zwei Strategien muessen dieselbe Richtung zeigen */
function combo(ctx,p){
  const a=analysis(ctx,{minConf:p.minConf||55}),t=trend(ctx,{min:p.min||20});
  if(!a||!t||a.side!==t.side)return null;
  return {side:a.side,conf:Math.min(a.conf,t.conf),why:`Analyse und Trend einig (${a.conf} % / ${t.conf} %)`};
}
const REGISTRY={analysis,trend,pattern,breakout,meanrev,random,combo,ki:analysis};
module.exports={REGISTRY,analysis,trend,pattern,breakout,meanrev,random,combo,tfScore};
