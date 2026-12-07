/* Abgeleitete Maerkte: Hebel-Produkte, die es beim Kursanbieter nicht gibt, werden aus ihrem Basiswert nachgebaut.
   Beispiel 3QSS = WisdomTree NASDAQ 100 3x Daily Short (EUR, ISIN IE00BLRPRJ20): -3-fache Tagesbewegung des NASDAQ 100.
   Quelle: der ETF QQQ (bildet den NASDAQ 100 ab, gibt es beim Kursanbieter kostenlos). Der Startkurs kommt von dir (Bitpanda-Anzeige) und wird jeden Tag neu angesetzt, wie bei dem Produkt selbst (taegliche Neuberechnung).
   Nicht enthalten: Gebuehr des Produkts (0,8 % im Jahr), Wechselkurs Euro/Dollar, Abweichungen zwischen QQQ und Index. Das ist eine Naeherung fuer die Analyse, kein Handelskurs. */
'use strict';
const DERIVED={
  '3QSS':{base:'QQQ',lev:-3,name:'NASDAQ 100 3x Short (WisdomTree)',news:'NASDAQ 100 Börse',p0:1.81,isin:'IE00BLRPRJ20'}
};
/* Basis-Kerzen (aufsteigend) in die Kerzen des Produkts umrechnen, Schluss der letzten Kerze = anchorLast. */
function derivedCandles(base,lev,anchorLast){
  if(!base||!base.length)return null;
  const out=[];let s=1;
  for(let i=0;i<base.length;i++){
    const k=base[i],pc=i?base[i-1].c:k.o,f=x=>Math.max(1e-6,1+lev*(x/pc-1)),o=s*f(k.o),c=s*f(k.c),a=s*f(k.h),b=s*f(k.l);
    out.push({t:k.t,o,h:Math.max(o,c,a,b),l:Math.min(o,c,a,b),c,v:k.v});s=c;
  }
  const sc=anchorLast/out[out.length-1].c;
  return out.map(k=>({t:k.t,o:k.o*sc,h:k.h*sc,l:k.l*sc,c:k.c*sc,v:k.v}));
}
/* Kurs des Produkts aus dem Basis-Kurs. anchor: {p0,q0,day,setAt}. Gibt neuen Zustand zurueck (anchor wird bei Tageswechsel neu angesetzt). */
function derivedQuote(d,q,anchor,today,manual){
  let a=anchor;
  const at=x=>a.p0*Math.max(0.0001,1+d.lev*(x/a.q0-1));
  if(!a||(manual&&manual.p>0&&manual.at>(a.setAt||0)))a={p0:(manual&&manual.p>0)?manual.p:d.p0,q0:q.price,day:today,setAt:(manual&&manual.at)||0};
  else if(a.day!==today){const p=a.p0*Math.max(0.0001,1+d.lev*(q.price/a.q0-1));a={p0:p,q0:q.price,day:today,setAt:a.setAt||0};}
  const f=x=>a.p0*Math.max(0.0001,1+d.lev*(x/a.q0-1)),lo=Math.min(f(q.high),f(q.low)),hi=Math.max(f(q.high),f(q.low));
  return {anchor:a,price:f(q.price),chg:q.changePct!=null?q.changePct*d.lev:null,hi,lo};
}
/* Bei Short-Produkten ist gute Nachricht fuer den Basiswert schlecht fuer das Produkt */
function flipNews(n){return n?{...n,score:-n.score,pos:n.neg,neg:n.pos}:n;}
if(typeof module==='object'&&module.exports)module.exports={DERIVED,derivedCandles,derivedQuote,flipNews};
else if(typeof state!=='undefined'){
  /* Einmalig (Dezember 2026): 3QSS aus Favoriten, Fazit und Aktienliste nehmen. Es wird nicht mehr automatisch hinzugefügt. */
  if(!state.s.mig3qssOut){
    state.watch=state.watch.filter(w=>w.sym!=='3QSS');state.stocks=state.stocks.filter(x=>x!=='3QSS');
    if(state.alias)delete state.alias['3QSS'];if(state.derived)delete state.derived['3QSS'];
    if(state.sel==='3QSS')state.sel='BTC';
    state.s.migDerived=true;state.s.mig3qssOut=true;try{save();}catch(e){}
  }
  /* Einmalig: SpaceX (SPCX) in Fazit, Szenarien und Favoriten aufnehmen */
  if(!state.s.migSpcx){
    if(!state.stocks.includes('SPCX'))state.stocks.push('SPCX');
    if(!state.watch.some(w=>w.sym==='SPCX'))state.watch.push({sym:'SPCX'});
    if(!state.alias.SPCX)state.alias.SPCX='SpaceX Aktie';
    state.s.migSpcx=true;try{save();}catch(e){}
  }
  /* Einmalig (Dezember 2026): ETH und SOL aus den Favoriten und dem Fazit nehmen, ANET (Arista) hinzufügen. Danach gehört die Liste wieder dir. */
  if(!state.s.migWatch1){
    state.watch=state.watch.filter(w=>w.sym!=='ETH'&&w.sym!=='SOL');
    if(!state.stocks.includes('ANET'))state.stocks.push('ANET');
    if(!state.watch.some(w=>w.sym==='ANET'))state.watch.unshift({sym:'ANET'});
    if(!state.alias.ANET)state.alias.ANET='Arista Networks';
    if(state.sel==='ETH'||state.sel==='SOL')state.sel='BTC';
    state.s.migWatch1=true;try{save();}catch(e){}
  }
}
