/* Ereignis-Sperre: rund um bekannte Termine mit hoher Schwankung (US-Zinsentscheid, US-Arbeitsmarktbericht) keine neuen Einstiege.
   Die Fed-Termine sind aus dem veroeffentlichten Kalender 2026 uebernommen: bitte einmal pruefen. Eigene Termine stehen in bot/events.json. */
'use strict';
const fs=require('fs'),path=require('path');
const FOMC=['2026-01-28','2026-03-18','2026-04-29','2026-06-17','2026-07-29','2026-09-16','2026-10-28','2026-12-09'];
const H=3600e3;
function userEvents(file=path.join(__dirname,'events.json')){
  try{return JSON.parse(fs.readFileSync(file,'utf8')).map(e=>({t:Date.parse(e.t),name:e.name||'Ereignis',before:(e.beforeH!=null?e.beforeH:2)*H,after:(e.afterH!=null?e.afterH:2)*H})).filter(e=>isFinite(e.t));}catch(e){return [];}
}
/* Alle Termine zwischen from und to (ms) */
function list(from,to,extra){
  const out=[];
  FOMC.forEach(d=>{const t=Date.parse(d+'T18:30:00Z');out.push({t,name:'US-Zinsentscheid',before:2*H,after:3*H});});
  const d=new Date(from);d.setUTCDate(1);d.setUTCHours(13,0,0,0);
  for(let i=0;i<40&&d.getTime()<to+40*864e5;i++){const m=new Date(d);while(m.getUTCDay()!==5)m.setUTCDate(m.getUTCDate()+1);out.push({t:m.getTime(),name:'US-Arbeitsmarktbericht',before:2*H,after:2*H});d.setUTCMonth(d.getUTCMonth()+1);}
  (extra||userEvents()).forEach(e=>out.push(e));
  return out.filter(e=>e.t>=from-864e5&&e.t<=to+864e5).sort((a,b)=>a.t-b.t);
}
function blackout(events,ts){for(const e of events)if(ts>=e.t-e.before&&ts<=e.t+e.after)return e.name;return null;}
module.exports={list,blackout,userEvents,FOMC};
