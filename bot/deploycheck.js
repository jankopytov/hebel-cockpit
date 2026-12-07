/* Prüft, ob die öffentliche GitHub-Seite den neuesten Stand hat (Veröffentlichungen scheitern bei GitHub gelegentlich still).
   Vergleicht die Versionsnummer der Seite mit dem letzten Stand auf GitHub (origin/main) in diesem Ordner. */
'use strict';
const {execFileSync}=require('child_process');
const buildOf=html=>{const m=/name="build" content="([0-9a-f]{7,40})"/.exec(String(html||''));return m?m[1]:null;};
function headOf(dir){try{return execFileSync('git',['rev-parse','--short=7','origin/main'],{cwd:dir,timeout:8000}).toString().trim();}catch(e){return null;}}
/* prev: vorheriger Zustand {since}; gibt {ok,pages,head,since,minutes} zurück. Ein Unterschied zählt erst als Problem, wenn er länger als graceMin besteht. */
function evaluate(pages,head,prev,now,graceMin=20){
  if(!pages||!head)return {ok:true,unknown:true,pages,head,since:null,minutes:0};
  if(pages===head)return {ok:true,pages,head,since:null,minutes:0};
  const since=prev&&prev.since&&prev.head===head?prev.since:now,minutes=Math.round((now-since)/60e3);
  return {ok:minutes<graceMin,pages,head,since,minutes};
}
async function check(url,dir,prev,now,f=fetch){
  let pages=null;try{const r=await f(url+'?c='+now);pages=buildOf(await r.text());}catch(e){}
  return evaluate(pages,headOf(dir),prev,now);
}
module.exports={buildOf,headOf,evaluate,check};
