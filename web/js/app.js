
'use strict';
/* ================= Zustand ================= */
const LS='hebel-cockpit-v3';
const uid=()=>Math.random().toString(36).slice(2,9);
const defaults=()=>({
  s:{capital:10000,riskPct:2,maxLev:10,liqPct:80,minLiq:15,feeOpen:0.1,feeClose:0.1,night:0,gap:8,api:'',token:'',me:'',sync:false,autoAI:true,src:'kucoin'},
  prices:{},
  watch:[{sym:'BTC'},{sym:'XRP'},{sym:'ANET'},{sym:'SPCX'}], sel:'XRP',
  exchanges:['Bitpanda','Kraken','KuCoin'],
  events:[{id:uid(),t:'Lock-up SPCX endet',at:'2026-12-08T22:00'},{id:uid(),t:'Fed-Zinsentscheid',at:'2026-12-09T20:00'},{id:uid(),t:'US-Inflationsdaten',at:'2026-12-10T14:30'}],
  pos:[],stops:{},log:[],checks:{},stocks:['ANET','SPCX'],chat:[],dec:{t:0,items:{},gesamt:null},sy:{mod:{},sent:{},snap:{},init:false},
  alias:{SPCX:'SpaceX Aktie',ANET:'Arista Networks',BTC:'Bitcoin',ETH:'Ethereum',XRP:'XRP Ripple',SOL:'Solana'},
  strat:{asset:'SPCX',cap:'',start:'',days:10,vol:3.5,interest:0.18,scale:false,executed:{A:{},B:{}},open:'fall'},
  t:{side:'long',ex:'Bitpanda',margin:'',lev:3,entry:'',stopPct:'auto',rr:2},
  ui:{filter:'all',iv:'15m',mp:'markt',q:'',theme:'auto',pat:true,cm:'klar'}
});
let state=load();
/* Wird die App vom eigenen Server ausgeliefert (workers.dev), laeuft alles unter einer Adresse und der Zugang kommt als Cookie. SESS: null = noch nicht geprueft, true/false = Zugang gueltig oder nicht. */
let HOSTED=/\.workers\.dev$/.test(location.hostname),SESS=null;
if(HOSTED&&!(state.s.api||'').trim())state.s.api=location.origin;
function load(){
  const d=defaults();
  try{
    let r=JSON.parse(localStorage.getItem(LS)||'null');
    if(!r){const o=JSON.parse(localStorage.getItem('hebel-cockpit-v2')||'null');if(o){r={};['s','prices','watch','exchanges','events','pos','stops','log','checks'].forEach(k=>{if(o[k]!==undefined)r[k]=o[k];});if(r.s)delete r.s.cur;}}
    if(r){for(const k in d){if(r[k]!==undefined)d[k]=(d[k]&&typeof d[k]==='object'&&!Array.isArray(d[k]))?Object.assign(d[k],r[k]):r[k];}}
  }catch(e){}
  return d;
}
function save(){try{if(typeof syncAfterSave==='function')syncAfterSave();localStorage.setItem(LS,JSON.stringify(state));}catch(e){}}

