/* Probemodus fuer echte Orders: rechnet aus, welche Auftraege bei KuCoin noetig waeren, und prueft sie auf Mindestgroesse, Leihbarkeit und Hebel.
   Es wird NICHTS gesendet. Es gibt keine Schluessel, keine Unterschrift, keine Verbindung zu einem Boersenkonto.
   Die Auftragsformen sind Entwuerfe nach der oeffentlichen KuCoin-Dokumentation und muessen vor jeder echten Nutzung neu geprueft werden. */
'use strict';
const fs=require('fs'),path=require('path');
const floorTo=(v,inc)=>{const d=(String(inc).split('.')[1]||'').length,n=Math.floor(v/inc+1e-9)*inc;return +n.toFixed(d);};
/* Auftraege fuer eine neue Position (isolierte Margin): Einsatz uebertragen, Hauptauftrag mit Auto-Leihen, Stop und Ziel */
function buildOrders(o){
  const {sym,side,plan,entry,stop,tp,meta}=o,m=meta||{},out={steps:[],checks:[],ok:true,sent:false};
  const buy=side==='long',size=floorTo(plan.volume/entry,m.baseIncrement||0.00000001),funds=size*entry;
  const chk=(name,ok,detail)=>{out.checks.push({name,ok,detail});if(!ok)out.ok=false;};
  chk('Markt handelbar',m.tradeEnable!==false,m.tradeEnable===false?'Handel abgeschaltet':'ok');
  chk(buy?'USDT leihbar':'Coin leihbar (für Short)',buy?m.quoteBorrowEnable!==false:m.baseBorrowEnable!==false,'Leihbarkeit laut KuCoin-Liste');
  chk('Hebel erlaubt',!m.maxLeverage||plan.lev<=m.maxLeverage,`Hebel ${plan.lev}, erlaubt bis ${m.maxLeverage||'?'}`);
  chk('Mindestmenge',!m.baseMinSize||size>=m.baseMinSize,`Menge ${size}, Minimum ${m.baseMinSize||'?'}`);
  chk('Mindestbetrag',!m.quoteMinSize||funds>=m.quoteMinSize,`Betrag ${funds.toFixed(2)} USDT, Minimum ${m.quoteMinSize||'?'}`);
  out.steps.push({n:1,art:'Einsatz übertragen',methode:'POST',pfad:'/api/v3/accounts/universal-transfer',koerper:{type:'INTERNAL',currency:'USDT',amount:plan.margin.toFixed(2),fromAccountType:'TRADE',toAccountType:'ISOLATED',toAccountTag:sym}});
  out.steps.push({n:2,art:'Hauptauftrag (Markt) mit Auto-Leihen',methode:'POST',pfad:'/api/v3/hf/margin/order',koerper:{clientOid:'<wird beim Senden erzeugt>',side:buy?'buy':'sell',symbol:sym,type:'market',isIsolated:true,autoBorrow:true,autoRepay:false,size:String(size)}});
  out.steps.push({n:3,art:'Stop (Schutz)',methode:'POST',pfad:'/api/v1/stop-order',koerper:{symbol:sym,side:buy?'sell':'buy',type:'market',stop:buy?'loss':'entry',stopPrice:String(+stop.toPrecision(6)),size:String(size),tradeType:'MARGIN_ISOLATED_TRADE'}});
  out.steps.push({n:4,art:'Ziel',methode:'POST',pfad:'/api/v3/hf/margin/order',koerper:{side:buy?'sell':'buy',symbol:sym,type:'limit',isIsolated:true,autoRepay:true,price:String(+tp.toPrecision(6)),size:String(size)}});
  out.steps.push({n:5,art:'Beim Schließen: Schuld zurückzahlen',methode:'POST',pfad:'/api/v3/margin/repay',koerper:{currency:buy?'USDT':sym.split('-')[0],isIsolated:true,symbol:sym,size:'<offene Schuld>'}});
  return out;
}
/* Abgleich von Papier-Positionen mit den Positionen, die die Boerse melden wuerde. Vor echtem Geld Pflicht: jede Abweichung stoppt alles. */
function reconcile(local,remote,tol=0.02){
  const L=new Map(local.map(p=>[p.sym,p])),R=new Map(remote.map(p=>[p.sym,p])),diffs=[];
  for(const [s,p] of L){const r=R.get(s);if(!r)diffs.push({sym:s,art:'fehlt_an_der_boerse'});else if(r.side!==p.side)diffs.push({sym:s,art:'andere_richtung'});else if(Math.abs(r.size/p.size-1)>tol)diffs.push({sym:s,art:'andere_menge',lokal:p.size,boerse:r.size});}
  for(const [s] of R)if(!L.has(s))diffs.push({sym:s,art:'unbekannt_lokal'});
  return {ok:!diffs.length,diffs};
}
/* Zeile in data/dryrun.jsonl; nichts davon verlaesst den Rechner */
function record(dataDir,rec){try{fs.mkdirSync(dataDir,{recursive:true});fs.appendFileSync(path.join(dataDir,'dryrun.jsonl'),JSON.stringify(rec)+'\n');}catch(e){}}
module.exports={buildOrders,reconcile,record,floorTo};
