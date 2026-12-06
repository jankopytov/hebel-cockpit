/* Marktauswahl: die liquidesten USDT-Maerkte, die bei KuCoin mit Hebel (Margin) handelbar sind. Stablecoins fliegen raus.
   Kleinere Maerkte bekommen einen hoeheren Schlupf, damit der Test nicht zu optimistisch ist. */
'use strict';
const STABLE=new Set(['USDC','USDT','DAI','TUSD','FDUSD','USDE','USDD','PYUSD','EURC','USDP']);
const slipFor=v=>v>=50e6?0.0003:v>=10e6?0.0005:v>=3e6?0.001:0.002;
function select(symbols,tickers,o={}){
  const n=o.n||40,minVol=o.minVol||1e6,bySym=Object.fromEntries((symbols||[]).map(s=>[s.symbol,s]));
  return (tickers||[]).map(t=>{const s=bySym[t.symbol];if(!s||s.quoteCurrency!=='USDT'||!s.enableTrading||!s.isMarginEnabled||STABLE.has(s.baseCurrency))return null;
    const vol=+t.volValue||0;if(vol<minVol||!(+t.last>0))return null;const bid=+t.buy,ask=+t.sell;return {sym:t.symbol,base:s.baseCurrency,vol,slip:slipFor(vol),spread:bid>0&&ask>bid?(ask-bid)/((ask+bid)/2):null,baseIncrement:s.baseIncrement,baseMinSize:s.baseMinSize,quoteMinSize:s.quoteMinSize};})
    .filter(Boolean).sort((a,b)=>b.vol-a.vol).slice(0,n);
}
/* Leihbarkeit und Hebel aus der oeffentlichen Liste der isolierten Margin-Maerkte: ohne Leihe kein Short (Coin) bzw. kein Long mit Hebel (USDT) */
function withMargin(markets,iso){
  const I=new Map((iso||[]).map(x=>[x.symbol,x]));
  return markets.map(m=>{const i=I.get(m.sym);if(!i)return m;return {...m,canShort:!!i.baseBorrowEnable&&!!i.tradeEnable,canLong:!!i.quoteBorrowEnable&&!!i.tradeEnable,maxLev:+i.maxLeverage||null,fl:+i.flDebtRatio||0.95,tradeEnable:!!i.tradeEnable};});
}
module.exports={select,slipFor,STABLE,withMargin};