/* ================= Helfer ================= */
const N=v=>{if(v===''||v==null)return null;const x=parseFloat(String(v).replace(',','.'));return isFinite(x)?x:null;};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function money(n,d=0){if(n==null||!isFinite(n))return '–';if(typeof src!=='undefined'&&src==='KuCoin')return new Intl.NumberFormat('de-DE',{minimumFractionDigits:d,maximumFractionDigits:d}).format(n)+' USDT';return new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR',minimumFractionDigits:d,maximumFractionDigits:d}).format(n);}
const starIcon=on=>`<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.2 6.1L12 17l-5.5 2.9 1.2-6.1L3.2 9.6l6.1-.8z" fill="${on?'currentColor':'none'}" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
function px(n){if(n==null||!isFinite(n))return '–';const a=Math.abs(n),d=a>=1000?2:a>=100?2:a>=1?3:a>=0.01?4:a>=0.0001?6:8;return new Intl.NumberFormat('de-DE',{minimumFractionDigits:d,maximumFractionDigits:d}).format(n);}
const num=(n,d=1)=>n==null||!isFinite(n)?'–':new Intl.NumberFormat('de-DE',{minimumFractionDigits:d,maximumFractionDigits:d}).format(n);
const pct=(n,d=1)=>n==null||!isFinite(n)?'–':num(n,d)+' %';
const sgn=n=>n==null?'':(n>=0?'pos':'neg');
const rp=n=>n==null||n===''||!isFinite(n)?n:Number(Number(n).toPrecision(7));
const inVal=n=>n==null||n===''?'':String(rp(n)).replace('.',',');
const compact=n=>{if(!n)return '';if(n>=1e9)return num(n/1e9,1)+' Mrd';if(n>=1e6)return num(n/1e6,1)+' Mio';if(n>=1e3)return num(n/1e3,0)+' Tsd';return num(n,0);};
const getP=p=>p.split('.').reduce((o,k)=>o==null?o:o[k],state);
function setP(path,v){const ks=path.split('.'),last=ks.pop();ks.reduce((a,k)=>a[k],state)[last]=v;}
const TZ='Europe/Berlin';
function berlinOff(ms){const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:TZ,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}).formatToParts(new Date(ms)).map(x=>[x.type,x.value]));return Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second)-Math.floor(ms/1000)*1000;}
function bDate(s){if(!s)return null;const[d,t]=s.split('T');const[y,m,da]=d.split('-').map(Number);const[h,mi]=(t||'00:00').split(':').map(Number);if(!y)return null;const nv=Date.UTC(y,m-1,da,h,mi);let ms=nv-berlinOff(nv);ms=nv-berlinOff(ms);return new Date(ms);}
function dur(ms){const m=Math.max(0,Math.round(ms/60000));const d=Math.floor(m/1440),h=Math.floor(m%1440/60),mi=m%60;return (d?d+' T ':'')+(h||d?h+' Std ':'')+mi+' Min';}
const gkey=p=>[p.ex,p.asset,p.side].join('|');
const isStock=s=>state.stocks.includes(s);

/* ================= Live-Kurse ================= */
const live={},raw={};let eurusdt=null,conn='off',src='',lastMsg=0,retry=0,ws=null,krSubs=new Set();
const STABLE=new Set(['EUR','USDC','USDT','FDUSD','TUSD','BUSD','USDP','DAI','AEUR','EURI','USD1','USDE']);
function skipBase(b){return !b||STABLE.has(b)||/(DOWN|BULL|BEAR)$/.test(b)||(/UP$/.test(b)&&b.length>=5);}
function ingestBinance(arr){
  const touched=new Set();
  for(const x of arr){
    const s=x.s;if(s==='EURUSDT'){eurusdt=+x.c;continue;}
    let base,q;
    if(s.endsWith('EUR')){base=s.slice(0,-3);q='E';}else if(s.endsWith('USDT')){base=s.slice(0,-4);q='U';}else continue;
    if(skipBase(base))continue;
    (raw[base]=raw[base]||{})[q]={c:+x.c,o:+x.o,h:+x.h,l:+x.l,qv:+x.q};touched.add(base);
  }
  const now=Date.now();touched.forEach(b=>derive(b,now));
}
function derive(b,now){
  if(isStock(b))return;
  const r=raw[b];let p,o,h,l,vol;
  const useE=r.E&&r.E.qv>0&&(!r.U||!eurusdt||r.E.qv>=0.2*r.U.qv/eurusdt);
  if(useE){p=r.E.c;o=r.E.o;h=r.E.h;l=r.E.l;vol=r.E.qv;}
  else if(r.U&&eurusdt){const k=1/eurusdt;p=r.U.c*k;o=r.U.o*k;h=r.U.h*k;l=r.U.l*k;vol=r.U.qv*k;}
  else return;
  const prev=live[b];
  live[b]={p,chg:o?(p-o)/o*100:null,hi:h,lo:l,vol,at:now,dir:prev?(p>prev.p?1:p<prev.p?-1:prev.dir):0};
}
function connectBinance(){
  if(ws){try{ws.onclose=null;ws.close();}catch(e){}}
  conn='connecting';src='Binance';
  let w;try{w=new WebSocket('wss://stream.binance.com:9443/ws/!miniTicker@arr');}catch(e){failover();return;}
  ws=w;
  w.onopen=()=>{conn='live';retry=0;lastMsg=Date.now();};
  w.onmessage=ev=>{lastMsg=Date.now();try{const d=JSON.parse(ev.data);if(Array.isArray(d))ingestBinance(d);}catch(e){}};
  w.onclose=()=>{if(ws!==w)return;conn='off';failover();};
}
/* KuCoin ueber den eigenen Server (Browser duerfen KuCoin nicht direkt abfragen). Preise in USDT, so wie du dort handelst. */
let kcTimer=null,kcFails=0;
const useKC=()=>state.s.src!=='binance'&&srvOk();
async function kcPoll(){
  if(src!=='KuCoin')return;
  if(document.visibilityState!=='visible'){kcTimer=setTimeout(kcPoll,6000);return;}
  try{
    const j=await api('/api/kc?what=tickers',{attempts:1,timeout:15000}),now=Date.now();
    for(const b in j.t){if(skipBase(b)||isStock(b))continue;const v=j.t[b],prev=live[b];live[b]={p:v[0],chg:v[1],hi:v[2],lo:v[3],vol:v[4],at:now,dir:prev?(v[0]>prev.p?1:v[0]<prev.p?-1:prev.dir):0};}
    conn='live';lastMsg=now;kcFails=0;
  }catch(e){kcFails++;if(kcFails>=3){src='';conn='off';retry=0;connectBinance();return;}}
  kcTimer=setTimeout(kcPoll,8000);
}
function connectKC(){
  if(ws){try{ws.onclose=null;ws.close();}catch(e){}ws=null;}
  clearTimeout(kcTimer);conn='connecting';src='KuCoin';kcFails=0;kcPoll();
}
function connectLive(){if(useKC())connectKC();else connectBinance();}
function failover(){retry++;if(retry>=3){connectKraken();return;}setTimeout(connectBinance,Math.min(8000,1000*2**retry));}
function krSymbols(){const s=new Set([...state.watch.map(w=>w.sym),...state.pos.map(p=>p.asset),state.sel]);return [...s].filter(x=>x&&!STABLE.has(x));}
function connectKraken(){
  if(ws){try{ws.onclose=null;ws.close();}catch(e){}}
  conn='connecting';src='Kraken';krSubs=new Set();
  let w;try{w=new WebSocket('wss://ws.kraken.com/v2');}catch(e){conn='off';setTimeout(connectKraken,10000);return;}
  ws=w;
  w.onopen=()=>{conn='live';lastMsg=Date.now();krSync();};
  w.onmessage=ev=>{lastMsg=Date.now();try{const d=JSON.parse(ev.data);if(d.channel==='ticker'&&d.data){const now=Date.now();d.data.forEach(t=>{const b=t.symbol.split('/')[0];const p=+t.last,prev=live[b];live[b]={p,chg:t.change_pct!=null?+t.change_pct:null,hi:+t.high,lo:+t.low,vol:(+t.volume||0)*p,at:now,dir:prev?(p>prev.p?1:p<prev.p?-1:prev.dir):0};});}}catch(e){}};
  w.onclose=()=>{if(ws!==w)return;conn='off';setTimeout(connectKraken,5000);};
}
function krSync(){
  if(src!=='Kraken'||!ws||ws.readyState!==1)return;
  const add=krSymbols().filter(s=>!krSubs.has(s));if(!add.length)return;
  add.forEach(s=>krSubs.add(s));
  ws.send(JSON.stringify({method:'subscribe',params:{channel:'ticker',symbol:add.map(s=>s+'/EUR')}}));
}
function priceOf(a){const l=live[a],m=state.prices[a];if(l&&(l.srv||conn==='live'||!(m&&m.p)))return l.p;return m&&m.p?m.p:null;}
function ageMin(a){const l=live[a],m=state.prices[a];if(l&&l.srv)return (Date.now()-l.at)/60000;if(l&&conn==='live')return 0;if(l&&!(m&&m.p))return (Date.now()-l.at)/60000;return m&&m.at?(Date.now()-m.at)/60000:null;}
function statusText(){
  const n=Object.keys(live).length;
  if(conn==='live')return `Live · ${src}${src==='KuCoin'?' (USDT)':''} · ${n} Märkte`;
  if(conn==='connecting')return 'Verbinde …';
  return 'Offline · manuelle Kurse';
}

/* ================= Charts-Daten ================= */
const cc={};
const IVMIN={'5m':5,'15m':15,'1h':60,'4h':240,'1d':1440};
async function candles(sym,iv){
  const key=sym+iv,c=cc[key];
  if(c&&(c.pend||Date.now()-c.t<60000))return c.d;
  const ent=c||(cc[key]={t:0,d:null});ent.pend=true;
  let d=null;
  if(isStock(sym)){try{d=await serverCandles(sym,iv);}catch(e){}}
  else if(src==='KuCoin'){try{const j=await api(`/api/kc?what=candles&symbol=${encodeURIComponent(sym)}&interval=${iv}&limit=500`,{attempts:1,timeout:20000});if(Array.isArray(j)&&j.length>=30)d=j;}catch(e){}}
  if(!d&&!isStock(sym))for(const q of ['EUR','USDT']){
    try{
      if(q==='USDT'&&!eurusdt)continue;
      const r=await fetch(`https://api.binance.com/api/v3/klines?symbol=${sym}${q}&interval=${iv}&limit=500`);
      if(!r.ok)continue;const j=await r.json();if(!Array.isArray(j)||!j.length)continue;
      const k=q==='USDT'?1/eurusdt:1;
      d=j.map(x=>({t:x[0],o:+x[1]*k,h:+x[2]*k,l:+x[3]*k,c:+x[4]*k,v:+x[5]}));break;
    }catch(e){}
  }
  if(!d&&!isStock(sym)){
    try{
      const r=await fetch(`https://api.kraken.com/0/public/OHLC?pair=${sym==='BTC'?'XBT':sym}EUR&interval=${IVMIN[iv]}`);
      const j=await r.json();const k=Object.keys(j.result||{}).find(x=>x!=='last');
      if(k)d=j.result[k].slice(-500).map(x=>({t:x[0]*1000,o:+x[1],h:+x[2],l:+x[3],c:+x[4],v:+x[6]}));
    }catch(e){}
  }
  ent.d=d;ent.t=d?Date.now():Date.now()-50000;ent.pend=false;
  if(d){try{ent.pat=Patterns.detect(d);ent.bt=null;setTimeout(()=>{try{ent.bt=Patterns.backtest(d,{horizon:12});if(tab==='terminal')updatePatterns(true);}catch(e){}},60);}catch(e){}}
  if(tab==='terminal'){drawChart();updateTradeOut();}
  return d;
}
function atrPct(sym){
  const c=cc[sym+'4h'];if(!c||!c.d||c.d.length<16)return null;const d=c.d;let sum=0;
  for(let i=d.length-14;i<d.length;i++)sum+=Math.max(d[i].h-d[i].l,Math.abs(d[i].h-d[i-1].c),Math.abs(d[i].l-d[i-1].c));
  return sum/14/d[d.length-1].c*100;
}
function autoStop(sym){const a=atrPct(sym);return a?Math.min(20,Math.max(1.5,Math.round(a*1.5*10)/10)):null;}
function loadSel(){candles(state.sel,state.ui.iv);candles(state.sel,'4h');}

