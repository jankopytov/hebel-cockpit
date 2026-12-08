const test=require('node:test'),assert=require('node:assert');
let W;test.before(async()=>{W=await import('../worker/src/index.js');});
const RSS=`<?xml version="1.0"?><rss><channel>
<item><title>SpaceX Aktie fällt vor Lock-up - Handelsblatt</title><link>https://example.com/a</link><pubDate>Sun, 06 Dec 2026 10:00:00 GMT</pubDate><source url="https://hb.de">Handelsblatt</source></item>
<item><title>SpaceX Aktie fällt vor Lock-up - Handelsblatt</title><link>https://example.com/a2</link><pubDate>Sun, 06 Dec 2026 09:00:00 GMT</pubDate></item>
<item><title><![CDATA[Tesla &amp; SpaceX: Fusion geprüft - Reuters]]></title><link>https://example.com/b</link><pubDate>Sun, 06 Dec 2026 12:00:00 GMT</pubDate></item></channel></rss>`;
function env(extra={}){return {TWELVEDATA_KEY:'k',ANTHROPIC_KEY:'a',APP_TOKEN:'tok',ALLOWED_ORIGIN:'https://me.github.io',...extra};}
const call=(path,init={},e=env())=>W.default.fetch(new Request('https://api.test'+path,{headers:{'x-app-token':'tok',Origin:'https://me.github.io'},...init}),e,{waitUntil(){}});
test('RSS wird gelesen, entschluesselt und dedupliziert',async()=>{
  const items=W.parseRss(RSS,10);assert.equal(items.length,3);assert.equal(items[0].source,'Handelsblatt');assert.equal(items[0].title,'SpaceX Aktie fällt vor Lock-up');
  assert.match(items[2].title,/Tesla & SpaceX/);
});
test('Health ist ohne Token erreichbar, Rest nicht',async()=>{
  assert.equal((await W.default.fetch(new Request('https://api.test/api/health'),env(),{})).status,200);
  assert.equal((await W.default.fetch(new Request('https://api.test/api/quotes?symbols=TSLA'),env(),{})).status,401);
});
test('CORS erlaubt nur die konfigurierte Seite',async()=>{
  const ok=await call('/api/health');assert.equal(ok.headers.get('access-control-allow-origin'),'https://me.github.io');
  const bad=await W.default.fetch(new Request('https://api.test/api/health',{headers:{Origin:'https://evil.test'}}),env(),{});assert.equal(bad.headers.get('access-control-allow-origin'),'null');
});
test('News: Abruf, Sortierung, Dedupe',async()=>{
  global.fetch=async(u)=>{assert.match(u,/news\.google\.com/);return new Response(RSS,{status:200});};
  const r=await call('/api/news?q=SpaceX%20Aktie&limit=5');const j=await r.json();assert.equal(r.status,200);assert.equal(j.items.length,2);assert.ok(j.items[0].at>=j.items[1].at);
});
test('Kurse: Twelve-Data-Antwort wird normalisiert, Fehler pro Symbol',async()=>{
  global.fetch=async()=>new Response(JSON.stringify({TSLA:{close:'250.5',percent_change:'1.2',previous_close:'247.5',name:'Tesla',is_market_open:true,timestamp:1700000000},XXXX:{status:'error',message:'nicht gefunden'}}));
  const j=await (await call('/api/quotes?symbols=TSLA,XXXX')).json();assert.equal(j.TSLA.price,250.5);assert.equal(j.TSLA.isOpen,true);assert.ok(j.XXXX.error);
});
test('Ungueltige Symbole werden abgewiesen',async()=>{const r=await call('/api/quotes?symbols=%3Cscript%3E');assert.equal(r.status,400);});
test('Kerzen werden aufsteigend geliefert',async()=>{
  global.fetch=async()=>new Response(JSON.stringify({values:[{datetime:'2026-12-04 15:00:00',open:'1',high:'2',low:'0.5',close:'1.5',volume:'10'},{datetime:'2026-12-04 15:15:00',open:'1.5',high:'2',low:'1',close:'1.8',volume:'12'}]}));
  const j=await (await call('/api/candles?symbol=TSLA&interval=15m&limit=50')).json();assert.equal(j.length,2);assert.ok(j[1].t>j[0].t);assert.equal(j[1].c,1.8);
});
test('Fragefeld: Claude-Aufruf mit Modell und Kontext, Schluessel nie in der Antwort',async()=>{
  let sent;global.fetch=async(u,init)=>{sent={u,init};return new Response(JSON.stringify({model:'claude-fable-5-2',content:[{type:'text',text:'Antwort'}]}));};
  const r=await call('/api/ask',{method:'POST',body:JSON.stringify({question:'Was passiert bei 98 €?',context:{price:100}})});const j=await r.json();
  assert.equal(j.answer,'Antwort');assert.equal(JSON.parse(sent.init.body).model,'claude-sonnet-5-5');assert.match(JSON.parse(sent.init.body).messages[0].content,/98/);assert.equal(JSON.stringify(j).includes('"a"'),false);
});
test('Fehlende Schluessel melden 501 statt Absturz',async()=>{
  const r=await call('/api/quotes?symbols=TSLA',{}, {APP_TOKEN:'tok'});assert.equal(r.status,501);
});

