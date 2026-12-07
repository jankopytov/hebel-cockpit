/* Zugriff auf deinen Cockpit-Server: Bot-Stand an die App senden und optional die KI-Gegenpruefung.
   Adresse und Token kommen aus bot/.env oder (Token) aus ~/.hebel-app-token. Nichts davon liegt im Code oder im Repository. */
'use strict';
const fs=require('fs'),os=require('os'),path=require('path');
const DEFAULT_API='https://hebel-cockpit-api.hebel-cockpit-api.workers.dev';
function fileToken(){try{return fs.readFileSync(path.join(os.homedir(),'.hebel-app-token'),'utf8').trim();}catch(e){return '';}}
function make(env,f=fetch){
  const base=(env.HEBEL_API||DEFAULT_API).replace(/\/+$/,''),token=env.HEBEL_TOKEN||fileToken();
  const ok=!!(base&&token);
  async function req(method,p,body,timeout=30000){
    const ac=new AbortController(),to=setTimeout(()=>ac.abort(),timeout);
    try{
      const r=await f(base+p,{method,headers:{'content-type':'application/json','x-app-token':token},body:body==null?undefined:JSON.stringify(body),signal:ac.signal});
      const j=await r.json().catch(()=>null);
      if(!r.ok)throw new Error((j&&j.error)||'Server-Fehler '+r.status);
      return j;
    }finally{clearTimeout(to);}
  }
  return {ok,base,get:(p,t)=>req('GET',p,null,t||30000),post:(p,b,t)=>req('POST',p,b,t||60000),put:(p,b,t)=>req('PUT',p,b,t)};
}
module.exports={make,DEFAULT_API};
