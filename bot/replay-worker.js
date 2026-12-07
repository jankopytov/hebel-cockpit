/* Rechen-Arbeiter fuer die Rueckrechnung: berechnet fuer einen Markt zu jedem Zeitschritt die Analyse und die Signale aller Strategien.
   Laeuft in eigenen Threads (worker_threads), damit alle Rechnerkerne arbeiten. Nutzt dieselbe Analyse wie das Cockpit. */
'use strict';
const {Worker,isMainThread,parentPort,workerData}=require('worker_threads');
const H=require('./history'),Patterns=require('../web/js/patterns.js'),Analysis=require('../web/js/analysis.js'),Decide=require('../web/js/entscheidung.js');
const S=require('./strategies'),E=require('./engine');
const DUR={'5m':300e3,'15m':900e3,'1h':3600e3,'4h':14400e3,'1d':86400e3},TF=['15m','1h','4h','1d'];
const row=(c,i)=>({t:c.t[i],o:c.o[i],h:c.h[i],l:c.l[i],c:c.c[i],v:c.v[i]});
function computeMarket(o){
  const cols={};for(const iv of H.IVS){cols[iv]=H.load(o.sym,iv,o.dir);if(!cols[iv])return null;}
  const c5=cols['5m'],n=o.n,out={sym:o.sym,n,price:new Float64Array(n),atr:new Float64Array(n),sigma:new Float64Array(n),er:new Float64Array(n).fill(NaN),vol:new Float64Array(n),score:new Float32Array(n),conf:new Float32Array(n),pu:new Float32Array(n),pd:new Float32Array(n),sigs:[]};
  const cum=new Float64Array(c5.n+1);for(let i=0;i<c5.n;i++)cum[i+1]=cum[i]+c5.q[i];
  const cache={},variants=o.variants||[],fns=variants.map(v=>S.REGISTRY[v.strategy]);
  const noRand=()=>1;
  for(let i=0;i<n;i++){
    const T=o.t0+i*o.stepMs,idx5=H.lowerBound(c5.t,T-DUR['5m']+1);
    if(idx5<1)continue;
    const price=c5.c[idx5-1];if(!(price>0))continue;
    const byIv={},pats={},bts={},tfs={};
    for(const iv of TF){
      const c=cols[iv],end=H.lowerBound(c.t,T-DUR[iv]+1);if(end<60)continue;
      let e=cache[iv];
      if(!e||e.end!==end){const from=Math.max(0,end-300),data=[];for(let j=from;j<end;j++)data.push(row(c,j));e=cache[iv]={end,data,pat:Patterns.detect(data),bt:Patterns.backtest(data,{horizon:12})};}
      byIv[iv]=e.data;pats[iv]=e.pat;bts[iv]=e.bt;tfs[iv]={c:e.data,pat:e.pat,bt:e.bt};
    }
    if(!Object.keys(tfs).length)continue;
    const an=Analysis.analyze({price,tfs,news:null,macro:null});if(!an)continue;
    const rule=Decide.ruleVerdict(an,{price,settings:o.settings,macro:null});
    out.score[i]=an.score;out.conf[i]=an.confidence;out.pu[i]=rule.probs.up;out.pd[i]=rule.probs.down;
    out.price[i]=price;out.atr[i]=an.atrPct;out.sigma[i]=an.sigmaDaily||an.atrPct/100*3;out.vol[i]=cum[idx5]-cum[Math.max(0,idx5-288)];
    const h=byIv['1h'];if(h&&h.length>49)out.er[i]=E.efficiency(h.map(x=>x.c));
    const ctx={sym:o.sym,price,an,rule,byIv,pats,bts,rand:noRand};
    for(let vi=0;vi<fns.length;vi++){
      let sig=null;try{sig=fns[vi](ctx,variants[vi].params||{});}catch(e){}
      if(sig)out.sigs.push([i,vi,sig.side==='long'?1:-1,sig.conf,sig.why]);
    }
  }
  return out;
}
if(!isMainThread&&workerData&&workerData.job==='replay'){
  const w=workerData;
  for(const sym of w.syms){let res=null,err=null;try{res=computeMarket({...w.opts,sym});}catch(e){err=e.message;}parentPort.postMessage({sym,res,err});}
  parentPort.postMessage({done:true});
}
/* Mehrere Maerkte auf mehreren Threads rechnen; onMarket wird je fertigem Markt aufgerufen */
function runPool(syms,opts,nWorkers,onMarket){
  return new Promise((resolve,reject)=>{
    const k=Math.max(1,Math.min(nWorkers,syms.length)),parts=Array.from({length:k},()=>[]);syms.forEach((s,i)=>parts[i%k].push(s));
    let live=k;
    parts.forEach(p=>{
      const w=new Worker(__filename,{workerData:{job:'replay',syms:p,opts}});
      w.on('message',m=>{if(m.done){live--;if(!live)resolve();}else onMarket(m);});
      w.on('error',reject);
    });
  });
}
module.exports={computeMarket,runPool};