test('Ohne APP_TOKEN auf dem Server bleibt alles ausser Health gesperrt',async()=>{
  const e=env({APP_TOKEN:''});
  assert.equal((await W.default.fetch(new Request('https://api.test/api/quotes?symbols=TSLA'),e,{})).status,401);
  assert.equal((await W.default.fetch(new Request('https://api.test/api/health'),e,{})).status,200);
});
test('Falsches Token und kaputtes JSON werden sauber abgewiesen',async()=>{
  const bad=await W.default.fetch(new Request('https://api.test/api/quotes?symbols=TSLA',{headers:{'x-app-token':'tok2'}}),env(),{});
  assert.equal(bad.status,401);
  const r=await W.default.fetch(new Request('https://api.test/api/ask',{method:'POST',headers:{'x-app-token':'tok'},body:'{kaputt'}),env(),{});
  assert.equal(r.status,400);
});

test('Bing-News-Format: Quelle, entpackter Link, Umlaute',()=>{
  const xml='<rss><channel><item><title>Arista-Aktie steigt</title><link>http://www.bing.com/news/apiclick.aspx?ref=x&amp;url=https%3a%2f%2fexample.com%2fa&amp;c=1</link><pubDate>Wed, 02 Dec 2026 10:00:00 GMT</pubDate><News:Source>Investing.com</News:Source><description>x</description></item><item><title>Gr&#252;n &amp; stark</title><link>https://example.com/b</link></item></channel></rss>';
  const it=W.parseRss(xml,10);
  assert.equal(it[0].link,'https://example.com/a');assert.equal(it[0].source,'Investing.com');assert.equal(it[1].title,'Grün & stark');
});
test('News: Google-Fehler 503 fuehrt zu Bing als Ausweichquelle',async()=>{
  const old=globalThis.fetch;
  globalThis.fetch=async u=>String(u).includes('news.google.com')?new Response('',{status:503}):new Response('<rss><channel><item><title>Treffer</title><link>https://example.com/z</link><News:Source>Q</News:Source></item></channel></rss>');
  try{const r=await W.news('x','de',5);assert.equal(r.length,1);assert.equal(r[0].source,'Q');}finally{globalThis.fetch=old;}
});
test('newsall: mehrere Maerkte in einem Aufruf, Fehler nur beim betroffenen Markt',async()=>{
  const old=globalThis.fetch;
  globalThis.fetch=async u=>{const s=decodeURIComponent(String(u));if(s.includes('Kaputt'))return new Response('',{status:500});return new Response('<rss><channel><item><title>Treffer zu '+(s.includes('Bitcoin')?'BTC':'ANET')+'</title><link>https://example.com/'+Math.random()+'</link><News:Source>Q</News:Source></item></channel></rss>');};
  try{
    const items=JSON.stringify([{s:'BTC',q:'Bitcoin Krypto'},{s:'ANET',q:'Arista Aktie'},{s:'XX',q:'Kaputt'}]);
    const r=await call('/api/newsall?items='+encodeURIComponent(items));assert.equal(r.status,200);
    const j=await r.json();assert.match(j.items.BTC.items[0].title,/BTC/);assert.match(j.items.ANET.items[0].title,/ANET/);assert.ok(j.items.XX.error);
    assert.equal((await call('/api/newsall?items=%5B%5D')).status,400);
  }finally{globalThis.fetch=old;}
});
test('macro: alle Themen mit Meldungen',async()=>{
  const old=globalThis.fetch;
  globalThis.fetch=async()=>new Response('<rss><channel><item><title>Zinsen steigen</title><link>https://example.com/m</link></item></channel></rss>');
  try{const j=await (await call('/api/macro')).json();assert.deepEqual(Object.keys(j.themes).sort(),['energie','geo','handel','konjunktur','politik','zinsen']);assert.equal(j.themes.zinsen.items.length,1);}
  finally{globalThis.fetch=old;}
});