/* ================= Rechenkern ================= */
function calc(items,stop,tp,price,dir=1,nights=0){
  const S=state.s;let margin=0,vol=0,units=0;
  items.forEach(i=>{const v=i.margin*i.lev;margin+=i.margin;vol+=v;units+=v/i.entry;});
  if(!units||!margin)return null;
  const avg=vol/units,f=S.liqPct/100,liq=avg-dir*f*margin/units;
  const fees=vol*(S.feeOpen+S.feeClose)/100+vol*S.night/100*nights;
  const pnl=p=>dir*units*(p-avg);
  const m={margin,vol,units,avg,lev:vol/margin,liq,fees,pnl,dir,stop,tp,price,f};
  m.liqDist=price?dir*(price-liq)/price*100:null;
  m.lossStop=stop?-pnl(stop)+fees:null;
  m.lossStopPct=stop?m.lossStop/S.capital*100:null;
  m.lossLiq=f*margin;
  m.tpGain=tp?pnl(tp)-fees:null;
  m.rr=tp&&stop&&m.lossStop>0?m.tpGain/m.lossStop:null;
  if(price){const gp=price*(1-dir*S.gap/100);m.gapLiq=dir*(gp-liq)<=0;m.gapLoss=m.gapLiq?margin:Math.max(0,-pnl(gp)+fees);}
  m.now=price?pnl(price)-fees:null;
  return m;
}
function flagsOf(m){
  const S=state.s,out=[],A=(l,t)=>out.push({l,t});
  if(!m)return out;
  if(!m.stop)A('red',`Kein Stop-Loss. Verlust bis zur Liquidation: ${money(m.lossLiq)} (${pct(m.lossLiq/S.capital*100)} deines Kapitals).`);
  else{
    if(m.price&&m.dir*(m.price-m.stop)<=0)A('red','Der Stop liegt auf der falschen Seite des Kurses und würde sofort auslösen.');
    if(m.dir*(m.stop-m.liq)<=0)A('red',`Die Liquidation (${px(m.liq)}) kommt vor dem Stop (${px(m.stop)}). Der Stop schützt dann nicht.`);
    if(m.lossStopPct>S.riskPct*2)A('red',`Verlust bis Stop ${money(m.lossStop)} = ${pct(m.lossStopPct)} des Kapitals, mehr als das Doppelte deines Limits (${pct(S.riskPct)}).`);
    else if(m.lossStopPct>S.riskPct*1.001)A('amber',`Verlust bis Stop ${money(m.lossStop)} = ${pct(m.lossStopPct)} des Kapitals, über deinem Limit (${pct(S.riskPct)}).`);
  }
  if(m.liqDist!=null&&m.liqDist<S.minLiq)A(m.liqDist<8?'red':'amber',`Nur ${pct(m.liqDist)} Abstand zur Liquidation (Mindestwert ${pct(S.minLiq,0)}).`);
  if(m.lev>S.maxLev+0.001)A('amber',`Effektiver Hebel ${num(m.lev)}x liegt über deinem Maximum (${S.maxLev}x).`);
  if(m.margin>S.capital+0.01)A('red',`Einsatz ${money(m.margin)} übersteigt dein Kapital (${money(S.capital)}).`);
  if(m.gapLiq)A('amber',`Bei einem Kurssprung von ${pct(S.gap,0)} wirst du liquidiert, der Stop greift dann nicht.`);
  if(m.rr!=null&&m.rr<1.5)A('amber',`Chance/Risiko nur ${num(m.rr,2)} : 1 (Ziel mindestens 1,5 : 1).`);
  return out;
}
const sev=fl=>fl.some(x=>x.l==='red')?'red':fl.length?'amber':'green';
function groups(){
  const map={};
  state.pos.forEach(p=>{const k=gkey(p);(map[k]=map[k]||{key:k,ex:p.ex,asset:p.asset,side:p.side,list:[]}).list.push(p);});
  return Object.values(map).map(g=>{
    const dir=g.side==='short'?-1:1,st=state.stops[g.key]||{};
    g.nights=Math.max(0,Math.floor((Date.now()-Math.min(...g.list.map(p=>p.at)))/86400000));
    g.m=calc(g.list.map(p=>({margin:p.margin,lev:p.lev,entry:p.entry})),N(st.stop),N(st.tp),priceOf(g.asset),dir,g.nights);
    g.flags=flagsOf(g.m);return g;
  });
}
const usedMargin=()=>state.pos.reduce((a,p)=>a+p.margin,0);
function stopSuggestion(m){const S=state.s,r=S.capital*S.riskPct/100;return r>m.fees?m.avg-m.dir*(r-m.fees)/m.units:null;}
function advise(g){
  const m=g.m;
  if(!m.price)return {l:'amber',t:'Kein Kurs für '+g.asset+'. Trage ihn manuell ein.'};
  const age=ageMin(g.asset),stale=age!=null&&age>120?` (Kurs ${dur(age*60000)} alt)`:'';
  const sug=stopSuggestion(m),dir=m.dir;
  if(!m.stop)return {l:'red',t:'Stop-Loss fehlt. Jetzt setzen'+(sug?`, Vorschlag ${px(sug)}.`:'.'),v:sug};
  if(dir*(m.price-m.stop)<=0)return {l:'red',t:'Stop erreicht. Position schließen.'+stale};
  if(m.tp&&dir*(m.price-m.tp)>=0)return {l:'green',t:'Take-Profit erreicht. Gewinn sichern.'+stale};
  if(m.liqDist<8)return {l:'red',t:`Nur ${pct(m.liqDist)} bis zur Liquidation. Verkleinern oder absichern.`};
  const moved=dir*(m.price-m.avg),risk=dir*(m.avg-m.stop);
  if(risk>0&&moved>=risk)return {l:'green',t:`Mehr als dein Risiko im Plus. Stop auf Einstand (${px(m.avg)}) nachziehen sichert den Gewinn.`,v:m.avg};
  return {l:stale?'amber':'green',t:'Nichts zu tun. Stop und Ziel stehen.'+stale};
}
function watchSignal(w){
  const p=priceOf(w.sym),lo=N(w.lo),hi=N(w.hi),mx=N(w.max);
  if(!p)return {lvl:'wait',head:'Kurs fehlt'};
  if(mx&&p>mx)return {lvl:'no',head:'Nicht kaufen'};
  if(lo&&hi){if(p>hi)return {lvl:'wait',head:'Warten'};if(p>=lo)return {lvl:'go',head:'Kaufzone'};return {lvl:'caution',head:'Unter Zone'};}
  return {lvl:'wait',head:'Keine Zone'};
}

/* ================= Trade-Assistent ================= */
function assist(){
  const S=state.s,t=state.t,asset=state.sel,dir=t.side==='short'?-1:1,price=priceOf(asset);
  const entry=N(t.entry)||price,lev=Math.max(1,N(t.lev)||1),rr=N(t.rr)||2;
  const pstop=t.stopPct==='pattern'?patternStop(asset,dir,entry):null;
  const sp=pstop?Math.abs(entry-pstop)/entry*100:(t.stopPct==='auto'||t.stopPct==='pattern')?(autoStop(asset)||5):N(t.stopPct);
  if(!entry)return {html:`<div class="empty">Für ${esc(asset)} gibt es noch keinen Kurs. Trage unten im Chart-Bereich einen Kurs ein oder gib deinen Einstiegskurs an.</div>`};
  if(!sp||sp<=0)return {html:'<div class="empty">Wähle einen Stop-Abstand.</div>'};
  const sf=sp/100,feeF=(S.feeOpen+S.feeClose)/100,riskEur=S.capital*S.riskPct/100,free=S.capital-usedMargin();
  const recLev=Math.max(1,Math.min(S.maxLev,Math.floor(S.liqPct/100/(1.5*sf))));
  const stop=pstop||entry*(1-dir*sf),tp=entry*(1+dir*sf*rr),key=[t.ex,asset,t.side].join('|');
  const ex=state.pos.filter(p=>gkey(p)===key).map(p=>({margin:p.margin,lev:p.lev,entry:p.entry}));
  const exLoss=ex.reduce((a,i)=>{const v=i.margin*i.lev,u=v/i.entry;return a+dir*u*(i.entry-stop)+v*feeF;},0);
  const maxMargin=Math.max(0,Math.min(free,(riskEur-Math.max(0,exLoss))/(lev*(sf+feeF))));
  const manual=N(t.margin),margin=manual||(maxMargin>=1?maxMargin:0);
  const m=margin>0?calc(ex.concat([{margin,lev,entry}]),stop,tp,price||entry,dir):null;
  if(!m)return {html:'<div class="empty">Kein freies Risikobudget für einen weiteren Kauf. Verkleinere den Stop-Abstand oder erhöhe das Risikolimit in den Einstellungen.</div>'};
  const fl=flagsOf(m);
  if(lev>recLev)fl.unshift({l:'amber',t:`Bei ${num(sp)} % Stop-Abstand sind höchstens ${recLev}x sinnvoll, damit die Liquidation klar hinter dem Stop liegt.`});
  if(margin>free+0.01)fl.unshift({l:'red',t:`Du hast nur ${money(free)} frei.`});
  const v=sev(fl),vt={red:['no','Nicht empfohlen'],amber:['caution','Mit Vorsicht'],green:['go','In Ordnung']}[v];
  const merged=ex.length?`<p class="small mute" style="margin:6px 0 0">Zusammenlegung: Die Zahlen gelten für die <b>Gesamtposition</b> bei ${esc(t.ex)} nach dem Kauf. Der neue Stop ersetzt den alten.</p>`:'';
  return {m,margin,entry,lev,stop,tp,key,asset,html:`
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span class="pill ${vt[0]}">${vt[1]}</span>
    <span class="small">${manual?'Dein Einsatz':'Empfohlener Einsatz'} <b class="mono">${money(margin)}</b> × <b class="mono">${num(lev,0)}x</b> = <b class="mono">${money(margin*lev)}</b> Volumen</span></div>
    <p style="margin:8px 0 0" class="small">Läuft der Kurs ${num(sp)} % gegen dich: <b class="mono neg">−${money(m.lossStop)}</b> (${pct(m.lossStopPct)} deines Kapitals). Erreicht er das Ziel: <b class="mono pos">+${money(m.tpGain)}</b>.</p>
    ${merged}
    <div class="kv"><div><span>Einstieg</span><b>${px(entry)}</b></div><div><span>Stop-Loss</span><b class="neg">${px(stop)}</b></div><div><span>Take-Profit</span><b class="pos">${px(tp)}</b></div><div><span>Liquidation</span><b>${px(m.liq)}</b></div>
    <div><span>Abstand Liq.</span><b>${pct(dir*(entry-m.liq)/entry*100)}</b></div><div><span>Chance/Risiko</span><b>${m.rr?num(m.rr,1)+' : 1':'–'}</b></div><div><span>Max. Einsatz (Risiko)</span><b>${money(maxMargin)}</b></div><div><span>Max. sinnvoller Hebel</span><b>${recLev}x</b></div></div>
    ${flagsHtml(fl)}
    <div style="margin-top:10px"><button class="p" data-act="addtrade" style="width:100%">Trade eintragen</button><div class="small mute" style="margin-top:4px">Erst eintragen, wenn du bei der Börse wirklich gekauft hast.</div></div>`};
}
const flagsHtml=fl=>fl.length?`<ul class="flags">${fl.map(x=>`<li class="${x.l}">${esc(x.t)}</li>`).join('')}</ul>`:`<ul class="flags"><li class="green">Keine Warnungen nach deinen Regeln.</li></ul>`;

