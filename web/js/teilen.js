/* Partner-Sync im Browser: gleicht den gemeinsamen Zustand ueber den Server ab (siehe sync.js). */
'use strict';
let syT=null,syBusy=false,syMsg='',syAt=0,syNeedRender=false,syWasOn=false;
const syOn=()=>!!(srvOk()&&state.s.sync);
function syncAfterSave(){
  if(!state.sy)state.sy=Sync.fresh();
  const ch=Sync.track(state,Date.now()),on=syOn();
  if(on&&!syWasOn){syWasOn=true;setTimeout(syncNow,50);return;}
  if(!on){syWasOn=false;return;}
  if(ch.length){clearTimeout(syT);syT=setTimeout(syncNow,2500);}
}
function syncStatusHtml(){
  if(!state.s.sync)return 'Aus. Nur dieses Gerät sieht diese Daten.';
  if(!syOn())return '<span class="neg">'+(HOSTED?'Dein Zugang fehlt oder ist abgelaufen. Öffne den Einladungs-Link noch einmal.':'Server-Adresse und App-Token fehlen.')+'</span>';
  if(syMsg)return `<span class="neg">Abgleich fehlgeschlagen: ${esc(syMsg)}</span>`;
  return syAt?`Gemeinsam. Zuletzt abgeglichen ${ago(syAt)}.`:'Gleiche ab …';
}
function updateSyncMsg(){const el=document.getElementById('syncmsg');if(el)el.innerHTML=syncStatusHtml();}
function renderSoon(){
  const a=document.activeElement,typing=a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
  if(typing){syNeedRender=true;return;}
  syNeedRender=false;
  if(tab==='news'){fillChat();return;}
  if(tab==='terminal'){updateMarket();updatePos(true);buildTradeIn();header();return;}
  render();
}
async function syncNow(){
  if(!syOn()||syBusy)return;syBusy=true;
  try{
    if(!state.sy)state.sy=Sync.fresh();
    Sync.track(state,Date.now());
    let remote=null,applied=[];
    if(!state.sy.init){remote=(await api('/api/state')).keys;applied=Sync.applyRemote(state,remote);}
    const ch=Sync.buildChanges(state,remote,Date.now());
    const j=await api('/api/state',{method:'PUT',body:{changes:ch}});
    Sync.markSent(state,ch);
    applied=applied.concat(Sync.applyRemote(state,j.keys));
    state.sy.init=true;syMsg='';syAt=Date.now();
    save();
    if(applied.length)renderSoon();
  }catch(e){syMsg=e.message||'Fehler';}
  finally{syBusy=false;updateSyncMsg();}
}
setInterval(()=>{if(document.visibilityState==='visible'){if(syNeedRender)renderSoon();syncNow();}},20000);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')syncNow();});
setTimeout(()=>{if(syOn()){syWasOn=true;syncNow();}},1500);

/* Einrichtungs-Link: Server-Adresse und Token stehen im Teil nach # und werden nie an einen Server gesendet. */
function makeSetupLink(){
  const msg=document.getElementById('setupmsg');
  if(!state.s.api||!state.s.token){if(msg)msg.textContent='Trage zuerst Server-Adresse und App-Token ein.';return;}
  const data=btoa(unescape(encodeURIComponent(JSON.stringify({a:state.s.api,t:state.s.token}))));
  const url=location.origin+location.pathname+'#setup='+data.replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  const done=()=>{if(msg)msg.innerHTML='<b class="pos">Link kopiert.</b> Schick ihn nur privat an deinen Partner. Wer ihn hat, kann deinen Server nutzen.';};
  if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(url).then(done,()=>{if(msg)msg.textContent='Kopieren nicht erlaubt. Markiere diesen Link: '+url;});
  else if(msg)msg.textContent='Kopieren nicht möglich. Markiere diesen Link: '+url;
}
function applySetupLink(){
  const m=/^#setup=([A-Za-z0-9_\-]+)$/.exec(location.hash||'');if(!m)return false;
  try{
    const b=m[1].replace(/-/g,'+').replace(/_/g,'/'),j=JSON.parse(decodeURIComponent(escape(atob(b+'='.repeat((4-b.length%4)%4)))));
    if(!/^https:\/\/[^\s]+$/.test(j.a||'')||!j.t)throw new Error('ungültig');
    state.s.api=j.a;state.s.token=j.t;state.s.sync=true;
    history.replaceState(null,'',location.pathname+location.search+'#news');
    save();
    setTimeout(()=>{try{alertBanner('Gerät eingerichtet. Server verbunden und Synchronisierung an. Trage unter Einstellungen noch deinen Namen ein.');}catch(e){}},600);
    return true;
  }catch(e){history.replaceState(null,'',location.pathname+location.search+'#einstellungen');return false;}
}

