/* Server-Schicht (Cloudflare Worker). Haelt API-Schluessel geheim und umgeht Browser-Sperren (CORS).
   Routen: /api/health, /api/join, /api/resume, /api/manifest, /api/me, /api/invite/create, /api/people, /api/kc, /api/quotes, /api/candles, /api/fx, /api/news, /api/newsall, /api/macro, /api/state, /api/bot, /api/ask
   Geheimnisse (wrangler secret put): TWELVEDATA_KEY, FINNHUB_KEY (optional, Echtzeit-Aktien), ANTHROPIC_KEY, APP_TOKEN. Variablen: ALLOWED_ORIGIN, CLAUDE_MODEL. */

const TTL={quotes:10,candles:300,news:180,kct:5,kcc:30};

function cors(env,req){
  const origin=req.headers.get('Origin')||'';
  const allow=(env.ALLOWED_ORIGIN||'*');
  const ok=allow==='*'||allow.split(',').map(s=>s.trim()).includes(origin);
  return {'Access-Control-Allow-Origin':ok?(allow==='*'?'*':origin):'null','Access-Control-Allow-Headers':'content-type,x-app-token','Access-Control-Allow-Methods':'GET,POST,PUT,OPTIONS','Vary':'Origin'};
}
const json=(data,status,h)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8',...h}});
/* Ohne gesetzten APP_TOKEN bleibt alles ausser /api/health gesperrt (sicher by default). Vergleich zeitkonstant. */
function safeEq(a,b){a=String(a);b=String(b);let d=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)d|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return d===0;}
function authed(env,req){return !!env.APP_TOKEN&&safeEq(req.headers.get('x-app-token')||'',env.APP_TOKEN);}
const safeSym=s=>/^[A-Za-z0-9._-]{1,12}$/.test(s)?s.toUpperCase():null;

async function cached(ctx,cache,key,ttl,fn){
  const k=new Request('https://cache.local/'+encodeURIComponent(key)),ks=new Request('https://cache.local/stale/'+encodeURIComponent(key));
  try{const hit=cache&&await cache.match(k);if(hit)return await hit.json();}catch(e){}
  let v;
  try{v=await fn();}
  catch(e){
    /* Anbieter gerade nicht erreichbar oder Limit erreicht: lieber den letzten guten Stand (bis 1 Tag alt) als einen Fehler zeigen */
    try{const st=cache&&await cache.match(ks);if(st)return await st.json();}catch(x){}
    throw e;
  }
  try{if(cache){const body=JSON.stringify(v),p=cache.put(k,new Response(body,{headers:{'cache-control':'max-age='+ttl}})),p2=cache.put(ks,new Response(body,{headers:{'cache-control':'max-age=86400'}}));ctx&&ctx.waitUntil?ctx.waitUntil(Promise.all([p,p2])):await Promise.all([p,p2]);}}catch(e){}
  return v;
}

/* ---- Euro-Kurse direkt von der Boerse Xetra (Yahoo Finance, inoffizielle Schnittstelle). Fehlt etwas oder scheitert der Abruf,
   gilt der Dollar-Kurs von Twelve Data (die App rechnet dann um). ---- */
