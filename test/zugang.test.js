const test=require('node:test'),assert=require('node:assert');
let W;test.before(async()=>{W=await import('../worker/src/index.js');});
function kv(){const m=new Map();return {async get(k,t){const v=m.get(k);if(v==null)return null;return t==='json'?JSON.parse(v):v;},async put(k,v){m.set(k,v);},async delete(k){m.delete(k);},async list({prefix}){return {keys:[...m.keys()].filter(k=>k.startsWith(prefix)).map(name=>({name}))};},_m:m};}
let ipn=0;
function mk(){const env={APP_TOKEN:'owner-tok',ALLOWED_ORIGIN:'https://x.github.io',STATE:kv()};
  const call=(path,{method='GET',body,token,cookie,origin}={})=>{const headers={'cf-connecting-ip':'7.7.'+(++ipn>>8)+'.'+(ipn&255)};if(token)headers['x-app-token']=token;if(cookie)headers.cookie=cookie;if(origin)headers.origin=origin;if(body)headers['content-type']='application/json';
    return W.default.fetch(new Request('https://app.test'+path,{method,headers,body:body?JSON.stringify(body):undefined}),env,{waitUntil(){}});};
  return {env,call};}
const sidOf=r=>/sid=([a-f0-9]{48})/.exec(r.headers.get('set-cookie')||'')[1];
test('Einladung: Besitzer erzeugt Link, Partner löst ihn einmal ein und bekommt ein sicheres Cookie',async()=>{
  const {call}=mk();
  const inv=await (await call('/api/invite/create',{method:'POST',token:'owner-tok',body:{name:'Rico <b>'}})).json();
  assert.equal(inv.name,'Rico b');assert.match(inv.link,/^https:\/\/app\.test\/#join=[2-9A-Z]{10}$/);assert.equal(inv.expiresInDays,7);
  const j=await call('/api/join',{method:'POST',body:{code:inv.code.toLowerCase().slice(0,5)+'-'+inv.code.slice(5)}});assert.equal(j.status,200);assert.equal((await j.json()).name,'Rico b');
  const ck=j.headers.get('set-cookie');assert.match(ck,/HttpOnly/);assert.match(ck,/Secure/);assert.match(ck,/SameSite=Lax/);assert.match(ck,/Max-Age=15552000/);assert.ok(!ck.includes(inv.code));
  assert.equal((await call('/api/join',{method:'POST',body:{code:inv.code}})).status,404,'zweites Einlösen scheitert');
  assert.equal((await call('/api/join',{method:'POST',body:{code:'ZZ'}})).status,400);
});
test('Partner mit Cookie darf lesen und abgleichen, aber nichts verwalten; Token-Besitzer behält alles',async()=>{
  const {call}=mk(),inv=await (await call('/api/invite/create',{method:'POST',token:'owner-tok',body:{name:'Carlo'}})).json();
  const cookie='sid='+sidOf(await call('/api/join',{method:'POST',body:{code:inv.code}}));
  const me=await (await call('/api/me',{cookie})).json();assert.deepEqual(me,{name:'Carlo',owner:false,key:cookie.slice(4)});assert.deepEqual(await (await call('/api/me',{token:'owner-tok'})).json(),{name:'Besitzer',owner:true});
  assert.equal((await call('/api/state',{cookie})).status,200);assert.equal((await call('/api/state',{method:'PUT',cookie,body:{mod:{},sent:{},snap:{}}})).status,200);
  for(const [p,m,b] of [['/api/invite/create','POST',{name:'x'}],['/api/people','GET'],['/api/people/revoke','POST',{id:'abcdef12'}],['/api/pair/create','POST',{}],['/api/bot','PUT',{snap:{a:1}}]])
    assert.equal((await call(p,{method:m,cookie,body:b})).status,403,p+' nur Besitzer');
  assert.equal((await call('/api/bot',{method:'PUT',token:'owner-tok',body:{snap:{a:1}}})).status,200);
  assert.equal((await call('/api/state',{cookie,method:'PUT',origin:'https://boese.test',body:{mod:{},sent:{},snap:{}}})).status,403,'fremde Seite abgewiesen');
  assert.equal((await call('/api/me',{cookie:'sid='+'a'.repeat(48)})).status,401);assert.equal((await call('/api/me',{cookie:'sid=zzz'})).status,401);assert.equal((await call('/api/me')).status,401);
});
test('Personenverwaltung: Liste, Einladung widerrufen, Zugang entziehen',async()=>{
  const {call,env}=mk(),mkInv=async n=>(await (await call('/api/invite/create',{method:'POST',token:'owner-tok',body:{name:n}})).json());
  const a=await mkInv('Rico'),b=await mkInv('Carlo'),c=await mkInv('Offen');
  const ca='sid='+sidOf(await call('/api/join',{method:'POST',body:{code:a.code}})),cb='sid='+sidOf(await call('/api/join',{method:'POST',body:{code:b.code}}));
  const list=await (await call('/api/people',{token:'owner-tok'})).json();
  assert.deepEqual(list.people.map(p=>p.name).sort(),['Carlo','Rico']);assert.deepEqual(list.invites.map(i=>i.name),['Offen']);assert.ok(list.people.every(p=>p.id.length===8));assert.ok(!JSON.stringify(list).includes(ca.slice(4)));
  const rico=list.people.find(p=>p.name==='Rico');
  assert.equal((await (await call('/api/people/revoke',{method:'POST',token:'owner-tok',body:{id:rico.id}})).json()).removed,1);
  assert.equal((await call('/api/me',{cookie:ca})).status,401);assert.equal((await call('/api/me',{cookie:cb})).status,200,'Carlo bleibt');
  await call('/api/people/revoke',{method:'POST',token:'owner-tok',body:{kind:'invite',id:c.code}});assert.equal((await call('/api/join',{method:'POST',body:{code:c.code}})).status,404);
  assert.equal((await call('/api/invite/create',{method:'POST',token:'owner-tok',body:{name:'  '}})).status,400);
});
test('Link prüfen und Zugang übertragen: gültiger Link wird erkannt, benutzter nicht; Übertragungs-Code gilt für dieselbe Person',async()=>{
  const {call}=mk(),inv=await (await call('/api/invite/create',{method:'POST',token:'owner-tok',body:{name:'Jan'}})).json();
  assert.deepEqual(await (await call('/api/join/check?code='+inv.code)).json(),{valid:true,name:'Jan'});
  const j=await call('/api/join',{method:'POST',body:{code:inv.code}}),cookie='sid='+sidOf(j);
  const c2=await call('/api/join/check?code='+inv.code);assert.equal(c2.status,404);assert.equal((await c2.json()).valid,false);assert.equal((await call('/api/join/check?code=xx')).status,404);
  assert.equal((await call('/api/handoff',{method:'POST'})).status,401,'ohne Zugang kein Code');
  const h=await (await call('/api/handoff',{method:'POST',cookie,body:{}})).json();assert.match(h.code,/^[2-9A-Z]{10}$/);assert.equal(h.expiresMin,15);
  const j2=await call('/api/join',{method:'POST',body:{code:h.code}});assert.equal((await j2.json()).name,'Jan');assert.notEqual(sidOf(j2),sidOf(j));
  assert.equal((await call('/api/join',{method:'POST',body:{code:h.code}})).status,404);
});

test('Installierte App: Schlüssel aus der Start-Adresse nimmt den Zugang ohne Code wieder auf, Entzug wirkt sofort',async()=>{
  const {call}=mk(),inv=await (await call('/api/invite/create',{method:'POST',token:'owner-tok',body:{name:'Jan'}})).json();
  const sid=sidOf(await call('/api/join',{method:'POST',body:{code:inv.code}}));
  const me=await (await call('/api/me',{cookie:'sid='+sid})).json();assert.equal(me.key,sid);
  const m=await (await call('/api/manifest?k='+sid)).json();assert.equal(m.start_url,'/#k='+sid);assert.equal(m.scope,'/');assert.equal(m.display,'standalone');
  const bad=await (await call('/api/manifest?k='+'b'.repeat(48))).json();assert.equal(bad.start_url,'/');
  const r=await call('/api/resume',{method:'POST',body:{key:sid}});assert.equal(r.status,200);assert.equal((await r.json()).name,'Jan');assert.equal(sidOf(r),sid);
  assert.equal((await call('/api/resume',{method:'POST',body:{key:'zz'}})).status,400);assert.equal((await call('/api/resume',{method:'POST',body:{key:'c'.repeat(48)}})).status,404);
  const list=await (await call('/api/people',{token:'owner-tok'})).json();
  await call('/api/people/revoke',{method:'POST',token:'owner-tok',body:{id:list.people[0].id}});
  assert.equal((await call('/api/resume',{method:'POST',body:{key:sid}})).status,404,'entzogen');assert.equal((await (await call('/api/manifest?k='+sid)).json()).start_url,'/');
  const own=await (await call('/api/me',{token:'owner-tok'})).json();assert.equal(own.key,undefined);
});

test('Begrenzung je Person statt je Adresse: Besitzer und andere Partner bleiben frei, einzelne Sitzung wird gebremst, KI-Frage enger',async()=>{
  const {env,call}=mk();
  const inv=async n=>(await (await call('/api/invite/create',{method:'POST',token:'owner-tok',body:{name:n}})).json());
  const ca='sid='+sidOf(await call('/api/join',{method:'POST',body:{code:(await inv('A')).code}})),cb='sid='+sidOf(await call('/api/join',{method:'POST',body:{code:(await inv('B')).code}}));
  const raw=(path,h)=>W.default.fetch(new Request('https://app.test'+path,{headers:{'cf-connecting-ip':'9.9.9.9',...h}}),env,{waitUntil(){}});
  let st=[];for(let i=0;i<650;i++)st.push((await raw('/api/me',{cookie:ca})).status);
  assert.equal(st.filter(x=>x===429).length>=40,true,'Sitzung A wird nach 600 Anfragen pro Minute gebremst');assert.equal(st.slice(0,600).every(x=>x===200),true);
  assert.equal((await raw('/api/me',{cookie:cb})).status,200,'Sitzung B von derselben Adresse bleibt frei');
  for(let i=0;i<150;i++)assert.equal((await raw('/api/me',{'x-app-token':'owner-tok'})).status,200);
  const r=await raw('/api/me',{cookie:ca});assert.equal(r.status,429);assert.match((await r.json()).error,/gleich noch einmal/);
});