/* Kopplung per Code: dein Geraet zeigt einen Einmal-Code, das neue Geraet tippt ihn ein und bekommt Adresse und Token vom Server. */
const DEFAULT_API='https://hebel-cockpit-api.hebel-cockpit-api.workers.dev';
async function makePairCode(){
  const el=document.getElementById('pairout');if(!el)return;
  if(!(state.s.api||'').trim()||!state.s.token){el.innerHTML='<span class="neg">Dieses Gerät ist noch nicht verbunden, daher kann es keinen Code erzeugen. Gib stattdessen oben bei "1. Neues Gerät verbinden" den Code von deinem Partner ein.</span>';return;}
  el.innerHTML='<span class="mute">Erzeuge Code …</span>';
  try{
    const j=await api('/api/pair/create',{method:'POST',body:{}});
    el.innerHTML=`<div style="font-size:26px;letter-spacing:3px;font-weight:700" class="mono">${esc(j.code.slice(0,4))}-${esc(j.code.slice(4))}</div><div class="small mute">Gilt 10 Minuten und nur einmal. Dein Partner gibt ihn auf seinem Gerät unter Einstellungen bei "Mit Code verbinden" ein.</div>`;
  }catch(e){el.innerHTML=`<span class="neg">${esc(e.message)}</span>`;}
}
async function redeemPairCode(){
  const inp=document.getElementById('paircode'),el=document.getElementById('pairmsg');if(!inp||!el)return;
  const code=(inp.value||'').trim();if(!code){el.textContent='Bitte den Code eintippen.';return;}
  /* Einladungs-Code (10 Zeichen) vom Besitzer: persönlicher Zugang per Cookie statt geheimem Schlüssel */
  const clean=code.toUpperCase().replace(/[^A-Z0-9]/g,'');
  if(clean.length===10&&typeof zugangJoinCode==='function'){
    el.innerHTML='<span class="mute">Prüfe Einladung …</span>';
    const r=await zugangJoinCode(clean);
    if(r.redirect)return;
    if(r.ok){render();setTimeout(()=>{try{alertBanner('Willkommen, '+r.name+'. Du bist verbunden.');}catch(e){}zugangProbe();zgAfterJoin();},300);return;}
    el.innerHTML=`<span class="neg">${esc(r.msg)}</span>`;return;
  }
  const bases=[...new Set([(state.s.api||'').trim().replace(/\/+$/,''),DEFAULT_API].filter(Boolean))];
  let lastErr=null;
  /* Der Server braucht nach dem Erzeugen manchmal bis zu einer Minute, bis ein neuer Code überall bekannt ist. Deshalb bis zu 5 Versuche. */
  for(let n=0;n<5;n++){
    el.innerHTML=`<span class="mute">Prüfe Code …${n?` (Versuch ${n+1} von 5, der Code ist vielleicht noch nicht überall angekommen)`:''}</span>`;
    for(const base of bases){
      try{
        const r=await fetch(base+'/api/pair/redeem',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code})});
        let j=null;try{j=await r.json();}catch(e){}
        if(r.ok&&j&&j.token){
          state.s.api=base;state.s.token=j.token;state.s.sync=true;save();render();
          setTimeout(()=>{try{alertBanner('Gerät gekoppelt. Server verbunden, Synchronisierung an. Trage noch deinen Namen ein.');}catch(e){}},400);
          return;
        }
        lastErr={status:r.status,msg:(j&&j.error)||('Server-Fehler '+r.status)};
        if(r.status===400||r.status===429)break;
      }catch(e){lastErr={status:0,msg:'Keine Verbindung zum Server. Diese Seite läuft unter '+location.origin+'. Öffne die App über ihre feste Adresse (github.io) und prüfe das Internet.'};}
    }
    if(!lastErr||lastErr.status!==404)break;
    await new Promise(r=>setTimeout(r,8000));
  }
  const hint=lastErr&&lastErr.status===404?' Falls der Code frisch ist: 1 Minute warten und noch einmal eintippen, oder einen neuen Code erzeugen lassen. Jeder Code gilt nur 10 Minuten und nur einmal.':lastErr&&lastErr.status===400?' Achte auf Buchstaben und Ziffern (es gibt keine 0, 1 und kein O oder I).':'';
  el.innerHTML=`<span class="neg">${esc(lastErr?lastErr.msg:'Unbekannter Fehler')}${esc(hint)}</span>`;
}
