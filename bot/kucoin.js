/* KuCoin: nur oeffentliche Marktdaten (Kerzen, Kurs). Keine Schluessel, kein Handel. fetch ist austauschbar fuer Tests. */
'use strict';
const BASE='https://api.kucoin.com';
const TYPES={'1m':'1min','5m':'5min','15m':'15min','1h':'1hour','4h':'4hour','1d':'1day'};
const SEC={'1m':60,'5m':300,'15m':900,'1h':3600,'4h':14400,'1d':86400};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function getJson(url,f,tries=3){
  let r;
  for(let i=0;;i++){
    try{r=await f(url,{headers:{'user-agent':'hebel-bot/1.0'}});}catch(e){if(i+1>=tries)throw e;await wait(400*(i+1));continue;}
    if((r.status===429||r.status>=500)&&i+1<tries){await wait(600*(i+1));continue;}
    break;
  }
  if(!r.ok)throw new Error('KuCoin antwortet mit HTTP '+r.status);
  const j=await r.json();
  if(j.code!=='200000')throw new Error('KuCoin-Fehler: '+(j.msg||j.code));
  return j.data;
}
/* KuCoin-Zeile: [Zeit in Sek., Eroeffnung, SCHLUSS, HOCH, TIEF, Menge, Umsatz], neueste zuerst */
function parseCandles(rows){return (rows||[]).map(r=>({t:+r[0]*1000,o:+r[1],c:+r[2],h:+r[3],l:+r[4],v:+r[5],q:+r[6]||0})).filter(k=>isFinite(k.c)).sort((a,b)=>a.t-b.t);}
async function candles(sym,iv,n,f=fetch,now=Date.now()){
  if(!TYPES[iv])throw new Error('Unbekanntes Intervall '+iv);
  const end=Math.floor(now/1000),start=end-n*SEC[iv];
  return parseCandles(await getJson(`${BASE}/api/v1/market/candles?type=${TYPES[iv]}&symbol=${encodeURIComponent(sym)}&startAt=${start}&endAt=${end}`,f));
}
/* Zeitraum laden: blaettert rueckwaerts in Stuecken von 1500 Kerzen (KuCoin-Grenze), entfernt Doppelte */
async function candlesRange(sym,iv,fromMs,toMs,f=fetch,onPage){
  if(!TYPES[iv])throw new Error('Unbekanntes Intervall '+iv);
  const sec=SEC[iv],start0=Math.floor(fromMs/1000);let end=Math.floor(toMs/1000),empty=0,pages=0;const all=new Map();
  while(end>start0){
    const start=Math.max(start0,end-1500*sec);
    const rows=parseCandles(await getJson(`${BASE}/api/v1/market/candles?type=${TYPES[iv]}&symbol=${encodeURIComponent(sym)}&startAt=${start}&endAt=${end}`,f));
    pages++;rows.forEach(k=>all.set(k.t,k));
    if(!rows.length){empty++;if(all.size||empty>=3)break;}else empty=0;
    if(onPage)onPage(pages,all.size);
    end=start-1;
  }
  return [...all.values()].sort((a,b)=>a.t-b.t);
}
async function price(sym,f=fetch){const d=await getJson(`${BASE}/api/v1/market/orderbook/level1?symbol=${encodeURIComponent(sym)}`,f);const p=+d.price;if(!isFinite(p)||p<=0)throw new Error('Kein gültiger Kurs für '+sym);return p;}
async function symbols(f=fetch){return getJson(`${BASE}/api/v1/symbols`,f);}
async function isolated(f=fetch){return getJson(`${BASE}/api/v1/isolated/symbols`,f);}
async function tickers(f=fetch){const d=await getJson(`${BASE}/api/v1/market/allTickers`,f);return d.ticker||[];}
module.exports={candles,candlesRange,isolated,price,parseCandles,SEC,symbols,tickers};
