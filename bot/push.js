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

/* Labor-Stand (Version 2): alle Konten kompakt, dazu Vergleichswerte */
function buildLab(state,brokers,variants,ctx){
  const {prices,now,cfg}=ctx,evRows=new Map(((ctx.eval&&ctx.eval.rows)||[]).map(r=>[r.id,r]));
  const slim=a=>(a||[]).map(x=>({k:x.k,n:x.n,avgR:Math.round(x.avgR*100)/100,pnl:Math.round(x.pnl*100)/100,win:Math.round(x.win)}));
  const vs=variants.map(v=>{
    const b=brokers[v.id],s=b.s,eq=b.equity(prices),st=R.stats(s),er=evRows.get(v.id);
    let status='läuft';if(s.halted)status=/^Notbremse/.test(s.halted)?'Notbremse':'Pause';
    else if(s.day&&s.day.startEquity&&s.day.pnl<=-(s.day.startEquity*b.cfg.risk.maxDailyLossPct/100))status='Pause';
    return {id:v.id,name:v.name,desc:v.desc,strategy:v.strategy,lab:v.lab||'technik',control:!!v.control,status,halted:s.halted||null,equity:eq,start:s.start,ret:(eq/s.start-1)*100,
      day:{pnl:s.day?s.day.pnl:0,trades:s.day?s.day.trades:0},
      stats:{trades:st.trades,win:st.win,pf:isFinite(st.pf)?st.pf:null,avgR:st.avgR,fees:st.fees,dd:st.dd,best:st.best,worst:st.worst},
      positions:s.positions.map(p=>{const px=prices[p.sym]||p.entry,pnl=p.dir*(px-p.entry)*p.qty;return {sym:p.sym,side:p.side,lev:p.lev,margin:p.margin,entry:p.entry,stop:p.stop,tp:p.tp,price:px,pnl,pnlPct:p.margin?pnl/p.margin*100:0,openedAt:p.openedAt,be:!!p.be,why:p.meta&&p.meta.why||''};}),
      closed:s.closed.slice(-6).reverse().map(t=>({sym:t.sym,side:t.side,lev:t.lev,reason:t.reason,pnl:t.pnl,r:t.r,fee:t.fees,int:t.interest,slip:t.slip,closedAt:t.closedAt,why:(t.meta&&t.meta.why||'').slice(0,80)})),
      curve:downsample(s.curve,48).map(([t,e])=>[t,Math.round(e*100)/100]),pending:(s.pending||[]).length,blocked:s.blocked||{},
      ev:er?{costs:er.costs||null,n:er.n,avgR:er.avgR,ciLo:er.ciLo,ciHi:er.ciHi,p:er.p==null?null:er.p,q:er.q==null?null:er.q,ampel:er.ampel||null,sharpe:er.sharpe,sortino:er.sortino,calmar:er.calmar,dd:er.dd,by:er.by?{market:slim(er.by.market.slice(0,3).concat(er.by.market.slice(-2))),side:slim(er.by.side),hour:slim(er.by.hour),reason:slim(er.by.reason)}:null}:null,
      cfg:{minConf:v.params&&v.params.minConf||null,maxTradesPerDay:b.cfg.risk.maxTradesPerDay,maxOpen:b.cfg.risk.maxOpen}};
  });
  const dec=Object.values(state.last||{}),strong=dec.filter(d=>d.verdict!=='ABWARTEN').sort((a,b)=>b.conf-a.conf);
  let ew=null;if(state.bench){const r=Object.entries(state.bench.p0).filter(([k])=>prices[k]).map(([k,p0])=>prices[k]/p0-1);if(r.length)ew={ret:r.reduce((a,b)=>a+b,0)/r.length*100,n:r.length};}
  const btc=state.bench&&state.bench.p0['BTC-USDT']&&prices['BTC-USDT']?{ret:(prices['BTC-USDT']/state.bench.p0['BTC-USDT']-1)*100}:null;
  return {v:2,mode:'paper',at:now,created:state.created,start:cfg.startCapital,scans:state.scans,markets:(state.markets||[]).length,marketList:(state.markets||[]).slice(0,60).map(m=>m.base),
    variants:vs,decisions:strong.slice(0,12),counts:{analysed:dec.length,signals:strong.length},bench:{btc,ew,t0:state.bench&&state.bench.t0},
    cfg:{riskPct:cfg.risk.riskPct,minLev:cfg.risk.minLev,maxLev:cfg.risk.maxLev,cost:cfg.costs.feeRate},costInfo:{source:ctx.ratesSource||'Schätzung',feeRate:cfg.costs.feeRate,interestPerDay:cfg.costs.interestPerDay,interestShortPerDay:cfg.costs.interestShortPerDay,impactK:cfg.costs.impactK,latency:cfg.costs.latency,liq:'KuCoin-Schuldenquote 95 %',startCapital:cfg.startCapital},
    experiments:ctx.experiments||null,calibLive:ctx.calibLive||null,grid:ctx.grid||null,deploy:ctx.deploy||null,fazitNow:ctx.fazitNow||null,news:ctx.news||null,health:ctx.health||null,ai:ctx.ai||null,dry:ctx.dry?{n:ctx.dry.n,bad:ctx.dry.bad,sent:0}:null,control:ctx.eval&&ctx.eval.control||null};
}
module.exports={build,buildLab,downsample};
