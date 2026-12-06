const test=require('node:test'),assert=require('node:assert');
const S=require('../web/js/sync.js');
let W;test.before(async()=>{W=await import('../worker/src/index.js');});
const kv=()=>{const m=new Map();return {get:async(k,t)=>{const v=m.get(k);return v===undefined?null:(t==='json'?JSON.parse(v):v);},put:async(k,v)=>{m.set(k,v);},delete:async k=>{m.delete(k);}};};
const mkState=()=>({s:{capital:10000,api:'x',token:'t',me:'A',sync:true},watch:[{sym:'BTC'}],stocks:[],alias:{},pos:[],stops:{},log:[],checks:{},events:[],exchanges:['Bitpanda'],strat:{asset:'SPCX'},chat:[],sy:S.fresh()});
/* ein Geraet fuehrt einen Abgleich durch, wie die App es tut */
async function sync(st,env,now){
  S.track(st,now);
  const first=!st.sy.init;let remote=null;
  if(first){remote=(await W.stateSync(env,null)).keys;S.applyRemote(st,remote);}
  const ch=S.buildChanges(st,remote,now);
  const j=await W.stateSync(env,{changes:ch});
  S.markSent(st,ch);S.applyRemote(st,j.keys);st.sy.init=true;
}
test('Erstes Geraet laedt hoch, zweites uebernimmt alles',async()=>{
  const env={STATE:kv()},A=mkState(),B=mkState();
  S.track(A,1);A.pos.push({id:'p1',asset:'XRP'});A.watch.push({sym:'ANET'});
  await sync(A,env,100);
  await sync(B,env,200);
  assert.deepEqual(B.pos.map(p=>p.id),['p1']);assert.deepEqual(B.watch.map(w=>w.sym),['BTC','ANET']);
});
test('Aenderung auf A erscheint bei B, neuerer Stand gewinnt',async()=>{
  const env={STATE:kv()},A=mkState(),B=mkState();
  await sync(A,env,100);await sync(B,env,110);
  S.track(A,1);A.log.push({id:'l1',t:'a'});await sync(A,env,200);
  await sync(B,env,210);assert.equal(B.log.length,1);
  B.log.push({id:'l2',t:'b'});await sync(B,env,300);await sync(A,env,310);assert.equal(A.log.length,2);
});
test('Server-Adresse, Token und Name bleiben pro Geraet',async()=>{
  const env={STATE:kv()},A=mkState(),B=mkState();B.s.api='https://b';B.s.me='Partner';
  A.s.capital=5000;S.track(A,1);await sync(A,env,100);
  await sync(B,env,110);
  assert.equal(B.s.capital,5000);assert.equal(B.s.api,'https://b');assert.equal(B.s.me,'Partner');assert.equal(A.s.me,'A');
});
test('Fragen-Verlauf wird vereinigt, nichts geht verloren',async()=>{
  const env={STATE:kv()},A=mkState(),B=mkState();
  await sync(A,env,100);await sync(B,env,110);
  A.chat.push({id:'c1',t:1000,me:'A',q:'Hallo',a:'x'});B.chat.push({id:'c2',t:2000,me:'B',q:'Hi',a:'y'});
  await sync(A,env,200);await sync(B,env,210);await sync(A,env,220);
  assert.deepEqual(A.chat.map(c=>c.id),['c1','c2']);assert.deepEqual(B.chat.map(c=>c.id),['c1','c2']);
});
test('Ohne Aenderung wird nichts gesendet, kein Hin und Her',async()=>{
  const env={STATE:kv()},A=mkState();await sync(A,env,100);
  S.track(A,150);assert.deepEqual(S.buildChanges(A,null,150),{});
  assert.deepEqual(S.track(A,160),[]);
});
test('Server: fehlender Speicher meldet 501, fremde Bereiche werden ignoriert',async()=>{
  await assert.rejects(()=>W.stateSync({},null),e=>e.status===501);
  const env={STATE:kv()};const r=await W.stateSync(env,{changes:{boese:{ts:1,v:1},pos:{ts:5,v:[1]}}});
  assert.ok(!r.keys.boese);assert.deepEqual(r.keys.pos.v,[1]);
});
test('Worker-Route /api/state braucht Token',async()=>{
  const env={APP_TOKEN:'tok',STATE:kv()};
  const no=await W.default.fetch(new Request('https://api.test/api/state'),env,{});assert.equal(no.status,401);
  const ok=await W.default.fetch(new Request('https://api.test/api/state',{headers:{'x-app-token':'tok'}}),env,{});assert.equal(ok.status,200);
  const put=await W.default.fetch(new Request('https://api.test/api/state',{method:'PUT',headers:{'x-app-token':'tok'},body:JSON.stringify({changes:{log:{ts:2,v:[{id:'z'}]}}})}),env,{});
  assert.equal((await put.json()).keys.log.v[0].id,'z');
});

test('Kopplung: Code wird erzeugt, einmal eingeloest, dann ungueltig',async()=>{
  const env={STATE:kv(),APP_TOKEN:'geheim'};
  const c=await W.pairCreate(env);assert.match(c.code,/^[A-Z2-9]{8}$/);
  const r=await W.pairRedeem(env,{code:c.code.slice(0,4).toLowerCase()+'-'+c.code.slice(4)});assert.equal(r.token,'geheim');
  await assert.rejects(()=>W.pairRedeem(env,{code:c.code}),e=>e.status===404);
  await assert.rejects(()=>W.pairRedeem(env,{code:'abc'}),e=>e.status===400);
});
test('Kopplung per Route: Einloesen ohne Token, Erzeugen nur mit Token',async()=>{
  const env={STATE:kv(),APP_TOKEN:'tok'};
  const noAuth=await W.default.fetch(new Request('https://api.test/api/pair/create',{method:'POST'}),env,{});assert.equal(noAuth.status,401);
  const mk=await W.default.fetch(new Request('https://api.test/api/pair/create',{method:'POST',headers:{'x-app-token':'tok'}}),env,{});assert.equal(mk.status,200);
  const {code}=await mk.json();
  const red=await W.default.fetch(new Request('https://api.test/api/pair/redeem',{method:'POST',body:JSON.stringify({code})}),env,{});
  assert.equal(red.status,200);assert.equal((await red.json()).token,'tok');
  const again=await W.default.fetch(new Request('https://api.test/api/pair/redeem',{method:'POST',body:JSON.stringify({code})}),env,{});assert.equal(again.status,404);
});

test('Bot-Stand: nur mit Token, speichern und abrufen, falsche Eingaben abgewiesen',async()=>{
  const env={STATE:kv(),APP_TOKEN:'tok'},H={'x-app-token':'tok'};
  const f=(m,b,hd=H)=>W.default.fetch(new Request('https://api.test/api/bot',{method:m,headers:hd,body:b==null?undefined:JSON.stringify(b)}),env,{});
  assert.equal((await f('GET',null,{})).status,401);
  assert.equal((await f('PUT',{snap:{equity:101.5,positions:[]}})).status,200);
  const g=await (await f('GET')).json();assert.equal(g.snap.equity,101.5);assert.ok(g.at>0);
  assert.equal((await f('PUT',{})).status,400);assert.equal((await f('PUT',{snap:[1]})).status,400);
  assert.equal((await f('PUT',{snap:{x:'a'.repeat(310000)}})).status,413);
  assert.equal((await W.default.fetch(new Request('https://api.test/api/bot',{headers:H}),{APP_TOKEN:'tok'},{})).status,501);
});