const EUR_VENUE={ANET:'1170.DE',SPCX:'SPX.DE'};
async function yahooChart(ysym,interval,range,cur,pre){
  let last;
  for(const host of ['query1','query2']){
    try{
      const r=await fetch(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ysym)}?interval=${interval}&range=${range}${pre?'&includePrePost=true':''}`,{headers:{'user-agent':'Mozilla/5.0 (compatible; HebelTerminal)',accept:'application/json'}});
      if(!r.ok){last=new Error('Kursquelle '+r.status);continue;}
      const j=await r.json(),x=j&&j.chart&&j.chart.result&&j.chart.result[0];
      if(!x||!x.meta||x.meta.currency!==(cur||'EUR')){last=new Error('Keine passenden Daten');continue;}
      return x;
    }catch(e){last=e;}
  }
  throw last||new Error('Kursquelle nicht erreichbar');
}
const dayOf=t=>new Date(t*1000).toISOString().slice(0,10);
async function eurQuote(sym,ysym,cur){
  const x=await yahooChart(ysym,'1d','10d',cur),m=x.meta,q=x.indicators.quote[0],ts=x.timestamp||[];
  const rows=ts.map((t,i)=>({t,o:q.open[i],h:q.high[i],l:q.low[i],c:q.close[i],v:q.volume[i]})).filter(r=>r.c!=null);
  const price=m.regularMarketPrice;if(!(price>0)||!rows.length)throw new Error('Kein Kurs');
  const last=rows[rows.length-1],sameDay=m.regularMarketTime&&dayOf(m.regularMarketTime)===dayOf(last.t),prev=sameDay?(rows[rows.length-2]||{}).c:last.c;
  const per=m.currentTradingPeriod&&m.currentTradingPeriod.regular,nowS=Date.now()/1000;
  return {price,changePct:prev?(price/prev-1)*100:null,prevClose:prev||null,open:sameDay?last.o:null,high:m.regularMarketDayHigh||last.h,low:m.regularMarketDayLow||last.l,volume:m.regularMarketVolume||last.v||null,closeT:(m.regularMarketTime||0)*1000,currency:m.currency,name:m.longName||m.shortName||sym,exchange:m.fullExchangeName||'XETRA',venue:cur==='USD'?null:'XETRA',isOpen:per?(nowS>=per.start&&nowS<=per.end):null,at:(m.regularMarketTime||nowS)*1000};
}
const YIV={'5m':['5m','5d'],'15m':['15m','1mo'],'1h':['60m','6mo'],'4h':['60m','6mo'],'1d':['1d','2y']};
async function eurCandles(sym,iv,limit,ysym,cur){
  const [yi,rg]=YIV[iv]||[];if(!yi)throw new Error('Intervall');
  const x=await yahooChart(ysym,yi,rg,cur),q=x.indicators.quote[0],ts=x.timestamp||[];
  let rows=ts.map((t,i)=>({t:t*1000,o:q.open[i],h:q.high[i],l:q.low[i],c:q.close[i],v:q.volume[i]||0})).filter(r=>r.c!=null&&r.o!=null&&r.h!=null&&r.l!=null);
  if(rows.length<10)throw new Error('Zu wenig Kerzen');
  if(cur!=='USD')rows=await spliceNight(rows,sym,iv==='4h'?'1h':iv,true);
  if(iv==='4h'){const g=[];for(let i=0;i<rows.length;i+=4){const c=rows.slice(i,i+4);if(c.length<2&&g.length)break;g.push({t:c[0].t,o:c[0].o,h:Math.max(...c.map(r=>r.h)),l:Math.min(...c.map(r=>r.l)),c:c[c.length-1].c,v:c.reduce((a,r)=>a+r.v,0)});}rows=g;}
  if(!rows.length)throw new Error('Zu wenig Kerzen');
  return rows.slice(-limit).map(r=>cur==='USD'?r:({...r,cur:'EUR'}));
}

/* ---- Nachts und am Wochenende: Kurse rund um die Uhr ----
   Xetra handelt nur bis ca. 20 Uhr. Danach nimmt der Server die erste Quelle der Liste, die gerade Kurse hat:
   kc = KuCoin-Aktien-Token (24/7), mexc = MEXC-Aktien-Token (24/7), us = US-Handel vor und nach der Boerse (Yahoo).
   Der Nachtkurs wird am letzten Xetra-Kurs verankert: Euro-Schlusskurs mal Bewegung der Nachtquelle seit dem Schluss.
   So fallen Wechselkurs und kleine Preisunterschiede zwischen Token und Boerse heraus. */
const NIGHT={SPCX:[['kc','SPCXX'],['mexc','SPCXONUSDT'],['us','SPCX']],QQQ:[['kc','QQQX'],['mexc','QQQONUSDT'],['us','QQQ']],ANET:[['mexc','ANETONUSDT'],['us','ANET']]};
const STEP={'5m':300e3,'15m':900e3,'1h':3600e3},MEXC_IV={'5m':'5m','15m':'15m','1h':'60m'};
let fxMem={t:0,v:0};
async function usdEur(){if(fxMem.v&&Date.now()-fxMem.t<3600e3)return fxMem.v;const r=await fxRate('USD');fxMem={t:Date.now(),v:r.rate};return r.rate;}
const closedNow=q=>q&&!q.error&&(q.isOpen===false||(q.at&&Date.now()-q.at>30*60e3));
const NIGHT_NAME={kc:'KuCoin-Token (rund um die Uhr)',mexc:'MEXC-Token (rund um die Uhr)',us:'US-Handel vor/nach der Börse'};
const ohlc=(t,o,h,l,c,v)=>({t,o:+o,h:+h,l:+l,c:+c,v:+v||0});
const okRow=r=>r&&isFinite(r.c)&&isFinite(r.o)&&isFinite(r.h)&&isFinite(r.l)&&r.c>0;
async function mexcKlines(id,iv,n){
  const r=await fetch(`https://api.mexc.com/api/v3/klines?symbol=${id}&interval=${MEXC_IV[iv]}&limit=${Math.min(1000,Math.max(2,n))}`,{headers:{'user-agent':'hebel-cockpit/1.0'}});
  if(!r.ok)throw new Error('MEXC '+r.status);const j=await r.json();if(!Array.isArray(j))throw new Error('MEXC leer');
  return j.map(k=>ohlc(+k[0],k[1],k[2],k[3],k[4],k[5])).filter(okRow);
}
/* Letzter Kurs einer Nachtquelle (muss frisch sein) */
async function srcLast(kind,id){
  if(kind==='kc'){const d=await kcGet('/api/v1/market/orderbook/level1?symbol='+id+'-USDT'),px=+d.price;if(px>0&&Date.now()-(+d.time||0)<15*60e3)return px;throw new Error('veraltet');}
  if(kind==='mexc'){const r=await mexcKlines(id,'5m',3),k=r[r.length-1];if(k&&Date.now()-k.t<20*60e3)return k.c;throw new Error('veraltet');}
  const x=await yahooChart(id,'5m','1d','USD',true),c=x.indicators.quote[0].close,ts=x.timestamp||[];
  for(let i=c.length-1;i>=0;i--)if(c[i]!=null){if(Date.now()-ts[i]*1000<30*60e3)return c[i];break;}
  throw new Error('veraltet');
}
async function srcRows(kind,id,iv,sinceT){
  const n=Math.ceil((Date.now()-sinceT)/STEP[iv])+60;
  if(kind==='kc')return kcCandles(id,iv,Math.min(1500,n));
  if(kind==='mexc')return mexcKlines(id,iv,n);
  const [yi]=YIV[iv],x=await yahooChart(id,yi,'5d','USD',true),q=x.indicators.quote[0],ts=x.timestamp||[];
  return ts.map((t,i)=>ohlc(t*1000,q.open[i],q.high[i],q.low[i],q.close[i],q.volume[i])).filter(okRow);
}
async function nightOverride(sym,q){
  for(const [kind,id] of NIGHT[sym]||[]){
    try{
      const last=await srcLast(kind,id),eur=q.currency==='EUR';
      let price=last;
      if(eur){
        let ratio=null;
        if(q.closeT){try{const rows=await srcRows(kind,id,'5m',q.closeT),b=[...rows].reverse().find(k=>k.t<=q.closeT);if(b&&b.c>0&&q.closeT-b.t<60*60e3)ratio=q.price/b.c;}catch(e){}}
        price=last*(ratio||await usdEur());
      }
      const ref=eur?q.price:q.prevClose;
      return {...q,price,changePct:ref?(price/ref-1)*100:q.changePct,prevClose:eur?q.price:q.prevClose,isOpen:false,night:NIGHT_NAME[kind],at:Date.now()};
    }catch(e){}
  }
  throw new Error('keine Nachtquelle');
}
/* Haengt Nachtkerzen an, passend skaliert (Verhaeltnis letzter Boersenkurs zu Nachtquelle zur selben Zeit) */
async function spliceNight(rows,sym,iv,toEur){
  if(!STEP[iv]||!rows.length||!NIGHT[sym])return rows;
  const last=rows[rows.length-1];if(Date.now()-last.t<2.5*STEP[iv])return rows;
  for(const [kind,id] of NIGHT[sym]){
    let src;try{src=await srcRows(kind,id,iv,last.t);}catch(e){continue;}
    if(!src||!src.length)continue;
    const base=[...src].reverse().find(k=>k.t<=last.t&&last.t-k.t<3*STEP[iv]);
    let ratio=base&&base.c>0?last.c/base.c:null;
    if(!ratio){try{ratio=toEur?await usdEur():1;}catch(e){continue;}}
    const add=src.filter(k=>k.t>last.t).map(k=>({t:k.t,o:k.o*ratio,h:k.h*ratio,l:k.l*ratio,c:k.c*ratio,v:k.v||0,...(toEur?{cur:'EUR'}:{})}));
    if(add.length)return rows.concat(add);
  }
  return rows;
}

/* ---- Euro-Boerse fuer beliebige Aktien automatisch finden ---- */
const NO_EUR=new Set(['QQQ']);   // Basis fuer abgeleitete Produkte (3QSS), bleibt in Dollar
async function discoverEur(sym){
  const us=await yahooChart(sym,'1d','5d','USD'),usd=us.meta.regularMarketPrice,name=String(us.meta.longName||us.meta.shortName||'').replace(/[.,]/g,' ').trim().split(/\s+/).slice(0,2).join(' ');
  if(!(usd>0)||!name)return null;
  const r=await fetch('https://query1.finance.yahoo.com/v1/finance/search?q='+encodeURIComponent(name)+'&quotesCount=15&newsCount=0',{headers:{'user-agent':'Mozilla/5.0 (compatible; HebelTerminal)'}});
  if(!r.ok)throw new Error('Suche '+r.status);
  const j=await r.json(),cands=(j.quotes||[]).filter(x=>/^XETRA$/i.test(x.exchDisp||'')||/^Frankfurt$/i.test(x.exchDisp||'')).sort((a,b)=>(/^XETRA$/i.test(b.exchDisp)?1:0)-(/^XETRA$/i.test(a.exchDisp)?1:0)).slice(0,4);
  const fx=await usdEur();
  for(const c of cands){
    try{const x=await yahooChart(c.symbol,'1d','5d','EUR'),pe=x.meta.regularMarketPrice;if(pe>0&&Math.abs(pe/(usd*fx)-1)<0.07)return c.symbol;}catch(e){}
  }
  return null;
}
async function eurVenueOf(env,sym){
  if(EUR_VENUE[sym])return EUR_VENUE[sym];
  if(NO_EUR.has(sym)||!env||!env.STATE||!/^[A-Z]{1,5}$/.test(sym))return null;
  const k='eurv:'+sym;
  try{const v=await env.STATE.get(k,'json');if(v)return v.y||null;}catch(e){}
  let y;try{y=await discoverEur(sym);}catch(e){return null;}      // bei Netzfehlern nichts merken
  try{await env.STATE.put(k,JSON.stringify({y}),{expirationTtl:y?30*86400:86400});}catch(e){}
  return y;
}
/* ---- Aktienkurse und Kerzen: Twelve Data ---- */
async function quotes(env,symbols){
  const out=await quotesBase(env,symbols);
  await Promise.all(Object.keys(out).filter(s=>closedNow(out[s])&&NIGHT[s]).map(async s=>{try{out[s]=await nightOverride(s,out[s]);}catch(e){}}));
  /* Live-Zeiger: Token-Kurs zum Zeitpunkt dieses Kurses. Die App skaliert damit den Kurs sekundengenau mit dem KuCoin-Token (Kurs * Token jetzt / Token damals). */
  await Promise.all(Object.keys(out).filter(s=>out[s]&&!out[s].error&&NIGHT[s]).map(async s=>{
    const kc=NIGHT[s].find(x=>x[0]==='kc');if(!kc||(out[s].night&&!/KuCoin/.test(out[s].night)))return;
    try{const ref=await srcLast('kc',kc[1]);out[s].tick={s:kc[1]+'-USDT',ref};}catch(e){}
  }));
  if(env.FINNHUB_KEY)await Promise.all(Object.keys(out).filter(s=>out[s]&&!out[s].error&&!out[s].tick&&/^[A-Z]{1,5}$/.test(s)).map(async s=>{
    try{out[s].tickFh={s,ref:await fhQuote(env,s)};}catch(e){}
  }));
  return out;
}
/* ---- Finnhub (optional, Geheimnis FINNHUB_KEY): Echtzeit-Handelskurse fuer US-Aktien. Der Schluessel verlaesst den Server nie:
   Kurse als Live-Zeiger (tickFh) und eine Weiterleitung der Live-Verbindung (/api/fh/stream) fuer angemeldete Geraete. ---- */
const FH=new Map();
async function fhQuote(env,sym){
  const hit=FH.get(sym);if(hit&&Date.now()-hit.t<8e3)return hit.v;
  const r=await fetch(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(sym)}&token=${env.FINNHUB_KEY}`);
  if(!r.ok)throw new Error('Finnhub '+r.status);const j=await r.json();if(!(j&&j.c>0))throw new Error('Finnhub leer');
  FH.set(sym,{t:Date.now(),v:j.c});return j.c;
}
async function fhRelay(req,env,origin){
  if(!env.FINNHUB_KEY)throw new HttpError(501,'Echtzeit-Aktien nicht eingerichtet');
  if((req.headers.get('upgrade')||'').toLowerCase()!=='websocket')throw new HttpError(426,'WebSocket erwartet');
  const o=req.headers.get('origin');if(o&&o!==origin)throw new HttpError(403,'Anfrage von fremder Seite abgelehnt');
  const up=await fetch('https://ws.finnhub.io/?token='+encodeURIComponent(env.FINNHUB_KEY),{headers:{Upgrade:'websocket'}});
  const upstream=up.webSocket;if(!upstream)throw new HttpError(502,'Finnhub nicht erreichbar');
  const pair=new WebSocketPair(),client=pair[0],server=pair[1];
  server.accept();upstream.accept();
  const subs=new Set();
  server.addEventListener('message',e=>{
    try{const m=JSON.parse(e.data);if(!m||(m.type!=='subscribe'&&m.type!=='unsubscribe')||!/^[A-Z][A-Z0-9.:-]{0,11}$/.test(String(m.symbol||'')))return;
      if(m.type==='subscribe'){if(subs.size>=20&&!subs.has(m.symbol))return;subs.add(m.symbol);}else subs.delete(m.symbol);
      upstream.send(JSON.stringify({type:m.type,symbol:m.symbol}));}catch(_){}
  });
  upstream.addEventListener('message',e=>{try{server.send(e.data);}catch(_){}});
  const end=()=>{try{server.close(1000,'ende');}catch(_){}try{upstream.close(1000,'ende');}catch(_){}};
  server.addEventListener('close',end);upstream.addEventListener('close',end);server.addEventListener('error',end);upstream.addEventListener('error',end);
  return new Response(null,{status:101,webSocket:client});
}
const TW=new Map();   // Twelve-Data-Antworten 75 s im Speicher (schuetzt das Tageslimit von 800 Abrufen)
const twQuote=(s,q)=>({price:+q.close,changePct:q.percent_change!=null?+q.percent_change:null,prevClose:+q.previous_close,open:+q.open,high:+q.high,low:+q.low,volume:+q.volume||null,currency:q.currency||null,name:q.name||s,exchange:q.exchange||null,isOpen:q.is_market_open!==undefined?!!q.is_market_open:null,at:q.timestamp?q.timestamp*1000:Date.now()});
async function quotesBase(env,symbols){
  const eur={};
  await Promise.all(symbols.map(async s=>{try{const y=await eurVenueOf(env,s);if(y)eur[s]=await eurQuote(s,y);}catch(e){}}));
  const rest=symbols.filter(s=>!eur[s]);
  if(!rest.length)return eur;
  const out={...eur};
  const key=rest.join(','),hit=TW.get(key);
  if(hit&&Date.now()-hit.t<75e3)Object.assign(out,hit.v);
  else{
    if(!env.TWELVEDATA_KEY)throw new HttpError(501,'TWELVEDATA_KEY fehlt');
    const r=await fetch(`https://api.twelvedata.com/quote?symbol=${encodeURIComponent(rest.join(','))}&apikey=${env.TWELVEDATA_KEY}`);
    const j=await r.json(),got={};
    const items=rest.length===1?{[rest[0]]:j}:j;
    for(const s of rest){
      const q=items[s];if(!q||q.status==='error'||q.code){got[s]={error:(q&&q.message)||'nicht gefunden'};continue;}
      got[s]=twQuote(s,q);
    }
    Object.assign(out,got);
    if(!Object.values(got).some(o=>o.error))TW.set(key,{t:Date.now(),v:got});   // Fehler (z. B. Tageslimit) nicht zwischenspeichern
  }
  await Promise.all(rest.filter(s=>out[s]&&out[s].error&&/credits|limit/i.test(out[s].error)).map(async s=>{try{out[s]=await eurQuote(s,s,'USD');}catch(e){}}));
  const vals=Object.values(out);if(vals.length&&vals.every(o=>o.error&&/credits|limit/i.test(o.error)))throw new HttpError(429,'Der Kursanbieter hat gerade sein Minuten-Limit erreicht. Bitte kurz warten.');
  return out;
}
/* ---- Wechselkurs Dollar -> Euro (EZB-Referenzkurs ueber Frankfurter, Ausweichquelle open.er-api.com) ---- */
async function fxRate(from){
  const ok=v=>typeof v==='number'&&v>0.2&&v<5;
  try{const r=await fetch(`https://api.frankfurter.dev/v1/latest?base=${from}&symbols=EUR`);const j=await r.json();const v=j&&j.rates&&j.rates.EUR;if(ok(v))return {from,to:'EUR',rate:v,date:j.date||null,src:'EZB'};}catch(e){}
  try{const r=await fetch(`https://open.er-api.com/v6/latest/${from}`);const j=await r.json();const v=j&&j.rates&&j.rates.EUR;if(ok(v))return {from,to:'EUR',rate:v,date:null,src:'open.er-api'};}catch(e){}
  throw new HttpError(502,'Wechselkurs gerade nicht verfügbar');
}
const IV={'5m':'5min','15m':'15min','1h':'1h','4h':'4h','1d':'1day'};
async function candles(env,symbol,iv,limit){
  const rows=await candlesBase(env,symbol,iv,limit);
  if(Array.isArray(rows)&&rows.length&&rows[0].cur!=='EUR'&&(iv==='5m'||iv==='15m'||iv==='1h')&&NIGHT[symbol]){const r2=await spliceNight(rows,symbol,iv,false);return r2.slice(-limit);}
  return rows;
}
async function candlesBase(env,symbol,iv,limit){
  {const y=await eurVenueOf(env,symbol);if(y){try{return await eurCandles(symbol,iv,limit,y);}catch(e){}}}
  const i=IV[iv];if(!i)throw new HttpError(400,'Intervall unbekannt');
  let err=null;
  try{
    if(!env.TWELVEDATA_KEY)throw new HttpError(501,'TWELVEDATA_KEY fehlt');
    const r=await fetch(`https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(symbol)}&interval=${i}&outputsize=${limit}&order=ASC&apikey=${env.TWELVEDATA_KEY}`);
    const j=await r.json();if(j.status==='error'||!j.values)throw new HttpError(404,j.message||'keine Daten');
    return j.values.map(v=>({t:Date.parse(v.datetime.replace(' ','T')+'Z'),o:+v.open,h:+v.high,l:+v.low,c:+v.close,v:+v.volume||0}));
  }catch(e){err=e;}
  /* Ausweichquelle (z. B. wenn das Tageslimit des Kursanbieters verbraucht ist): US-Kerzen in Dollar von Yahoo */
  try{return await eurCandles(symbol,iv,limit,symbol,'USD');}catch(e){throw err;}
}

