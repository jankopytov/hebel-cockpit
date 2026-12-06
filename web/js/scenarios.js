/* Szenario- und Strategie-Simulation: reine Funktionen, Browser und Node.
   Strategie = Tranchen mit Ausloesern + Stop + Etappenziele. Pfad = Kursfolge in festen Schritten. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.Scen=factory();})(typeof self!=='undefined'?self:this,function(){
'use strict';
function rng(seed){let a=seed>>>0;return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
function gauss(r){let u=0,v=0;while(!u)u=r();v=r();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);}

/* Kurspfad aus Eckpunkten [[tag,prozentVomStart],...] */
function pathFromWaypoints(S0,wps,stepsPerDay=4){
  const last=wps[wps.length-1][0],steps=Math.round(last*stepsPerDay),out=[];
  for(let k=0;k<=steps;k++){
    const t=k/stepsPerDay;let a=wps[0],b=wps[wps.length-1];
    for(let j=0;j<wps.length-1;j++)if(t>=wps[j][0]&&t<=wps[j+1][0]){a=wps[j];b=wps[j+1];break;}
    const f=b[0]===a[0]?1:(t-a[0])/(b[0]-a[0]);
    out.push(S0*(1+(a[1]+(b[1]-a[1])*f)/100));
  }
  return out;
}
/* Zufallspfad: geometrische Brownsche Bewegung plus seltene Spruenge */
function randomPath(S0,days,stepsPerDay,volDaily,r,opts={}){
  const out=[S0],sig=volDaily/100/Math.sqrt(stepsPerDay),jump=opts.jumpProb??0.01,drift=(opts.driftDaily||0)/100/stepsPerDay;
  for(let k=1;k<=days*stepsPerDay;k++){
    let ret=drift+sig*gauss(r);if(r()<jump)ret+=sig*3.5*gauss(r);
    out.push(out[k-1]*Math.exp(ret-0.5*sig*sig));
  }
  return out;
}

