/* Sekundentakt: Live-Verbindung zu KuCoin (WebSocket). Krypto-Preise laufen direkt in die Anzeige.
   Aktien mit KuCoin-Token (SPCX, QQQ, 3QSS): Der Server liefert den Kurs und den Token-Preis zum selben Zeitpunkt ("tick").
   Die App skaliert den Kurs mit jeder Token-Bewegung: Kurs * Token jetzt / Token damals. Alle paar Sekunden gleicht ein neuer Abruf wieder an. */
'use strict';
const lvTok={};            // "TOKEN-USDT|SYMBOL" -> {tok,sym,ref,base | derived}
let fhWs=null,fhSub=new Set(),fhRetry=0,fhTimer=null,fhOff=false;
let lvWs=null,lvPing=null,lvRetry=0,lvTimer=null,lvSub=new Set(),lvOk=false;
function lvWanted(){
  const out=new Set();
  if(typeof src!=='undefined'&&src==='KuCoin'){
    [...state.watch.map(w=>w.sym),...state.pos.map(p=>p.asset),state.sel].forEach(s=>{if(s&&!isStock(s)&&!STABLE.has(s)&&!skipBase(s))out.add(s+'-USDT');});
  }
  Object.values(lvTok).forEach(e=>{if(e.tok)out.add(e.tok);});
  return out;
}
function lvSend(o){try{if(lvWs&&lvWs.readyState===1)lvWs.send(JSON.stringify(o));}catch(e){}}
function lvSync(){
  if(!lvOk)return;
  const want=lvWanted(),add=[...want].filter(x=>!lvSub.has(x)),del=[...lvSub].filter(x=>!want.has(x));
  for(let i=0;i<add.length;i+=90){lvSend({id:Date.now()+i,type:'subscribe',topic:'/market/ticker:'+add.slice(i,i+90).join(','),privateChannel:false,response:false});}
  for(let i=0;i<del.length;i+=90){lvSend({id:Date.now()+i,type:'unsubscribe',topic:'/market/ticker:'+del.slice(i,i+90).join(','),privateChannel:false,response:false});}
  add.forEach(x=>lvSub.add(x));del.forEach(x=>lvSub.delete(x));
}
function lvTick(tok,x){
  const now=Date.now();
  if(tok.endsWith('-USDT')){
    const b=tok.slice(0,-5),l=live[b];
    if(l&&!isStock(b)&&typeof src!=='undefined'&&src==='KuCoin'){l.dir=x>l.p?1:x<l.p?-1:l.dir;l.p=x;l.at=now;}
  }
  for(const e of Object.values(lvTok)){
    if(e.tok!==tok)continue;const l=live[e.sym];if(!l)continue;
    let p=null;
    if(e.derived){try{p=derivedQuote(e.derived.d,{...e.derived.q,price:e.derived.q.price*x/e.ref},state.derived[e.sym],new Date().toISOString().slice(0,10)).price;}catch(err){}}
    else p=e.base*x/e.ref;
    if(p>0&&isFinite(p)){l.dir=p>l.p?1:p<l.p?-1:l.dir;l.p=p;l.at=now;l.live=true;}
  }
}
async function lvConnect(){
  if(lvWs||document.visibilityState!=='visible'||typeof srvOk!=='function'||!srvOk())return;
  let j;try{j=await api('/api/kc?what=ws',{attempts:1,timeout:12000});}catch(e){lvRetry++;lvTimer=setTimeout(lvConnect,Math.min(60000,2000*2**lvRetry));return;}
  let w;try{w=new WebSocket(j.url+'?token='+encodeURIComponent(j.token)+'&connectId='+Date.now());}catch(e){lvRetry++;lvTimer=setTimeout(lvConnect,Math.min(60000,2000*2**lvRetry));return;}
  lvWs=w;lvSub=new Set();lvOk=false;
  w.onmessage=ev=>{
    let m;try{m=JSON.parse(ev.data);}catch(e){return;}
    if(m.type==='welcome'){lvOk=true;lvRetry=0;lvSync();}
    else if(m.type==='message'&&m.topic&&m.topic.indexOf('/market/ticker:')===0&&m.data){const x=+m.data.price;if(x>0)lvTick(m.topic.slice(15),x);}
  };
  clearInterval(lvPing);lvPing=setInterval(()=>lvSend({id:Date.now(),type:'ping'}),Math.max(10000,(j.ping||18000)-3000));
  w.onclose=()=>{if(lvWs!==w)return;lvWs=null;lvOk=false;clearInterval(lvPing);lvRetry++;lvTimer=setTimeout(lvConnect,Math.min(30000,1500*2**Math.min(lvRetry,5)));};
  w.onerror=()=>{try{w.close();}catch(e){}};
}

