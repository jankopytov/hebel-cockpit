/* Optionaler Zugriff auf deinen Cockpit-Server (KI-Gegenpruefung). Adresse und Token stehen in bot/.env, nie im Code. */
'use strict';
function make(env,f=fetch){
  const base=(env.HEBEL_API||'').replace(/\/+$/,''),token=env.HEBEL_TOKEN||'';
  const ok=!!(base&&token);
  async function post(path,body,timeout=60000){
    const ac=new AbortController(),to=setTimeout(()=>ac.abort(),timeout);
    try{
      const r=await f(base+path,{method:'POST',headers:{'content-type':'application/json','x-app-token':token},body:JSON.stringify(body),signal:ac.signal});
      const j=await r.json().catch(()=>null);
      if(!r.ok)throw new Error((j&&j.error)||'Server-Fehler '+r.status);
      return j;
    }finally{clearTimeout(to);}
  }
  return {ok,post};
}
module.exports={make};