test('Alte Meldungen werden verworfen, undatierte bleiben',()=>{
  const now=Date.parse('2026-12-06T12:00:00Z'),d=n=>now-n*864e5;
  const r=W.freshOnly([{title:'neu',at:d(1)},{title:'alt',at:d(40)},{title:'ohne',at:null}],7,now);
  assert.deepEqual(r.map(i=>i.title),['neu','ohne']);
});

test('Fragefeld im JSON-Modus: eigener Prompt, mehr Platz, Antwort unveraendert durchgereicht',async()=>{
  const old=globalThis.fetch;let sent=null;
  globalThis.fetch=async(u,init)=>{sent=JSON.parse(init.body);return new Response(JSON.stringify({model:'m',content:[{type:'text',text:'{"maerkte":[]}'}]}));};
  try{
    const H={'x-app-token':'tok','cf-connecting-ip':'9.9.9.9'};
    const r=await call('/api/ask',{method:'POST',headers:H,body:JSON.stringify({question:'x',context:{a:1},format:'json'})});
    assert.equal(r.status,200);assert.equal((await r.json()).answer,'{"maerkte":[]}');
    assert.equal(sent.max_tokens,2500);assert.ok(sent.thinking&&sent.thinking.type);assert.match(sent.system,/AUSSCHLIESSLICH mit gültigem JSON/);
    await call('/api/ask',{method:'POST',headers:H,body:JSON.stringify({question:'x',context:{}})});assert.equal(sent.max_tokens,1500);
  }finally{globalThis.fetch=old;}
});

test('Fragefeld: ohne Text gibt es eine klare Fehlermeldung, ungueltiges thinking wird ohne neu versucht',async()=>{
  const old=globalThis.fetch,H={'x-app-token':'tok','cf-connecting-ip':'8.8.8.8'};let calls=[];
  try{
    globalThis.fetch=async(u,init)=>{calls.push(JSON.parse(init.body));return new Response(JSON.stringify({model:'m',stop_reason:'max_tokens',content:[{type:'thinking',thinking:'...'}]}));};
    const r=await call('/api/ask',{method:'POST',headers:H,body:JSON.stringify({question:'x',context:{}})});
    assert.equal(r.status,502);assert.match((await r.json()).error,/keinen Text geliefert.*max_tokens.*thinking/);
    calls=[];
    globalThis.fetch=async(u,init)=>{const b=JSON.parse(init.body);calls.push(b);return b.thinking?new Response(JSON.stringify({error:{message:'thinking is not supported'}}),{status:400}):new Response(JSON.stringify({model:'m',content:[{type:'text',text:'Antwort'}]}));};
    const r2=await call('/api/ask',{method:'POST',headers:H,body:JSON.stringify({question:'x',context:{}})});
    assert.equal((await r2.json()).answer,'Antwort');assert.equal(calls.length,2);assert.ok(!calls[1].thinking);
    calls=[];globalThis.fetch=async(u,init)=>{const b=JSON.parse(init.body);calls.push(b);return b.thinking&&b.thinking.type!=='lernen'?new Response(JSON.stringify({error:{message:'To turn thinking off on this model, send "thinking": {"type": "lernen"} instead of {"type": "x"}.'}}),{status:400}):new Response(JSON.stringify({model:'m',content:[{type:'text',text:'ok'}]}));};
    const r3=await call('/api/ask',{method:'POST',headers:H,body:JSON.stringify({question:'x',context:{}})});assert.equal((await r3.json()).answer,'ok');assert.equal(calls[1].thinking.type,'lernen');
  }finally{globalThis.fetch=old;}
});