/* ================= Alarme ================= */
let alerts=[],fired={},actx=null;
function beep(){try{actx=actx||new (window.AudioContext||window.webkitAudioContext)();const o=actx.createOscillator(),g=actx.createGain();o.connect(g);g.connect(actx.destination);o.frequency.value=880;g.gain.value=0.06;o.start();o.stop(actx.currentTime+0.3);}catch(e){}}
function checkAlerts(){
  groups().forEach(g=>{
    const m=g.m;if(!m||!m.price)return;
    const conds=[['stop',m.stop&&m.dir*(m.price-m.stop)<=0,`${g.asset}: Stop-Loss erreicht (${px(m.stop)}). Position schließen.`,'red'],
      ['tp',m.tp&&m.dir*(m.price-m.tp)>=0,`${g.asset}: Take-Profit erreicht (${px(m.tp)}). Gewinn sichern.`,'amber'],
      ['liq',m.liqDist!=null&&m.liqDist<5,`${g.asset}: Nur noch ${pct(m.liqDist)} bis zur Liquidation.`,'red']];
    conds.forEach(([k,on,msg,l])=>{const id=g.key+':'+k;if(on&&!fired[id]){fired[id]=1;alerts.push({id,msg,l});beep();try{if(window.Notification&&Notification.permission==='granted')new Notification('Hebel-Cockpit',{body:msg});}catch(e){}}else if(!on)delete fired[id];});
  });
  const el=document.getElementById('alerts');
  if(el)el.innerHTML=alerts.map((a,i)=>`<div class="banner ${a.l}" role="alert"><b>${esc(a.msg)}</b><button class="s" data-act="dismiss" data-i="${i}">Ok</button></div>`).join('');
  document.title=(alerts.length?'(!) ':'')+'Hebel-Cockpit Live';
}

/* ================= Ansichten ================= */
const TABS=[['entscheidung','Entscheidung'],['terminal','Terminal'],['strategien','Szenarien'],['bot','Bot'],['news','News & Frage'],['log','Log'],['einstellungen','Einstellungen']];
const TAB_SHORT={entscheidung:'Fazit',terminal:'Handel',strategien:'Szenarien',bot:'Bot',news:'News',log:'Log',einstellungen:'Einstell.'};
const TAB_ICON={bot:'<rect x="5" y="9" width="14" height="10" rx="3"/><path d="M12 5v4M9.5 13.5h.01M14.5 13.5h.01M9.5 16.5h5"/>',entscheidung:'<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6.5"/>',terminal:'<path d="M3 17l6-7 4 4 8-10"/><path d="M3 21h18"/>',strategien:'<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',news:'<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 9h8M8 13h8M8 17h5"/>',log:'<path d="M8 6h12M8 12h12M8 18h12"/><path d="M4 6h.01M4 12h.01M4 18h.01"/>',einstellungen:'<path d="M5 6h14M5 12h14M5 18h14"/><circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="8" cy="18" r="2"/>'};
let tab=(location.hash||'#entscheidung').slice(1);if(!TABS.some(t=>t[0]===tab))tab='entscheidung';

function viewTerminal(){
  const mp=state.ui.mp;
  return `<div id="alerts"></div><div id="evbar"></div>
  <div class="mnav" id="mnav">${[['markt','Märkte'],['chart','Chart'],['trade','Trade'],['pos','Positionen']].map(([k,l])=>`<button class="${mp===k?'on':''}" data-act="mp" data-v="${k}">${l}</button>`).join('')}</div>
  <div class="term">
    <section class="panel ${mp==='markt'?'show':''}" id="pMarket" aria-label="Märkte">
      <div class="toolbar"><input id="q" placeholder="Markt suchen, z. B. DOGE" value="${esc(state.ui.q)}" aria-label="Markt suchen">
      <div class="chips">${[['all','Alle'],['watch','Watchlist'],['pos','Positionen'],['up','Gewinner'],['down','Verlierer']].map(([k,l])=>`<button class="chip ${state.ui.filter===k?'on':''}" data-act="filter" data-v="${k}">${l}</button>`).join('')}</div></div>
      <details class="addbox"><summary>Aktie hinzufügen</summary><div class="row" style="margin:8px 0"><div class="f" style="flex:1"><label for="newstock">Ticker (Kurs braucht Server)</label><input id="newstock" placeholder="z. B. TSLA"></div><button data-act="addstock">+</button></div>${stockPresetsHtml()}</details><div class="scroll" id="mkt"></div>
    </section>
    <section class="panel ${mp==='chart'?'show':''}" id="pDetail" aria-label="Chart"><div id="dGlanceTop"></div><div id="dHead"></div><canvas id="chart" aria-label="Kursverlauf"></canvas><div id="chartLegend" class="clg" aria-label="Legende"></div><div id="dGlance"></div><details class="gl-more" id="glMore"><summary>Mehr Details: Lagebild, Kennzahlen, Muster</summary><div id="dLage"></div><div id="dStats"></div><div id="dPat"></div></details></section>
    <section class="panel ${mp==='trade'?'show':''}" id="pTrade" aria-label="Trade"><div id="recBox"></div><div id="tradeIn"></div><div id="tradeOut" style="margin-top:8px"></div></section>
    <section class="panel ${mp==='pos'?'show':''}" id="pPos" aria-label="Positionen"><div id="sumTiles"></div><div id="posList"></div></section>
  </div>`;
}
function chips(path,vals,suffix='',lab){const c=getP(path);return `<div class="chips">${vals.map(v=>`<button class="chip ${String(c)===String(v)?'on':''}" data-act="chip" data-path="${path}" data-v="${v}">${lab&&lab[v]||v+suffix}</button>`).join('')}</div>`;}
function inp(path,label,o={}){
  const v=getP(path),t=o.type||'num',cls='f '+(o.w||'');
  if(o.options)return `<div class="${cls}"><label for="${path}">${label}</label><select id="${path}" data-path="${path}" data-t="text">${o.options.map(x=>`<option${x===v?' selected':''}>${esc(x)}</option>`).join('')}</select></div>`;
  if(t==='dt')return `<div class="${cls}"><label for="${path}">${label}</label><input id="${path}" type="datetime-local" data-path="${path}" data-t="text" value="${esc(v)}"></div>`;
  return `<div class="${cls}"><label for="${path}">${label}</label><input id="${path}" ${path==='s.token'?'type="password" autocomplete="off"':''} ${t==='num'?'inputmode="decimal"':''} data-path="${path}" data-t="${t}" value="${esc(t==='num'?inVal(v):(v??''))}" placeholder="${esc(o.ph||'')}"></div>`;
}