/* Eine Strategie ueber einen Pfad durchspielen (Long: dir=1, Short: dir=-1) */
function runStrategy(st,path,o={}){
  const dir=st.dir||1,spd=o.stepsPerDay||4,f=(st.liqPct??80)/100,feeO=(st.feeOpen??0.1)/100,feeC=(st.feeClose??0.1)/100,rate=(st.interestDaily??0)/100,gap=(o.gapPct??3)/100;
  let pos=[],realized=0,interest=0,fees=0,stop=null,maxMargin=0,minEq=st.capital,peak=st.capital,maxDD=0,status='nie eröffnet';
  const opened=new Set(),done=new Set(),events=[];let cash=st.capital,liq=false,stopped=false,hitT=[];
  const ev=(k,type,price,text)=>events.push({k,day:k/spd,type,price,text});
  const tot=()=>{let m=0,v=0,u=0;pos.forEach(q=>{m+=q.margin;v+=q.margin*q.lev;u+=q.units;});return {m,v,u,avg:u?v/u:0};};
  const worse=(a,b)=>dir*(a-b)<0;
  const closeAll=(k,p,why,type)=>{let pnl=0;pos.forEach(q=>{pnl+=dir*q.units*(p-q.entry);fees+=q.units*p*feeC;});realized+=pnl;cash+=pos.reduce((a,q)=>a+q.margin,0);ev(k,type,p,why);pos=[];};
  for(let k=0;k<path.length;k++){
    const p=path[k],prev=k?path[k-1]:p;
    if(pos.length){const T=tot();interest+=Math.max(0,T.v-T.m)*rate/spd;}
    if(pos.length){
      const T=tot(),lq=T.avg-dir*f*T.m/T.u;
      if(dir*(p-lq)<=0){realized-=f*T.m;cash+=T.m*(1-f);ev(k,'liquidation',lq,`Liquidation bei ${lq.toFixed(2)}`);pos=[];liq=true;status='liquidiert';break;}
      if(stop!=null&&dir*(p-stop)<=0){const fill=(dir*(prev-stop)>0&&Math.abs(p-prev)/prev<=gap)?stop:p;closeAll(k,fill,`Stop bei ${fill.toFixed(2)} ausgelöst`,'stop');stopped=true;status='ausgestoppt';}
    }
    if(pos.length){
      (st.targets||[]).forEach((t,idx)=>{
        if(done.has(idx)||dir*(p-t.price)<0)return;done.add(idx);hitT.push(t.price);
        if(t.stopTo!=null){stop=stop==null?t.stopTo:(dir>0?Math.max(stop,t.stopTo):Math.min(stop,t.stopTo));}
        if(t.takePct){const share=t.takePct/100;let pnl=0;pos.forEach(q=>{const u=q.units*share;pnl+=dir*u*(p-q.entry);fees+=u*p*feeC;cash+=q.margin*share;q.units-=u;q.margin*=1-share;});realized+=pnl;}
        ev(k,'target',p,`Ziel ${t.price} erreicht${t.stopTo!=null?`, Stop auf ${t.stopTo}`:''}${t.takePct?`, ${t.takePct} % verkauft`:''}`);
      });
    }
    if(!stopped&&!liq){
      (st.tranches||[]).forEach(t=>{
        if(opened.has(t.id))return;
        if((t.requires||[]).some(x=>!opened.has(x))||(t.excludes||[]).some(x=>opened.has(x)))return;
        const tr=t.trigger||{kind:'start'};let ok=false,fill=p;
        if(tr.kind==='start')ok=true;
        else if(tr.kind==='priceBelow'){ok=p<=tr.v;fill=(prev>tr.v&&Math.abs(p-prev)/prev<=gap)?tr.v:p;}
        else if(tr.kind==='priceAbove'){ok=p>=tr.v;fill=(prev<tr.v&&Math.abs(p-prev)/prev<=gap)?tr.v:p;}
        if(!ok)return;
        const amt=Math.min(t.amount,cash);if(amt<t.amount*0.999){opened.add(t.id);ev(k,'skip',fill,`${t.name}: nicht genug freies Kapital`);return;}
        cash-=amt;opened.add(t.id);const units=amt*t.lev/fill;pos.push({id:t.id,margin:amt,lev:t.lev,entry:fill,units});fees+=amt*t.lev*feeO;
        if(t.stopAfter!=null)stop=t.stopAfter;
        ev(k,'open',fill,`${t.name}: ${Math.round(amt)} € × ${t.lev}x bei ${fill.toFixed(2)}${t.stopAfter!=null?`, Stop ${t.stopAfter}`:''}`);
        status=status==='nie eröffnet'?'offen':status;
      });
    }
    const T=tot();maxMargin=Math.max(maxMargin,T.m);
    const unreal=pos.reduce((a,q)=>a+dir*q.units*(p-q.entry),0),eq=st.capital+realized+unreal-interest-fees;
    minEq=Math.min(minEq,eq);peak=Math.max(peak,eq);maxDD=Math.max(maxDD,peak-eq);
    if(stopped||liq)break;
  }
  const pLast=path[path.length-1];
  let unreal=0,closeFees=0;pos.forEach(q=>{unreal+=dir*q.units*(pLast-q.entry);closeFees+=q.units*pLast*feeC;});
  const pnl=realized+unreal-interest-fees-closeFees;
  if(pos.length&&status==='nie eröffnet')status='offen';
  if(pos.length&&hitT.length)status='offen (Ziele erreicht)';
  return {pnl,pnlPct:pnl/st.capital*100,interest,fees:fees+closeFees,maxDD,minEq,maxMargin,status,events,opened:[...opened],liquidated:liq,stopped,targets:hitT.length,endPrice:pLast,open:pos.length>0};
}

/* Monte Carlo: Verteilung der Ergebnisse */
function monteCarlo(st,S0,o={}){
  const n=o.n||1000,days=o.days||10,spd=o.stepsPerDay||4,vol=o.volDaily||3,r=rng(o.seed||42),res=[];
  for(let i=0;i<n;i++)res.push(runStrategy(st,randomPath(S0,days,spd,vol,r,o),{stepsPerDay:spd,gapPct:o.gapPct}));
  const pn=res.map(x=>x.pnl).sort((a,b)=>a-b),q=p=>pn[Math.min(pn.length-1,Math.floor(p*pn.length))];
  const share=fn=>res.filter(fn).length/n*100;
  const lo=pn[0],hi=pn[pn.length-1],bins=20,w=(hi-lo)/bins||1,hist=new Array(bins).fill(0);
  pn.forEach(v=>{hist[Math.min(bins-1,Math.floor((v-lo)/w))]++;});
  return {n,days,volDaily:vol,pStop:share(x=>x.stopped),pLiq:share(x=>x.liquidated),pNever:share(x=>!x.opened.length),pTarget:share(x=>x.targets>0),pPlus:share(x=>x.pnl>0),
    mean:pn.reduce((a,b)=>a+b,0)/n,median:q(0.5),p5:q(0.05),p95:q(0.95),worst:lo,best:hi,avgInterest:res.reduce((a,x)=>a+x.interest,0)/n,hist:{lo,w,bins:hist}};
}
function runScenario(st,S0,sc,o={}){
  const spd=o.stepsPerDay||4;return runStrategy(st,pathFromWaypoints(S0,sc.wp,spd),{stepsPerDay:spd,gapPct:o.gapPct});
}
return {rng,pathFromWaypoints,randomPath,runStrategy,monteCarlo,runScenario};
});