/* ---- News: Google-News-RSS (kein Schluessel) plus Krypto-Portale ---- */
const decode=s=>s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&#x([0-9a-f]+);/gi,(m,h)=>String.fromCodePoint(parseInt(h,16))).replace(/&#(\d+);/g,(m,d)=>String.fromCodePoint(+d)).replace(/<[^>]+>/g,'').trim();
function parseRss(xml,limit){
  const items=[],re=/<item>([\s\S]*?)<\/item>/g;let m;
  while((m=re.exec(xml))&&items.length<limit){
    const b=m[1],g=t=>{const x=b.match(new RegExp('<'+t+'[^>]*>([\\s\\S]*?)</'+t+'>'));return x?decode(x[1]):'';};
    let title=g('title'),link=g('link');const date=g('pubDate'),src=g('source')||g('News:Source');
    try{const lu=new URL(link);if(/bing\.com$/.test(lu.hostname)&&lu.searchParams.get('url'))link=lu.searchParams.get('url');}catch(e){}
    const t=Date.parse(date);if(!title||!link)continue;
    let source=src;if(!source){const dash=title.lastIndexOf(' - ');if(dash>0)source=title.slice(dash+3);}
    items.push({title:source&&title.endsWith(' - '+source)?title.slice(0,-(source.length+3)):title,link,source:source||new URL(link).hostname,at:isNaN(t)?null:t});
  }
  return items;
}
async function news(q,lang,limit,maxAgeDays=21){
  const l=lang==='en'?{hl:'en',gl:'US',ceid:'US:en'}:{hl:'de',gl:'DE',ceid:'DE:de'};
  const UA={'user-agent':'Mozilla/5.0 (compatible; HebelCockpit/1.0)'};
  const sources=[
    `https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=rss&setlang=${l.hl}&qft=sortbydate%3d%221%22`,
    `https://news.google.com/rss/search?q=${encodeURIComponent(q+' when:7d')}&hl=${l.hl}&gl=${l.gl}&ceid=${l.ceid}`
  ];
  let items=[];const codes=[];
  for(const url of sources){
    try{const r=await fetch(url,{headers:UA});codes.push(r.status);if(r.ok)items=freshOnly(parseRss(await r.text(),limit*5),maxAgeDays);}catch(e){codes.push('x');}
    if(items.length)break;
  }
  if(!items.length&&codes.every(c=>c!==200))throw new HttpError(502,'News-Quellen antworten nicht ('+codes.join('/')+')');
  const seen=new Set();
  return items.filter(i=>{const k=i.title.toLowerCase().slice(0,60);if(seen.has(k))return false;seen.add(k);return true;}).sort((a,b)=>(b.at||0)-(a.at||0)).slice(0,limit);
}
/* Zu alte Meldungen verwerfen (Bing sortiert nach Relevanz, nicht nach Datum). Meldungen ohne Datum bleiben. */
function freshOnly(items,days,now=Date.now()){const min=now-days*864e5;return items.filter(i=>!i.at||i.at>=min);}
/* Alle gespeicherten Maerkte in einem Aufruf: items = [{s:'BTC',q:'Bitcoin Krypto'}, ...] */
async function newsAll(ctx,cache,items,lang,limit){
  const out={};
  await Promise.all(items.slice(0,20).map(async it=>{
    try{out[it.s]={items:await cached(ctx,cache,`n:${lang}:${limit}:${it.q}`,TTL.news,()=>news(it.q,lang,limit))};}
    catch(e){out[it.s]={items:[],error:e.message||'Fehler'};}
  }));
  return out;
}
/* Politik und Wirtschaft: feste Themen, die Maerkte bewegen koennen */
const THEMES={
  zinsen:{name:'Zinsen und Notenbanken',q:['Fed Zinsentscheid','EZB Zinsen','Inflation Notenbank']},
  handel:{name:'Handel, Zölle, Sanktionen',q:['Zölle Handelskrieg','Sanktionen','Exportkontrollen Chips']},
  geo:{name:'Geopolitik und Konflikte',q:['Krieg Nahost','Ukraine Russland','Taiwan China Konflikt']},
  politik:{name:'Politik und Regulierung',q:['Krypto Regulierung','SEC Börse','Trump Regierung Märkte']},
  konjunktur:{name:'Konjunktur und Arbeitsmarkt',q:['Konjunktur Rezession','Arbeitsmarkt USA','Börse Ausblick']},
  energie:{name:'Energie und Rohstoffe',q:['Ölpreis OPEC','Gaspreis Energie','Rohstoffe Preise']}
};
async function newsMulti(qs,lang,limit,days){
  const res=await Promise.all(qs.map(q=>news(q,lang,limit,days).catch(()=>[])));
  const seen=new Set();
  return res.flat().filter(i=>{const k=i.title.toLowerCase().slice(0,60);if(seen.has(k))return false;seen.add(k);return true;}).sort((a,b)=>(b.at||0)-(a.at||0)).slice(0,limit);
}
async function macro(ctx,cache,lang,limit){
  const out={};
  await Promise.all(Object.entries(THEMES).map(async ([id,t])=>{
    try{out[id]={name:t.name,items:await cached(ctx,cache,`m:${lang}:${limit}:${id}:7b`,TTL.news,()=>newsMulti(t.q,lang,limit,7))};}
    catch(e){out[id]={name:t.name,items:[],error:e.message||'Fehler'};}
  }));
  return out;
}

