/* Nachrichten-Labor (Experiment 2): Sobald eine neue wichtige Meldung zu einem Markt kommt, wird
   (a) der Kursverlauf danach vermessen (Datensammlung, 15 Min. / 1 Std. / 4 Std. / 24 Std.) und
   (b) von mehreren Papier-Konten ein Trade nach unterschiedlichen Regeln eroeffnet (Richtung der Meldung, Fazit mit Nachrichten, KI-Pruefung, Gegenrichtung, Zufall).
   Hier steht nur die reine Logik. Abruf, Handel und Speichern macht lab.js. Spielgeld, keine Orders. */
'use strict';
const Nach=require('../web/js/nachrichten.js');
const NAMES={BTC:'Bitcoin',ETH:'Ethereum',SOL:'Solana',XRP:'XRP Ripple',DOGE:'Dogecoin',ADA:'Cardano',AVAX:'Avalanche',LINK:'Chainlink',DOT:'Polkadot',TRX:'Tron',SUI:'Sui Krypto',BNB:'Binance Coin',LTC:'Litecoin',UNI:'Uniswap',PEPE:'Pepe Coin',HYPE:'Hyperliquid',TAO:'Bittensor',ATOM:'Cosmos Krypto',NEAR:'Near Protocol',AAVE:'Aave',SHIB:'Shiba Inu'};
const SKIP=new Set(['PAXG','XAUT']);
const HORIZONS=[['15m',15],['1h',60],['4h',240],['24h',1440]];
/* Welche Maerkte befragt werden: die umsatzstaerksten, ohne Gold-Token */
function queryItems(markets,n=12){return (markets||[]).filter(m=>!SKIP.has(m.base)).slice(0,n).map(m=>({s:m.base,q:NAMES[m.base]||m.base+' Krypto'}));}
/* Antwort von /api/newsall in die Liste fuer rankAll umbauen und je Markt die Stimmung zusammenfassen */
function collect(res,markets){
  const list=[],sums={};
  for(const m of markets||[]){
    const r=res&&res[m.base];if(!r||!r.items)continue;
    r.items.forEach(it=>list.push({it,sym:m.base,name:NAMES[m.base]||m.base,kind:'crypto'}));
    sums[m.base]=Nach.summarize(r.items);
  }
  return {list,sums};
}
function freshState(){return {seen:{},events:[],watch:[],count:0,traded:0,lastAt:0};}
/* Neue, noch nicht gesehene und frische Meldungen mit ausreichender Wichtigkeit. Alles Gesehene wird gemerkt (auch Zu-Altes), damit nichts doppelt zaehlt. */
function newEvents(nl,ranked,now,o={}){
  const minScore=o.minScore!=null?o.minScore:50,maxAge=(o.maxAgeMin||90)*60e3,out=[];
  for(const e of ranked||[]){
    if(!e.syms||!e.syms.length)continue;
    const id=(e.link||e.key||e.title).slice(0,160);
    if(nl.seen[id])continue;nl.seen[id]=now;
    if(!e.at||now-e.at>maxAge||e.at>now+5*60e3||e.score<minScore)continue;
    out.push({id,at:e.at,title:e.title,source:e.source||'',score:e.score,level:e.level,dir:e.dir,themes:e.themes||[],syms:e.syms,n:e.n||1});
  }
  const keys=Object.keys(nl.seen);if(keys.length>3000)keys.sort((a,b)=>nl.seen[a]-nl.seen[b]).slice(0,keys.length-2000).forEach(k=>delete nl.seen[k]);
  return out;
}
/* Messung starten: Kurs im Moment der Meldung */
function startWatch(nl,ev,sym,price,now){
  const w={id:ev.id+'|'+sym,sym,t0:now,at:ev.at,p0:price,dir:ev.dir,score:ev.score,level:ev.level,themes:ev.themes,title:ev.title.slice(0,140),source:ev.source,ret:{}};
  nl.watch.push(w);nl.count++;return w;
}
/* Folge-Messungen: sobald ein Zeitpunkt erreicht ist, Rendite seit der Meldung eintragen; fertige Messungen wandern in die Verlaufsliste */
function followUps(nl,prices,now,onDone){
  const keep=[];
  for(const w of nl.watch){
    for(const [h,min] of HORIZONS){if(w.ret[h]==null&&now-w.t0>=min*60e3){const p=prices[w.sym];if(p>0&&w.p0>0)w.ret[h]=Math.round((p/w.p0-1)*1e5)/1e3;}}
    if(w.ret['24h']!=null||now-w.t0>26*3600e3){nl.events.push(w);if(nl.events.length>600)nl.events.shift();if(onDone)onDone(w);}else keep.push(w);
  }
  nl.watch=keep;
}
/* Auswertung der Datensammlung: Trifft die Richtung der Meldung die Kursrichtung danach? (nur Meldungen mit klarer Richtung) */
function study(nl){
  const all=nl.events.concat(nl.watch),out={n:all.length,horizons:[],byLevel:[]};
  for(const [h] of HORIZONS){
    const xs=all.filter(w=>w.dir!==0&&w.ret[h]!=null),signed=xs.map(w=>w.ret[h]*w.dir),n=xs.length;
    const m=n?signed.reduce((a,b)=>a+b,0)/n:null,sd=n>1?Math.sqrt(signed.reduce((a,b)=>a+(b-m)**2,0)/(n-1)):null;
    out.horizons.push({h,n,hit:n?xs.filter((w,i)=>signed[i]>0).length/n*100:null,avg:m,se:sd!=null?sd/Math.sqrt(n):null});
  }
  for(const lv of [[0,60,'wichtig (50–69)'],[70,101,'sehr wichtig (70+)']]){
    const xs=all.filter(w=>w.dir!==0&&w.ret['4h']!=null&&w.score>=lv[0]&&w.score<lv[1]),n=xs.length;
    out.byLevel.push({name:lv[2],n,avg:n?xs.reduce((a,w)=>a+w.ret['4h']*w.dir,0)/n:null,hit:n?xs.filter(w=>w.ret['4h']*w.dir>0).length/n*100:null});
  }
  return out;
}
/* Wie ein Konto auf eine Meldung reagiert. ctx: {ev, verdict:{verdict,conf}|null, rand}. Rueckgabe {side,conf,why,needAI?} oder null */
function decide(v,ctx){
  const p=v.params||{},ev=ctx.ev,minScore=p.minScore||60;
  if(ev.score<minScore)return null;
  const dirSide=ev.dir>0?'long':ev.dir<0?'short':null,vd=ctx.verdict&&ctx.verdict.verdict;
  const label=`Meldung ${ev.score}/100: ${ev.title.slice(0,70)}`;
  switch(v.strategy){
    case 'news_dir':if(!dirSide)return null;return {side:dirSide,conf:ev.score,why:label};
    case 'news_fazit':case 'news_ki':{
      if(!dirSide||!vd||vd==='ABWARTEN')return null;
      const vs=vd==='LONG'?'long':'short';if(vs!==dirSide||ctx.verdict.conf<(p.minConf||55))return null;
      return {side:vs,conf:ctx.verdict.conf,why:`Fazit ${vd} ${ctx.verdict.conf} % + ${label}`,needAI:v.strategy==='news_ki'};
    }
    case 'news_gegen':if(!dirSide)return null;return {side:dirSide==='long'?'short':'long',conf:ev.score,why:'Gegenrichtung zur '+label};
    case 'news_zufall':return {side:ctx.rand()<0.5?'long':'short',conf:100,why:'Zufall (Kontrolle), Zeitpunkt wie bei Meldung'};
    default:return null;
  }
}
module.exports={NAMES,HORIZONS,queryItems,collect,freshState,newEvents,startWatch,followUps,study,decide,rank:(list,now)=>Nach.rankAll(list,now)};
