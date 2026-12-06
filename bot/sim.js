/* Konto-Simulation auf vorberechneten Signalen: laeuft Zeitschritt fuer Zeitschritt, prueft Positionen mit 5-Minuten-Kerzen,
   eroeffnet nach den gleichen Regeln wie das Live-Labor (Filter, Plan mit Marktwirkung, Verzoegerung, optional Limit-Einstieg). */
'use strict';
const {PaperBroker}=require('./broker'),H=require('./history'),E=require('./engine'),Ev=require('./events'),S=require('./strategies');
const DUR5=300e3;
/* 5-Minuten-Kerzen mit t > afterT, die bis uptoT abgeschlossen sind */
function between(c5,afterT,uptoT){
  const lo=H.lowerBound(c5.t,afterT+1),hi=H.lowerBound(c5.t,uptoT-DUR5+1),out=[];
  for(let i=lo;i<hi;i++)out.push({t:c5.t[i],o:c5.o[i],h:c5.h[i],l:c5.l[i],c:c5.c[i],v:c5.v[i],dur:DUR5});
  return out;
}
/* Signale je Variante und Zeitschritt: Zufalls-Kontrollen werden hier erzeugt, alle anderen kommen aus den Rechen-Arbeitern */
function randomSigs(v,markets,n,stepMs,scanMs){
  const seed=(v.params&&v.params.seed)||1,prob=Math.min(0.5,((v.params&&v.params.prob)||0.02)*stepMs/scanMs);
  return i=>{const out=[];for(let mi=0;mi<markets.length;mi++){const mk=markets[mi];if(!(mk.d.price[i]>0))continue;
    const rand=E.seedRand(seed*7919+i*104729+E.hashStr(mk.sym)),s=S.random({rand},{prob});if(s)out.push({mi,dir:s.side==='long'?1:-1,conf:s.conf,why:s.why});}return out;};
}
/* o: {cfg, v, markets:[{sym,m,c5,d}], t0, stepMs, n, sigAt(i)->[{mi,dir,conf,why}], events, btc:[{dir,ret24}], delayMs, deepMerge} */
function simulate(o){
  const {v,markets,t0,stepMs,n}=o,delayMs=o.delayMs!=null?o.delayMs:300e3;
  const vcfg=o.deepMerge(o.cfg,{risk:v.risk||{},protect:v.protect||{},plan:v.plan||{}}),b=new PaperBroker(vcfg);
  b.s.created=t0;b.s.blocked={};
  const bySym=new Map(markets.map((m,mi)=>[m.sym,mi])),prices={},blk=w=>{b.s.blocked[w]=(b.s.blocked[w]||0)+1;};
  const ex=v.exit||{};
  for(let i=0;i<n;i++){
    const T=t0+i*stepMs;
    markets.forEach((mk,mi)=>{const p=mk.d.price[i];if(p>0)prices[mk.sym]=p;});
    /* offene Limit-Auftraege und Positionen mit den neuen Kerzen pruefen */
    const pend=new Set((b.s.pending||[]).map(p=>p.sym));
    for(const sym of pend){const mk=markets[bySym.get(sym)],cs=between(mk.c5,T-stepMs-DUR5,T),opened=b.fillPending(sym,cs,b.equity(prices));opened.forEach(p=>{p.mi=bySym.get(sym);b.sweep(p,cs);});}
    for(const p of [...b.s.positions]){const mk=markets[bySym.get(p.sym)];b.sweep(p,between(mk.c5,p.checkedTo,T));}
    b.rollDay(T,prices);
    if(b.checkBrake(prices,T)){for(const p of [...b.s.positions])b.close(p,prices[p.sym]||p.entry,T,'notbremse');b.s.pending=[];}
    b.snapshot(prices,T);
    if(b.s.halted)continue;
    const sigs=o.sigAt(i);if(!sigs||!sigs.length)continue;
    const blackout=o.events?Ev.blackout(o.events,T):null,btc=o.btc?o.btc[i]:null;
    for(const sg of sigs){
      const mk=markets[sg.mi],side=sg.dir>0?'long':'short',px=mk.d.price[i];if(!(px>0))continue;
      /* Umkehr-Ausstieg: eine offene Gegenposition wird bei Gegen-Signal geschlossen */
      const open=b.s.positions.find(p=>p.sym===mk.sym);
      if(open&&ex.reverse&&open.dir!==sg.dir&&sg.conf>=(ex.reverseConf||0)&&T-open.openedAt>=stepMs){const j=H.lowerBound(mk.c5.t,T+delayMs);if(j<mk.c5.n){b.close(open,mk.c5.o[j],mk.c5.t[j],'umkehr');}continue;}
      if(sg.conf<(v.minSig||0))continue;
      const g=E.gate(v,{side,sym:mk.sym,m:mk.m,regime:E.regimeOf(mk.d.er[i]),btc,blackout});
      if(!g.ok){blk(g.why);continue;}
      const eq=b.equity(prices),m={...mk.m,vol:mk.d.vol[i]||mk.m.vol},plan=E.planEntry(v,vcfg,m,mk.d.atr[i],mk.d.sigma[i],side,eq);
      if(plan.margin<vcfg.risk.minMargin){blk('einsatz_zu_klein');continue;}
      const now=T+delayMs,can=b.canOpen(mk.sym,side,now,{eq,riskEur:plan.maxLoss});if(!can.ok){blk(/Gesamtrisiko/.test(can.reason)?'gesamtrisiko':'limit');continue;}
      const j=H.lowerBound(mk.c5.t,now);if(j>=mk.c5.n)continue;
      const meta={why:sg.why,conf:sg.conf};
      if(v.entry&&v.entry.type==='limit'){
        if(b.s.pending.some(x=>x.sym===mk.sym))continue;
        const lim=px*(1-sg.dir*(v.entry.atr||0.3)*mk.d.atr[i]/100);b.limitOrder(mk.sym,side,lim,plan,mk.c5.t[j],mk.c5.t[j]+(v.entry.waitMin||60)*60e3,meta);continue;
      }
      const r=b.open(mk.sym,side,mk.c5.o[j],plan,mk.c5.t[j],meta);
      if(r.ok){r.pos.checkedTo=mk.c5.t[j]-1;r.pos.mi=sg.mi;}else blk('kein_kapital');
    }
  }
  return b;
}
module.exports={simulate,randomSigs,between};