/* Markt-Liste */
function marketRows(){
  const q=state.ui.q.trim().toUpperCase(),f=state.ui.filter;
  const map={};
  Object.entries(live).forEach(([sym,l])=>map[sym]={sym,p:l.p,chg:l.chg,vol:l.vol,dir:l.dir,stock:!!l.srv});
  const extra=[...state.watch.map(w=>w.sym),...state.pos.map(p=>p.asset),state.sel];
  extra.forEach(sym=>{if(!map[sym]&&priceOf(sym))map[sym]={sym,p:priceOf(sym),chg:null,vol:0,dir:0,manual:1};});
  /* Eigene Aktien immer zeigen, auch wenn noch kein Kurs da ist (Server fehlt). */
  state.stocks.forEach(sym=>{if(!map[sym])map[sym]={sym,p:null,chg:null,vol:0,dir:0,stock:true,noprice:true};});
  /* Suche findet auch Vorschlaege per Name (z. B. "Arista"), die noch nicht hinzugefuegt sind. */
  if(q&&typeof STOCK_PRESETS!=='undefined')STOCK_PRESETS.forEach(([sym,name])=>{if(!map[sym]&&(sym.includes(q)||name.toUpperCase().includes(q)))map[sym]={sym,p:null,chg:null,vol:0,dir:0,stock:true,noprice:true,preset:true,name};});
  let arr=Object.values(map).sort((a,b)=>(b.noprice?1:0)-(a.noprice?1:0)||b.vol-a.vol);
  const W=new Set(state.watch.map(w=>w.sym)),P=new Set(state.pos.map(p=>p.asset));
  if(q)arr=arr.filter(x=>x.preset||x.sym.includes(q)||(state.alias[x.sym]||'').toUpperCase().includes(q));
  else if(f==='watch')arr=arr.filter(x=>W.has(x.sym));
  else if(f==='pos')arr=arr.filter(x=>P.has(x.sym));
  else if(f==='up')arr=arr.filter(x=>x.chg!=null).slice(0,120).sort((a,b)=>b.chg-a.chg).slice(0,40);
  else if(f==='down')arr=arr.filter(x=>x.chg!=null).slice(0,120).sort((a,b)=>a.chg-b.chg).slice(0,40);
  return {rows:arr.slice(0,150),W};
}
function mkSignal(sym){
  try{
    if(typeof decEntry!=='function')return '';
    const e=decEntry(sym);if(!e.d)return '';
    const v=e.d.verdict,cl=v==='LONG'?'long':v==='SHORT'?'short':'wait',t=v==='LONG'?'LONG':v==='SHORT'?'SHORT':'WARTEN';
    return `<span class="sg sg-${cl}" title="Entscheidung: ${t}, ${e.d.conf} % sicher">${t}${v==='ABWARTEN'?'':` <i>${e.d.conf}%</i>`}</span>`;
  }catch(x){return '';}
}
function mkRow(r,W){
  const l=live[r.sym],name=r.name||state.alias[r.sym]||'';
  const range=l&&l.hi>l.lo&&r.p?Math.max(0,Math.min(100,(r.p-l.lo)/(l.hi-l.lo)*100)):null;
  const chg=r.chg!=null?`<span class="chg ${r.chg>0?'up':r.chg<0?'down':''}">${r.chg>=0?'+':'−'}${num(Math.abs(r.chg))} %</span>`:'<span class="chg"></span>';
  const pr=r.noprice?`<span class="small mute">${state.s.api?'lädt …':'kein Kurs'}</span>`:`<b class="mono">${px(r.p)}</b>`;
  const star=r.preset?`<button class="chip" data-act="addpreset" data-v="${esc(r.sym)}" aria-label="${esc(r.sym)} hinzufügen">+</button>`:`<button class="star ${W.has(r.sym)?'on':''}" data-act="star" data-sym="${esc(r.sym)}" aria-label="${esc(r.sym)} Watchlist">${starIcon(W.has(r.sym))}</button>`;
  return `<div class="mk ${r.sym===state.sel?'sel':''}" data-sel="${esc(r.sym)}" tabindex="0" role="button" aria-label="${esc(r.sym)} auswählen">
    <div class="mk-star">${star}</div>
    <div class="mk-name"><b>${esc(r.sym)}</b>${r.stock?'<em>Aktie</em>':''}<span>${esc(name)}</span></div>
    <div class="mk-sig">${mkSignal(r.sym)}</div>
    <div class="mk-px">${pr}${chg}</div>
    ${range!=null?`<div class="mk-rng" title="Kurs im 24-Std.-Bereich: Tief links, Hoch rechts"><i style="left:${range.toFixed(0)}%"></i></div>`:''}
  </div>`;
}
function updateMarket(){
  const el=document.getElementById('mkt');if(!el)return;
  const {rows,W}=marketRows();
  if(!rows.length){el.innerHTML=`<div class="empty">${conn==='live'?'Keine Treffer.':'Noch keine Live-Daten. Warte auf die Verbindung oder füge Märkte über die Suche zur Watchlist hinzu.'}</div>`;return;}
  const P=new Set(state.pos.map(p=>p.asset)),mine=r=>W.has(r.sym)||P.has(r.sym)||state.stocks.includes(r.sym);
  const grouped=state.ui.filter==='all'&&!state.ui.q.trim();
  let html;
  if(grouped){
    const my=rows.filter(mine),rest=rows.filter(r=>!mine(r));
    html=(my.length?`<div class="mk-h">Meine Märkte <span>${my.length}</span></div>${my.map(r=>mkRow(r,W)).join('')}`:'')+(rest.length?`<div class="mk-h">Alle Märkte <span>nach Handelsvolumen</span></div>${rest.map(r=>mkRow(r,W)).join('')}`:'');
  }else html=rows.map(r=>mkRow(r,W)).join('');
  const st=el.scrollTop;el.innerHTML=html;el.scrollTop=st;
}

/* Detail */
const symUnit=sym=>isStock(sym)?'€':(typeof src!=='undefined'&&src==='KuCoin'?'USDT':'€');
function buildDetail(){
  if(typeof updatePatterns==='function')setTimeout(()=>updatePatterns(true),0);
  const el=document.getElementById('dHead');if(!el)return;
  const sym=state.sel,w=state.watch.find(x=>x.sym===sym),hasLive=!!live[sym]&&conn==='live';
  el.innerHTML=`<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:space-between">
    <div style="display:flex;gap:8px;align-items:baseline"><button class="star ${w?'on':''}" data-act="star" data-sym="${esc(sym)}" aria-label="Watchlist">${starIcon(!!w)}</button><h2 style="margin:0;font-size:20px">${esc(sym)}<span class="mute" style="font-weight:400"> / ${symUnit(sym)==='€'?'EUR':'USDT'}</span></h2></div>
    <div style="text-align:right"><span class="big" id="dPrice"></span> <span class="mono" id="dChg"></span></div></div>
    <div class="chips" style="margin:8px 0">${Object.keys(IVMIN).map(k=>`<button class="chip ${state.ui.iv===k?'on':''}" data-act="iv" data-v="${k}">${k}</button>`).join('')}<span class="chart-sep"></span>${[['klar','Klar'],['analyse','Analyse'],['alles','Alles']].map(([k,l])=>`<button class="chip ${(state.ui.cm||'klar')===k?'on':''}" data-act="chartmode" data-v="${k}" aria-pressed="${(state.ui.cm||'klar')===k}">${l}</button>`).join('')}<span class="chart-sep"></span><button class="chip zm" data-act="zoom" data-v="-1" aria-label="Näher heranzoomen, weniger Kerzen">+</button><button class="chip zm" data-act="zoom" data-v="1" aria-label="Weiter herauszoomen, mehr Kerzen">−</button><span id="czl" class="small mute"></span></div>
    ${!hasLive?`<div class="row" style="margin-bottom:8px"><div class="f w2"><label for="mp">Kurs ${esc(sym)} manuell</label><input id="mp" inputmode="decimal" data-price="${esc(sym)}" value="${inVal((state.prices[sym]||{}).p)}"></div><span class="small mute" style="padding-bottom:6px">Kein Live-Kurs für diesen Markt.</span></div>`:''}`;
  const z=document.getElementById('dStats');
  if(z){z.dataset.sym=sym;}
  updateDetail();
}
function updateDetail(){
  if(typeof fillGlance==='function')fillGlance();
  const sym=state.sel,l=live[sym],p=priceOf(sym);
  const dp=document.getElementById('dPrice'),dc=document.getElementById('dChg');
  if(dp){dp.textContent=p?px(p)+' '+symUnit(sym):'–';dp.className='big '+(l&&l.dir>0?'pos':l&&l.dir<0?'neg':'');}
  if(dc){const c=l&&l.chg;dc.textContent=c!=null?(c>=0?'+':'')+num(c)+' %':'';dc.className='mono '+sgn(c);}
  const z=document.getElementById('dStats');if(!z||z.contains(document.activeElement))return;
  const w=state.watch.find(x=>x.sym===sym),a=atrPct(sym),s=w?watchSignal(w):null;
  z.innerHTML=`<div class="kv">${l?`<div><span>24 h Hoch</span><b>${px(l.hi)}</b></div><div><span>24 h Tief</span><b>${px(l.lo)}</b></div><div><span>Volumen 24 h</span><b>${compact(l.vol)} €</b></div>`:''}<div><span>Schwankung (ATR 4 h)</span><b>${a?num(a,2)+' %':'lädt …'}</b></div></div>
  ${w?`<div class="row"><div class="f w1"><label for="zlo">Kaufzone von</label><input id="zlo" inputmode="decimal" data-path="watch.${state.watch.indexOf(w)}.lo" data-t="num" value="${inVal(w.lo)}"></div><div class="f w1"><label for="zhi">bis</label><input id="zhi" inputmode="decimal" data-path="watch.${state.watch.indexOf(w)}.hi" data-t="num" value="${inVal(w.hi)}"></div><div class="f w1"><label for="zmx">Nicht kaufen über</label><input id="zmx" inputmode="decimal" data-path="watch.${state.watch.indexOf(w)}.max" data-t="num" value="${inVal(w.max)}"></div><span class="pill ${s.lvl}" style="margin-bottom:6px">${s.head}</span></div>`:'<div class="small mute">Mit dem Stern in die Watchlist aufnehmen, dann kannst du eine Kaufzone mit Signal festlegen.</div>'}`;
}

