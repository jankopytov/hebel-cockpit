/* Trefferprüfung: misst, ob die Wahrscheinlichkeiten und Spannen der App stimmen (Kalibrierung), und berechnet daraus Korrekturen.
   Eingabe sind Prognosen mit späterem Ergebnis. Reine Rechnung ohne Netzwerk. */
'use strict';
const {seedRand}=require('./engine');
const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0;
/* Standardnormal-Verteilung (Näherung nach Abramowitz/Stegun) */
function Phi(x){const t=1/(1+0.2316419*Math.abs(x)),d=0.3989423*Math.exp(-x*x/2),p=d*t*(0.3193815+t*(-0.3565638+t*(1.781478+t*(-1.821256+t*1.330274))));return x>0?1-p:p;}
function quantile(sorted,q){if(!sorted.length)return null;const i=(sorted.length-1)*q,lo=Math.floor(i),hi=Math.ceil(i);return sorted[lo]+(sorted[hi]-sorted[lo])*(i-lo);}
/* Einfache Regression y = a + b*x, Standardfehler von b nach Block-Bootstrap über Zeitblöcke (z. B. Wochen) */
function slope(xs,ys){
  const n=xs.length;if(n<10)return {a:null,b:null};
  const mx=mean(xs),my=mean(ys);let sxy=0,sxx=0;for(let i=0;i<n;i++){sxy+=(xs[i]-mx)*(ys[i]-my);sxx+=(xs[i]-mx)**2;}
  const b=sxx>0?sxy/sxx:0;return {a:my-b*mx,b};
}
function blockSlope(items,xf,yf,blockF,B=300,seed=7){
  const xs=items.map(xf),ys=items.map(yf),s0=slope(xs,ys);if(s0.b==null)return {b:null,se:null,lo:null,hi:null};
  const blocks=new Map();items.forEach((it,i)=>{const k=blockF(it);(blocks.get(k)||blocks.set(k,[]).get(k)).push(i);});
  const keys=[...blocks.keys()],r=seedRand(seed),res=[];
  if(keys.length<4)return {b:s0.b,se:null,lo:null,hi:null};
  for(let b=0;b<B;b++){const X=[],Y=[];for(let j=0;j<keys.length;j++){const k=keys[(r()*keys.length)|0];for(const i of blocks.get(k)){X.push(xs[i]);Y.push(ys[i]);}}res.push(slope(X,Y).b);}
  res.sort((a,b)=>a-b);const m=mean(res),se=Math.sqrt(mean(res.map(v=>(v-m)**2)));
  return {b:s0.b,se,lo:quantile(res,0.05),hi:quantile(res,0.95)};
}
/* preds: [{h (Tage), mu (Modell-Mittel in Einheiten der Schwankung bis zum Ziel), z (Ergebnis in denselben Einheiten), up (0/1), pUp, pF (Fazit, 0..1), day (Blocknummer)}] */
function evaluate(preds,o={}){
  const out={};
  for(const h of [...new Set(preds.map(p=>p.h))].sort((a,b)=>a-b)){
    const P=preds.filter(p=>p.h===h&&isFinite(p.z)&&isFinite(p.mu)&&isFinite(p.pUp)),n=P.length;if(n<30){out[h]={n};continue;}
    const zc=P.map(p=>Math.abs(p.z-p.mu)).sort((a,b)=>a-b),cov=t=>zc.filter(v=>v<t).length/n;
    const k50=quantile(zc,0.5)/0.6745,k80=quantile(zc,0.8)/1.2816,k90=quantile(zc,0.9)/1.6449;
    const base=mean(P.map(p=>p.up)),brier=mean(P.map(p=>(p.pUp-p.up)**2)),brier50=mean(P.map(p=>(0.5-p.up)**2)),brierBase=mean(P.map(p=>(base-p.up)**2));
    const bs=blockSlope(P,p=>p.pUp-0.5,p=>p.up,p=>p.day,o.B||300),bf=blockSlope(P.filter(p=>p.pF!=null&&isFinite(p.pF)),p=>p.pF-0.5,p=>p.up,p=>p.day,o.B||300);
    const bins=[0,0.4,0.47,0.53,0.6,1.01].map((lo,i,a)=>i<a.length-1?{lo,hi:a[i+1]}:null).filter(Boolean).map(bn=>{const q=P.filter(p=>p.pUp>=bn.lo&&p.pUp<bn.hi);return {lo:bn.lo,hi:bn.hi,n:q.length,said:q.length?mean(q.map(p=>p.pUp)):null,was:q.length?mean(q.map(p=>p.up)):null};});
    const agree=P.filter(p=>Math.abs(p.mu)>=0.15),hit=agree.length?agree.filter(p=>(p.mu>0)===(p.up===1)).length/agree.length:null;
    out[h]={n,q50:quantile(zc,0.5),q80:quantile(zc,0.8),q90:quantile(zc,0.9),cov50:cov(0.6745),cov80:cov(1.2816),cov90:cov(1.6449),k50,k80,k90,baseRate:base,brier,brier50,brierBase,skill:1-brier/brier50,slope:bs,slopeFazit:bf,bins,hitRate:hit,hitN:agree.length};
  }
  return out;
}
/* Korrekturen aus der Auswertung: Spannen skalieren, Tendenz und Fazit-Wahrscheinlichkeiten dämpfen. Vorsichtig: nur dämpfen, nie verstärken. */
function corrections(ev,modelQ){
  const vol={},tilt={},fazit={};let fz=[];
  for(const h of Object.keys(ev)){
    const e=ev[h];if(!e||!e.k80)continue;
    const mq=modelQ&&modelQ[h];vol[h]=+Math.min(1.8,Math.max(0.6,mq?((e.q50/mq.q50)+(e.q80/mq.q80))/2:(e.k50+e.k80)/2)).toFixed(3);
    const s=e.slope,shr=s&&s.b!=null?Math.max(0,Math.min(1,s.b-(s.se||0))):0;tilt[h]=+shr.toFixed(3);
    const f=e.slopeFazit,sf=f&&f.b!=null?Math.max(0,Math.min(1,f.b-(f.se||0))):0;fazit[h]=+sf.toFixed(3);fz.push(sf);
  }
  return {vol,tilt,fazit:{perHorizon:fazit,all:fz.length?+mean(fz).toFixed(3):0}};
}
/* Rangkorrelation (Spearman) und Treffer je Fuenftel fuer ein Zusatzmerkmal; Ergebnis z. B. Finanzierungsrate gegen spaetere Rendite */
function rank(a){const idx=a.map((v,i)=>[v,i]).sort((x,y)=>x[0]-y[0]),r=new Array(a.length);let i=0;while(i<idx.length){let j=i;while(j+1<idx.length&&idx[j+1][0]===idx[i][0])j++;const m=(i+j)/2+1;for(let k=i;k<=j;k++)r[idx[k][1]]=m;i=j+1;}return r;}
function featureStudy(items,o={}){
  /* items: [{x (Merkmal), y (spaetere Rendite in Schwankungen), day, grp}] ; Merkmal je Markt zentriert, damit nicht Marktunterschiede gemessen werden */
  const n=items.length;if(n<50)return {n};
  const by=new Map();items.forEach(it=>(by.get(it.grp)||by.set(it.grp,[]).get(it.grp)).push(it));
  by.forEach(arr=>{const m=mean(arr.map(a=>a.x));arr.forEach(a=>a.xc=a.x-m);});
  const xs=items.map(i=>i.xc),ys=items.map(i=>i.y),rx=rank(xs),ry=rank(ys),ic=slope(rx,ry).b*Math.sqrt(1) ;
  const corr=(()=>{const mx=mean(rx),my=mean(ry);let sxy=0,sxx=0,syy=0;for(let i=0;i<n;i++){sxy+=(rx[i]-mx)*(ry[i]-my);sxx+=(rx[i]-mx)**2;syy+=(ry[i]-my)**2;}return sxy/Math.sqrt(sxx*syy||1);})();
  const bs=blockSlope(items.map((it,i)=>({rx:rx[i]/n-0.5,ry:ry[i]/n-0.5,day:it.day})),a=>a.rx,a=>a.ry,a=>a.day,o.B||300);
  const order=items.map((it,i)=>[rx[i],ys[i]]).sort((a,b)=>a[0]-b[0]),q=5,per=[];
  for(let k=0;k<q;k++){const seg=order.slice(Math.floor(k*n/q),Math.floor((k+1)*n/q));per.push({n:seg.length,avg:mean(seg.map(s=>s[1]))});}
  const sig=bs.lo!=null&&(bs.lo>0||bs.hi<0);
  return {n,ic:corr,slope:bs,quintiles:per,sig,verdict:sig?(bs.lo>0?'Merkmal und spätere Rendite gehen zusammen':'Merkmal wirkt gegenläufig (hoch = später schwächer)'):'kein belastbarer Zusammenhang'};
}
module.exports={Phi,quantile,slope,blockSlope,evaluate,corrections,featureStudy,rank};
