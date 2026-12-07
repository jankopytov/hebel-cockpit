/* Raster-Strategie ("Grid"): unter dem Kurs-Mittelpunkt wird in festen Abständen gekauft, darüber verkauft (leer), jede Position schließt mit kleinem Gewinn
   eine Stufe weiter. Der Abstand passt sich der Schwankung an (Stundenspanne), der Mittelpunkt folgt einem gleitenden Durchschnitt ("fairer Wert").
   Ein Konto (GridAccount) wird Kerze für Kerze (5 Minuten) vorangetrieben, im Test über die Vergangenheit und im Labor live. Mit Gebühren, Spanne, Zinsen und Liquidation. Papier-Rechnung. */
'use strict';
const DEF={capital:5000,unit:500,levels:8,maxUnits:8,k:0.6,reanchorH:6,fee:0.001,halfSpread:0.0003,interestDay:0.001,mm:0.05,emaH:50,minSpacingPct:0.0035,liqSlip:0.003};
const WARM=288;
class GridAccount{
  constructor(p0,state){
    this.p={...DEF,...p0};
    this.s=state||{cash:this.p.capital,units:[],anchor:0,spacing:0,filled:[],ema:0,n:0,buf:[],liquidated:false,liqAt:null,fees:0,interest:0,closed:0,wins:0,pnlClosed:0,peak:this.p.capital,maxDD:0,worstUnreal:0,maxNotional:0,minEq:this.p.capital,lastT:0,curve:[],started:null,startPrice:null};
  }
  eqAt(price){let e=this.s.cash;for(const u of this.s.units)e+=u.dir*(price-u.entry)*u.qty;return e;}
  notional(price){return this.s.units.reduce((a,u)=>a+u.qty*price,0);}
  hourRange(){const b=this.s.buf;let sum=0,cnt=0;for(let h=0;h<24;h++){const e=b.length-h*12,a=e-12;if(a<0)break;let hi=-Infinity,lo=Infinity;for(let j=a;j<e;j++){if(b[j][0]>hi)hi=b[j][0];if(b[j][1]<lo)lo=b[j][1];}sum+=hi-lo;cnt++;}return cnt?sum/cnt:0;}
  recal(){const s=this.s;s.anchor=s.ema;s.spacing=Math.max(this.p.k*this.hourRange(),s.anchor*this.p.minSpacingPct);s.filled=[];}
  /* Kerze k: {t,o,h,l,c}. warm=true: nur Durchschnitt und Schwankung einlernen, nicht handeln */
  step(k,warm){
    const p=this.p,s=this.s;if(s.liquidated)return;
    const alpha=2/(p.emaH*12+1);
    if(s.n===0){s.ema=k.c;s.startPrice=k.c;}
    s.ema+=alpha*(k.c-s.ema);s.buf.push([k.h,k.l]);if(s.buf.length>WARM)s.buf.shift();s.n++;s.lastT=k.t;
    if(warm||s.n<=WARM){if(s.n===WARM||(warm&&s.n>=WARM&&!s.spacing))this.recal();return;}
    if(s.started==null){s.started=k.t;s.p0=k.o;}
    if((s.n-WARM)%(p.reanchorH*12)===0)this.recal();
    const filled=new Set(s.filled),path=k.c>=k.o?[k.o,k.l,k.h,k.c]:[k.o,k.h,k.l,k.c];
    for(let q=0;q<3&&!s.liquidated;q++){
      const a=path[q],b=path[q+1];if(a===b)continue;const dir=b>a?1:-1,ev=[],lo=Math.min(a,b),hi=Math.max(a,b);
      for(const u of s.units){if(u.dir===1&&dir===1&&u.tp>a&&u.tp<=b)ev.push({px:u.tp,type:'tp',u});if(u.dir===-1&&dir===-1&&u.tp<a&&u.tp>=b)ev.push({px:u.tp,type:'tp',u});}
      const j0=Math.ceil((lo-s.anchor)/s.spacing),j1=Math.floor((hi-s.anchor)/s.spacing);
      for(let j=j0;j<=j1;j++){if(j===0||Math.abs(j)>p.levels)continue;const px=s.anchor+j*s.spacing;if(!(px>lo&&px<=hi))continue;
        if(dir===-1&&j<0&&!filled.has(j))ev.push({px,type:'open',j,d:1});
        if(dir===1&&j>0&&!filled.has(j))ev.push({px,type:'open',j,d:-1});}
      ev.sort((x,y)=>dir===1?x.px-y.px:y.px-x.px);
      for(const e of ev){
        if(e.type==='tp'){const u=e.u;if(!s.units.includes(u))continue;const px=u.dir===1?e.px*(1-p.halfSpread):e.px*(1+p.halfSpread),pnl=u.dir*(px-u.entry)*u.qty,fee=px*u.qty*p.fee;s.cash+=pnl-fee;s.fees+=fee;s.units=s.units.filter(x=>x!==u);s.closed++;s.pnlClosed+=pnl-fee-u.feeOpen;if(pnl-fee-u.feeOpen>0)s.wins++;}
        else{if(filled.has(e.j))continue;if(s.units.filter(x=>x.dir===e.d).length>=p.maxUnits)continue;filled.add(e.j);const entry=e.d===1?e.px*(1+p.halfSpread):e.px*(1-p.halfSpread),qty=p.unit/entry,fee=p.unit*p.fee;s.cash-=fee;s.fees+=fee;s.units.push({dir:e.d,entry,qty,tp:s.anchor+(e.j+(e.d===1?1:-1))*s.spacing,feeOpen:fee,at:k.t});}
      }
      if(s.units.length){for(const px of [lo,hi]){const eq=this.eqAt(px),nt=this.notional(px);if(nt>s.maxNotional)s.maxNotional=nt;if(eq<s.minEq)s.minEq=eq;if(eq<=p.mm*nt){s.cash=Math.max(0,eq-nt*(p.liqSlip+p.fee));s.liquidated=true;s.liqAt=k.t;s.units=[];break;}}}
    }
    s.filled=[...filled];
    if(s.units.length){const nt=this.notional(k.c),borrowed=Math.max(0,nt-Math.max(0,s.cash)),cost=borrowed*p.interestDay/288;s.cash-=cost;s.interest+=cost;}
    const eq=s.liquidated?s.cash:this.eqAt(k.c);if(eq>s.peak)s.peak=eq;s.maxDD=Math.max(s.maxDD,s.peak>0?(s.peak-eq)/s.peak:0);if(eq-p.capital<s.worstUnreal)s.worstUnreal=eq-p.capital;
    if(s.n%12===0){s.curve.push([k.t,Math.round(eq*100)/100]);if(s.curve.length>1500)s.curve.splice(0,s.curve.length-1500);}
  }
  summary(price){
    const s=this.s,p=this.p,eq=s.liquidated?s.cash:this.eqAt(price);
    return {capital:p.capital,final:eq,ret:(eq/p.capital-1)*100,maxDD:s.maxDD*100,liquidated:s.liquidated,liqAt:s.liqAt,closed:s.closed,wins:s.wins,winRate:s.closed?s.wins/s.closed*100:0,pnlClosed:s.pnlClosed,fees:s.fees,interest:s.interest,openUnits:s.units.length,maxNotional:s.maxNotional,worstUnreal:s.worstUnreal,minEq:s.minEq,spacingPct:s.anchor?s.spacing/s.anchor*100:0,floating:s.liquidated?0:eq-s.cash,started:s.started,units:s.units.map(u=>({dir:u.dir,entry:u.entry,tp:u.tp,at:u.at}))};
  }
}
/* Test über die Vergangenheit auf gespeicherten Spalten (history.load) */
function simulate(cols,p0,from=0,to=cols.n){
  const a=new GridAccount(p0);
  for(let i=from;i<to&&!a.s.liquidated;i++)a.step({t:cols.t[i],o:cols.o[i],h:cols.h[i],l:cols.l[i],c:cols.c[i]});
  const r=a.summary(cols.c[to-1]);r.days=(to-from)/288;r.curve=a.s.curve;return r;
}
module.exports={GridAccount,simulate,DEF,WARM};
