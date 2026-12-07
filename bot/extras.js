/* Zusatzdaten für die Prüfung und die App: Finanzierungsrate (Funding) und offene Positionen der KuCoin-Futures, Angst-und-Gier-Index.
   Alles öffentlich, ohne Schlüssel. Wird vom Labor abgerufen (Server-Adressen werden von KuCoin begrenzt). */
'use strict';
const FUT='https://api-futures.kucoin.com',UA={headers:{'user-agent':'hebel-bot/1.0'}};
async function get(url,f=fetch,tries=3){
  let last;for(let i=0;i<tries;i++){try{const r=await f(url,UA);const j=await r.json();if(j&&(j.code==='200000'||j.data||j.name))return j;last=new Error((j&&j.msg)||'HTTP '+r.status);}catch(e){last=e;}await new Promise(r=>setTimeout(r,700*(i+1)));}
  throw last;
}
/* Alle offenen USDT-Futures: je Basiswert [Finanzierungsrate, erwartete Rate, offene Positionen, Markpreis, Tagesänderung, Umsatz] */
async function contracts(f=fetch){
  const j=await get(FUT+'/api/v1/contracts/active',f),out={},sym={};
  for(const k of j.data||[]){
    if(!/USDTM$/.test(k.symbol)||k.status!=='Open')continue;
    let b=String(k.baseCurrency||'').replace(/^1000+/,'');if(b==='XBT')b='BTC';if(!b)continue;
    out[b]=[k.fundingFeeRate,k.predictedFundingFeeRate,k.openInterest!=null?+k.openInterest:null,k.markPrice,k.priceChgPct,k.turnoverOf24h];sym[b]=k.symbol;
  }
  return {fut:out,sym};
}
/* Verlauf der Finanzierungsraten (alle 8 Stunden), in 30-Tage-Stücken */
async function fundingHistory(symbol,fromMs,toMs,f=fetch){
  const all=new Map();
  for(let a=fromMs;a<toMs;a+=30*864e5){
    const j=await get(`${FUT}/api/v1/contract/funding-rates?symbol=${symbol}&from=${a}&to=${Math.min(toMs,a+30*864e5)}`,f);
    (j.data||[]).forEach(x=>all.set(x.timepoint,+x.fundingRate));
  }
  return [...all.entries()].sort((x,y)=>x[0]-y[0]).map(([t,r])=>({t,r}));
}
/* Angst-und-Gier-Index: ein Wert pro Tag (0 = extreme Angst, 100 = extreme Gier) */
async function fearGreed(limit=400,f=fetch){
  const j=await get('https://api.alternative.me/fng/?limit='+limit,f);
  return (j.data||[]).map(x=>({t:+x.timestamp*1000,v:+x.value,label:x.value_classification})).sort((a,b)=>a.t-b.t);
}
module.exports={contracts,fundingHistory,fearGreed};