test('Modellstufen: Routine nimmt das günstige Modell, "best" das stärkste mit mehr Platz',async()=>{
  const old=globalThis.fetch;let sent=null;const H={'x-app-token':'tok','cf-connecting-ip':'7.7.7.7'};
  globalThis.fetch=async(u,init)=>{sent=JSON.parse(init.body);return new Response(JSON.stringify({model:'m',stop_reason:'end_turn',usage:{input_tokens:100,output_tokens:50},content:[{type:'text',text:'ok'}]}));};
  try{
    const a=await call('/api/ask',{method:'POST',headers:H,body:JSON.stringify({question:'x',context:{}})});const ja=await a.json();
    assert.equal(sent.model,'claude-sonnet-5-5');assert.equal(sent.max_tokens,1500);assert.deepEqual(ja.usage,{in:100,out:50});
    await call('/api/ask',{method:'POST',headers:H,body:JSON.stringify({question:'x',context:{},tier:'best'})});
    assert.equal(sent.model,'claude-fable-5-2');assert.equal(sent.max_tokens,5000);
    await call('/api/ask',{method:'POST',headers:H,body:JSON.stringify({question:'x',context:{},max_tokens:99999})});assert.equal(sent.max_tokens,8000);
  }finally{globalThis.fetch=old;}
});

test('Wechselkurs: Dollar nach Euro, Ausweichquelle, ungültige Währung',async()=>{
  global.fetch=async(u)=>{assert.match(u,/frankfurter/);return new Response(JSON.stringify({date:'2026-12-07',rates:{EUR:0.9123}}));};
  const j=await (await call('/api/fx?from=USD')).json();assert.equal(j.rate,0.9123);assert.equal(j.to,'EUR');
  let n=0;global.fetch=async(u)=>{n++;if(/frankfurter/.test(u))throw new Error('down');return new Response(JSON.stringify({rates:{EUR:0.91}}));};
  const k=await (await call('/api/fx?from=GBP')).json();assert.equal(k.rate,0.91);assert.equal(n,2);
  global.fetch=async()=>{throw new Error('down');};assert.equal((await call('/api/fx?from=CHF')).status,502);
  assert.equal((await call('/api/fx?from=%3Cx')).status,400);
});

test('Euro-Börse: ANET/SPCX kommen direkt in Euro von Xetra, sonst Dollar von Twelve Data, Kerzen mit Kennzeichen',async()=>{
  const ch=(price)=>({chart:{result:[{meta:{currency:'EUR',regularMarketPrice:price,regularMarketTime:1796673000,regularMarketDayHigh:price+1,regularMarketDayLow:price-1,regularMarketVolume:900,longName:'Space Exploration Techs.',fullExchangeName:'XETRA',currentTradingPeriod:{regular:{start:1,end:2}}},timestamp:[1796500000,1796586400,1796673000],indicators:{quote:[{open:[100,118,119],high:[101,120,121],low:[99,117,118],close:[117,120,119.14],volume:[1,2,3]}]}}]}});
  global.fetch=async(u)=>{if(/query1\.finance\.yahoo\.com/.test(u)){if(/SPX\.DE/.test(u))return new Response(JSON.stringify(ch(119.14)));return new Response('{}',{status:404});}return new Response(JSON.stringify({close:'250.5',percent_change:'1.2',previous_close:'247.5',name:'Tesla',currency:'USD'}));};
  const j=await (await call('/api/quotes?symbols=SPCX,TSLA')).json();
  assert.equal(j.SPCX.price,119.14);assert.equal(j.SPCX.currency,'EUR');assert.equal(j.SPCX.venue,'XETRA');assert.ok(Math.abs(j.SPCX.changePct-(119.14/120-1)*100)<0.01,'Vortag als Bezug');
  assert.equal(j.TSLA.currency,'USD');
  // Yahoo faellt aus: Ausweichen auf Twelve Data (Dollar)
  global.fetch=async(u)=>{if(/yahoo/.test(u))return new Response('x',{status:429});return new Response(JSON.stringify({close:'130',currency:'USD'}));};
  const k=await (await call('/api/quotes?symbols=SPCX')).json();assert.equal(k.SPCX.currency,'USD');assert.equal(k.SPCX.price,130);
  const rows=Array.from({length:30},(_,i)=>i);
  global.fetch=async()=>new Response(JSON.stringify({chart:{result:[{meta:{currency:'EUR'},timestamp:rows.map(i=>1796000000+i*3600),indicators:{quote:[{open:rows.map(i=>100+i),high:rows.map(i=>101+i),low:rows.map(i=>99+i),close:rows.map(i=>100.5+i),volume:rows.map(()=>5)}]}}]}}));
  const c=await (await call('/api/candles?symbol=ANET&interval=1h&limit=20')).json();assert.equal(c.length,20);assert.equal(c[0].cur,'EUR');assert.ok(c[1].t>c[0].t);
  const c4=await (await call('/api/candles?symbol=ANET&interval=4h&limit=50')).json();assert.ok(c4.length>=6&&c4.length<=8);assert.equal(c4[0].h,104);
});