/* ---- Fragefeld: Claude ---- */
const SYSTEM=`Du bist ein nüchterner Markt- und Risikoassistent in einer Hebel-Handels-App. Antworte auf Deutsch, knapp und konkret.
Regeln: Stütze dich nur auf den mitgelieferten Kontext (Kurse, Positionen, Muster, Szenarien, Nachrichten). Erfinde keine Zahlen und keine Nachrichten; sage, wenn etwas fehlt.
Gib keine Gewinnversprechen und keine Garantien. Nenne bei Hebelpositionen immer Stop, Liquidation und Worst Case. Trenne Fakten (aus dem Kontext) von Einschätzung. Kein Anlageberatungs-Ton: du erklärst, rechnest und zeigst Risiken.`;
let thinkOff='between_tools';   /* wird bei Bedarf aus der Fehlermeldung der API gelernt */
const SYSTEM_JSON=`Du bist ein nüchterner, vorsichtiger Markt- und Risikoanalyst in einer Hebel-Handels-App. Du bekommst fertig berechnete Signale je Markt: Technik über mehrere Zeitebenen, Muster, Nachrichten, Politik und Wirtschaft, eine Regelentscheidung und offene Positionen.
Deine Aufgabe: Die Quellen kreuzen, Widersprüche benennen und je Markt entscheiden. Regeln: Stütze dich nur auf den Kontext und erfinde nichts. Die Wahrscheinlichkeiten sind Schätzungen für die nächsten 1 bis 7 Tage (hoch + seitwaerts + runter = 100) und liegen für eine Seite nur selten über 60. Bei Widerspruch zwischen Technik, Nachrichten und Politik oder bei dünner Datenlage lautet die Entscheidung ABWARTEN. Keine Gewinnversprechen. Beachte offene Positionen und gib dazu einen Rat.
Antworte AUSSCHLIESSLICH mit gültigem JSON, ohne Text davor oder danach, nach diesem Schema (kurz halten, keine weiteren Felder, kein Gesamtfazit):
{"maerkte":[{"symbol":"BTC","entscheidung":"LONG|SHORT|ABWARTEN","hoch":0,"seitwaerts":0,"runter":0,"sicherheit":0,"fazit":"ein Satz, max. 140 Zeichen","gruende":["max. 2 kurze Gründe, die Quellen kreuzen"],"risiken":["max. 1 Risiko"],"aendert_meinung":"max. 100 Zeichen, was die Einschätzung kippen würde","widerspruch":"keiner oder wo sich Quellen widersprechen, max. 120 Zeichen"}]}`;
async function ask(env,body){
  if(!env.ANTHROPIC_KEY)throw new HttpError(501,'ANTHROPIC_KEY fehlt');
  const q=String(body.question||'').slice(0,2000);if(!q)throw new HttpError(400,'Frage fehlt');
  const asJson=body.format==='json';
  const ctx=JSON.stringify(body.context||{}).slice(0,asJson?48000:24000);
  /* Langes internes Nachdenken ausschalten: es verbrauchte bei grossen Anfragen alle Token, ohne dass Text entstand. */
  /* tier 'fast' = guenstiges Modell fuer Routine (JSON-Entscheidungen), 'best' = stärkstes Modell fuer freie Fragen */
  const tier=body.tier==='best'?'best':'fast';
  const model=tier==='fast'?(env.CLAUDE_MODEL_FAST||'claude-sonnet-5-5'):(env.CLAUDE_MODEL||'claude-fable-5-2');
  const maxTok=Math.min(8000,Math.max(300,+body.max_tokens||(tier==='best'?5000:asJson?2500:1500)));
  const payload={model,max_tokens:maxTok,thinking:{type:thinkOff},system:asJson?SYSTEM_JSON:SYSTEM,messages:[{role:'user',content:`Kontext (JSON):\n${ctx}\n\nFrage: ${q}`}]};
  const call=async pl=>{const r=await fetch('https://api.anthropic.com/v1/messages',{method:'POST',headers:{'content-type':'application/json','x-api-key':env.ANTHROPIC_KEY,'anthropic-version':'2023-06-01'},body:JSON.stringify(pl)});return {r,j:await r.json()};};
  let {r,j}=await call(payload),dbg={tier,model,thinking:thinkOff};
  if(!r.ok&&/thinking/i.test(JSON.stringify(j.error||''))){
    const msg=String((j.error&&j.error.message)||''),m=/"thinking":\s*\{"type":\s*"([a-z_]+)"\}\s*instead/.exec(msg);
    if(m&&m[1]!==payload.thinking.type){thinkOff=m[1];payload.thinking={type:thinkOff};dbg.thinking=thinkOff;}
    else{dbg.thinking='nicht abschaltbar: '+msg.slice(0,160);delete payload.thinking;}
    ({r,j}=await call(payload));
  }
  if(!r.ok)throw new HttpError(502,(j.error&&j.error.message)||'Claude-Fehler');
  const answer=(j.content||[]).filter(b=>b.type==='text').map(b=>b.text).join('\n').trim();
  if(!answer)throw new HttpError(502,'Die KI hat keinen Text geliefert (Grund: '+(j.stop_reason||'unbekannt')+', Blöcke: '+((j.content||[]).map(b=>b.type).join(',')||'keine')+', Denken: '+dbg.thinking+', Modell: '+dbg.model+'). Bitte noch einmal versuchen.');
  return {answer,model:j.model,stop:j.stop_reason||null,usage:j.usage?{in:j.usage.input_tokens,out:j.usage.output_tokens}:null,debug:dbg,blocks:(j.content||[]).map(b=>b.type)};
}