/* Trade-Ticket */
function buildTradeIn(){
  const el=document.getElementById('tradeIn');if(!el)return;
  const t=state.t,a=autoStop(state.sel);
  el.innerHTML=`<h2>Neuer Trade · ${esc(state.sel)}</h2>
  <div class="row">${inp('t.ex','Börse',{options:state.exchanges,w:'w2'})}
  <div class="f"><label>Richtung</label><div class="chips">${['long','short'].map(v=>`<button class="chip ${t.side===v?'on':''}" data-act="chip" data-path="t.side" data-v="${v}">${v==='long'?'Long':'Short'}</button>`).join('')}</div></div></div>
  <div class="step">Stop-Abstand</div>${chips('t.stopPct',['auto','pattern',2,3,5,8,10],' %',{auto:a?`Auto ${num(a)} %`:'Auto',pattern:'Muster'})}
  <div class="step">Hebel</div>${chips('t.lev',[1,2,3,5,10,20],'x')}
  <div class="step">Ziel (Chance : Risiko)</div>${chips('t.rr',[1.5,2,3],' : 1')}
  <div class="row" style="margin-top:10px">${inp('t.margin','Einsatz €',{w:'w3',ph:'Empfehlung'})}${inp('t.entry','Einstieg',{w:'w2',ph:'Live-Kurs'})}</div>`;
}
function updateTradeOut(){const el=document.getElementById('tradeOut');if(el&&!el.contains(document.activeElement))el.innerHTML=assist().html;}

/* Positionen */
function updatePos(force){
  const list=document.getElementById('posList'),tiles=document.getElementById('sumTiles');if(!list)return;
  const S=state.s,gs=groups(),used=usedMargin();
  const maxLoss=gs.reduce((a,g)=>a+(g.m.lossStop!=null?g.m.lossStop:g.m.lossLiq),0),open=gs.reduce((a,g)=>a+(g.m.now!=null?g.m.now:0),0);
  tiles.innerHTML=`<div class="tiles"><div class="tile"><div class="k">Kapital</div><div class="v">${money(S.capital)}</div></div><div class="tile"><div class="k">Gebunden</div><div class="v">${money(used)}</div></div><div class="tile"><div class="k">Frei</div><div class="v">${money(S.capital-used)}</div></div><div class="tile"><div class="k">Max. Verlust (Stops)</div><div class="v ${maxLoss>S.capital*S.riskPct/100*1.001?'neg':''}">${gs.length?money(maxLoss):'–'}</div></div><div class="tile"><div class="k">Offenes Ergebnis</div><div class="v ${sgn(open)}">${gs.length?money(open):'–'}</div></div></div>`;
  if(!force&&list.contains(document.activeElement))return;
  list.innerHTML=gs.length?`<div class="pgrid">${gs.map(groupCard).join('')}</div>`:'<div class="empty">Noch keine Position. Wähle einen Markt und trage im Trade-Ticket einen Kauf ein, dann siehst du hier Stop, Ziel, Liquidation und Handlungsempfehlungen live.</div>';
}
function ladder(m){
  const rows=[];
  if(m.tp)rows.push({p:m.tp,c:'var(--good)',l:'Take-Profit'});
  rows.push({p:m.avg,c:'var(--mute)',l:'Ø Einstieg'});
  if(m.price)rows.push({p:m.price,c:'var(--accent)',l:'Kurs',now:1});
  if(m.stop)rows.push({p:m.stop,c:'var(--warn)',l:'Stop-Loss'});
  rows.push({p:m.liq,c:'var(--bad)',l:'Liquidation'});
  rows.sort((a,b)=>m.dir*(b.p-a.p));
  return `<div class="ladder">${rows.map(r=>`<div class="${r.now?'now':''}"><i style="background:${r.c}"></i><span>${r.l}</span><span class="mono">${px(r.p)}</span><span class="mono mute">${m.price&&!r.now?(r.p>=m.price?'+':'')+num((r.p-m.price)/m.price*100)+' %':''}</span></div>`).join('')}</div>`;
}
function groupCard(g){
  const m=g.m,st=state.stops[g.key]||{},k=esc(g.key),a=advise(g);
  return `<div class="pcard">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b data-sel="${esc(g.asset)}" style="cursor:pointer">${esc(g.asset)} <span class="mute small" style="font-weight:400">${esc(g.ex)} · ${g.side==='short'?'Short':'Long'}${g.list.length>1?' · '+g.list.length+' Käufe':''}</span></b><span class="mono ${sgn(m.now)}" style="font-weight:600;font-size:17px">${m.now!=null?money(m.now):'–'}</span></div>
    <div class="act ${a.l}"><span>${esc(a.t)}</span>${a.v?`<button class="s" data-act="setstop" data-key="${k}" data-v="${a.v}">Stop auf ${px(a.v)}</button>`:''}</div>
    <div class="kv"><div><span>Einsatz</span><b>${money(m.margin)}</b></div><div><span>Volumen</span><b>${money(m.vol)}</b></div><div><span>Eff. Hebel</span><b>${num(m.lev)}x</b></div><div><span>Verlust bis Stop</span><b>${m.lossStop!=null?money(m.lossStop):'–'}</b></div><div><span>Gewinn bei Ziel</span><b>${m.tpGain!=null?money(m.tpGain):'–'}</b></div></div>
    ${ladder(m)}
    <div class="row"><div class="f w1"><label for="st-${k}">Stop</label><input id="st-${k}" inputmode="decimal" data-stop="${k}" data-f="stop" value="${inVal(st.stop)}"></div><div class="f w1"><label for="tp-${k}">Ziel</label><input id="tp-${k}" inputmode="decimal" data-stop="${k}" data-f="tp" value="${inVal(st.tp)}"></div>
    <div class="f w1"><label for="ex-${k}">Verkauf zu</label><input id="ex-${k}" inputmode="decimal" value="${inVal(m.price)}"></div><button class="d s" data-act="close" data-key="${k}" style="margin-bottom:2px">Schließen</button></div>
    ${g.flags.length?flagsHtml(g.flags):''}</div>`;
}