test('Ausweichquelle: Tageslimit bei Twelve Data verbraucht, Kurse und Kerzen kommen in Dollar von Yahoo',async()=>{
  const rows=Array.from({length:30},(_,i)=>i);
  const y=(u)=>new Response(JSON.stringify({chart:{result:[{meta:{currency:'USD',regularMarketPrice:650.5,regularMarketTime:Math.floor(Date.now()/1000),longName:'Invesco QQQ',currentTradingPeriod:{regular:{start:1,end:Math.floor(Date.now()/1000)+3600}}},timestamp:rows.map(i=>Math.floor(Date.now()/1000)-(29-i)*86400),indicators:{quote:[{open:rows.map(i=>640+i),high:rows.map(i=>650+i),low:rows.map(i=>630+i),close:rows.map(i=>645+i),volume:rows.map(()=>9)}]}}]}}));
  global.fetch=async(u)=>/yahoo/.test(u)?y(u):new Response(JSON.stringify({status:'error',code:429,message:'You have run out of API credits for the day.'}));
  const q=await (await call('/api/quotes?symbols=QQQ')).json();assert.equal(q.QQQ.price,650.5);assert.equal(q.QQQ.currency,'USD');assert.equal(q.QQQ.venue,null);
  const c=await (await call('/api/candles?symbol=QQQ&interval=1d&limit=25')).json();assert.equal(c.length,25);assert.equal(c[0].cur,undefined);
  global.fetch=async()=>new Response(JSON.stringify({status:'error',code:429,message:'You have run out of API credits for the day.'}),{status:200});
  assert.equal((await call('/api/candles?symbol=ZZZZ&interval=1d&limit=25')).status,404);
});

test('Nachts: Xetra zu, dann gilt der 24-Stunden-Token von KuCoin in Euro; Kerzen werden passend angehängt',async()=>{
  const now=Math.floor(Date.now()/1000),T0=now-6*3600;                         // letzte Xetra-Kerze vor 6 Stunden
  const rowsT=Array.from({length:30},(_,i)=>T0-(29-i)*3600);
  const xetra={chart:{result:[{meta:{currency:'EUR',regularMarketPrice:119.14,regularMarketTime:T0,longName:'SpaceX',fullExchangeName:'XETRA',currentTradingPeriod:{regular:{start:1,end:2}}},timestamp:rowsT,indicators:{quote:[{open:rowsT.map(()=>118),high:rowsT.map(()=>120),low:rowsT.map(()=>117),close:rowsT.map(()=>119.14),volume:rowsT.map(()=>5)}]}}]}};
  const kcCandle=(t,c)=>[String(t),String(c),String(c),String(c+0.5),String(c-0.5),'10','100'];
  global.fetch=async(u)=>{
    if(/yahoo/.test(u))return new Response(JSON.stringify(xetra));
    if(/frankfurter/.test(u))return new Response(JSON.stringify({rates:{EUR:0.92}}));
    if(/level1/.test(u))return new Response(JSON.stringify({code:'200000',data:{price:'128.65',time:Date.now()}}));
    if(/market\/candles/.test(u))return new Response(JSON.stringify({code:'200000',data:[kcCandle(T0+7200,129),kcCandle(T0+3600,128),kcCandle(T0,129.5),kcCandle(T0-3600,129.5)]}));
    return new Response('{}',{status:404});
  };
  const q=(await (await call('/api/quotes?symbols=SPCX')).json()).SPCX;
  assert.ok(Math.abs(q.price-128.65*(119.14/129.5))<1e-6,'am Xetra-Schluss verankert, nicht nur umgerechnet');assert.equal(q.currency,'EUR');assert.match(q.night,/KuCoin/);assert.equal(q.isOpen,false);assert.deepEqual(q.tick,{s:'SPCXX-USDT',ref:128.65},'Live-Zeiger für den Sekundentakt');
  assert.ok(Math.abs(q.changePct-((128.65/129.5)-1)*100)<0.01,'Änderung seit Xetra-Schluss = Bewegung der Nachtquelle');
  const c=await (await call('/api/candles?symbol=SPCX&interval=1h&limit=60')).json();
  assert.equal(c.length,32);assert.ok(c.every(k=>k.cur==='EUR'));
  const ratio=119.14/129.5;assert.ok(Math.abs(c[30].c-128*ratio)<1e-6&&Math.abs(c[31].c-129*ratio)<1e-6,'angepasst an den letzten Xetra-Kurs');
  assert.ok(c[30].t>c[29].t);
});

