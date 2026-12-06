/* KuCoin: nur oeffentliche Marktdaten (Kerzen, Kurs). Keine Schluessel, kein Handel. fetch ist austauschbar fuer Tests. */
'use strict';
const BASE='https://api.kucoin.com';
const TYPES={'1m':'1min','15m':'15min','1h':'1hour','4h':'4hour','1d':'1day'};
const SEC={'1m':60,'15m':900,'1h':3600,'4h':14400,'1d':86400};
async function getJson(url,f){
  const r=await f(url,{headers:{'user-agent':'hebel-bot/1.0'}});
  if(!r.ok)throw new Error('KuCoin antwortet mit HTTP '+r.status);
  const j=await r.json();
  if(j.code!=='200000')throw new Error('KuCoin-Fehler: '+(j.msg||j.code));
  return j.data;
}
/* KuCoin-Zeile: [Zeit in Sek., Eroeffnung, SCHLUSS, HOCH, TIEF, Menge, Umsatz], neueste zuerst */
function parseCandles(rows){return (rows||[]).map(r=>({t:+r[0]*1000,o:+r[1],c:+r[2],h:+r[3],l:+r[4],v:+r[5]})).filter(k=>isFinite(k.c)).sort((a,b)=>a.t-b.t);}
async function candles(sym,iv,n,f=fetch,now=Date.now()){
  if(!TYPES[iv])throw new Error('Unbekanntes Intervall '+iv);
  const end=Math.floor(now/1000),start=end-n*SEC[iv];
  return parseCandles(await getJson(`${BASE}/api/v1/market/candles?type=${TYPES[iv]}&symbol=${encodeURIComponent(sym)}&startAt=${start}&endAt=${end}`,f));
}
async function price(sym,f=fetch){const d=await getJson(`${BASE}/api/v1/market/orderbook/level1?symbol=${encodeURIComponent(sym)}`,f);const p=+d.price;if(!isFinite(p)||p<=0)throw new Error('Kein gültiger Kurs für '+sym);return p;}
async function symbols(f=fetch){return getJson(`${BASE}/api/v1/symbols`,f);}
async function tickers(f=fetch){const d=await getJson(`${BASE}/api/v1/market/allTickers`,f);return d.ticker||[];}
module.exports={candles,price,parseCandles,SEC,symbols,tickers};
