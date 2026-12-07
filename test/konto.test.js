const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),crypto=require('crypto');
const A=require('../bot/account.js');
const ENV={KUCOIN_KEY:'k123',KUCOIN_SECRET:'s3cret',KUCOIN_PASSPHRASE:'pw'};
const ok=data=>({ok:true,status:200,json:async()=>({code:'200000',data})});
test('Anfrage ist korrekt signiert (KuCoin Version 2) und nur GET',async()=>{
  let seen;const f=async(u,o)=>{seen={u,o};return ok([]);};
  const c=A.creds(ENV);await A.get(c,'/api/v1/trade-fees?symbols=BTC-USDT',f,1700000000000);
  const expect=crypto.createHmac('sha256','s3cret').update('1700000000000GET/api/v1/trade-fees?symbols=BTC-USDT').digest('base64');
  assert.equal(seen.o.method,'GET');assert.equal(seen.o.headers['KC-API-SIGN'],expect);assert.equal(seen.o.headers['KC-API-TIMESTAMP'],'1700000000000');
  assert.equal(seen.o.headers['KC-API-PASSPHRASE'],crypto.createHmac('sha256','s3cret').update('pw').digest('base64'));assert.equal(seen.o.headers['KC-API-KEY-VERSION'],'2');
  assert.ok(!seen.o.body);assert.match(seen.u,/^https:\/\/api\.kucoin\.com\/api\/v1\/trade-fees/);
});
test('Nur feste Lese-Adressen sind erlaubt, alles andere wird abgelehnt; im Code gibt es keine Schreib-Methoden',async()=>{
  const c=A.creds(ENV),f=async()=>ok([]);
  for(const p of ['/api/v1/orders','/api/v3/hf/margin/order','/api/v1/withdrawals','/api/v2/accounts/inner-transfer','/api/v1/accounts'])await assert.rejects(()=>A.get(c,p,f),/nicht erlaubt/);
  const src=fs.readFileSync(__dirname+'/../bot/account.js','utf8');assert.ok(!/method:\s*['"](POST|PUT|DELETE)/.test(src));assert.ok(!/console\.log\([^)]*(secret|pass\b|c\.secret)/i.test(src.replace(/KUCOIN_[A-Z]+/g,'')));
  assert.equal(A.creds({}).ok,false);assert.equal(A.creds({KUCOIN_KEY:'a'}).ok,false);assert.equal(A.creds({...ENV,KUCOIN_API:'https://api.kucoin.eu/'}).base,'https://api.kucoin.eu');
});
test('Gebühren und Zinsen werden gelesen, Fehler einzelner Teile brechen nicht alles ab',async()=>{
  const f=async u=>{
    if(/trade-fees/.test(u))return ok([{symbol:'BTC-USDT',takerFeeRate:'0.0008',makerFeeRate:'0.0008'},{symbol:'ETH-USDT',takerFeeRate:'0.0008',makerFeeRate:'0.0006'}]);
    if(/currency=USDT/.test(u))return ok({currency:'USDT',hourlyBorrowRate:'0.000004',annualizedBorrowRate:'0.035'});
    if(/currency=BTC/.test(u))return ok({currency:'BTC',annualizedBorrowRate:'0.0365'});
    return {ok:false,status:400,json:async()=>({code:'400100',msg:'nicht verfügbar'})};
  };
  const r=await A.fetchRates(ENV,{now:5},f);
  assert.ok(r.ok&&Math.abs(r.fee.taker-0.0008)<1e-12&&Math.abs(r.usdtDay-0.000096)<1e-9);assert.ok(Math.abs(r.shortDay-0.0001)<1e-9,'Short '+r.shortDay);
  const bad=await A.fetchRates(ENV,{},async()=>({ok:false,status:401,json:async()=>({code:'400003',msg:'KC-API-KEY not exists'})}));assert.equal(bad.ok,false);assert.ok(bad.errors.length>=2);
  assert.equal((await A.fetchRates({},{},f)).ok,false);
});
test('Übernahme der Sätze: nur plausible Werte, sonst bleibt die Schätzung',()=>{
  const base={feeRate:0.001,interestPerDay:0.001,interestShortPerDay:0.0015};
  const n=A.applyRates(base,{ok:true,fee:{taker:0.0008},usdtDay:0.0002,shortDay:0.0003});assert.equal(n.feeRate,0.0008);assert.equal(n.interestPerDay,0.0002);assert.equal(n.interestShortPerDay,0.0003);assert.equal(n.source,'dein Konto');
  const w=A.applyRates(base,{ok:true,fee:{taker:0.5},usdtDay:7,shortDay:null});assert.equal(w.feeRate,0.001);assert.equal(w.interestPerDay,0.001);assert.equal(w.interestShortPerDay,0.0015);
  assert.equal(A.applyRates(base,{ok:false}).source,'Schätzung');assert.equal(A.applyRates(base,{ok:false}).feeRate,0.001);
});