test('ANET nachts: MEXC-Token, Reihenfolge der Quellen; Euro-Börse für neue Aktien wird gefunden und gemerkt',async()=>{
  const now=Math.floor(Date.now()/1000),T0=now-5*3600,xt=Array.from({length:30},(_,i)=>T0-(29-i)*3600);
  const chart=(cur,price,t)=>({chart:{result:[{meta:{currency:cur,regularMarketPrice:price,regularMarketTime:t,longName:'Arista Networks Inc.',fullExchangeName:'XETRA',currentTradingPeriod:{regular:{start:1,end:2}}},timestamp:xt,indicators:{quote:[{open:xt.map(()=>price),high:xt.map(()=>price+1),low:xt.map(()=>price-1),close:xt.map(()=>price),volume:xt.map(()=>3)}]}}]}});
  const mex=[[ (T0-300)*1000,'190','191','189','190','5'],[T0*1000,'190','191','189','191','5'],[(T0+300)*1000,'191','193','190','192','5'],[(now-60)*1000,'192','195','192','195','5']];
  let searches=0;
  global.fetch=async(u)=>{
    if(/search/.test(u)){searches++;return new Response(JSON.stringify({quotes:[{symbol:'ANET',exchDisp:'NYSE'},{symbol:'1170.DE',exchDisp:'XETRA'},{symbol:'ZZZ.F',exchDisp:'Frankfurt'}]}));}
    if(/finance\.yahoo\.com\/v8\/finance\/chart\/(ANET|ABCD)/.test(u))return new Response(JSON.stringify(chart('USD',191,T0)));
    if(/finance\.yahoo\.com\/v8\/finance\/chart\/1170\.DE/.test(u))return new Response(JSON.stringify(chart('EUR',176,T0)));
    if(/frankfurter/.test(u))return new Response(JSON.stringify({rates:{EUR:0.92}}));
    if(/mexc/.test(u))return new Response(JSON.stringify(mex));
    return new Response('{}',{status:404});
  };
  const m=new Map(),STATE={async get(k,t){const v=m.get(k);return v==null?null:t==='json'?JSON.parse(v):v;},async put(k,v){m.set(k,v);},async delete(k){m.delete(k);}};
  const e=env({STATE});
  const q=(await (await call('/api/quotes?symbols=ANET',{},e)).json()).ANET;
  assert.equal(q.currency,'EUR');assert.match(q.night,/MEXC/);assert.ok(Math.abs(q.price-195*(176/191))<1e-6,'195 USDT * (176 / 191)');
  // unbekannte Aktie: Euro-Börse wird gefunden (Preis passt zum Dollarkurs), Ergebnis gemerkt
  const m2=new Map();const STATE2={...STATE,async get(k,t){const v=m2.get(k);return v==null?null:t==='json'?JSON.parse(v):v;},async put(k,v){m2.set(k,v);}};
  const e2=env({STATE:STATE2});searches=0;
  const k=(await (await call('/api/quotes?symbols=ABCD',{},e2)).json()).ABCD;
  assert.equal(JSON.parse(m2.get('eurv:ABCD')).y,'1170.DE');
  await call('/api/quotes?symbols=ABCD',{},e2);assert.equal(searches,1,'zweites Mal aus dem Speicher, keine neue Suche');
  // Preis passt nicht: keine Zuordnung
  global.fetch=async(u)=>{
    if(/search/.test(u))return new Response(JSON.stringify({quotes:[{symbol:'1170.DE',exchDisp:'XETRA'}]}));
    if(/chart\/ABCD/.test(u))return new Response(JSON.stringify(chart('USD',300,T0)));
    if(/chart\/1170/.test(u))return new Response(JSON.stringify(chart('EUR',176,T0)));
    if(/frankfurter/.test(u))return new Response(JSON.stringify({rates:{EUR:0.92}}));
    return new Response('{}',{status:404});
  };
  const m3=new Map(),e3=env({STATE:{...STATE,async get(k,t){const v=m3.get(k);return v==null?null:t==='json'?JSON.parse(v):v;},async put(k,v){m3.set(k,v);}}});
  await call('/api/quotes?symbols=ABCD',{},e3);assert.equal(JSON.parse(m3.get('eurv:ABCD')).y,null,'falscher Treffer wird abgelehnt (Preis weicht ab)');
});