/* Log + Einstellungen */
function viewLog(){
  const L=state.log,tot=L.reduce((a,x)=>a+x.pnl,0),win=L.filter(x=>x.pnl>0).length;
  return `<div class="tiles"><div class="tile"><div class="k">Trades</div><div class="v">${L.length}</div></div><div class="tile"><div class="k">Trefferquote</div><div class="v">${L.length?pct(win/L.length*100,0):'–'}</div></div><div class="tile"><div class="k">Ergebnis gesamt</div><div class="v ${sgn(tot)}">${L.length?money(tot):'–'}</div></div></div>
  <div class="card">${L.length?`<div class="scroll"><table><tr><th>Datum</th><th>Börse</th><th>Markt</th><th class="n">Einsatz</th><th class="n">Ø Einstieg</th><th class="n">Verkauf</th><th class="n">Ergebnis</th><th class="n">% Einsatz</th><th></th></tr>${L.map((x,i)=>`<tr><td>${new Date(x.at).toLocaleDateString('de-DE')}</td><td>${esc(x.ex)}</td><td>${esc(x.asset)} ${x.side==='short'?'(S)':''}</td><td class="n mono">${money(x.margin)}</td><td class="n mono">${px(x.avg)}</td><td class="n mono">${px(x.exit)}</td><td class="n mono ${sgn(x.pnl)}">${money(x.pnl)}</td><td class="n mono">${pct(x.pnl/x.margin*100)}</td><td><button class="s d" data-act="dellog" data-i="${i}" aria-label="Eintrag löschen">Löschen</button></td></tr>`).join('')}</table></div>`:'<div class="empty">Noch keine abgeschlossenen Trades. Beim Schließen einer Position entsteht hier ein Eintrag.</div>'}</div>`;
}
function viewSetup(){
  const notif=window.Notification?Notification.permission:'nicht verfügbar';
  setTimeout(()=>{try{fillPeople();}catch(e){}try{fillStatus();if(srvOk()&&typeof botLoad==='function'&&!botSnap)botLoad().then(fillStatus);}catch(e){}},0);
  return `<div id="statusCard"></div><div id="peopleCard"></div><div class="g2"><div class="card"><h2>Kapital und Regeln</h2><div class="row">
    ${inp('s.capital','Gesamtkapital €',{w:'w2'})}${inp('s.riskPct','Max. Verlust je Trade (% Kapital)',{w:'w3'})}${inp('s.maxLev','Max. Hebel',{w:'w1'})}${inp('s.minLiq','Mind. Abstand Liquidation %',{w:'w3'})}${inp('s.gap','Gap-Szenario %',{w:'w1'})}</div>
    <h3 style="margin-top:14px">Börsen-Parameter (bei deiner Börse prüfen)</h3><div class="row">
    ${inp('s.liqPct','Liquidation bei Verlust von % des Einsatzes',{w:'w3'})}${inp('s.feeOpen','Gebühr Kauf % vom Volumen',{w:'w2'})}${inp('s.feeClose','Gebühr Verkauf %',{w:'w2'})}${inp('s.night','Übernachtkosten % pro Nacht',{w:'w2'})}</div>
    <p class="small mute">80 % passt grob zu „4x: Liquidation etwa 20 % unter Einstieg“. Börsen rechnen unterschiedlich, nimm den Wert, der zu deinen echten Liquidationspreisen passt.</p>
    <h3 style="margin-top:14px">Server (Aktien, News, Fragefeld)</h3><div class="row">${inp('s.api','Server-Adresse',{type:'text',w:'w3',ph:'https://…workers.dev'})}${inp('s.token','App-Token',{type:'text',w:'w2'})}<button data-act="health">Verbindung testen</button></div><div class="small" id="healthmsg" style="margin-top:6px"></div>
    <h3 style="margin-top:14px">Datenquelle für Kurse und Charts</h3>
    <div class="row"><label class="w3"><span>Quelle</span><select data-path="s.src"><option value="kucoin" ${state.s.src!=='binance'?'selected':''}>KuCoin über meinen Server (USDT, passt zum Labor)</option><option value="binance" ${state.s.src==='binance'?'selected':''}>Binance direkt (Euro, ohne Server)</option></select></label></div>
    <p class="small mute" style="margin-top:6px">Da du bei KuCoin handelst, sind deren Kurse und Kerzen die richtigen: Stop- und Zielmarken passen dann genau zu dem, was du dort siehst, und die App rechnet mit denselben Daten wie das Labor. KuCoin darf der Browser nicht direkt abfragen, deshalb läuft es über deinen Server (alle 8 Sekunden, nur wenn die Seite offen ist). Ohne Server oder bei Ausfall nimmt die App automatisch Binance. Beträge erscheinen bei KuCoin in USDT.</p>
    <h3 style="margin-top:14px">Gemeinsam mit Partner</h3>
    <p class="small mute" style="margin-top:0">Positionen, Watchlist, Log, Regeln, Strategie und alle Fragen an Claude werden über den Server abgeglichen. Beide Geräte brauchen dieselbe Server-Adresse und dasselbe App-Token. Ein neues Gerät übernimmt beim ersten Mal die Daten vom Server. Wer zuletzt etwas ändert, gewinnt je Bereich.</p>
    <div class="row">${inp('s.me','Dein Name (im Fragen-Verlauf)',{type:'text',w:'w3',ph:'z. B. Jan'})}<label style="display:flex;align-items:center;gap:8px;margin-top:18px"><input type="checkbox" data-path="s.sync" ${state.s.sync?'checked':''}> Synchronisieren</label><button data-act="syncnow" style="margin-top:14px">Jetzt abgleichen</button></div>
    <label style="display:flex;align-items:flex-start;gap:10px;margin-top:10px;font-size:13.5px"><input type="checkbox" data-path="s.autoAI" ${state.s.autoAI!==false?'checked':''}> <span>KI-Prüfung automatisch, aber nur wenn sich ein Markt wirklich verändert hat (höchstens alle 20 Minuten, Ergebnis wird mit deinem Partner geteilt)</span></label>
    <label style="display:flex;align-items:flex-start;gap:10px;margin-top:8px;font-size:13.5px"><input type="checkbox" data-path="s.bestQA" ${state.s.bestQA?'checked':''}> <span>Für freie Fragen das stärkste Modell nutzen (deutlich teurer und langsamer, nur für schwierige Fragen)</span></label>
    <div class="small mute" style="margin-top:6px">${typeof aiUsageTxt==='function'?esc(aiUsageTxt()):''}</div>
    <div class="small" id="syncmsg" style="margin-top:6px">${syncStatusHtml()}</div>
    <div class="g2" style="margin-top:12px">
    <div class="card"><h3 style="margin-top:0">1. Neues Gerät verbinden</h3><p class="small mute" style="margin-top:0">Du hast hier noch nichts eingerichtet? Tippe den Code ein, den dein Partner auf seinem Gerät erzeugt hat.</p>
      <div class="row" style="align-items:flex-end"><div class="f w3"><label for="paircode">Kopplungs-Code</label><input id="paircode" placeholder="ABCD-EFGH" autocomplete="off" autocapitalize="characters"></div><button class="p" data-act="pairredeem">Mit Code verbinden</button></div>
      <div class="small" id="pairmsg" style="margin-top:6px"></div></div>
    <div class="card"><h3 style="margin-top:0">2. Code für Partner erzeugen</h3><p class="small mute" style="margin-top:0">Nur auf einem Gerät, das schon verbunden ist (Server-Adresse und Token eingetragen). Der Code gilt 10 Minuten und einmal.</p>
      <button data-act="paircreate">Kopplungs-Code erzeugen</button><div id="pairout" style="margin-top:8px"></div></div></div>
    <div class="row" style="margin-top:10px;align-items:center"><button data-act="setuplink" ${(state.s.api&&state.s.token)?'':'disabled'}>Einrichtungs-Link für Partner kopieren</button><span class="small mute" id="setupmsg">Enthält Server-Adresse und Token. Nur privat verschicken, zum Beispiel per Signal oder iMessage, nie öffentlich.</span></div>
    <h3 style="margin-top:14px">Alarme</h3><p class="small mute" style="margin-top:0">Bei Stop, Ziel und Liquidationsnähe gibt es einen Ton und eine Meldung oben. Für Systemmeldungen erlaube Benachrichtigungen (Status: ${esc(notif)}). Der Browser-Tab muss dafür offen bleiben.</p>
    <button data-act="notif">Benachrichtigungen erlauben</button>
    <h2 style="margin-top:18px">Termine</h2>
    ${state.events.map((e,i)=>`<div class="row" style="padding:4px 0">${inp(`events.${i}.t`,'Ereignis',{type:'text',w:'w3'})}${inp(`events.${i}.at`,'Zeit (Berlin)',{type:'dt',w:'w3'})}<button class="s d" data-act="delev" data-i="${i}">Entfernen</button></div>`).join('')||'<div class="empty">Keine Termine.</div>'}
    <button data-act="addev" style="margin-top:8px">Termin hinzufügen</button></div>
  <div class="card"><h2>Börsen</h2>${state.exchanges.map((e,i)=>`<div class="row" style="padding:3px 0;align-items:center"><span style="min-width:120px">${esc(e)}</span><button class="s d" data-act="delex" data-i="${i}">Entfernen</button></div>`).join('')}
    <div class="row" style="margin-top:8px"><div class="f w3"><label for="newex">Börse hinzufügen</label><input id="newex" placeholder="z. B. Bybit"></div><button data-act="addex">Hinzufügen</button></div>
    <h2 style="margin-top:18px">Sicherung</h2><p class="small mute" style="margin-top:0">Deine Daten liegen nur in diesem Browser. Der App-Token ist in der Sicherung nicht enthalten. Kopiere den Text zur Sicherung oder füge eine Sicherung ein und importiere sie.</p>
    <textarea id="bk" rows="5" aria-label="Sicherung">${esc(JSON.stringify({...state,s:{...state.s,token:'',api:state.s.api}}))}</textarea>
    <div class="row" style="margin-top:8px"><button data-act="copybk">Kopieren</button><button data-act="impbk">Importieren</button><button class="d" data-act="reset">Alles zurücksetzen</button></div><div class="small mute" id="bkmsg"></div></div></div>`;
}
const VIEWS={terminal:viewTerminal,log:viewLog,einstellungen:viewSetup};
/* weitere Ansichten: js/features.js */
function render(){
  document.getElementById('nav').innerHTML=TABS.map(([k,l])=>`<a href="#${k}" class="${k===tab?'on':''}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TAB_ICON[k]}</svg><span class="lg">${l}</span><span class="sh">${TAB_SHORT[k]}</span></a>`).join('');
  document.getElementById('main').innerHTML=VIEWS[tab]();
  if(tab==='terminal'){buildDetail();buildTradeIn();loadSel();tick();if(typeof fillRec==='function'){fillRec();recOnSelect();}if(typeof decStart==='function')setTimeout(decStart,800);}
  applyTheme();clock();
}
function applyTheme(){const t=state.ui.theme;if(t==='auto')document.documentElement.removeAttribute('data-theme');else document.documentElement.dataset.theme=t;document.getElementById('themeBtn').textContent={auto:'Design: Auto',dark:'Design: Dunkel',light:'Design: Hell'}[t];}
function clock(){document.getElementById('clock').textContent=new Date().toLocaleString('de-DE',{timeZone:TZ,weekday:'short',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});}
function header(){
  document.getElementById('dot').className='dot '+(conn==='live'?'live':conn==='connecting'?'connecting':'off');
  document.getElementById('stat').textContent=statusText();
  const seen=new Set(),syms=[...state.watch.map(w=>w.sym),...state.pos.map(p=>p.asset)].filter(s=>!seen.has(s)&&seen.add(s));
  document.getElementById('tape').innerHTML=syms.map(s=>{const l=live[s],p=priceOf(s);return `<button class="chip" data-sel="${esc(s)}"><b>${esc(s)}</b><span class="${l&&l.dir>0?'pos':l&&l.dir<0?'neg':''}">${px(p)}</span><span class="${sgn(l&&l.chg)}">${l&&l.chg!=null?(l.chg>=0?'+':'')+num(l.chg)+' %':''}</span></button>`;}).join('');
}
function eventBar(){
  const el=document.getElementById('evbar');if(!el)return;
  const now=new Date(),ev=state.events.map(e=>({...e,d:bDate(e.at)})).filter(e=>e.d&&e.d>now).sort((a,b)=>a.d-b.d);
  const soon=ev.find(e=>e.d-now<=90*60000);
  el.innerHTML=soon?`<div class="banner amber"><span><b>In ${dur(soon.d-now)}: ${esc(soon.t)}.</b> Stop gesetzt? Keine ungesicherte Hebelposition über Events halten.</span></div>`:(ev[0]?`<div class="small mute" style="margin-bottom:8px">Nächstes Event: ${esc(ev[0].t)} in ${dur(ev[0].d-now)}</div>`:'');
}
function tick(){
  header();clock();
  if(tab==='terminal'&&document.getElementById('mp')&&live[state.sel]&&(conn==='live'||live[state.sel].srv)&&!document.getElementById('mp').contains(document.activeElement))buildDetail();
  if(tab==='terminal'){updateMarket();updateDetail();updateTradeOut();updatePos(false);drawChart();updatePatterns();eventBar();}
  pollStocks();
  checkAlerts();
  if(conn==='live'&&Date.now()-lastMsg>15000&&ws){try{ws.close();}catch(e){}}
  if(src==='Kraken')krSync();
}
/* Chart eines Marktes oeffnen (aus Fazit/Desk: Tippen auf Kachel oder Zeile) */
function openChart(sym){state.sel=sym;state.t.entry='';state.t.margin='';state.ui.mp='chart';save();tab='terminal';location.hash='#terminal';render();window.scrollTo(0,0);}
function selectSym(sym){
  state.sel=sym;state.t.entry='';state.t.margin='';save();
  if(tab!=='terminal'){tab='terminal';location.hash='#terminal';render();return;}
  buildDetail();buildTradeIn();loadSel();tick();
  if(typeof recOnSelect==='function')recOnSelect();
}
window.addEventListener('hashchange',()=>{const t=location.hash.slice(1);if(VIEWS[t]){tab=t;render();}});
window.addEventListener('resize',()=>{if(tab==='terminal')drawChart();});

