/* Partner-Sync im Browser: gleicht den gemeinsamen Zustand ueber den Server ab (siehe sync.js). */
'use strict';
let syT=null,syBusy=false,syMsg='',syAt=0,syNeedRender=false,syWasOn=false;
const syOn=()=>!!((state.s.api||'').trim()&&state.s.token&&state.s.sync);
function syncAfterSave(){
  if(!state.sy)state.sy=Sync.fresh();
  const ch=Sync.track(state,Date.now()),on=syOn();
  if(on&&!syWasOn){syWasOn=true;setTimeout(syncNow,50);return;}
  if(!on){syWasOn=false;return;}
  if(ch.length){clearTimeout(syT);syT=setTimeout(syncNow,2500);}
}
function syncStatusHtml(){
  if(!state.s.sync)return 'Aus. Nur dieses Gerät sieht diese Daten.';
  if(!syOn())return '<span class="neg">Server-Adresse und App-Token fehlen.</span>';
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