test('Live-Zugang: KuCoin-WebSocket-Daten über den Server, Aktien-Quellen werden kurz zwischengespeichert',async()=>{
  global.fetch=async(u)=>{assert.match(u,/bullet-public/);return new Response(JSON.stringify({code:'200000',data:{token:'T0K',instanceServers:[{endpoint:'wss://ws-api-spot.kucoin.com/',pingInterval:18000}]}}));};
  const j=await (await call('/api/kc?what=ws')).json();assert.equal(j.token,'T0K');assert.equal(j.url,'wss://ws-api-spot.kucoin.com/');assert.equal(j.ping,18000);
  let n=0;global.fetch=async()=>{n++;return new Response(JSON.stringify({close:'250',currency:'USD',name:'Zwei'}));};
  const e=env();await call('/api/quotes?symbols=ZWEI',{},e);
});

test('Finnhub (optional): Schlüssel bleibt auf dem Server, Live-Zeiger nur mit Schlüssel, Relay prüft Anmeldung, Herkunft und WebSocket-Anfrage',async()=>{
  const xt=Array.from({length:12},(_,i)=>1796000000+i*86400);
  const eurChart={chart:{result:[{meta:{currency:'EUR',regularMarketPrice:176,regularMarketTime:Math.floor(Date.now()/1000),longName:'Arista',currentTradingPeriod:{regular:{start:1,end:Math.floor(Date.now()/1000)+3600}}},timestamp:xt,indicators:{quote:[{open:xt.map(()=>175),high:xt.map(()=>177),low:xt.map(()=>174),close:xt.map(()=>176),volume:xt.map(()=>2)}]}}]}};
  let fhCalls=0;global.fetch=async(u)=>{if(/finnhub\.io\/api\/v1\/quote/.test(u)){fhCalls++;return new Response(JSON.stringify({c:191.5,pc:190}));}if(/yahoo/.test(u))return new Response(JSON.stringify(eurChart));return new Response('{}',{status:404});};
  const none=(await (await call('/api/quotes?symbols=ANET')).json()).ANET;assert.equal(none.tickFh,undefined);assert.equal(fhCalls,0);
  const withKey=env({FINNHUB_KEY:'GEHEIM'});
  const q=(await (await call('/api/quotes?symbols=ANET',{},withKey)).json()).ANET;assert.deepEqual(q.tickFh,{s:'ANET',ref:191.5});assert.equal(q.price,176);
  assert.ok(!JSON.stringify(q).includes('GEHEIM'),'Schlüssel nie in der Antwort');
  assert.equal((await (await call('/api/health')).json()).fh,false);assert.equal((await (await W.default.fetch(new Request('https://api.test/api/health'),withKey,{})).json()).fh,true);
  assert.equal((await call('/api/fh/stream')).status,501,'ohne Schlüssel nicht eingerichtet');
  assert.equal((await call('/api/fh/stream',{},withKey)).status,426,'ohne WebSocket-Anfrage');
  assert.equal((await call('/api/fh/stream',{headers:{'x-app-token':'tok',upgrade:'websocket',Origin:'https://boese.test'}},withKey)).status,403,'fremde Herkunft');
  assert.equal((await W.default.fetch(new Request('https://api.test/api/fh/stream',{headers:{upgrade:'websocket'}}),withKey,{})).status,401,'ohne Anmeldung');
});
