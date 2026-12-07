/* Lagebild: fasst Trend, Schwung, Muster, Niveaus und mehrere Zeitebenen zu einer begruendeten Einordnung zusammen.
   Reine Funktionen (Browser und Node). Alles ist eine statistische Einordnung, keine Vorhersage. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./patterns.js'),require('./scenarios.js'));
  else root.Analysis=factory(root.Patterns,root.Scen);
})(typeof self!=='undefined'?self:this,function(Patterns,Scen){
'use strict';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const W={'15m':0.15,'1h':0.20,'4h':0.30,'1d':0.35};
const BARS_PER_DAY={'5m':288,'15m':96,'1h':24,'4h':6,'1d':1};
const IVNAME={'5m':'5 Min','15m':'15 Min','1h':'1 Std','4h':'4 Std','1d':'Tag'};

function ema(a,n){const k=2/(n+1),o=[];let p=null;for(let i=0;i<a.length;i++){p=p==null?a[i]:a[i]*k+p*(1-k);o.push(p);}return o;}
function macd(closes){const e12=ema(closes,12),e26=ema(closes,26),line=e12.map((v,i)=>v-e26[i]),sig=ema(line,9);return {line,sig,hist:line.map((v,i)=>v-sig[i])};}
function trAvg(c,from,to){let s=0,k=0;for(let i=Math.max(1,from);i<to;i++){s+=Math.max(c[i].h-c[i].l,Math.abs(c[i].h-c[i-1].c),Math.abs(c[i].l-c[i-1].c));k++;}return k?s/k:0;}

/* Eine Zeitebene bewerten: Ergebnis zwischen -1 (abwaerts) und +1 (aufwaerts) */
function tfScore(iv,c,pat,bt){
  if(!c||c.length<60)return null;
  const n=c.length,closes=c.map(k=>k.c),price=closes[n-1],A=Patterns.atr(c,14);
  const s20=Patterns.sma(closes,20),s50=Patterns.sma(closes,50),P=Patterns.pivots(c,3);
  const R=Patterns.rsi(closes,14)[n-1],M=macd(closes),F=[],add=(group,label,value,text)=>F.push({iv,group,label,value:clamp(value,-1,1),text});
  /* Trend */
  const a20=price>s20[n-1]?1:-1,a50=price>s50[n-1]?1:-1;
  const slope=clamp((s20[n-1]-s20[n-6])/A/1.5,-1,1);
  const H=P.H.slice(-2),L=P.L.slice(-2);let struct=0,stxt='Keine klare Abfolge von Hochs und Tiefs';
  if(H.length===2&&L.length===2){const hh=H[1].p>H[0].p,hl=L[1].p>L[0].p;
    if(hh&&hl){struct=1;stxt='Höhere Hochs und höhere Tiefs';}else if(!hh&&!hl){struct=-1;stxt='Tiefere Hochs und tiefere Tiefs';}else{struct=hh?0.25:-0.25;stxt='Gemischte Struktur der letzten Hochs und Tiefs';}}
  const trend=0.25*a20+0.2*a50+0.25*slope+0.3*struct;
  add('Trend','Lage zu den Durchschnitten',0.5*a20+0.5*a50,`Kurs liegt ${a20>0?'über':'unter'} SMA20 und ${a50>0?'über':'unter'} SMA50`);
  add('Trend','Struktur',struct,stxt);
  add('Trend','Steigung SMA20',slope,slope>0.15?'Kurzer Durchschnitt steigt':slope<-0.15?'Kurzer Durchschnitt fällt':'Kurzer Durchschnitt verläuft flach');
  /* Schwung */
  let rsiV=clamp((R-50)/25,-1,1),hot=false;if(R>=75||R<=25){rsiV*=0.4;hot=true;}
  const hv=clamp(M.hist[n-1]/(0.5*A),-1,1),momentum=0.5*rsiV+0.5*hv;
  add('Schwung','RSI',rsiV,`RSI ${Math.round(R)}${hot?(R>=75?': überhitzt, Rücksetzer wahrscheinlicher':': überverkauft, Erholung wahrscheinlicher'):''}`);
  add('Schwung','MACD',hv,M.hist[n-1]>0?'MACD über Signallinie':'MACD unter Signallinie');
  /* Muster */
  let pv=0;const used=[];
  (pat?pat.patterns:[]).forEach(p=>{
    if(p.dir==='neutral'||(p.at??p.i1)<n-30)return;
    const sign=p.dir==='bull'?1:-1,st=bt&&bt[p.type],f=st&&st.n>=10?clamp((st.hit-35)/30,0,1.2):0.6;
    const v=sign*(p.quality/100)*(p.status==='forming'?0.5:1)*f;pv+=v;used.push(p);
    add('Muster',p.name,v,`${p.name} (${p.status==='confirmed'?'bestätigt':'bildet sich'}, Stufe ${p.grade})${st&&st.n>=10?`, früher ${Math.round(st.hit)} % im Plus`:', ohne belastbaren Rückblick'}`);
  });
  const patVal=clamp(pv,-1,1);
  /* Niveaus */
  let lv=0;const levs=pat?pat.levels:[];
  const sup=levs.filter(l=>l.p<price&&price-l.p<=1.5*A),res=levs.filter(l=>l.p>price&&l.p-price<=1.5*A);
  if(sup.length){lv+=0.5;add('Niveaus','Unterstützung nah',0.5,`Unterstützung bei ${sup[0].p.toPrecision(5)} (${sup[0].touches}× getestet)`);}
  if(res.length){lv-=0.5;add('Niveaus','Widerstand nah',-0.5,`Widerstand bei ${res[0].p.toPrecision(5)} (${res[0].touches}× getestet)`);}
  const a14=trAvg(c,n-14,n),a60=trAvg(c,n-60,n),ratio=a60?a14/a60:1;
  const regime=ratio>1.4?'unruhig':ratio<0.7?'ruhig':'normal';
  const sub=0.40*trend+0.25*momentum+0.20*patVal+0.15*lv;
  return {iv,score:clamp(sub,-1,1),trend,momentum,patVal,levels:lv,rsi:R,atrPct:A/price*100,regime,factors:F,hot,sample:used.length};
}