/* ================= Ereignisse ================= */
function refresh(){save();if(tab==='terminal'){buildDetail();buildTradeIn();updatePos(true);tick();}else render();}
document.addEventListener('input',e=>{
  const el=e.target;
  if(el.id==='q'){state.ui.q=el.value;save();updateMarket();return;}
  if(!el.closest('#tradeIn')||!el.dataset.path)return;
  setP(el.dataset.path,el.dataset.t==='num'?(N(el.value)??''):el.value);save();updateTradeOut();drawChart();
});
document.addEventListener('change',e=>{
  const el=e.target;
  if(el.dataset.price!==undefined){const old=state.prices[el.dataset.price]||{};state.prices[el.dataset.price]={p:N(el.value),at:Date.now(),chg:old.chg};}
  else if(el.dataset.stop!==undefined){const k=el.dataset.stop;state.stops[k]=state.stops[k]||{};state.stops[k][el.dataset.f]=N(el.value)||'';}
  else if(el.dataset.path){setP(el.dataset.path,el.type==='checkbox'?el.checked:el.dataset.t==='num'?(N(el.value)??''):el.value);if(el.dataset.path==='s.src'){for(const k in live)delete live[k];for(const k in cc)delete cc[k];src='';connectLive();}}
  else return;
  refresh();
});
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-act]');
  if(!b){const r=e.target.closest('[data-sel]');if(r){selectSym(r.dataset.sel);if(window.innerWidth<1000){state.ui.mp='chart';document.querySelectorAll('.panel').forEach(p=>p.classList.toggle('show',p.id==='pDetail'));document.querySelectorAll('#mnav button').forEach(x=>x.classList.toggle('on',x.dataset.v==='chart'));}}return;}
  const a=b.dataset.act,i=+b.dataset.i;
  if(featureClick(a,b,i))return;
  if(a==='theme'){state.ui.theme={auto:'dark',dark:'light',light:'auto'}[state.ui.theme];applyTheme();save();drawChart();return;}
  if(a==='mp'){state.ui.mp=b.dataset.v;save();document.querySelectorAll('.panel').forEach(p=>p.classList.toggle('show',p.id==={markt:'pMarket',chart:'pDetail',trade:'pTrade',pos:'pPos'}[b.dataset.v]));document.querySelectorAll('#mnav button').forEach(x=>x.classList.toggle('on',x===b));drawChart();return;}
  if(a==='filter'){state.ui.filter=b.dataset.v;save();document.querySelectorAll('[data-act=filter]').forEach(x=>x.classList.toggle('on',x===b));updateMarket();return;}
  if(a==='iv'){state.ui.iv=b.dataset.v;save();buildDetail();candles(state.sel,state.ui.iv);drawChart();return;}
  if(a==='star'){const s=b.dataset.sym,k=state.watch.findIndex(w=>w.sym===s);if(k>=0)state.watch.splice(k,1);else state.watch.push({sym:s});save();krSync();buildDetail();updateMarket();header();return;}
  if(a==='chip'){const v=b.dataset.v;setP(b.dataset.path,(v==='auto'||v==='pattern'||v==='long'||v==='short')?v:+v);save();buildTradeIn();updateTradeOut();drawChart();return;}
  if(a==='dismiss'){alerts.splice(i,1);checkAlerts();return;}
  if(a==='addtrade'){
    const r=assist();if(!r.m||!(r.margin>0))return;
    const t=state.t;state.pos.push({id:uid(),ex:t.ex,asset:r.asset,side:t.side,margin:r.margin,lev:r.lev,entry:r.entry,at:Date.now()});
    state.stops[r.key]={stop:rp(r.stop),tp:rp(r.tp)};t.margin='';t.entry='';state.ui.mp='pos';krSync();
    if(window.innerWidth<1000){render();return;}
  }
  else if(a==='setstop'){const k=b.dataset.key;state.stops[k]=state.stops[k]||{};state.stops[k].stop=rp(+b.dataset.v);}
  else if(a==='close'){
    const key=b.dataset.key,g=groups().find(x=>x.key===key),exit=N(document.getElementById('ex-'+key)?.value);
    if(!g||!exit)return;
    const m=calc(g.list.map(p=>({margin:p.margin,lev:p.lev,entry:p.entry})),null,null,exit,g.m.dir,g.nights);
    state.log.unshift({at:Date.now(),ex:g.ex,asset:g.asset,side:g.side,margin:m.margin,avg:m.avg,exit,pnl:m.pnl(exit)-m.fees});
    state.pos=state.pos.filter(p=>gkey(p)!==key);delete state.stops[key];
  }
  else if(a==='notif'){try{Notification.requestPermission().then(()=>render());}catch(x){}return;}
  else if(a==='addex'){const v=(document.getElementById('newex').value||'').trim();if(v&&!state.exchanges.includes(v))state.exchanges.push(v);}
  else if(a==='delex'){state.exchanges.splice(i,1);if(!state.exchanges.includes(state.t.ex))state.t.ex=state.exchanges[0]||'';}
  else if(a==='addev'){state.events.push({id:uid(),t:'Neues Ereignis',at:''});}
  else if(a==='delev'){state.events.splice(i,1);}
  else if(a==='dellog'){state.log.splice(i,1);}
  else if(a==='copybk'){const ta=document.getElementById('bk');ta.select();let ok=false;try{navigator.clipboard.writeText(ta.value);ok=true;}catch(x){}document.getElementById('bkmsg').textContent=ok?'Kopiert.':'Text ist markiert, kopiere ihn mit Strg+C.';return;}
  else if(a==='impbk'){try{const r=JSON.parse(document.getElementById('bk').value);if(!r.s||!r.watch)throw 0;r.s.token=r.s.token||state.s.token;localStorage.setItem(LS,JSON.stringify(r));state=load();}catch(x){document.getElementById('bkmsg').textContent='Die Sicherung ist ungültig.';return;}}
  else if(a==='reset'){if(!b.dataset.sure){b.dataset.sure=1;b.textContent='Wirklich alles löschen? Nochmal klicken';return;}state=defaults();}
  save();render();
});
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('tr[data-sel]'))selectSym(e.target.dataset.sel);});
