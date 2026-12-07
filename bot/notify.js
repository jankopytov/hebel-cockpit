/* Handy-Mitteilungen über ntfy.sh (kostenloser Dienst): Das Labor meldet nur Wichtiges, ohne Kontostände und ohne persönliche Daten.
   Das "Thema" (NTFY_TOPIC in bot/.env) ist wie ein Passwort: Wer es kennt, kann mitlesen. Es steht nie im Repository. */
'use strict';
function make(env,cfg,log,f=fetch){
  const topic=String(env.NTFY_TOPIC||'').trim(),c=cfg||{},on=!!topic&&c.enabled!==false,last={},base=(env.NTFY_URL||'https://ntfy.sh').replace(/\/+$/,'');
  /* key: Art der Meldung (Wiederholung innerhalb der Wartezeit wird unterdrückt) */
  async function send(key,title,message,o={}){
    if(!on)return false;
    const now=o.now||Date.now(),cd=(o.cooldownMin!=null?o.cooldownMin:30)*60e3;
    if(last[key]&&now-last[key]<cd)return false;last[key]=now;
    try{
      const r=await f(base,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({topic,title:String(title).slice(0,120),message:String(message).slice(0,500),priority:o.priority||3,tags:o.tags||[]})});
      if(!r.ok)throw new Error('HTTP '+r.status);return true;
    }catch(e){if(log)log('Mitteilung nicht gesendet: '+e.message);return false;}
  }
  return {on,send};
}
module.exports={make};
