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
/* Speicher dauerhaft anfordern; Hinweis, wie iPhone-Safari die Verbindung nicht mehr vergisst */
const isIOS=()=>/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const isStandalone=()=>window.navigator.standalone===true||(window.matchMedia&&window.matchMedia('(display-mode: standalone)').matches);
function installHintHtml(){
  if(!isIOS()||isStandalone()||state.s.hintHome)return '';
  return `<div class="banner amber"><span><b>Tipp für das iPhone:</b> Safari löscht gespeicherte Daten einer Webseite nach etwa 7 Tagen ohne Nutzung. Dann ist die Verbindung zum Server weg. Dauerhaft bleibt sie, wenn du die App installierst: unten auf <b>Teilen</b> tippen, dann <b>Zum Home-Bildschirm</b>. Danach nur noch über dieses Symbol öffnen und einmal neu verbinden. <a href="#" data-act="hidehint">Nicht mehr anzeigen</a></span></div>`;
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
