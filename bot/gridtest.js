#!/usr/bin/env node
/* Testet die Raster-Strategie auf den gespeicherten 5-Minuten-Kerzen: mehrere Märkte, mehrere Kontogrößen, dazu Fenster von 30 Tagen. Nur Rechnung. */
'use strict';
const H=require('./history'),G=require('./grid');
const f=(n,d=1)=>(Math.round(n*10**d)/10**d).toLocaleString('de-DE',{minimumFractionDigits:d,maximumFractionDigits:d});
const markets=(process.argv[2]||'PAXG-USDT,XAUT-USDT,BTC-USDT,XRP-USDT').split(','),caps=[1000,5000,25000,100000];
const out=[];
for(const m of markets){
  const c=H.load(m,'5m');if(!c){console.log(m,'keine Daten');continue;}
  const move=(c.c[c.n-1]/c.c[0]-1)*100;
  console.log(`\n${m}: ${f(c.n/288,0)} Tage, Kurs ${f(move)} % (Start ${f(c.c[0],2)}, Ende ${f(c.c[c.n-1],2)})`);
  console.log('  Konto      Ergebnis   größter Rückgang   Liquidation   Trades (Gewinn %)   Gebühren+Zinsen   größte Position');
  for(const cap of caps){
    const r=G.simulate(c,{capital:cap,unit:500,levels:8});
    console.log(`  ${String(cap).padStart(7)} €  ${(r.ret>=0?'+':'')+f(r.ret)+' %'}`.padEnd(30)+`${f(r.maxDD)} %`.padEnd(19)+(r.liquidated?'JA, am '+new Date(r.liqAt).toLocaleDateString('de-DE'):'nein').padEnd(18)+`${r.closed} (${f(r.winRate,0)} %)`.padEnd(20)+`${f(r.fees+r.interest,0)} €`.padEnd(18)+`${f(r.maxNotional,0)} €`);
    out.push({m,cap,r});
  }
  /* Fenster von 30 Tagen (alle 10 Tage versetzt) mit 5.000 € */
  const W=30*288,S=10*288;let n=0,liq=0,neg=0,worst=0,best=-1e9;const rets=[];
  for(let a=0;a+W<=c.n;a+=S){const r=G.simulate(c,{capital:5000,unit:500,levels:8},a,a+W);n++;if(r.liquidated)liq++;if(r.ret<0)neg++;rets.push(r.ret);worst=Math.min(worst,r.ret);best=Math.max(best,r.ret);}
  rets.sort((x,y)=>x-y);
  console.log(`  30-Tage-Fenster mit 5.000 € (${n} Stück): im Minus ${neg}, liquidiert ${liq}, schlechtestes ${f(worst)} %, bestes ${f(best)} %, Mitte ${f(rets[Math.floor(rets.length/2)])} %`);
}
/* Empfindlichkeit: Zinsen niedriger */
const c=H.load(markets[0],'5m');if(c){const r=G.simulate(c,{capital:25000,unit:500,levels:8,interestDay:0.0003});console.log(`\nZum Vergleich ${markets[0]} mit 25.000 € und niedrigeren Zinsen (0,03 %/Tag): ${(r.ret>=0?'+':'')+f(r.ret)} %, größter Rückgang ${f(r.maxDD)} %, Liquidation: ${r.liquidated?'ja':'nein'}`);}
