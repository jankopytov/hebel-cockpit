/* Gemeinsamer Kern von Labor (live) und Rueckrechnung: Kosten-Modell, Liquidation, Marktphase, BTC-Filter, Filterregeln, Einstiegsplan.
   Beide benutzen dieselben Funktionen, damit Ergebnisse vergleichbar sind. Reine Logik ohne Netzwerk. */
'use strict';
const B=require('./brain');

/* Kursbewegung bis zur Liquidation nach KuCoin-Schuldenquote (isolierte Margin): flDebtRatio z. B. 0,95.
   Long: Vermoegen L*x, Schuld (L-1)  ->  x = 1-(L-1)/(fl*L).   Short: Schuld waechst mit dem Kurs  ->  x = fl*L/(L-1)-1. */
function liqMove(side,lev,fl=0.95){if(lev<=1)return 0.99;return side==='long'?1-(lev-1)/(fl*lev):fl*lev/(lev-1)-1;}
/* Typische Geld-Brief-Spanne nach Handelsumsatz, falls kein echter Wert bekannt ist */
const defaultSpread=v=>v>=50e6?0.0002:v>=10e6?0.0005:v>=3e6?0.001:0.002;
/* Schlupf je Seite: halbe Spanne + Marktwirkung (Wurzel-Gesetz: waechst mit Ordergroesse im Verhaeltnis zum Tagesumsatz) + feste Verzoegerung */
function slipModel(m,notional,sigmaDay,costs={}){
  const half=(m.spread!=null&&m.spread>=0?m.spread:defaultSpread(m.vol||1e6))/2,V=Math.max(1,m.vol||1e6);
  const impact=(costs.impactK!=null?costs.impactK:0.5)*(sigmaDay>0?sigmaDay:0.03)*Math.sqrt(Math.max(0,notional)/V);
  return Math.min(0.03,half+impact+(costs.latency!=null?costs.latency:0.0001));
}
/* Marktphase: Kaufman-Effizienzquote ueber 48 Stunden-Schluesse. Nahe 1 = gerader Trend, nahe 0 = Seitwaerts */
function efficiency(closes,n=48){
  if(!closes||closes.length<n+1)return null;const a=closes.slice(-n-1);let path=0;for(let i=1;i<a.length;i++)path+=Math.abs(a[i]-a[i-1]);
  return path>0?Math.abs(a[a.length-1]-a[0])/path:0;
}
const regimeOf=(er,th=0.3)=>er==null?null:(er>=th?'trend':'range');
/* BTC-Richtung als Markt-Filter: ueber/unter dem 50er-Durchschnitt und 24-Stunden-Bewegung mindestens 1 % */
function btcState(closes){
  if(!closes||closes.length<60)return {dir:0,ret24:0};
  const k=2/51;let e=closes[0];for(const c of closes)e=c*k+e*(1-k);
  const last=closes[closes.length-1],ret=last/closes[closes.length-25]-1;
  return {dir:last>e&&ret>0.01?1:last<e&&ret<-0.01?-1:0,ret24:ret};
}
/* Welche Marktphase eine Strategie braucht, wenn gate.regime = 'auto' */
const STRAT_REGIME={analysis:null,pattern:null,random:null,trend:'trend',breakout:'trend',combo:'trend',meanrev:'range'};
/* Filterregeln vor jedem Einstieg. Ergebnis {ok} oder {ok:false,why:Kurzname}. Nicht leihbar gilt immer, der Rest nur wenn die Variante es verlangt. */
function gate(v,x){
  const g=v.gate||{},side=x.side;
  if(side==='short'&&x.m&&x.m.canShort===false)return {ok:false,why:'nicht_leihbar'};
  if(side==='long'&&x.m&&x.m.canLong===false)return {ok:false,why:'nicht_leihbar'};
  if(g.regime){const need=g.regime==='auto'?STRAT_REGIME[v.strategy]:g.regime;if(need&&x.regime&&x.regime!==need)return {ok:false,why:'marktphase'};}
  if(g.btc&&x.btc&&x.sym!=='BTC-USDT'&&((side==='long'&&x.btc.dir<0)||(side==='short'&&x.btc.dir>0)))return {ok:false,why:'btc_richtung'};
  if(g.blackout&&x.blackout)return {ok:false,why:'ereignis'};
  if(g.minVolume&&x.m&&(x.m.vol||0)<g.minVolume)return {ok:false,why:'zu_wenig_umsatz'};
  return {ok:true};
}
/* Einstiegsplan mit Marktwirkung, Hebel-Grenze des Marktes und KuCoin-Liquidation */
function planEntry(v,cfg,m,atrPct,sigmaDay,side,eq){
  let vp=v.plan||{};
  const cap=m&&m.maxLev?m.maxLev:null;
  let c=cfg;
  if(cap&&cap<cfg.risk.maxLev){c={...cfg,risk:{...cfg.risk,maxLev:cap}};if(vp.lev&&vp.lev>cap)vp={...vp,lev:cap};}
  const pl=B.makePlan(atrPct,c,vp,eq);
  pl.liqMove=liqMove(side,pl.lev,(m&&m.fl)||0.95);
  pl.slip=slipModel(m||{},pl.volume,sigmaDay,cfg.costs);
  if(vp.maxHours)pl.maxHours=vp.maxHours;
  return pl;
}
function seedRand(seed){let a=seed>>>0;return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const hashStr=s=>{let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return h>>>0;};
module.exports={liqMove,defaultSpread,slipModel,efficiency,regimeOf,btcState,STRAT_REGIME,gate,planEntry,seedRand,hashStr};