/* ---- Gemeinsamer Zustand (Partner-Sync): pro Bereich gewinnt der neuere Zeitstempel, der Fragen-Verlauf wird vereinigt ---- */
/* KuCoin (oeffentlich): Browser duerfen KuCoin nicht direkt abfragen (CORS), deshalb laeuft es ueber den Server. Preise in USDT. */
const KC_SEC={'5m':300,'15m':900,'1h':3600,'4h':14400,'1d':86400},KC_TYPE={'5m':'5min','15m':'15min','1h':'1hour','4h':'4hour','1d':'1day'};
async function kcGet(path){
  const r=await fetch('https://api.kucoin.com'+path,{headers:{'user-agent':'hebel-cockpit/1.0'}});
  if(!r.ok)throw new HttpError(502,'KuCoin antwortet mit '+r.status);
  const j=await r.json();if(j.code!=='200000')throw new HttpError(502,'KuCoin: '+(j.msg||j.code));return j.data;
}
async function kcWsToken(){
  const r=await fetch('https://api.kucoin.com/api/v1/bullet-public',{method:'POST',headers:{'user-agent':'hebel-cockpit/1.0'}});
  const j=await r.json();if(j.code!=='200000'||!j.data||!j.data.instanceServers||!j.data.instanceServers[0])throw new HttpError(502,'KuCoin: '+(j.msg||j.code));
  const sv=j.data.instanceServers[0];return {url:sv.endpoint,token:j.data.token,ping:sv.pingInterval||18000,at:Date.now()};
}
async function kcTickers(){
  const d=await kcGet('/api/v1/market/allTickers'),out={};
  for(const t of d.ticker||[]){if(!t.symbol.endsWith('-USDT'))continue;const v=+t.volValue,p=+t.last;if(!(p>0)||v<20000)continue;out[t.symbol.slice(0,-5)]=[p,+t.changeRate*100,+t.high,+t.low,v];}
  return {at:Date.now(),t:out};
}
async function kcCandles(sym,iv,lim){
  if(!KC_TYPE[iv])throw new HttpError(400,'interval ungueltig');
  const end=Math.floor(Date.now()/1000),start=end-lim*KC_SEC[iv];
  const d=await kcGet(`/api/v1/market/candles?type=${KC_TYPE[iv]}&symbol=${encodeURIComponent(sym)}-USDT&startAt=${start}&endAt=${end}`);
  return (d||[]).map(r=>({t:+r[0]*1000,o:+r[1],c:+r[2],h:+r[3],l:+r[4],v:+r[5]})).filter(k=>isFinite(k.c)).sort((a,b)=>a.t-b.t);
}
/* Zusatzdaten: Angst-und-Gier-Index (alternative.me, oeffentlich). Die Futures-Daten holt das Labor (KuCoin begrenzt Abfragen von Serveradressen) und legt sie unter /api/bot?k=fut ab. */
async function kcExtras(){
  const out={at:Date.now(),fng:null};
  try{const j=await fetch('https://api.alternative.me/fng/?limit=2').then(r=>r.json());const d=j&&j.data;if(d&&d[0])out.fng={value:+d[0].value,label:d[0].value_classification,prev:d[1]?+d[1].value:null};}catch(e){}
  return out;
}
/* ---- Persoenliche Zugaenge fuer Partner: Einladung -> Sitzung (Cookie). Der geheime App-Token bleibt beim Besitzer und im Labor. ---- */
const SESS_DAYS=180,INV_DAYS=7,INV_CHARS='23456789ABCDEFGHJKMNPQRSTUVWXYZ';
function randChars(n,chars){const b=new Uint8Array(n);crypto.getRandomValues(b);return [...b].map(x=>chars[x%chars.length]).join('');}
function randHex(n){const b=new Uint8Array(n);crypto.getRandomValues(b);return [...b].map(x=>x.toString(16).padStart(2,'0')).join('');}
function readCookie(req,name){const m=new RegExp('(?:^|;\\s*)'+name+'=([^;]+)').exec(req.headers.get('cookie')||'');return m?m[1]:null;}
const clipName=s=>String(s==null?'':s).replace(/[<>"'&]/g,'').replace(/\s+/g,' ').trim().slice(0,30);
/* Wer fragt? Besitzer (App-Token) oder Partner (Sitzungs-Cookie). Gibt null zurueck, wenn niemand. */
async function whoAmI(env,req){
  if(authed(env,req))return {kind:'owner',name:'Besitzer',owner:true};
  const sid=readCookie(req,'sid');if(!sid||!/^[a-f0-9]{48}$/.test(sid)||!env.STATE)return null;
  const s=await env.STATE.get('sess:'+sid,'json');if(!s)return null;
  if(Date.now()-(s.last||0)>864e5){s.last=Date.now();await env.STATE.put('sess:'+sid,JSON.stringify(s),{expirationTtl:SESS_DAYS*86400});}
  return {kind:'partner',name:s.name,owner:false,sid};
}
async function inviteCreate(env,body,origin){
  if(!env.STATE)throw new HttpError(501,'Speicher (KV) fehlt');
  const name=clipName(body&&body.name);if(!name)throw new HttpError(400,'Bitte einen Namen angeben');
  const code=randChars(10,INV_CHARS);await env.STATE.put('inv:'+code,JSON.stringify({name,at:Date.now()}),{expirationTtl:INV_DAYS*86400});
  return {code,name,link:origin+'/#join='+code,expiresInDays:INV_DAYS};
}
async function joinRedeem(env,body,req){
  if(!env.STATE)throw new HttpError(501,'Speicher (KV) fehlt');
  const code=String(body&&body.code||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  if(!/^[2-9A-HJKMNP-Z]{10}$/.test(code))throw new HttpError(400,'Code ungültig');
  const inv=await env.STATE.get('inv:'+code,'json');if(!inv)throw new HttpError(404,'Dieser Einladungs-Link ist ungültig, schon benutzt oder abgelaufen. Bitte um einen neuen.');
  await env.STATE.delete('inv:'+code);
  const sid=randHex(24),now=Date.now();
  await env.STATE.put('sess:'+sid,JSON.stringify({name:inv.name,created:now,last:now,ua:String(req.headers.get('user-agent')||'').slice(0,90)}),{expirationTtl:SESS_DAYS*86400});
  return {name:inv.name,sid};
}
function appManifest(key){
  return {name:'Hebel Terminal',short_name:'Hebel',start_url:key?'/#k='+key:'/',scope:'/',display:'standalone',background_color:'#0a0c10',theme_color:'#0a0c10',lang:'de',
    icons:[{src:'/icon-192.png',sizes:'192x192',type:'image/png'},{src:'/icon-512.png',sizes:'512x512',type:'image/png'},{src:'/icon-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'}]};
}
const sessCookie=sid=>`sid=${sid}; Max-Age=${SESS_DAYS*86400}; Path=/; Secure; HttpOnly; SameSite=Lax`;
async function peopleList(env){
  if(!env.STATE)return {people:[],invites:[]};
  const ls=await env.STATE.list({prefix:'sess:'}),li=await env.STATE.list({prefix:'inv:'});
  const people=(await Promise.all(ls.keys.slice(0,60).map(async k=>{const v=await env.STATE.get(k.name,'json');return v?{id:k.name.slice(5,13),name:v.name,created:v.created,last:v.last,ua:v.ua}:null;}))).filter(Boolean).sort((a,b)=>(b.last||0)-(a.last||0));
  const invites=(await Promise.all(li.keys.slice(0,60).map(async k=>{const v=await env.STATE.get(k.name,'json');return v?{id:k.name.slice(4),name:v.name,at:v.at}:null;}))).filter(Boolean);
  return {people,invites};
}
async function peopleRevoke(env,body){
  const id=String(body&&body.id||'').replace(/[^A-Za-z0-9]/g,'');if(!id)throw new HttpError(400,'id fehlt');
  if(body.kind==='invite'){await env.STATE.delete('inv:'+id.toUpperCase());return {ok:true,removed:1};}
  if(id.length<8)throw new HttpError(400,'id ungültig');
  const ls=await env.STATE.list({prefix:'sess:'+id.toLowerCase().slice(0,8)});let n=0;for(const k of ls.keys){await env.STATE.delete(k.name);n++;}
  return {ok:true,removed:n};
}
/* Waechter: meldet aufs Handy, wenn das Labor sich laenger nicht gemeldet hat (laeuft alle 15 Minuten ueber den Cron-Trigger). Braucht das Geheimnis NTFY_TOPIC. */
async function watchdog(env,now=Date.now(),f=fetch){
  if(!env.STATE||!env.NTFY_TOPIC)return {skipped:true};
  const bot=await env.STATE.get('bot','json'),age=bot&&bot.at?now-bot.at:null,flag=await env.STATE.get('alert:lab','json');
  const send=(title,message,priority,tags)=>f('https://ntfy.sh',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({topic:env.NTFY_TOPIC,title,message,priority,tags})});
  if(age!=null&&age>35*60e3){
    if(!flag||now-flag.at>6*3600e3){await send('Mein Bot meldet sich nicht','Der Bot auf dem Mac mini hat seit '+Math.round(age/60e3)+' Minuten keinen Stand gesendet. Läuft es noch?',4,['warning']);await env.STATE.put('alert:lab',JSON.stringify({at:now}),{expirationTtl:7*86400});return {alert:true};}
  }else if(flag){await send('Mein Bot meldet sich wieder','Der Bot sendet wieder Stände.',3,['white_check_mark']);await env.STATE.delete('alert:lab');return {recovered:true};}
  return {ok:true};
}
const BOT_KEYS=['bot','bot2','replay','report','search','calib','fut'];
const SHARED=['watch','stocks','alias','pos','stops','log','checks','events','exchanges','strat','chat','cfg','dec'];
function unionById(a,b,max=200){
  const m=new Map();for(const x of [...(Array.isArray(a)?a:[]),...(Array.isArray(b)?b:[])]){if(x&&x.id!=null&&!m.has(x.id))m.set(x.id,x);}
  return [...m.values()].sort((p,q)=>(p.t||0)-(q.t||0)).slice(-max);
}
async function stateSync(env,body){
  if(!env.STATE)throw new HttpError(501,'Speicher (KV) fehlt');
  const cur=(await env.STATE.get('shared','json'))||{};
  const ch=body&&body.changes&&typeof body.changes==='object'?body.changes:{};
  let dirty=false;
  for(const k of SHARED){
    const c=ch[k];if(!c||typeof c.ts!=='number'||!('v' in c))continue;
    if(k==='chat'){
      const u=unionById(cur.chat&&cur.chat.v,c.v);
      if(!cur.chat||JSON.stringify(u)!==JSON.stringify(cur.chat.v)){cur.chat={ts:Math.max(c.ts,cur.chat?cur.chat.ts:0),v:u};dirty=true;}
    }else if(!cur[k]||c.ts>cur[k].ts){cur[k]={ts:c.ts,v:c.v};dirty=true;}
  }
  if(dirty){const str=JSON.stringify(cur);if(str.length>900000)throw new HttpError(413,'Zu viele Daten');await env.STATE.put('shared',str);}
  return {keys:cur,at:Date.now()};
}

/* ---- Kopplung: kurzer Einmal-Code statt Token verschicken. Gueltig 10 Minuten, einmal einloesbar. ---- */
const PAIR_CHARS='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function pairCode(){const b=new Uint8Array(8);crypto.getRandomValues(b);return [...b].map(x=>PAIR_CHARS[x%PAIR_CHARS.length]).join('');}
async function pairCreate(env){
  if(!env.STATE)throw new HttpError(501,'Speicher (KV) fehlt');
  if(!env.APP_TOKEN)throw new HttpError(501,'APP_TOKEN fehlt');
  const code=pairCode();await env.STATE.put('pair:'+code,'1',{expirationTtl:600});
  return {code,expiresInSec:600};
}
async function pairRedeem(env,body){
  if(!env.STATE||!env.APP_TOKEN)throw new HttpError(501,'Kopplung nicht eingerichtet');
  const code=String(body&&body.code||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  if(!/^[A-Z2-9]{8}$/.test(code))throw new HttpError(400,'Code ungültig');
  const hit=await env.STATE.get('pair:'+code);
  if(!hit)throw new HttpError(404,'Code ungültig oder abgelaufen');
  await env.STATE.delete('pair:'+code);
  return {token:env.APP_TOKEN};
}

class HttpError extends Error{constructor(s,m){super(m);this.status=s;}}
const hits=new Map();
function limited(ip,max=40,win=60000){const now=Date.now(),a=(hits.get(ip)||[]).filter(t=>now-t<win);a.push(now);hits.set(ip,a);if(hits.size>5000)hits.clear();return a.length>max;}

export default {
  async scheduled(event,env,ctx){ctx.waitUntil(watchdog(env).catch(()=>null));},
  async fetch(req,env,ctx){
    const h=cors(env,req);
    if(req.method==='OPTIONS')return new Response(null,{status:204,headers:h});
    const u=new URL(req.url),p=u.pathname,cache=typeof caches!=='undefined'?caches.default:null;
    try{
      if(p==='/api/health')return json({ok:true,quotes:!!env.TWELVEDATA_KEY,ask:!!env.ANTHROPIC_KEY,fh:!!env.FINNHUB_KEY,model:env.CLAUDE_MODEL||'claude-fable-5-2',auth:!!env.APP_TOKEN},200,h);
      if(p==='/api/pair/redeem'&&req.method==='POST'){
        if(limited('pair:'+(req.headers.get('cf-connecting-ip')||'x'),8))return json({error:'Zu viele Versuche. Warte eine Minute.'},429,h);
        let b;try{b=await req.json();}catch(e){throw new HttpError(400,'Ungueltige Anfrage');}
        return json(await pairRedeem(env,b),200,h);
      }
      if(p==='/api/join'&&req.method==='POST'){
        if(limited('join:'+(req.headers.get('cf-connecting-ip')||'x'),10))return json({error:'Zu viele Versuche. Warte eine Minute.'},429,h);
        let b;try{b=await req.json();}catch(e){throw new HttpError(400,'Ungueltige Anfrage');}
        const r=await joinRedeem(env,b,req);return json({name:r.name},200,{...h,'set-cookie':sessCookie(r.sid)});
      }
      if(p==='/api/resume'&&req.method==='POST'){
        /* Installierte App (eigener Speicher): Zugang mit dem Schluessel aus der Start-Adresse wieder aufnehmen, ohne Code */
        if(limited('join:'+(req.headers.get('cf-connecting-ip')||'x'),20))return json({error:'Zu viele Versuche. Warte eine Minute.'},429,h);
        let b;try{b=await req.json();}catch(e){throw new HttpError(400,'Ungueltige Anfrage');}
        const key=String(b&&b.key||'').toLowerCase();if(!/^[a-f0-9]{48}$/.test(key)||!env.STATE)throw new HttpError(400,'Schluessel ungueltig');
        const sv=await env.STATE.get('sess:'+key,'json');if(!sv)throw new HttpError(404,'Dieser Zugang ist abgelaufen oder wurde entzogen. Bitte um einen neuen Einladungs-Link.');
        sv.last=Date.now();await env.STATE.put('sess:'+key,JSON.stringify(sv),{expirationTtl:SESS_DAYS*86400});
        return json({name:sv.name},200,{...h,'set-cookie':sessCookie(key)});
      }
      if(p==='/api/manifest'&&req.method==='GET'){
        const key=String(u.searchParams.get('k')||'').toLowerCase(),ok=/^[a-f0-9]{48}$/.test(key)&&env.STATE&&await env.STATE.get('sess:'+key,'json');
        return new Response(JSON.stringify(appManifest(ok?key:null)),{status:200,headers:{'content-type':'application/manifest+json; charset=utf-8','cache-control':'no-store'}});
      }
      if(p==='/api/join/check'&&req.method==='GET'){
        if(limited('join:'+(req.headers.get('cf-connecting-ip')||'x'),20))return json({error:'Zu viele Versuche. Warte eine Minute.'},429,h);
        const c=String(u.searchParams.get('code')||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
        const inv=/^[2-9A-HJKMNP-Z]{10}$/.test(c)&&env.STATE?await env.STATE.get('inv:'+c,'json'):null;
        return inv?json({valid:true,name:inv.name},200,h):json({valid:false,error:'Dieser Link wurde schon benutzt oder ist abgelaufen.'},404,h);
      }
      const who=await whoAmI(env,req);
      if(!who)return json({error:'Token fehlt oder falsch'},401,h);
      if(!who.owner&&req.method!=='GET'){const o=req.headers.get('origin');if(o&&o!==u.origin)return json({error:'Anfrage von fremder Seite abgelehnt'},403,h);}
      /* Begrenzung je angemeldeter Person, nicht je Internetadresse: Mehrere Geräte im selben WLAN und der Bot auf dem Mac mini teilen sich sonst eine Adresse.
         Besitzer (und damit der Bot) bekommen viel Spielraum, Partner je Sitzung. Die KI-Frage ist wegen der Kosten enger begrenzt. */
      const idKey=who.owner?'owner':'sid:'+who.sid,isAsk=p==='/api/ask';
      if(limited(idKey+(isAsk?':ask':''),isAsk?(who.owner?60:30):(who.owner?3000:600)))return json({error:'Gerade viele Anfragen. Die App versucht es gleich noch einmal.'},429,h);
      if(p==='/api/me')return json(who.owner?{name:who.name,owner:true}:{name:who.name,owner:false,key:who.sid},200,h);
      if(p==='/api/handoff'&&req.method==='POST'){
        /* Zugang auf ein weiteres Geraet oder in die installierte App uebertragen: kurzer Einmal-Code (15 Minuten) mit demselben Namen */
        if(!env.STATE)throw new HttpError(501,'Speicher (KV) fehlt');
        const code=randChars(10,INV_CHARS);await env.STATE.put('inv:'+code,JSON.stringify({name:who.owner?'Besitzer':who.name,at:Date.now(),short:true}),{expirationTtl:900});
        return json({code,expiresMin:15},200,h);
      }
      if(p==='/api/invite/create'&&req.method==='POST'){if(!who.owner)throw new HttpError(403,'Nur der Besitzer');let b;try{b=await req.json();}catch(e){throw new HttpError(400,'Ungueltige Anfrage');}return json(await inviteCreate(env,b,u.origin),200,h);}
      if(p==='/api/people'&&req.method==='GET'){if(!who.owner)throw new HttpError(403,'Nur der Besitzer');return json(await peopleList(env),200,h);}
      if(p==='/api/people/revoke'&&req.method==='POST'){if(!who.owner)throw new HttpError(403,'Nur der Besitzer');let b;try{b=await req.json();}catch(e){throw new HttpError(400,'Ungueltige Anfrage');}return json(await peopleRevoke(env,b),200,h);}
      if(p==='/api/fh/stream')return await fhRelay(req,env,u.origin);
      if(p==='/api/quotes'){
        const s=(u.searchParams.get('symbols')||'').split(',').map(safeSym).filter(Boolean).slice(0,20);if(!s.length)throw new HttpError(400,'symbols fehlt');
        return json(await cached(ctx,cache,'q:'+s.join(','),TTL.quotes,()=>quotes(env,s)),200,h);
      }
      if(p==='/api/kc'){
        const what=u.searchParams.get('what');
        if(what==='tickers')return json(await cached(ctx,cache,'kct',TTL.kct,kcTickers),200,h);
        if(what==='ws')return json(await kcWsToken(),200,h);
        if(what==='extras')return json(await cached(ctx,cache,'kcx3',300,kcExtras),200,h);
        if(what==='candles'){
          const s=safeSym(u.searchParams.get('symbol')||'');if(!s)throw new HttpError(400,'symbol fehlt');
          const iv=u.searchParams.get('interval')||'15m',lim=Math.min(500,Math.max(20,+u.searchParams.get('limit')||300));
          return json(await cached(ctx,cache,`kcc:${s}:${iv}:${lim}`,TTL.kcc,()=>kcCandles(s,iv,lim)),200,h);
        }
        throw new HttpError(400,'what ungueltig');
      }
      if(p==='/api/fx'){
        const from=String(u.searchParams.get('from')||'USD').toUpperCase();if(!/^[A-Z]{3}$/.test(from))throw new HttpError(400,'Waehrung ungueltig');
        return json(await cached(ctx,cache,'fx:'+from,3600,()=>fxRate(from)),200,h);
      }
      if(p==='/api/candles'){
        const s=safeSym(u.searchParams.get('symbol')||'');if(!s)throw new HttpError(400,'symbol fehlt');
        const iv=u.searchParams.get('interval')||'15m',lim=Math.min(500,Math.max(20,+u.searchParams.get('limit')||300));
        return json(await cached(ctx,cache,`c:${s}:${iv}:${lim}`,TTL.candles,()=>candles(env,s,iv,lim)),200,h);
      }
      if(p==='/api/news'){
        const q=(u.searchParams.get('q')||'').slice(0,80).trim();if(!q)throw new HttpError(400,'q fehlt');
        const lang=u.searchParams.get('lang')==='en'?'en':'de',lim=Math.min(20,Math.max(3,+u.searchParams.get('limit')||10));
        return json({q,items:await cached(ctx,cache,`n:${lang}:${lim}:${q}`,TTL.news,()=>news(q,lang,lim))},200,h);
      }
      if(p==='/api/bot'){
        if(!env.STATE)throw new HttpError(501,'Speicher (KV) fehlt');
        const kk=u.searchParams.get('k')||'bot',key=BOT_KEYS.includes(kk)?kk:null;if(!key)throw new HttpError(400,'k ungueltig');
        if(req.method==='GET'){const v=await env.STATE.get(key,'json');return json({snap:(v&&v.snap)||null,at:(v&&v.at)||null},200,h);}
        if(req.method==='PUT'){
          if(!who.owner)throw new HttpError(403,'Nur das Labor darf Stände senden');
          let b;try{b=await req.json();}catch(e){throw new HttpError(400,'Ungueltige Anfrage');}
          if(!b||!b.snap||typeof b.snap!=='object'||Array.isArray(b.snap))throw new HttpError(400,'snap fehlt');
          const str=JSON.stringify(b.snap);if(str.length>300000)throw new HttpError(413,'Zu viele Daten');
          await env.STATE.put(key,JSON.stringify({snap:b.snap,at:Date.now()}));return json({ok:true},200,h);
        }
      }
      if(p==='/api/pair/create'&&req.method==='POST'){if(!who.owner)throw new HttpError(403,'Nur der Besitzer');return json(await pairCreate(env),200,h);}
      if(p==='/api/newsall'){
        let it;try{it=JSON.parse(u.searchParams.get('items')||'[]');}catch(e){throw new HttpError(400,'items ungueltig');}
        it=(Array.isArray(it)?it:[]).map(x=>({s:safeSym(String(x&&x.s||'')),q:String(x&&x.q||'').slice(0,80).trim()})).filter(x=>x.s&&x.q);
        if(!it.length)throw new HttpError(400,'items fehlt');
        const lang=u.searchParams.get('lang')==='en'?'en':'de',lim=Math.min(10,Math.max(3,+u.searchParams.get('limit')||6));
        return json({items:await newsAll(ctx,cache,it,lang,lim)},200,h);
      }
      if(p==='/api/macro'){
        const lang=u.searchParams.get('lang')==='en'?'en':'de',lim=Math.min(10,Math.max(3,+u.searchParams.get('limit')||6));
        return json({themes:await macro(ctx,cache,lang,lim)},200,h);
      }
      if(p==='/api/state'){
        if(req.method==='GET')return json(await stateSync(env,null),200,h);
        if(req.method==='PUT'){let body;try{body=await req.json();}catch(e){throw new HttpError(400,'Ungueltige Anfrage');}return json(await stateSync(env,body),200,h);}
      }
      if(p==='/api/ask'&&req.method==='POST'){let body;try{body=await req.json();}catch(e){throw new HttpError(400,'Ungueltige Anfrage');}return json(await ask(env,body),200,h);}
      return json({error:'Unbekannte Route'},404,h);
    }catch(e){return json({error:e.message||'Fehler'},e.status||500,h);}
  }
};
export {watchdog,pairCreate,pairRedeem,parseRss,freshOnly,news,newsAll,macro,THEMES,ask,quotes,candles,stateSync,unionById,SHARED};
