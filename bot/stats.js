/* Statistik fuer den Strategie-Vergleich: Spannen (Bootstrap), Zufalls-Vergleich, Mehrfachtest-Korrektur, Ampel.
   Alles reine Rechnung auf Trade-Listen. Kein Netzwerk. */
'use strict';
const {seedRand}=require('./engine');
const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0;
const std=a=>{if(a.length<2)return 0;const m=mean(a);return Math.sqrt(a.reduce((s,x)=>s+(x-m)**2,0)/(a.length-1));};
function quantile(sorted,q){if(!sorted.length)return null;const i=(sorted.length-1)*q,lo=Math.floor(i),hi=Math.ceil(i);return sorted[lo]+(sorted[hi]-sorted[lo])*(i-lo);}
/* Bootstrap-Spanne (95 %) fuer eine Kennzahl: zieht n Trades mit Zuruecklegen, immer wieder */
function bootstrap(values,fn=mean,B=1500,seed=12345,level=0.95){
  const n=values.length;if(n<2)return {lo:null,hi:null,est:n?fn(values):null};
  const r=seedRand(seed),res=new Array(B),buf=new Array(n);
  for(let b=0;b<B;b++){for(let i=0;i<n;i++)buf[i]=values[(r()*n)|0];res[b]=fn(buf);}
  res.sort((a,b)=>a-b);const a=(1-level)/2;
  return {lo:quantile(res,a),hi:quantile(res,1-a),est:fn(values)};
}
function profitFactor(pnls){let g=0,l=0;for(const p of pnls){if(p>0)g+=p;else l-=p;}return l>0?g/l:(g>0?Infinity:0);}
/* Ein Trade mit Teilgewinn besteht aus mehreren Abschluss-Zeilen (Teil und Rest). Fuer die Statistik zaehlt er als EIN Trade: Ergebnis und R werden addiert. */
function merge(closed){
  const m=new Map(),out=[];
  for(const t of closed){
    const k=String(t.id).split('.')[0]+'|'+t.sym+'|'+t.openedAt;let a=m.get(k);
    if(!a){a={...t};m.set(k,a);out.push(a);}
    else{a.pnl+=t.pnl;a.r=(a.r||0)+(t.r||0);a.fees=(a.fees||0)+(t.fees||0);a.interest=(a.interest||0)+(t.interest||0);a.slip=(a.slip||0)+(t.slip||0);a.costR=(a.costR||0)+(t.costR||0);a.gross=(a.gross||0)+(t.gross||0);if(t.closedAt>=a.closedAt){a.closedAt=t.closedAt;if(t.reason!=='teil')a.reason=t.reason;}}
  }
  return out;
}
/* Kennzahlen einer Trade-Liste (Spalten: pnl in Euro, r in R) und einer Kurve [[t,equity],...] */
function summarize(trades,o={}){
  const n=trades.length,rs=trades.map(t=>t.r==null?0:t.r),pn=trades.map(t=>t.pnl);
  const out={n,avgR:mean(rs),sumR:rs.reduce((a,b)=>a+b,0),stdR:std(rs),win:n?trades.filter(t=>t.pnl>0).length/n*100:0,pnl:pn.reduce((a,b)=>a+b,0),pf:profitFactor(pn),
    fees:trades.reduce((a,t)=>a+(t.fees||0)+(t.interest||0),0),best:n?Math.max(...pn):0,worst:n?Math.min(...pn):0,
    avgWin:mean(trades.filter(t=>t.pnl>0).map(t=>t.r||0)),avgLoss:mean(trades.filter(t=>t.pnl<=0).map(t=>t.r||0))};
  out.expectancy=out.avgR;
  /* Kostenaufstellung: Gebuehren, Zinsen, Schlupf/Spanne getrennt, und was ohne Kosten herausgekommen waere */
  out.feesOnly=trades.reduce((a,t)=>a+(t.fees||0),0);out.intSum=trades.reduce((a,t)=>a+(t.interest||0),0);out.slipSum=trades.reduce((a,t)=>a+(t.slip||0),0);
  out.avgCostR=mean(trades.map(t=>t.costR||0));out.avgGrossR=out.avgR+out.avgCostR;
  if(o.ci!==false&&n>=5){const b=bootstrap(rs,mean,o.B||1500,o.seed||12345);out.ciLo=b.lo;out.ciHi=b.hi;}
  return out;
}
/* Risikokennzahlen aus der Kurve: Rueckgang, Sharpe/Sortino (Tageswerte), Calmar */
function curveStats(curve,start){
  if(!curve||curve.length<3)return {ret:0,dd:0,sharpe:null,sortino:null,calmar:null,days:0};
  let peak=start,dd=0;for(const [,e] of curve){if(e>peak)peak=e;dd=Math.max(dd,(peak-e)/peak*100);}
  const day=864e5,daily=[];let nextT=curve[0][0]+day,last=curve[0][1];
  for(const [t,e] of curve){if(t>=nextT){daily.push(e/last-1);last=e;nextT=t+day;}}
  const lastE=curve[curve.length-1][1],ret=(lastE/start-1)*100,days=(curve[curve.length-1][0]-curve[0][0])/day;
  const m=mean(daily),sd=std(daily),down=Math.sqrt(mean(daily.map(x=>Math.min(0,x)**2)));
  return {ret,dd,days,sharpe:sd>0?m/sd*Math.sqrt(365):null,sortino:down>0?m/down*Math.sqrt(365):null,calmar:dd>0?(ret*(365/Math.max(1,days)))/dd:null};
}
/* Einseitiger Zufalls-Test: Anteil der Zufalls-Konten, die mindestens so gut waren (mit +1, damit nie genau 0) */
function pVsControls(value,controlValues){if(!controlValues.length)return null;return (controlValues.filter(c=>c>=value).length+1)/(controlValues.length+1);}
/* Benjamini-Hochberg: korrigiert p-Werte fuer viele gleichzeitige Tests (sonst taucht bei 20 Strategien immer eine "Gewinnerin" aus Zufall auf) */
function benjaminiHochberg(ps){
  const idx=ps.map((p,i)=>[p,i]).filter(x=>x[0]!=null).sort((a,b)=>a[0]-b[0]),m=idx.length,q=new Array(ps.length).fill(null);let prev=1;
  for(let k=m;k>=1;k--){const [p,i]=idx[k-1],v=Math.min(prev,p*m/k);q[i]=v;prev=v;}
  return q;
}
/* Ampel: belastbar / unsicher / Zufall, mit Begruendung in einfachen Worten */
function ampel(x,th={}){
  const minN=th.minN||30,qMax=th.qMax||0.10;
  if(x.n<minN)return {c:'gelb',label:'unsicher',why:`erst ${x.n} Trades, ab ${minN} wird es aussagekräftig`};
  if(!(x.avgR>0))return {c:'rot',label:'Zufall',why:'im Schnitt kein Gewinn nach Kosten'};
  if(x.p!=null&&x.p>0.30)return {c:'rot',label:'Zufall',why:'nicht besser als reine Zufalls-Konten'};
  if(x.ret!=null&&x.ret<=0)return {c:'gelb',label:'unsicher',why:'Gesamtergebnis des Kontos liegt im Minus, trotz positivem Schnitt je Trade'};
  const okCI=x.ciLo!=null&&x.ciLo>0,okQ=x.q==null||x.q<=qMax,okOos=x.oosAvgR==null||x.oosAvgR>0;
  if(okCI&&okQ&&okOos)return {c:'gruen',label:'belastbar',why:'Gewinn nach Kosten, Spanne über null, besser als Zufall'};
  const miss=[];if(!okCI)miss.push('Spanne reicht unter null');if(!okQ)miss.push('Vorsprung vor Zufall nicht sicher genug');if(!okOos)miss.push('im Testzeitraum ohne Gewinn');
  return {c:'gelb',label:'unsicher',why:miss.join(', ')};
}
module.exports={merge,mean,std,quantile,bootstrap,profitFactor,summarize,curveStats,pVsControls,benjaminiHochberg,ampel};

/* Aufteilung der Trades: nach Markt, Richtung, Tageszeit (UTC, 6-Stunden-Bloecke), Ausstiegsgrund */
function breakdown(trades){
  const grp=(keyFn)=>{const m={};for(const t of trades){const k=keyFn(t);(m[k]=m[k]||[]).push(t);}return Object.entries(m).map(([k,a])=>({k,n:a.length,avgR:mean(a.map(t=>t.r||0)),pnl:a.reduce((s,t)=>s+t.pnl,0),win:a.filter(t=>t.pnl>0).length/a.length*100})).sort((x,y)=>y.pnl-x.pnl);};
  return {market:grp(t=>t.sym.replace('-USDT','')),side:grp(t=>t.side),hour:grp(t=>{const h=new Date(t.openedAt).getUTCHours();return String(Math.floor(h/6)*6).padStart(2,'0')+'–'+String(Math.floor(h/6)*6+6).padStart(2,'0')+' Uhr';}).sort((a,b)=>a.k<b.k?-1:1),reason:grp(t=>t.reason)};
}
module.exports.breakdown=breakdown;
