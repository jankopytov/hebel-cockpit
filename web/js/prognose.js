/* Prognose und Szenarien: Pfad-Simulation mit gemessener Schwankung, Richtungstendenz aus der Analyse und echten Rendite-Mustern des Marktes.
   Liefert Kursfaecher, Szenarien mit Wahrscheinlichkeiten, Beruehrungswahrscheinlichkeiten fuer Niveaus und Ergebnisse fuer Long und Short
   (Stop, Ziel, Liquidation, Gebuehren). Reine Funktionen (Browser und Node). Modellrechnung, keine Zusage. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory(require('./scenarios.js'));else root.Prog=factory(root.Scen);})(typeof self!=='undefined'?self:this,function(Scen){
'use strict';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const Z={p10:-1.2816,p25:-0.6745,p50:0,p75:0.6745,p90:1.2816};
/* Faecher: Kursbereiche ueber die Zeit (analytisch, lognormal). tilt = Richtungstendenz in Tagesschwankungen pro Tag. */
function fan(price,sigmaDaily,tilt,days,points=24){
  const out={t:[],p10:[],p25:[],p50:[],p75:[],p90:[]};
  for(let k=0;k<=points;k++){
    const u=k/points,td=days*u,drift=tilt*sigmaDaily*td,sd=sigmaDaily*Math.sqrt(td);
    out.t.push(u);
    Object.keys(Z).forEach(q=>out[q].push(price*Math.exp(drift+Z[q]*sd-0.5*sd*sd*0)));
  }
  return out;
}
/* Standardisierte Renditen aus Kerzen (Rendite geteilt durch rollende Schwankung): echte Form der Verteilung (dicke Raender, Schiefe) */
function standardized(candles,win=24){
  const c=candles||[],r=[];
  for(let i=1;i<c.length;i++)r.push(Math.log(c[i].c/c[i-1].c));
  const out=[];
  for(let i=win;i<r.length;i++){
    let m=0;for(let k=i-win;k<i;k++)m+=r[k];m/=win;let v=0;for(let k=i-win;k<i;k++)v+=(r[k]-m)**2;
    const sd=Math.sqrt(v/(win-1));if(sd>0)out.push(clamp(r[i]/sd,-6,6));
  }
  /* auf Mittel 0 und Streuung 1 bringen, damit die Tagesschwankung die Groesse bestimmt */
  if(out.length<40)return null;
  const m=out.reduce((a,b)=>a+b,0)/out.length,sd=Math.sqrt(out.reduce((a,b)=>a+(b-m)**2,0)/(out.length-1))||1;
  return out.map(x=>(x-m)/sd);
}
const SCEN=[
  {id:'boom',name:'Starker Anstieg',min:1.2,max:Infinity},
  {id:'up',name:'Moderater Anstieg',min:0.4,max:1.2},
  {id:'side',name:'Seitwärts',min:-0.4,max:0.4},
  {id:'down',name:'Rücksetzer',min:-1.2,max:-0.4},
  {id:'crash',name:'Abverkauf',min:-Infinity,max:-1.2}
];
/* 15 Verlaeufe = 5 Endbereiche x 3 Wege dorthin. Der wahrscheinlichste davon ist das eine Szenario, das die App zeigt. */
const SHAPE_TXT={
  up:{direkt:'auf direktem Weg',gegen:'nach einem zwischenzeitlichen Rücksetzer',zurueck:'nach einem Ausschlag nach oben, der teils wieder abgegeben wird'},
  down:{direkt:'auf direktem Weg',gegen:'nach einer zwischenzeitlichen Erholung',zurueck:'nach einem Ausschlag nach unten, der teils wieder aufgeholt wird'},
  side:{ruhig:'ruhig in enger Spanne',hoch:'mit einem Ausschlag nach oben und Rückkehr',runter:'mit einem Ausschlag nach unten und Rückkehr'}
};
function shapeOf(id,z,zH,zL){
  if(id==='side')return Math.max(zH,zL)<0.6?'ruhig':(zH>=zL?'hoch':'runter');
  if(z>0)return zL>=0.5?'gegen':(zH-z>0.5?'zurueck':'direkt');
  return zH>=0.5?'gegen':(zL+z>0.5?'zurueck':'direkt');
}
function pctl(sorted,p){const i=clamp(p*(sorted.length-1),0,sorted.length-1),lo=Math.floor(i),hi=Math.ceil(i);return sorted[lo]+(sorted[hi]-sorted[lo])*(i-lo);}
/* Eine Position ueber einen Pfad auswerten. Gibt {out:'tp'|'stop'|'liq'|'end',pnl} mit pnl in Prozent vom Einsatz (mit Hebel, nach Gebuehren). */
function evalPos(path,pos,fees){
  const dir=pos.side==='short'?-1:1,e=path[0],stop=e*(1-dir*pos.stopPct/100),tp=e*(1+dir*pos.tpPct/100),lev=pos.lev||1;
  const liqMove=(pos.liqPct||80)/100/lev,liq=e*(1-dir*liqMove),feeM=fees*2*lev*100;
  const stopFirst=Math.abs(pos.stopPct/100)<=liqMove;
  for(let i=1;i<path.length;i++){
    const p=path[i];
    if(dir*(p-liq)<=0)return {out:'liq',pnl:-(pos.liqPct||80)-feeM};
    if(stopFirst&&dir*(p-stop)<=0)return {out:'stop',pnl:-pos.stopPct*lev-feeM};
    if(dir*(p-tp)>=0)return {out:'tp',pnl:pos.tpPct*lev-feeM};
  }
  const pnl=Math.max(-(pos.liqPct||80),dir*(path[path.length-1]/e-1)*100*lev)-feeM;
  return {out:'end',pnl};
}
/* Hauptsimulation. o: {price,sigmaDaily,tilt,days,n,seed,stepsPerDay,hist,levels:[{p,label}],plans:[{id,side,stopPct,tpPct,lev,margin}],fees,liqPct} */
function simulate(o){
  const days=o.days||7,spd=o.stepsPerDay||8,steps=Math.round(days*spd),N=o.n||4000,P=o.price,sd=o.sigmaDaily;
  const r=Scen.rng(o.seed||42),hist=o.hist&&o.hist.length>=40?o.hist:null,fees=(o.fees==null?0.001:o.fees);
  const gauss=()=>{let u=0,v=0;while(!u)u=r();v=r();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);};
  const z=()=>hist?hist[Math.floor(r()*hist.length)]:gauss();
  const sig=sd/Math.sqrt(spd),drift=(o.tilt||0)*sd/spd;
  const term=[],maxs=[],mins=[],paths=[];
  const plans=(o.plans||[]).map(p=>({...p,liqPct:p.liqPct||o.liqPct||80,stat:{tp:0,stop:0,liq:0,end:0,sum:0,win:0,sumEnd:0,nEnd:0}}));
  const bucket=SCEN.map(s=>({...s,n:0,sum:0,plans:plans.map(()=>({sum:0,win:0,tp:0,stop:0,liq:0}))}));
  const clus={};
  const levels=(o.levels||[]).map(l=>({...l,up:0,down:0}));
  const volDen=sd*Math.sqrt(days)||1;
  const BP=o.bandPoints||0,bandIdx=[];if(BP)for(let k=0;k<=BP;k++)bandIdx.push(Math.round(k*steps/BP));
  const snaps=BP?bandIdx.map(()=>new Float64Array(N)):null;
  for(let i=0;i<N;i++){
    /* Unsicherheit der Schwankung selbst: pro Pfad leicht anderes Niveau (dicke Raender) */
    const vm=Math.exp(0.22*gauss()-0.024);
    let p=P,hi=P,lo=P;const path=[P];
    if(snaps)snaps[0][i]=P;let bi=1;
    for(let k=0;k<steps;k++){p*=Math.exp(drift+sig*vm*z()-0.5*(sig*vm)**2);if(p>hi)hi=p;if(p<lo)lo=p;path.push(p);if(snaps&&bi<bandIdx.length&&k+1===bandIdx[bi]){snaps[bi][i]=p;bi++;}}
    term.push(p);maxs.push(hi);mins.push(lo);
    const ret=Math.log(p/P),zz=ret/volDen,b=bucket.find(s=>zz>s.min&&zz<=s.max)||bucket[2];
    b.n++;b.sum+=(p/P-1)*100;
    const shp=shapeOf(b.id,zz,Math.log(hi/P)/volDen,-Math.log(lo/P)/volDen),ck=b.id+'|'+shp,cl=clus[ck]||(clus[ck]={id:b.id,shape:shp,n:0,sum:0,lg:BP?new Float64Array(bandIdx.length):null,plans:plans.map(()=>({sum:0,win:0,tp:0,stop:0,liq:0}))});
    cl.n++;cl.sum+=(p/P-1)*100;if(cl.lg)for(let q2=0;q2<bandIdx.length;q2++)cl.lg[q2]+=Math.log(path[bandIdx[q2]]/P);
    levels.forEach(l=>{if(hi>=l.p)l.up++;if(lo<=l.p)l.down++;});
    plans.forEach((pl,j)=>{
      const res=evalPos(path,pl,fees);
      pl.stat[res.out]++;pl.stat.sum+=res.pnl;if(res.pnl>0)pl.stat.win++;
      const pb=b.plans[j];pb.sum+=res.pnl;if(res.pnl>0)pb.win++;pb[res.out]=(pb[res.out]||0)+1;const pc=cl.plans[j];pc.sum+=res.pnl;if(res.pnl>0)pc.win++;pc[res.out]=(pc[res.out]||0)+1;
    });
  }
  const sorted=term.slice().sort((a,b)=>a-b);
  const q=p=>pctl(sorted,p);
  const up=term.filter(x=>x>P).length/N;
  let bands=null;
  if(snaps){
    bands={t:bandIdx.map(k=>k/spd),p5:[],p10:[],p25:[],p50:[],p75:[],p90:[],p95:[],up:[]};
    snaps.forEach(arr=>{const a=Array.from(arr).sort((x,y)=>x-y);[['p5',.05],['p10',.1],['p25',.25],['p50',.5],['p75',.75],['p90',.9],['p95',.95]].forEach(([k,q])=>bands[k].push(pctl(a,q)));bands.up.push(a.filter(v=>v>P).length/N*100);});
  }
  const clusters=Object.values(clus).map(c=>({id:c.id,shape:c.shape,prob:c.n/N*100,avgMove:c.n?c.sum/c.n:0,name:(bucket.find(s=>s.id===c.id)||{}).name,
    text:(SHAPE_TXT[c.id==='side'?'side':(c.id==='boom'||c.id==='up')?'up':'down']||{})[c.shape]||'',
    path:c.lg?bandIdx.map((k,q2)=>({t:k/spd,p:P*Math.exp(c.lg[q2]/c.n)})):null,
    plans:c.plans.map(x=>({avgPnl:c.n?x.sum/c.n:0,win:c.n?x.win/c.n*100:0,tp:c.n?x.tp/c.n*100:0,stop:c.n?x.stop/c.n*100:0,liq:c.n?(x.liq||0)/c.n*100:0}))})).sort((a,b)=>b.prob-a.prob);
  return {
    n:N,days,price:P,upProb:up*100,bands,clusters,top:clusters[0]||null,
    pct:{p5:q(0.05),p10:q(0.10),p25:q(0.25),p50:q(0.5),p75:q(0.75),p90:q(0.9),p95:q(0.95)},
    scenarios:bucket.map(b=>({id:b.id,name:b.name,prob:b.n/N*100,avgMove:b.n?b.sum/b.n:0,plans:b.plans.map((x,j)=>({avgPnl:b.n?x.sum/b.n:0,win:b.n?x.win/b.n*100:0,tp:b.n?x.tp/b.n*100:0,stop:b.n?x.stop/b.n*100:0,liq:b.n?(x.liq||0)/b.n*100:0}))})),
    levels:levels.map(l=>({p:l.p,label:l.label,touchUp:l.up/N*100,touchDown:l.down/N*100})),
    plans:plans.map(pl=>{const s=pl.stat,exp=s.sum/N;return {id:pl.id,side:pl.side,stopPct:pl.stopPct,tpPct:pl.tpPct,lev:pl.lev,margin:pl.margin,tp:s.tp/N*100,stop:s.stop/N*100,liq:s.liq/N*100,end:s.end/N*100,win:s.win/N*100,expectedPct:exp,expectedEur:pl.margin?exp/100*pl.margin:null};})
  };
}
return {fan,standardized,simulate,evalPos,SCEN,SHAPE_TXT,Z};
});