function dailySigma(c,iv){
  if(!c||c.length<30)return null;const r=[];
  for(let i=Math.max(1,c.length-100);i<c.length;i++)r.push(Math.log(c[i].c/c[i-1].c));
  const m=r.reduce((a,b)=>a+b,0)/r.length,sd=Math.sqrt(r.reduce((a,b)=>a+(b-m)**2,0)/(r.length-1));
  return sd*Math.sqrt(BARS_PER_DAY[iv]||1);
}

/* Gesamtbild ueber alle verfuegbaren Zeitebenen */
function analyze(inp){
  const tfs=[],price=inp.price;
  const WT=inp.weights||W;   // Daytrading-Bot setzt eigene Gewichte (5 Min bis 1 Std)
  Object.keys(WT).forEach(iv=>{const d=inp.tfs&&inp.tfs[iv];if(!d)return;const s=tfScore(iv,d.c,d.pat,d.bt);if(s)tfs.push(s);});
  if(!tfs.length)return null;
  const wsum=tfs.reduce((a,t)=>a+WT[t.iv],0);
  let overall=tfs.reduce((a,t)=>a+WT[t.iv]*t.score,0)/wsum;
  let score=overall*100;
  const news=inp.news,macro=inp.macro;if(news&&news.n>=3)score+=clamp(news.score,-1,1)*8;if(macro&&macro.n>=6)score+=clamp(macro.score,-1,1)*5;
  score=Math.round(clamp(score,-100,100));
  const sign=Math.sign(overall),active=tfs.filter(t=>Math.abs(t.score)>0.1),agree=active.length?active.filter(t=>Math.sign(t.score)===sign).length/active.length:0.5;
  const main=(inp.mainIv&&tfs.find(t=>t.iv===inp.mainIv))||tfs.find(t=>t.iv==='4h')||tfs.find(t=>t.iv==='1d')||tfs[tfs.length-1];
  const unruhig=tfs.some(t=>t.regime==='unruhig');
  let conf=25+0.45*Math.abs(score)+25*agree+4*(tfs.length-1)-(unruhig?12:0);
  if(tfs.length===1)conf=Math.min(conf,55);conf=Math.min(conf,35+Math.abs(score));conf=Math.round(clamp(conf,10,85));
  const bias=score>=20?'up':score<=-20?'down':'side';
  const strength=Math.abs(score)>=50?'deutlich':'leicht';
  const label=bias==='up'?(strength==='deutlich'?'Aufwärts':'Leicht aufwärts'):bias==='down'?(strength==='deutlich'?'Abwärts':'Leicht abwärts'):'Seitwärts';
  const factors=[];tfs.forEach(t=>t.factors.forEach(f=>factors.push({...f,weight:WT[t.iv],contrib:f.value*WT[t.iv]})));
  if(news&&news.n>=3)factors.push({iv:'News',group:'Nachrichten',label:'Schlagzeilen',value:clamp(news.score,-1,1),weight:0.1,contrib:clamp(news.score,-1,1)*0.1,text:news.text||`Wortzählung über ${news.n} Schlagzeilen: ${news.score>0.15?'überwiegend positiv':news.score<-0.15?'überwiegend negativ':'gemischt'}`});
  if(macro&&macro.n>=6)factors.push({iv:'Politik',group:'Politik',label:'Politik und Wirtschaft',value:clamp(macro.score,-1,1),weight:0.07,contrib:clamp(macro.score,-1,1)*0.07,text:macro.text||`Politik und Wirtschaft: ${macro.n} Meldungen, ${macro.score>0.15?'überwiegend positiv':macro.score<-0.15?'überwiegend negativ':'gemischt'}`});
  const sorted=[...factors].sort((a,b)=>Math.abs(b.contrib)-Math.abs(a.contrib));
  const pros=sorted.filter(f=>f.value>0.2).slice(0,5),cons=sorted.filter(f=>f.value<-0.2).slice(0,5);
  /* Je Themenbereich eine Zeile: gewichtetes Mittel der Einzelsignale, dazu die staerkste Begruendung */
  const gmap={};factors.forEach(f=>{const g=gmap[f.group]||(gmap[f.group]={group:f.group,sw:0,sc:0,best:null});g.sw+=f.weight;g.sc+=f.contrib;if(!g.best||Math.abs(f.contrib)>Math.abs(g.best.contrib))g.best=f;});
  const drivers=Object.values(gmap).map(g=>({group:g.group,iv:g.best.iv,label:g.group,value:clamp(g.sw?g.sc/g.sw:0,-1,1),text:g.best.text})).sort((a,b)=>Math.abs(b.value)-Math.abs(a.value));
  const sd=inp.sigmaDaily||dailySigma(inp.tfs['1d']&&inp.tfs['1d'].c,'1d')||dailySigma(inp.tfs['4h']&&inp.tfs['4h'].c,'4h')||dailySigma(inp.tfs['1h']&&inp.tfs['1h'].c,'1h')||dailySigma(inp.tfs['15m']&&inp.tfs['15m'].c,'15m');
  const band=d=>sd?{lo:price*Math.exp(-sd*Math.sqrt(d)),hi:price*Math.exp(sd*Math.sqrt(d))}:null;
  const caveats=[];
  if(tfs.length<3)caveats.push(`Nur ${tfs.length} von 4 Zeitebenen verfügbar.`);
  if(unruhig)caveats.push('Der Markt ist gerade deutlich unruhiger als sonst. Einschätzungen sind weniger verlässlich.');
  if(tfs.some(t=>t.hot))caveats.push('RSI an einem Extremwert: Trends laufen dort oft weiter, drehen aber auch abrupt.');
  if(macro&&macro.hot&&macro.hot.length){caveats.push('Politik und Wirtschaft sind angespannt ('+macro.hot.join(', ')+'). Solche Meldungen können Kurse schlagartig bewegen, auch gegen die Chartlage.');conf=Math.max(10,conf-5);}
  if(conf<40)caveats.push('Die Signale widersprechen sich. Ohne klares Bild ist Abwarten eine legitime Entscheidung.');
  return {bias,label,score,confidence:conf,confLabel:conf>=65?'hoch':conf>=40?'mittel':'niedrig',agreement:Math.round(agree*100),
    tf:tfs.map(t=>({iv:t.iv,name:IVNAME[t.iv],score:Math.round(t.score*100),regime:t.regime,rsi:t.rsi,atrPct:t.atrPct})),
    regime:main.regime,mainIv:main.iv,rsi:main.rsi,atrPct:main.atrPct,pros,cons,drivers,sigmaDaily:sd,day:band(1),week:band(7),caveats,newsUsed:!!(news&&news.n>=3),macroUsed:!!(macro&&macro.n>=6)};
}

