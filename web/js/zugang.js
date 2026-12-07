/* Persönlicher Zugang: Einladungs-Link öffnen, Zugang prüfen, Personen verwalten (Besitzer).
   Partner haben keinen geheimen Schlüssel auf dem Gerät, sondern ein Anmelde-Cookie, das der Server setzt (unlesbar für Skripte, jederzeit entziehbar). */
'use strict';
let zugangMe=null,zgBusy=false;
const zgCode=()=>{const m=/^#join=([A-Za-z0-9-]{6,24})$/.exec(location.hash);return m?m[1].replace(/-/g,'').toUpperCase():null;};
const zgKey=()=>{const m=/^#k=([a-f0-9]{48})$/i.exec(location.hash);return m?m[1].toLowerCase():null;};
const zgFmt=c=>c.slice(0,5)+'-'+c.slice(5);
function zgSetManifest(key){try{if(!HOSTED||!key)return;const l=document.querySelector('link[rel=manifest]');if(l)l.setAttribute('href','/api/manifest?k='+key);}catch(e){}}
async function zugangProbe(){
  if(!srvOk())return;const was=SESS;
  try{const j=await api('/api/me',{attempts:1,timeout:12000});zugangMe=j;if(HOSTED)SESS=true;if(j.key)zgSetManifest(j.key);if(!state.s.me&&j.name&&!j.owner){state.s.me=j.name;save();}}
  catch(e){if(e&&e.http===401&&HOSTED&&!state.s.token)SESS=false;}
  if(was!==SESS&&typeof render==='function')render();
}
/* Installierte App: Zugang aus der Start-Adresse (#k=...) ohne Code wieder aufnehmen */
async function zugangResume(key){
  try{
    const r=await fetch('/api/resume',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({key})});
    let j=null;try{j=await r.json();}catch(e){}
    if(!r.ok||!j)return {ok:false,status:r.status,msg:(j&&j.error)||('Server-Fehler '+r.status)};
    state.s.api=location.origin;state.s.me=state.s.me||j.name;state.s.sync=true;SESS=true;save();
    return {ok:true,name:j.name};
  }catch(e){return {ok:false,status:0,msg:'Keine Verbindung zum Server.'};}
}
/* Einladungs-Code einlösen. Gibt {ok,name} oder {ok:false,msg} zurück */
async function zugangJoinCode(code){
  if(!HOSTED){location.href=DEFAULT_API+'/#join='+code;return {ok:true,redirect:true};}
  try{
    const r=await fetch('/api/join',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code})});
    let j=null;try{j=await r.json();}catch(e){}
    if(!r.ok||!j)return {ok:false,status:r.status,msg:(j&&j.error)||('Server-Fehler '+r.status)};
    state.s.api=location.origin;state.s.me=state.s.me||j.name;state.s.sync=true;SESS=true;save();
    return {ok:true,name:j.name};
  }catch(e){return {ok:false,status:0,msg:'Keine Verbindung zum Server.'};}
}
function zgOverlayStep2(name){
  const o=document.getElementById('zgov');if(!o)return;
  o.innerHTML=`<div class="card" style="max-width:520px;margin:20px auto"><h2 style="margin:0 0 6px">Verbunden, ${esc(name||'')} ✓</h2>
    <p class="small" style="margin:4px 0 10px"><b>Schritt 2:</b> Lege die App auf den Home-Bildschirm. Dann bleibt die Verbindung dauerhaft und die App öffnet sich beim nächsten Mal von selbst verbunden, ganz ohne Code.</p>
    <ol class="small" style="margin:0 0 12px;padding-left:20px;line-height:1.7"><li>Unten in Safari auf <b>Teilen</b> tippen (Quadrat mit Pfeil).</li><li><b>Zum Home-Bildschirm</b>, dann <b>Hinzufügen</b>.</li><li>Die App künftig <b>über das neue Symbol</b> öffnen.</li></ol>
    <p class="small mute" style="margin:0 0 12px">Falls die App beim ersten Öffnen doch nicht verbunden ist: Einstellungen → „Mit Code verbinden". Den Code erzeugst du in dieser Ansicht unter Einstellungen → „Dein Zugang".</p>
    <button class="s" style="width:100%" data-zg="fin">Fertig, weiter zur App</button></div>`;
}
function zgOverlayClose(){const o=document.getElementById('zgov');if(o)o.remove();}
async function zgOverlay(code){
  zgOverlayClose();
  let valid=true;try{const r=await fetch('/api/join/check?code='+encodeURIComponent(code));valid=r.ok;}catch(e){}
  const d=document.createElement('div');d.id='zgov';d.style.cssText='position:fixed;inset:0;z-index:99;background:var(--bg,#fff);overflow:auto;padding:18px 16px 60px';
  if(!valid){d.innerHTML=`<div class="card" style="max-width:520px;margin:20px auto"><h2 style="margin:0 0 6px">Dieser Link wurde schon benutzt</h2><p class="small" style="margin:6px 0">Ein Einladungs-Link gilt nur einmal. Meistens wurde er schon beim Öffnen der installierten App eingelöst.</p><p class="small" style="margin:6px 0"><b>Was jetzt?</b> Öffne die App <b>über das Symbol auf dem Home-Bildschirm</b>. Ist sie dort nicht verbunden oder gibt es kein Symbol, bitte Jan um einen neuen Link.</p><button class="s" style="width:100%;margin-top:8px" data-zg="close">Verstanden, weiter zur App</button></div>`;document.body.appendChild(d);return;}
  d.innerHTML=`<div class="card" style="max-width:520px;margin:20px auto"><h2 style="margin:0 0 6px">Willkommen beim Hebel Terminal</h2>
    <p class="small" style="margin:4px 0 12px">Du hast eine persönliche Einladung bekommen. Zwei kurze Schritte, danach musst du nie wieder einen Code eintippen:</p>
    <p class="small" style="margin:0 0 6px"><b>Schritt 1:</b> Hier im Browser verbinden.</p>
    <button class="p" style="width:100%" data-zg="here">Jetzt verbinden</button>
    <p class="small mute" style="margin:10px 0 0">Schritt 2 (Home-Bildschirm) siehst du gleich danach.</p></div>`;
  document.body.appendChild(d);
}
/* Nach erfolgreichem Verbinden alles frisch laden */
function zgAfterJoin(){try{window.ZG_PENDING=false;for(const k in cc){if(!cc[k].d&&!cc[k].pend)delete cc[k];}if(typeof pollStocks==='function')pollStocks(true);if(typeof connectLive==='function'&&(typeof src==='undefined'||src!=='KuCoin'))connectLive();if(typeof loadAll==='function')loadAll(true);if(typeof kalibLoad==='function')kalibLoad(true);if(typeof decStart==='function'){decCompute();decStart();}}catch(e){}}
async function zugangInit(){
  const key=HOSTED?zgKey():null;
  if(key){window.ZG_PENDING=true;
    const r=await zugangResume(key);
    history.replaceState(null,'',location.pathname+location.search);window.ZG_PENDING=false;
    if(r.ok){location.hash='#entscheidung';render();zugangProbe();zgAfterJoin();}
    else{try{alertBanner(r.msg);}catch(e){}}
    return;
  }
  const code=zgCode();
  if(code){window.ZG_PENDING=true;
    if(typeof isIOS==='function'&&isIOS()&&!isStandalone()&&HOSTED){zgOverlay(code);return;}
    const r=await zugangJoinCode(code);if(r.redirect)return;
    history.replaceState(null,'',location.pathname+location.search);window.ZG_PENDING=false;
    if(r.ok){location.hash='#entscheidung';render();try{alertBanner('Willkommen, '+r.name+'. Du bist verbunden.');}catch(e){}zugangProbe();zgAfterJoin();}
    else{try{alertBanner(r.msg);}catch(e){}}
    return;
  }
  zugangProbe();
}
/* ---------- Personen (Besitzer) ---------- */
const zgDevice=ua=>/iPhone|iPad/.test(ua||'')?'iPhone/iPad':/Android/.test(ua||'')?'Android':/Macintosh/.test(ua||'')?'Mac':/Windows/.test(ua||'')?'Windows':'Gerät';
const zgMessage=(name,link)=>`Hallo ${name}, hier ist dein persönlicher Zugang zum Hebel Terminal:\n\n${link}\n\nSo geht es (iPhone): Link in Safari öffnen, dann unten auf Teilen tippen, "Zum Home-Bildschirm" wählen und die App über das neue Symbol öffnen. Dort unter Einstellungen den Code eintippen, der auf der Einladungs-Seite steht. Der Link gilt nur einmal und 7 Tage.`;
async function fillPeople(){
  const el=document.getElementById('peopleCard');if(!el)return;
  if(!srvOk()){el.innerHTML='';return;}
  if(!zugangMe){zugangProbe().then(()=>{if(zugangMe)fillPeople();});return;}
  if(!zugangMe.owner){el.innerHTML=`<div class="card" style="margin-bottom:12px"><div class="k">Dein Zugang</div><p class="small" style="margin:4px 0 0">Angemeldet als <b>${esc(zugangMe.name)}</b>. Die Verbindung bleibt auf diesem Gerät bestehen. Wenn sie einmal fehlt, bitte um einen neuen Einladungs-Link.</p>
    <div class="k" style="margin-top:10px">Zugang in die installierte App oder auf ein weiteres Gerät übertragen</div><p class="small mute" style="margin:2px 0 6px">Die installierte App auf dem iPhone hat einen eigenen Speicher und ist nicht automatisch verbunden. Erzeuge hier einen kurzen Code und gib ihn dort ein.</p><button class="s" data-zg="hand">Code erzeugen</button><div id="zghand"></div></div>`;return;}
  let list={people:[],invites:[]};try{list=await api('/api/people');}catch(e){}
  el.innerHTML=`<div class="card" style="margin-bottom:12px"><div class="k">Personen und Zugänge</div>
    <p class="small mute" style="margin:2px 0 8px">Erzeuge für jeden Partner einen eigenen Einladungs-Link. Er enthält keinen Schlüssel, gilt nur einmal und 7 Tage. Jeden Zugang kannst du hier einzeln wieder entziehen.</p>
    ${list.people.map(p=>`<div class="bk"><span><b>${esc(p.name)}</b> <span class="small mute">${esc(zgDevice(p.ua))}</span></span><span class="small mute">zuletzt ${ago(p.last)}</span><button class="s" data-zg="revoke" data-id="${esc(p.id)}" data-name="${esc(p.name)}">Entziehen</button></div>`).join('')||'<div class="small mute" style="margin:4px 0">Noch niemand verbunden.</div>'}
    ${list.invites.map(i=>`<div class="bk"><span><b>${esc(i.name)}</b> <span class="small mute">Einladung offen</span></span><span class="small mute">seit ${ago(i.at)}</span><button class="s" data-zg="revokeinv" data-id="${esc(i.id)}">Widerrufen</button></div>`).join('')}
    <div class="row" style="margin-top:10px;align-items:flex-end"><div class="f w3"><label for="zgname">Name der Person</label><input id="zgname" placeholder="z. B. Rico" maxlength="30"></div><button class="p" data-zg="make">Einladungs-Link erzeugen</button></div>
    <div id="zgout"></div>
    <div class="k" style="margin-top:12px">Für dich selbst: Zugang auf die installierte App oder ein weiteres Gerät übertragen</div><button class="s" data-zg="hand">Code für mich erzeugen</button><div id="zghand"></div></div>`;
}
document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-zg]');if(!b||zgBusy)return;const a=b.dataset.zg;
  if(a==='close'){zgOverlayClose();history.replaceState(null,'',location.pathname+location.search);return;}
  if(a==='hand'){const out=document.getElementById('zghand');zgBusy=true;out.innerHTML='<span class="mute">Erzeuge Code …</span>';try{const j=await api('/api/handoff',{method:'POST',body:{}});out.innerHTML=`<div class="mono" style="font-size:24px;letter-spacing:3px;font-weight:700;margin:6px 0">${esc(zgFmt(j.code))}</div><div class="small mute">Gilt ${j.expiresMin} Minuten und nur einmal. Im anderen Gerät oder in der installierten App unter Einstellungen → „Mit Code verbinden“ eintippen.</div>`;}catch(err){out.innerHTML=`<span class="neg">${esc(err.message)}</span>`;}zgBusy=false;return;}
  if(a==='here'){const c=zgCode();if(!c){zgOverlayClose();return;}b.disabled=true;b.textContent='Verbinde …';const r=await zugangJoinCode(c);history.replaceState(null,'',location.pathname+location.search);
    if(r.ok){location.hash='#entscheidung';render();zugangProbe();zgAfterJoin();zgOverlayStep2(r.name);}else{zgOverlayClose();try{alertBanner(r.msg);}catch(x){}}return;}
  if(a==='fin'){zgOverlayClose();return;}
  if(a==='make'){
    const name=(document.getElementById('zgname')||{}).value||'',out=document.getElementById('zgout');if(!name.trim()){out.innerHTML='<span class="neg">Bitte einen Namen eintippen.</span>';return;}
    zgBusy=true;out.innerHTML='<span class="mute">Erzeuge Link …</span>';
    try{const j=await api('/api/invite/create',{method:'POST',body:{name}}),msg=zgMessage(j.name,j.link);window._zgMsg=msg;
      out.innerHTML=`<div class="small" style="margin:6px 0 4px">Einladung für <b>${esc(j.name)}</b> (gilt ${j.expiresInDays} Tage, einmal einlösbar):</div><input readonly id="zglink" value="${esc(j.link)}" style="width:100%" onclick="this.select()">
        <div class="row" style="margin-top:8px"><button class="p" data-zg="copy">Nachricht kopieren</button>${navigator.share?'<button class="s" data-zg="share">Teilen …</button>':''}</div>
        <p class="small mute" style="margin:6px 0 0">Die kopierte Nachricht enthält den Link und eine kurze Anleitung für ${esc(j.name)}. Schicke sie nur an diese Person.</p>`;
    }catch(err){out.innerHTML=`<span class="neg">${esc(err.message)}</span>`;}
    zgBusy=false;fillPeople.keep=true;return;
  }
  if(a==='copy'){try{await navigator.clipboard.writeText(window._zgMsg||'');b.textContent='Kopiert ✓';}catch(x){const i=document.getElementById('zglink');if(i){i.select();}b.textContent='Link markiert, bitte kopieren';}return;}
  if(a==='share'){try{await navigator.share({text:window._zgMsg||''});}catch(x){}return;}
  if(a==='revoke'||a==='revokeinv'){
    if(a==='revoke'&&!confirm('Zugang von '+(b.dataset.name||'dieser Person')+' entziehen? Das Gerät ist danach abgemeldet.'))return;
    zgBusy=true;try{await api('/api/people/revoke',{method:'POST',body:{id:b.dataset.id,kind:a==='revokeinv'?'invite':'session'}});}catch(err){try{alertBanner(err.message);}catch(x){}}
    zgBusy=false;fillPeople();return;
  }
});
setTimeout(zugangInit,200);