/* Echtzeit-Aktien ueber den eigenen Server (Finnhub). Der Schluessel liegt nur dort; hier laufen nur Symbole hin und Handelskurse zurueck. */
function fhTrade(sym,x){
  const now=Date.now();
  for(const e of Object.values(lvTok)){
    if(e.fh!==sym)continue;const l=live[e.sym];if(!l)continue;
    let p=null;
    if(e.derived){try{p=derivedQuote(e.derived.d,{...e.derived.q,price:e.derived.q.price*x/e.ref},state.derived[e.sym],new Date().toISOString().slice(0,10)).price;}catch(err){}}
    else p=e.base*x/e.ref;
    if(p>0&&isFinite(p)){l.dir=p>l.p?1:p<l.p?-1:l.dir;l.p=p;l.at=now;l.live=true;}
  }
}
function fhSync(){
  if(!fhWs||fhWs.readyState!==1)return;
  const want=new Set(Object.values(lvTok).filter(e=>e.fh).map(e=>e.fh));
  want.forEach(x=>{if(!fhSub.has(x)){try{fhWs.send(JSON.stringify({type:'subscribe',symbol:x}));}catch(e){}fhSub.add(x);}});
  [...fhSub].forEach(x=>{if(!want.has(x)){try{fhWs.send(JSON.stringify({type:'unsubscribe',symbol:x}));}catch(e){}fhSub.delete(x);}});
}
function fhConnect(){
  if(fhWs||fhOff||document.visibilityState!=='visible'||typeof srvOk!=='function'||!srvOk()||typeof HOSTED==='undefined'||!HOSTED)return;
  if(!Object.values(lvTok).some(e=>e.fh)){fhTimer=setTimeout(fhConnect,8000);return;}
  let w;try{w=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/api/fh/stream');}catch(e){fhRetry++;fhTimer=setTimeout(fhConnect,Math.min(60000,3000*2**fhRetry));return;}
  fhWs=w;fhSub=new Set();let opened=false;
  w.onopen=()=>{opened=true;fhRetry=0;fhSync();};
  w.onmessage=ev=>{let m;try{m=JSON.parse(ev.data);}catch(e){return;}if(m.type==='trade'&&Array.isArray(m.data)){const last={};m.data.forEach(t=>{if(t&&t.s&&t.p>0)last[t.s]=t.p;});Object.keys(last).forEach(k=>fhTrade(k,last[k]));}};
  w.onclose=()=>{if(fhWs!==w)return;fhWs=null;if(!opened&&++fhRetry>=3){fhOff=true;return;}fhTimer=setTimeout(fhConnect,Math.min(30000,2000*2**Math.min(fhRetry,5)));};
  w.onerror=()=>{try{w.close();}catch(e){}};
}
function fhStop(){clearTimeout(fhTimer);const w=fhWs;fhWs=null;fhSub=new Set();if(w){try{w.onclose=null;w.close();}catch(e){}}}
function lvStop(){clearTimeout(lvTimer);clearInterval(lvPing);const w=lvWs;lvWs=null;lvOk=false;if(w){try{w.onclose=null;w.close();}catch(e){}}}
if(typeof document!=='undefined'&&typeof module==='undefined'){
  setTimeout(lvConnect,2500);setTimeout(fhConnect,4000);
  setInterval(()=>{lvSync();fhSync();},5000);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){lvRetry=0;fhRetry=0;lvConnect();fhConnect();}else{lvStop();fhStop();}});
}