/* Wahrscheinlichkeit, dass das Ziel vor dem Stop erreicht wird (Zufallsbewegung mit gemessener Schwankung) */
function planOdds(o){
  const dir=o.dir||1,spd=8,days=o.days||7,steps=days*spd,sd=o.sigmaDaily;if(!sd||!o.stop||!o.tp)return null;
  const sig=sd/Math.sqrt(spd),drift=(o.tilt||0)*sd/spd,r=Scen.rng(o.seed||99),N=o.n||3000;
  let tp=0,sl=0;
  for(let i=0;i<N;i++){
    let p=o.price;
    for(let k=0;k<steps;k++){
      let g=0,u=0,v=0;while(!u)u=r();v=r();g=Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);
      p*=Math.exp(drift+sig*g-0.5*sig*sig);
      if(dir*(p-o.stop)<=0){sl++;break;}
      if(dir*(p-o.tp)>=0){tp++;break;}
    }
  }
  const rr=Math.abs(o.tp-o.price)/Math.abs(o.price-o.stop),pTp=tp/N,pSl=sl/N;
  return {pTp:pTp*100,pSl:pSl*100,pNone:(1-pTp-pSl)*100,rr,breakEven:100/(1+rr),evR:pTp*rr-pSl};
}

/* Grobe Wortzaehlung ueber Schlagzeilen, -1..+1 */
const POS=['steigt','steigen','rally','rekord','genehmigt','zulassung','gewinn','kursplus','upgrade','surge','soar','approve','approval','record','gains','jump','beat','bullish','erholt','partnerschaft','wachstum'];
const NEG=['fällt','fallen','absturz','klage','verbot','hack','downgrade','plunge','ban','lawsuit','sinkt','verlust','warnt','crash','bearish','einbruch','probe','untersuchung','sell-off','selloff','slump','verwässer','insolvenz','betrug'];
function headlineScore(titles){
  let p=0,n=0;
  titles.forEach(t=>{const s=String(t).toLowerCase();if(POS.some(w=>s.includes(w)))p++;if(NEG.some(w=>s.includes(w)))n++;});
  return {score:(p-n)/(p+n+2),n:titles.length,pos:p,neg:n};
}
return {tfScore,analyze,planOdds,dailySigma,headlineScore,macd,ema};
});
