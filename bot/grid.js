/* Raster-Strategie ("Grid"): unter dem Kurs-Mittelpunkt wird in festen Abständen gekauft, darüber verkauft (leer), jede Position schließt mit kleinem Gewinn
   eine Stufe weiter. Der Abstand passt sich der Schwankung an (ATR), der Mittelpunkt folgt einem gleitenden Durchschnitt ("fairer Wert").
   Simulation auf 5-Minuten-Kerzen mit Gebühren, Spanne, Zinsen und Liquidation. Reine Papier-Rechnung. */
'use strict';
const DEF={capital:5000,unit:500,levels:8,maxUnits:8,k:0.6,reanchorH:6,fee:0.001,halfSpread:0.0003,interestDay:0.001,mm:0.05,emaH:50,minSpacingPct:0.0035,liqSlip:0.003};
/* p: Parameter (siehe DEF); cols: Spalten t,o,h,l,c (Float64Array); from/to: Indexbereich */
function simulate(cols,p0,from=0,to=cols.n){
  const p={...DEF,...p0},n=to-from,dur=300e3;
  let cash=p.capital,units=[],anchor=cols.c[from],spacing=0,filledS=new Set(),liquidated=false,liqAt=null,fees=0,interest=0,closed=0,wins=0,pnlClosed=0,peak=p.capital,maxDD=0,worstUnreal=0,maxNotional=0,minEq=p.capital;
  const alpha=2/(p.emaH*12+1);let ema=cols.c[from];
  const eqAt=(price)=>{let e=cash;for(const u of units)e+=u.dir*(price-u.entry)*u.qty;return e;};
  const notional=(price)=>units.reduce((a,u)=>a+u.qty*price,0);
  const curve=[];
  /* Durchschnittliche Stundenspanne der letzten 24 Stunden aus den 5-Minuten-Kerzen */
  const hourRange=(i)=>{let s=0,c=0;for(let h=0;h<24;h++){const e=i-h*12;if(e-12<from)break;let hi=-Infinity,lo=Infinity;for(let j=e-12;j<e;j++){if(cols.h[j]>hi)hi=cols.h[j];if(cols.l[j]<lo)lo=cols.l[j];}s+=hi-lo;c++;}return c?s/c:0;};
  const recal=(i)=>{anchor=ema;const r=hourRange(i);spacing=Math.max(p.k*r,anchor*p.minSpacingPct);filledS=new Set();};
  recal(from+Math.min(n-1,288));
  for(let i=from;i<to&&!liquidated;i++){
    const o=cols.o[i],h=cols.h[i],l=cols.l[i],c=cols.c[i];
    ema+=alpha*(c-ema);
    if((i-from)%(p.reanchorH*12)===0&&i>from+288)recal(i);
    if(i<from+288)continue;                       // erst Einlaufzeit für Durchschnitt und Schwankung
    const path=c>=o?[o,l,h,c]:[o,h,l,c];
    for(let s=0;s<3&&!liquidated;s++){
      const a=path[s],b=path[s+1];if(a===b)continue;const dir=b>a?1:-1,ev=[];
      /* Ziele der offenen Positionen */
      for(const u of units){if(u.dir===1&&dir===1&&u.tp>a&&u.tp<=b)ev.push({px:u.tp,type:'tp',u});if(u.dir===-1&&dir===-1&&u.tp<a&&u.tp>=b)ev.push({px:u.tp,type:'tp',u});}
      /* Stufen: beim Fallen unter den Mittelpunkt kaufen, beim Steigen darüber verkaufen */
      const j0=Math.ceil((Math.min(a,b)-anchor)/spacing),j1=Math.floor((Math.max(a,b)-anchor)/spacing);
      for(let j=j0;j<=j1;j++){if(j===0||Math.abs(j)>p.levels)continue;const px=anchor+j*spacing;if(!(px>Math.min(a,b)&&px<=Math.max(a,b)))continue;
        if(dir===-1&&j<0&&!filledS.has(j))ev.push({px,type:'open',j,d:1});
        if(dir===1&&j>0&&!filledS.has(j))ev.push({px,type:'open',j,d:-1});}
      ev.sort((x,y)=>dir===1?x.px-y.px:y.px-x.px);
      for(const e of ev){
        if(e.type==='tp'){const u=e.u;if(!units.includes(u))continue;const px=u.dir===1?e.px*(1-p.halfSpread):e.px*(1+p.halfSpread),pnl=u.dir*(px-u.entry)*u.qty,fee=px*u.qty*p.fee;cash+=pnl-fee;fees+=fee;units=units.filter(x=>x!==u);closed++;pnlClosed+=pnl-fee-u.feeOpen;if(pnl-fee-u.feeOpen>0)wins++;}
        else{if(filledS.has(e.j))continue;if(units.filter(x=>x.dir===e.d).length>=p.maxUnits)continue;filledS.add(e.j);const entry=e.d===1?e.px*(1+p.halfSpread):e.px*(1-p.halfSpread),qty=p.unit/entry,fee=p.unit*p.fee;cash-=fee;fees+=fee;units.push({dir:e.d,entry,qty,tp:anchor+(e.j+(e.d===1?1:-1))*spacing,feeOpen:fee});}
      }
      /* Liquidation am ungünstigsten Punkt dieses Stücks */
      if(units.length){const worst=units.some(u=>u.dir===1)?Math.min(a,b):Math.max(a,b);
        for(const px of [Math.min(a,b),Math.max(a,b)]){const eq=eqAt(px),nt=notional(px);if(nt>maxNotional)maxNotional=nt;if(eq<minEq)minEq=eq;if(eq<=p.mm*nt){const exit=cash=eqAt(px)-nt*(p.liqSlip+p.fee);liquidated=true;liqAt=cols.t[i];cash=Math.max(0,exit);units=[];break;}}}
    }
    /* Zinsen auf den geliehenen Teil (Hebel) */
    if(units.length){const nt=notional(c),borrowed=Math.max(0,nt-Math.max(0,cash)),cost=borrowed*p.interestDay/288;cash-=cost;interest+=cost;}
    const eq=liquidated?cash:eqAt(c);if(eq>peak)peak=eq;maxDD=Math.max(maxDD,peak>0?(peak-eq)/peak:0);if(eq-p.capital<worstUnreal)worstUnreal=eq-p.capital;
    if(i%288===0)curve.push([cols.t[i],eq]);
  }
  const last=liquidated?cash:eqAt(cols.c[to-1]);
  return {capital:p.capital,final:last,ret:(last/p.capital-1)*100,maxDD:maxDD*100,liquidated,liqAt,closed,wins,winRate:closed?wins/closed*100:0,pnlClosed,fees,interest,openUnits:units.length,maxNotional,worstUnreal,minEq,days:n/288,curve,spacingPct:spacing/anchor*100};
}
module.exports={simulate,DEF};
