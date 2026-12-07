/* Autopilot: hält Nachrichten und Fazit von selbst aktuell, auf jeder Seite, solange die App offen ist.
   - Nachrichten alle 3 Minuten, Fazit (Kurse, Regeln) alle 5 Minuten, KI-Prüfung nach den bestehenden Spar-Regeln (höchstens alle 30 Minuten, nur bei Veränderung)
   - Beim Zurückkehren in die App (Handy entsperrt, Tab gewechselt, Netz wieder da) sofort nachladen, wenn die Daten älter als 1 Minute sind
   - Neue wichtige Meldung zu einem deiner Märkte: Hinweis oben, Ton/Mitteilung (falls erlaubt) und gezielte neue Einschätzung dieses Marktes (höchstens alle 20 Minuten je Markt) */
'use strict';
const AUTO={newsEvery:3*60e3,seenKey:'hebel-auto-seen',seen:null,first:true,aiAt:{},busy:false,hot:null,last:0,minScore:60,maxAgeH:3};
function autoSeenLoad(){if(AUTO.seen)return;try{AUTO.seen=new Set(JSON.parse(localStorage.getItem(AUTO.seenKey)||'[]'));}catch(e){AUTO.seen=new Set();}}
function autoSeenSave(){try{localStorage.setItem(AUTO.seenKey,JSON.stringify([...AUTO.seen].slice(-400)));}catch(e){}}
/* Welche Meldungen sind neu und wichtig? Rein rechnerisch, ohne Anzeige. */
function autoFindHot(ranked,seen,first,now){
  const out=[];
  for(const e of ranked||[]){
    const key=e.key||(e.title||'').slice(0,40);if(seen.has(key))continue;
    const fresh=e.at&&now-e.at<=AUTO.maxAgeH*36e5,mine=e.syms&&e.syms.length,macro=!mine&&e.macro;
    seen.add(key);
    if(first&&!(e.at&&now-e.at<=30*60e3))continue;            // beim ersten Start nur ganz frische melden, den Rest als bekannt merken
    if(fresh&&((mine&&e.score>=AUTO.minScore)||(macro&&e.score>=AUTO.minScore+10)))out.push(e);
  }
  return out;
}
async function autoNews(force){
  if(typeof srvOk!=='function'||!srvOk())return;
  autoSeenLoad();
  await loadAll(!!force).catch(()=>null);
  const hot=autoFindHot(newsRanked(),AUTO.seen,AUTO.first,Date.now());AUTO.first=false;autoSeenSave();
  for(const e of hot)autoAnnounce(e);
}
function autoAnnounce(e){
  const who=e.syms&&e.syms.length?e.syms.slice(0,3).join(', '):'Politik und Wirtschaft',dir=e.dir>0?'eher positiv':e.dir<0?'eher negativ':'Richtung unklar';
  const msg=`Neue wichtige Meldung (${who}, ${dir}): ${e.title}`;
  alerts.push({id:'n'+Date.now()+Math.random(),msg,l:e.dir<0?'red':'amber'});AUTO.hot={at:Date.now(),title:e.title};
  try{beep();}catch(x){}
  try{if(window.Notification&&Notification.permission==='granted')new Notification('Wichtige Meldung: '+who,{body:e.title});}catch(x){}
  try{checkAlerts();}catch(x){}
  /* gezielte neue Einschätzung für betroffene Märkte, sparsam */
  if(state.s.autoAI!==false&&srvOk()&&e.syms){
    const now=Date.now(),todo=e.syms.filter(s=>decSyms().includes(s)&&now-(AUTO.aiAt[s]||0)>20*60e3);
    todo.forEach(s=>AUTO.aiAt[s]=now);
    if(todo.length&&!decBusy&&typeof decAI==='function'){decLoadedAt=0;decAI(true,todo).catch(()=>null).finally(()=>{try{decCompute();fillDecision();}catch(x){}});}
  }
}
function autoTick(relaxed){
  if(document.visibilityState!=='visible'||AUTO.busy)return;
  const now=Date.now(),need=relaxed?60e3:AUTO.newsEvery;
  if(now-allT<need&&now-decLoadedAt<(relaxed?60e3:5*60e3))return;
  AUTO.busy=true;AUTO.last=now;
  (async()=>{
    try{
      if(now-allT>=need)await autoNews(false);
      if(typeof decStart==='function'){decCompute();decStart();}
    }catch(e){}
    AUTO.busy=false;
  })();
}
/* Systemstatus: alles Wichtige auf einen Blick, mit Ampel-Punkten (Karte oben in den Einstellungen) */
function statusRows(){
  const now=Date.now(),R=[],dot=(c,t,d)=>R.push({c,t,d});
  if(srvOk())dot('green','Server','verbunden'+(state.s.sync?', Abgleich mit Partner an':''));else dot('red','Server','nicht verbunden. Unten bei „Mit Code verbinden“ einen Code eingeben.');
  const live2=typeof conn!=='undefined'&&conn==='live';
  dot(live2?'green':'amber','Kurse',live2?`live von ${src}${src==='KuCoin'?' (USDT)':''}`:'keine Live-Kurse, die App versucht es weiter');
  if(srvOk()){
    const na=typeof allT!=='undefined'&&allT?Math.round((now-allT)/60e3):null,err=typeof allErr!=='undefined'?allErr:'';
    dot(err?'amber':na!=null&&na<10?'green':'amber','Nachrichten',err?'Abruf hat nicht geklappt: '+err:na==null?'werden geladen …':`aktuell, zuletzt vor ${na} Min. (aktualisieren sich selbst)`);
    const ba=typeof botAt!=='undefined'&&botAt?Math.round((now-botAt)/60e3):null,h=typeof botSnap!=='undefined'&&botSnap&&botSnap.health;
    dot(ba==null?'amber':ba>25?'red':(h&&!h.ok)?'amber':'green','Labor (Spielgeld-Tests)',ba==null?'Stand wird geladen …':ba>25?`meldet sich nicht (letzter Stand vor ${ba} Min.). Läuft es auf dem Mac mini?`:(h&&!h.ok?h.label:`läuft, Stand vor ${ba} Min.`));
  }
  const dp=typeof botSnap!=='undefined'&&botSnap&&botSnap.deploy;
  if(dp&&!dp.unknown)dot(dp.ok?'green':'amber','Veröffentlichung',dp.ok?'die App bei GitHub ist auf dem neuesten Stand':`die App bei GitHub ist veraltet (seit ${dp.minutes} Min.). Die neue Version ist nur unter der Server-Adresse (…workers.dev) aktuell.`);
  const inst=typeof isStandalone==='function'&&isStandalone();
  dot(inst?'green':(typeof isIOS==='function'&&isIOS()?'amber':'green'),'Gerät',inst?'als App installiert, die Verbindung bleibt dauerhaft':(typeof isIOS==='function'&&isIOS()?'läuft im Browser: Safari vergisst die Verbindung nach ca. 7 Tagen. Tipp: Teilen → Zum Home-Bildschirm':'läuft im Browser'));
  return R;
}
function fillStatus(){
  const el=document.getElementById('statusCard');if(!el)return;
  const rows=statusRows(),worst=rows.some(r=>r.c==='red')?'red':rows.some(r=>r.c==='amber')?'amber':'green';
  const C={green:'var(--good)',amber:'var(--warn)',red:'var(--bad)'};
  el.innerHTML=`<div class="card" style="margin-bottom:12px"><div class="k">Systemstatus: ${worst==='green'?'alles in Ordnung':worst==='amber'?'läuft, mit Hinweisen':'es gibt ein Problem'}</div>${rows.map(r=>`<div class="tpl-r" style="grid-template-columns:132px minmax(0,1fr)"><span class="tpl-l" style="display:flex;gap:6px;align-items:center"><i style="width:9px;height:9px;border-radius:50%;background:${C[r.c]};display:inline-block"></i>${esc(r.t)}</span><span class="small">${esc(r.d)}</span></div>`).join('')}</div>`;
}
/* Speicher dauerhaft anfordern; Hinweis, wie iPhone-Safari die Verbindung nicht mehr vergisst */
const isIOS=()=>/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const isStandalone=()=>window.navigator.standalone===true||(window.matchMedia&&window.matchMedia('(display-mode: standalone)').matches);
function installHintHtml(){
  if(!isIOS()||isStandalone()||state.s.hintHome)return '';
  return `<div class="banner amber"><span><b>Tipp für das iPhone:</b> Safari löscht gespeicherte Daten einer Webseite nach etwa 7 Tagen ohne Nutzung. Dann ist die Verbindung zum Server weg. Dauerhaft bleibt sie, wenn du die App installierst: unten auf <b>Teilen</b> tippen, dann <b>Zum Home-Bildschirm</b>. Wichtig: erst hier im Browser verbunden sein, dann auf den Home-Bildschirm legen. Die App verbindet sich dann beim Öffnen von selbst, ohne Code. <a href="#" data-act="hidehint">Nicht mehr anzeigen</a></span></div>`;
}
if(typeof document!=='undefined'&&typeof module==='undefined'){
  try{if(navigator.storage&&navigator.storage.persist)navigator.storage.persist();}catch(e){}
  setInterval(()=>autoTick(false),30e3);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')setTimeout(()=>autoTick(true),400);});
  window.addEventListener('online',()=>setTimeout(()=>autoTick(true),800));
  window.addEventListener('focus',()=>setTimeout(()=>autoTick(true),400));
  setTimeout(()=>autoTick(true),3000);
}
if(typeof module==='object'&&module.exports)module.exports={autoFindHot,AUTO};
