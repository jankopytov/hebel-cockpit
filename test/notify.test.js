const test=require('node:test'),assert=require('node:assert');
const N=require('../bot/notify.js');let W;test.before(async()=>{W=await import('../worker/src/index.js');});
test('Mitteilung: ohne Thema nichts senden, mit Thema JSON mit Umlauten, Wiederholung wird unterdrückt',async()=>{
  const calls=[],f=async(u,o)=>{calls.push({u,b:JSON.parse(o.body)});return {ok:true,status:200};};
  assert.equal(await N.make({},{},null,f).send('a','T','M'),false);assert.equal(calls.length,0);
  assert.equal(N.make({NTFY_TOPIC:'x'},{enabled:false},null,f).on,false);
  const n=N.make({NTFY_TOPIC:'geheim-123'},{},null,f);
  assert.equal(await n.send('k','Fazit BTC: SHORT','Das Fazit hat sich geändert',{now:1000,cooldownMin:30,priority:4}),true);
  assert.equal(await n.send('k','x','y',{now:1000+10*60e3,cooldownMin:30}),false,'zu früh');assert.equal(await n.send('k','x','y',{now:1000+31*60e3,cooldownMin:30}),true);assert.equal(await n.send('andere','x','y',{now:1000}),true);
  assert.equal(calls[0].u,'https://ntfy.sh');assert.equal(calls[0].b.topic,'geheim-123');assert.equal(calls[0].b.title,'Fazit BTC: SHORT');assert.equal(calls[0].b.priority,4);assert.match(calls[0].b.message,/geändert/);
});
test('Mitteilung: Fehler beim Senden stürzt nichts ab und wird gemeldet',async()=>{
  const logs=[],n=N.make({NTFY_TOPIC:'t'},{},m=>logs.push(m),async()=>{throw new Error('Netz weg');});
  assert.equal(await n.send('k','a','b'),false);assert.match(logs[0],/nicht gesendet/);
  assert.equal(await N.make({NTFY_TOPIC:'t'},{},m=>logs.push(m),async()=>({ok:false,status:500})).send('k','a','b'),false);
});
function kv(init={}){const m=new Map(Object.entries(init).map(([k,v])=>[k,JSON.stringify(v)]));return {async get(k){const v=m.get(k);return v==null?null:JSON.parse(v);},async put(k,v){m.set(k,v);},async delete(k){m.delete(k);},_m:m};}
test('Server-Wächter: meldet nur bei langem Schweigen, nur einmal, und meldet die Rückkehr',async()=>{
  const sent=[],f=async(u,o)=>{sent.push(JSON.parse(o.body));return {ok:true};},NOW=Date.UTC(2026,11,7,12,0,0);
  const env={NTFY_TOPIC:'t',STATE:kv({bot:{at:NOW-10*60e3}})};
  assert.deepEqual(await W.watchdog(env,NOW,f),{ok:true});assert.equal(sent.length,0);
  env.STATE=kv({bot:{at:NOW-50*60e3}});assert.deepEqual(await W.watchdog(env,NOW,f),{alert:true});assert.match(sent[0].title,/meldet sich nicht/);
  assert.deepEqual(await W.watchdog(env,NOW+15*60e3,f),{ok:true},'nicht noch einmal');assert.equal(sent.length,1);
  await env.STATE.put('bot',JSON.stringify({at:NOW+20*60e3}));assert.deepEqual(await W.watchdog(env,NOW+21*60e3,f),{recovered:true});assert.match(sent[1].title,/wieder/);
  assert.deepEqual(await W.watchdog({STATE:kv({}),},NOW,f),{skipped:true});
});
