/* Bot-Stand fuer die App: baut aus dem Papierkonto eine kompakte Momentaufnahme (ohne Schluessel, ohne persoenliche Daten). */
'use strict';
const R=require('./report.js');
function downsample(curve,n){if(!curve||curve.length<=n)return (curve||[]).slice();const out=[],step=(curve.length-1)/(n-1);for(let i=0;i<n;i++)out.push(curve[Math.round(i*step)]);return out;}
function build(s,ctx){
  const {prices,now,cfg}=ctx,eq=ctx.equity,st=R.stats(s);
  const positions=s.positions.map(p=>{const px=prices[p.sym]||p.entry,pnl=p.dir*(px-p.entry)*p.qty;return {sym:p.sym,side:p.side,lev:p.lev,margin:p.margin,entry:p.entry,stop:p.stop,tp:p.tp,liq:p.liq,price:px,pnl,pnlPct:p.margin?pnl/p.margin*100:0,openedAt:p.openedAt,be:!!p.be};});
  const bench=s.bench&&prices[s.bench.sym]?{sym:s.bench.sym,p0:s.bench.p0,price:prices[s.bench.sym],t0:s.bench.t0}:null;
  let status='läuft';if(s.halted)status=/^Notbremse/.test(s.halted)?'Notbremse':'Pause';
  else if(s.day&&s.day.startEquity&&s.day.pnl<=-(s.day.startEquity*cfg.risk.maxDailyLossPct/100))status='Pause (Tagesverlust)';
  return {v:1,mode:'paper',at:now,status,halted:s.halted||null,created:s.created,start:s.start,equity:eq,ret:(eq/s.start-1)*100,
    day:{pnl:s.day?s.day.pnl:0,trades:s.day?s.day.trades:0},
    stats:{trades:st.trades,win:st.win,pf:isFinite(st.pf)?st.pf:null,avgR:st.avgR,fees:st.fees,dd:st.dd,best:st.best,worst:st.worst},
    positions,closed:s.closed.slice(-30).reverse().map(t=>({sym:t.sym,side:t.side,lev:t.lev,margin:t.margin,entry:t.entry,exit:t.exit,reason:t.reason,pnl:t.pnl,r:t.r,openedAt:t.openedAt,closedAt:t.closedAt})),
    curve:downsample(s.curve,220),decisions:Object.values(s.last||{}),bench,
    cfg:{markets:cfg.markets,minConfidence:cfg.risk.minConfidence,riskPct:cfg.risk.riskPct,minLev:cfg.risk.minLev,maxLev:cfg.risk.maxLev,maxOpen:cfg.risk.maxOpen,maxTradesPerDay:cfg.risk.maxTradesPerDay,ai:!!(cfg.ai&&cfg.ai.enabled)}};
}
module.exports={build,downsample};
