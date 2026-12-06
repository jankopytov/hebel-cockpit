/* Zusatzfunktionen: Server-Zugriff, Aktien, Chart mit Mustern, Strategien, News, Fragefeld.
   Laeuft nach app.js und nutzt dessen Zustand (state) und Helfer. */
'use strict';

/* ================= Server ================= */
const apiSleep=ms=>new Promise(r=>setTimeout(r,ms));
async function api(path,opt={}){
  const base=(state.s.api||'').trim().replace(/\/+$/,'');
  if(!base)throw new Error('Keine Server-Adresse in den Einstellungen');
  const post=(opt.method||'GET')!=='GET',attempts=opt.attempts||(post?1:2);
  let last=null;
  for(let n=0;n<attempts;n++){
    const ac=new AbortController(),to=setTimeout(()=>ac.abort(),opt.timeout||45000);
    try{
      const r=await fetch(base+path,{method:opt.method||'GET',headers:{'content-type':'application/json','x-app-token':state.s.token||''},body:opt.body?JSON.stringify(opt.body):undefined,signal:ac.signal});
      clearTimeout(to);
      let j=null;try{j=await r.json();}catch(e){}
      if(!r.ok){const er=new Error((j&&j.error)||('Server-Fehler '+r.status));er.http=r.status;
        if(r.status===429&&n<attempts-1){last=er;await apiSleep(4000+n*4000);continue;}
        throw er;}
      return j;
    }catch(e){
      clearTimeout(to);
      if(e.http)throw e;
      last=new Error(e&&e.name==='AbortError'?'Der Server antwortet zu langsam. Bitte noch einmal versuchen.':'Keine Verbindung zum Server. Prüfe das Internet und versuche es noch einmal.');
      if(n<attempts-1)await apiSleep(1500+n*1500);
    }
  }
  throw last||new Error('Keine Verbindung zum Server.');
}
/* Alle KI-Anfragen laufen hier durch: Verbrauchszähler pro Tag (nur auf diesem Gerät) */
function aiUsage(){
  const u=state.ui,day=new Date().toISOString().slice(0,10);
  if(!u.usage||u.usage.day!==day)u.usage={day,calls:0,in:0,out:0};
  return u.usage;
}
async function aiCall(body,opt={}){
  const j=await api('/api/ask',{method:'POST',attempts:opt.attempts||2,timeout:opt.timeout||90000,body});
  const us=aiUsage();us.calls++;if(j.usage){us.in+=j.usage.in||0;us.out+=j.usage.out||0;}
  try{localStorage.setItem(LS,JSON.stringify(state));}catch(e){}
  return j;
}
const aiUsageTxt=()=>{const u=aiUsage();return u.calls?`Heute: ${u.calls} KI-Anfragen, ${((u.in+u.out)/1000).toFixed(1).replace('.',',')} Tsd. Token`:'Heute noch keine KI-Anfrage';};
async function serverCandles(sym,iv){const j=await api(`/api/candles?symbol=${encodeURIComponent(sym)}&interval=${iv}&limit=300`);return Array.isArray(j)&&j.length?j:null;}
let lastPoll=0,lastCandle=0,stockErr='';
async function pollStocks(force){
  const now=Date.now();
  if(now-lastCandle>60000){lastCandle=now;if(tab==='terminal')candles(state.sel,state.ui.iv);}
  if(!state.s.api||!state.stocks.length)return;
  if(!force&&now-lastPoll<15000)return;lastPoll=now;
  try{
    const j=await api('/api/quotes?symbols='+state.stocks.join(','));stockErr='';
    Object.entries(j).forEach(([s,q])=>{
      if(q.error)return;const prev=live[s];
      live[s]={p:q.price,chg:q.changePct,hi:q.high,lo:q.low,vol:(q.volume||0)*q.price,at:Date.now(),srv:true,stock:true,cur:q.currency,open:q.isOpen,dir:prev?(q.price>prev.p?1:q.price<prev.p?-1:prev.dir):0};
    });
  }catch(e){stockErr=e.message;}
}

/* ================= Chart mit Mustern ================= */
const IVTXT={'5m':5,'15m':15,'1h':60,'4h':240,'1d':1440};
function drawChart(){
  const cv=document.getElementById('chart');if(!cv)return;
  const sym=state.sel,c=cc[sym+state.ui.iv],dpr=window.devicePixelRatio||1,W=cv.clientWidth,H=cv.clientHeight;
  if(!W||!H)return;
  if(cv.width!==Math.round(W*dpr)||cv.height!==Math.round(H*dpr)){cv.width=Math.round(W*dpr);cv.height=Math.round(H*dpr);}
  const x=cv.getContext('2d');x.setTransform(dpr,0,0,dpr,0,0);x.clearRect(0,0,W,H);
  const cs=getComputedStyle(document.documentElement),col=n=>cs.getPropertyValue(n).trim();
  x.font='11px '+col('--mono');x.textBaseline='middle';
  if(!c||!c.d){x.fillStyle=col('--mute');x.fillText(c&&!c.pend&&!c.d?(isStock(sym)?'Kein Chart: Server-Adresse und Schlüssel prüfen.':'Kein Chart verfügbar für diesen Markt.'):'Chart lädt …',14,H/2);return;}
  const full=c.d,off=Math.max(0,full.length-120),d=full.slice(off),lp=priceOf(sym);
  if(lp){const Lc={...d[d.length-1]};Lc.c=lp;Lc.h=Math.max(Lc.h,lp);Lc.l=Math.min(Lc.l,lp);d[d.length-1]=Lc;}
  const lines=[],g=groups().find(q=>q.asset===sym);
  if(g&&g.m){lines.push({p:g.m.avg,c:col('--mute'),l:'Einstieg'});if(g.m.stop)lines.push({p:g.m.stop,c:col('--warn'),l:'Stop'});if(g.m.tp)lines.push({p:g.m.tp,c:col('--good'),l:'Ziel'});lines.push({p:g.m.liq,c:col('--bad'),l:'Liq.',liq:1});}
  else{const a=assist();if(a.m&&a.asset===sym){lines.push({p:a.entry,c:col('--mute'),l:'Einstieg'},{p:a.stop,c:col('--warn'),l:'Stop'},{p:a.tp,c:col('--good'),l:'Ziel'},{p:a.m.liq,c:col('--bad'),l:'Liq.',liq:1});}}
  /* Empfehlung aus der Entscheidung: Stop und Ziel als blasse Linien */
  let rec=null;try{const e=typeof decEntries==='function'?decEntries().find(q=>q.sym===sym):null;if(e&&e.d&&e.d.plan&&!(g&&g.m))rec=e.d;}catch(e){}
  if(rec&&mode!=='klar'){lines.push({p:rec.plan.stop,c:col('--warn'),l:'Empfehlung Stop',soft:1},{p:rec.plan.tp,c:col('--good'),l:'Empfehlung Ziel',soft:1});}
  /* Fächer (Prognose) aus dem Lagebild */
  const ui=state.ui,mode=ui.cm||'klar',showMA=mode!=='klar',showRSI=mode!=='klar',showFan=mode==='alles';
  const LR=(typeof lage!=='undefined'&&lage&&lage.sym===sym&&lage.res)?lage.res:null;
  const fanOn=showFan&&LR&&LR.sigmaDaily;
  let FAN=null,fprob=null;
  if(fanOn){
    const tilt=Math.max(-0.25,Math.min(0.25,LR.score/100*0.25*LR.confidence/60));
    FAN=Prog.fan(lp||d[d.length-1].c,LR.sigmaDaily,tilt,1,20);
    fprob=Decide.probs(LR.score,LR.confidence);
  }
  let lo=Math.min(...d.map(k=>k.l)),hi=Math.max(...d.map(k=>k.h));
  lines.forEach(l=>{if(l.liq)return;lo=Math.min(lo,l.p);hi=Math.max(hi,l.p);});
  if(FAN){lo=Math.min(lo,FAN.p10[20]);hi=Math.max(hi,FAN.p90[20]);}
  const pad=(hi-lo)*0.06||hi*0.01;lo-=pad;hi+=pad;
  const narrow=W<520,FW=FAN?Math.round((W-84)*(narrow?0.2:0.16)):0;
  const L=8,R=narrow?72:78,T=10,TA=18,RH=showRSI?Math.round(H*(narrow?0.17:0.15)):0,VH=Math.round(H*0.09),GAP=6,pw=W-L-R-FW,ph=H-T-TA-VH-RH-GAP*(showRSI?3:2);
  const Y=v=>T+(hi-v)/(hi-lo)*ph,bw=pw/d.length,X=i=>L+bw*(i-off+.5),yVol=T+ph+GAP,yRsi=yVol+VH+GAP,fullW=L+pw+FW;
  x.strokeStyle=col('--line');x.lineWidth=1;x.fillStyle=col('--mute');x.textAlign='left';
  for(let i=0;i<=4;i++){const v=lo+(hi-lo)*i/4,y=Y(v);x.beginPath();x.moveTo(L,y);x.lineTo(fullW,y);x.stroke();x.fillText(px(v),fullW+6,y);}
  /* Fächer: Bereiche, in denen der Kurs in 24 Std. mit 50 % bzw. 80 % Wahrscheinlichkeit liegt */
  if(FAN){
    const fx=u=>L+pw+FW*u;
    x.fillStyle=col('--accent-bg');x.globalAlpha=.4;x.fillRect(L+pw,T,FW,ph);x.globalAlpha=1;
    const band=(a,b,al)=>{x.beginPath();FAN.t.forEach((t,k)=>{const X_=fx(t),Y_=Y(FAN[a][k]);k?x.lineTo(X_,Y_):x.moveTo(X_,Y_);});for(let k=FAN.t.length-1;k>=0;k--)x.lineTo(fx(FAN.t[k]),Y(FAN[b][k]));x.closePath();x.globalAlpha=al;x.fillStyle=col('--accent');x.fill();x.globalAlpha=1;};
    band('p10','p90',.18);band('p25','p75',.26);
    x.strokeStyle=col('--accent');x.lineWidth=2;x.beginPath();FAN.t.forEach((t,k)=>{const X_=fx(t),Y_=Y(FAN.p50[k]);k?x.lineTo(X_,Y_):x.moveTo(X_,Y_);});x.stroke();x.lineWidth=1;
    x.textAlign='center';x.fillStyle=col('--good');x.font='bold 11px '+col('--mono');x.fillText('▲ '+fprob.up+' %',L+pw+FW/2,Math.max(T+9,Y(FAN.p90[20])-9));
    x.fillStyle=col('--bad');x.fillText('▼ '+fprob.down+' %',L+pw+FW/2,Math.min(T+ph-9,Y(FAN.p10[20])+9));
    x.font='11px '+col('--mono');x.textAlign='left';
  }
  const pats=state.ui.pat&&mode!=='klar'&&c.pat?c.pat:null;
  x.save();x.beginPath();x.rect(L,T,pw,ph);x.clip();
  if(pats){pats.levels.slice(0,mode==='alles'?4:2).forEach(l=>{if(l.p<lo||l.p>hi)return;const y=Y(l.p);x.strokeStyle=col('--mute');x.setLineDash([1,4]);x.beginPath();x.moveTo(L,y);x.lineTo(L+pw,y);x.stroke();x.setLineDash([]);x.fillStyle=col('--mute');x.fillText(mode==='alles'?`${l.kind==='Widerstand'?'W':'U'} ${l.touches}×`:(l.kind==='Widerstand'?'Widerstand':'Unterstützung'),mode==='alles'?L+pw-38:L+pw-(l.kind==='Widerstand'?66:80),y-7);});}
  d.forEach((k,i)=>{const up=k.c>=k.o,cl=up?col('--good'):col('--bad'),cx=L+bw*(i+.5);x.strokeStyle=cl;x.fillStyle=cl;x.beginPath();x.moveTo(cx,Y(k.h));x.lineTo(cx,Y(k.l));x.stroke();const y1=Y(Math.max(k.o,k.c)),y2=Y(Math.min(k.o,k.c));x.fillRect(cx-Math.max(1,bw*.35),y1,Math.max(2,bw*.7),Math.max(1,y2-y1));});
  if(showMA){
    const cl=full.map(k=>k.c);if(lp)cl[cl.length-1]=lp;
    [[Patterns.sma(cl,20),'--accent','SMA20'],[Patterns.sma(cl,50),'--info','SMA50']].forEach(([arr,cn,lab])=>{
      x.strokeStyle=col(cn);x.lineWidth=1.5;x.globalAlpha=.9;x.beginPath();let st=false;
      for(let i=off;i<full.length;i++){const v=arr[i];if(v==null)continue;const X_=X(i),Y_=Y(v);st?x.lineTo(X_,Y_):(x.moveTo(X_,Y_),st=true);}
      x.stroke();x.globalAlpha=1;x.lineWidth=1;
    });
  }
  if(pats){
    pats.patterns.filter(p=>p.lines.length&&(p.at??p.i1)>=full.length-60).slice(0,mode==='alles'?(W<520?2:4):1).forEach(p=>{
      const cl=p.dir==='bull'?col('--good'):p.dir==='bear'?col('--bad'):col('--accent');
      p.lines.forEach(ln=>{
        x.strokeStyle=cl;x.lineWidth=ln.kind==='shape'?2:1.4;x.setLineDash(ln.kind==='shape'?[]:[6,3]);
        let ax=X(ln.a.i),bx=X(ln.b.i),ay=Y(ln.a.p),by=Y(ln.b.p);
        if(ln.kind==='neckline'||ln.kind==='level'||ln.kind==='trend'){const m=bx!==ax?(by-ay)/(bx-ax):0;ax=Math.max(L,ax);ay=ay;/* Linie bis zum rechten Rand */}
        x.beginPath();x.moveTo(X(ln.a.i),Y(ln.a.p));x.lineTo(X(ln.b.i),Y(ln.b.p));x.stroke();
      });
      x.setLineDash([]);x.lineWidth=1;
      const at=p.at??p.i1,ax=X(at),k=full[at];if(k){const y=p.dir==='bear'?Y(k.h)-12:Y(k.l)+12;x.fillStyle=cl;x.textAlign='center';x.fillText((p.dir==='bull'?'▲ ':p.dir==='bear'?'▼ ':'')+p.name,Math.min(Math.max(ax,L+60),L+pw-60),y);x.textAlign='left';}
    });
  }
  x.restore();
  /* Gewinn-/Verlustzone der offenen Position zwischen Einstieg und aktuellem Kurs */
  if(g&&g.m&&lp){
    const dir=(g.side==='short'||g.dir<0)?-1:1,pnl=(lp/g.m.avg-1)*dir*100,y1=Y(g.m.avg),y2=Y(lp);
    x.save();x.beginPath();x.rect(L,T,pw,ph);x.clip();x.globalAlpha=.13;x.fillStyle=pnl>=0?col('--good'):col('--bad');x.fillRect(L,Math.min(y1,y2),pw,Math.abs(y2-y1));x.restore();
    const lv=pnl*(g.m.lev||1),sg=v=>(v>=0?'+':'−')+Math.abs(v).toFixed(Math.abs(v)<10?1:0).replace('.',',');
    x.font='bold 11.5px '+col('--mono');x.fillStyle=pnl>=0?col('--good'):col('--bad');x.textAlign='left';
    x.fillText((dir>0?'▲ Long ':'▼ Short ')+sg(pnl)+' % ('+Math.round(g.m.lev||1)+'x: '+sg(lv)+' %)',L+6,T+12);
    x.textAlign='left';x.font='11px '+col('--mono');
  }
  /* Legende der Linien */
  if(showMA){x.font='10.5px '+col('--mono');x.fillStyle=col('--accent');x.fillText('— SMA20',L+6,T+ph-30);x.fillStyle=col('--info');x.fillText('— SMA50',L+6,T+ph-17);x.font='11px '+col('--mono');}
  /* RSI-Streifen */
  if(showRSI&&RH>20){
    const rs=Patterns.rsi(full.map(k=>k.c),14),ry=v=>yRsi+RH-(v/100)*RH;
    x.fillStyle=col('--row');x.fillRect(L,ry(70),pw,ry(30)-ry(70));
    x.strokeStyle=col('--mute');x.setLineDash([3,3]);[30,70].forEach(v=>{x.beginPath();x.moveTo(L,ry(v));x.lineTo(L+pw,ry(v));x.stroke();});x.setLineDash([]);
    x.strokeStyle=col('--accent');x.lineWidth=1.5;x.beginPath();let st=false;
    for(let i=off;i<full.length;i++){const v=rs[i];if(v==null||isNaN(v))continue;const X_=X(i),Y_=ry(v);st?x.lineTo(X_,Y_):(x.moveTo(X_,Y_),st=true);}
    x.stroke();x.lineWidth=1;
    const lr=rs[full.length-1];x.fillStyle=col('--mute');x.fillText('RSI',L+4,yRsi+9);
    if(lr!=null&&!isNaN(lr)){x.fillStyle=lr>=70?col('--bad'):lr<=30?col('--good'):col('--ink');x.fillText(Math.round(lr)+(lr>=70?' überhitzt':lr<=30?' überverkauft':''),L+pw+6,ry(lr));}
  }
  /* Zeitachse */
  {
    const ivk=state.ui.iv,fmt=t=>{const D=new Date(t),dd=D.toLocaleDateString('de-DE',{day:'2-digit',month:'2-digit'}),hh=D.toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'});return ivk==='1d'||ivk==='4h'?dd:ivk==='1h'?(narrow?dd:dd+' '+hh):hh;};
    const ty=H-TA/2,n=narrow?3:5;x.fillStyle=col('--mute');x.textAlign='center';x.font='10.5px '+col('--mono');
    for(let k=0;k<n;k++){const idx=Math.round(k*(d.length-1)/(n-1)),X_=Math.min(Math.max(L+bw*(idx+.5),L+26),L+pw-26);x.fillText(fmt(d[idx].t),X_,ty);}
    if(FAN)x.fillText('+24h',L+pw+FW/2,ty);
    x.textAlign='left';x.font='11px '+col('--mono');
  }
  {const mv=Math.max(...d.map(k=>k.v||0));if(mv>0){const vy=yVol;d.forEach((k,i)=>{if(!k.v)return;const h=Math.max(1,k.v/mv*VH);x.globalAlpha=.45;x.fillStyle=k.c>=k.o?col('--good'):col('--bad');x.fillRect(L+bw*i+Math.max(1,bw*.15),vy+VH-h,Math.max(1,bw*.7),h);});x.globalAlpha=1;}}
  lines.forEach(l=>{if(l.p<lo||l.p>hi)return;const y=Y(l.p);x.strokeStyle=l.c;x.setLineDash([5,4]);x.beginPath();x.moveTo(L,y);x.lineTo(L+pw,y);x.stroke();x.setLineDash([]);x.fillStyle=l.c;x.fillText(l.l+' '+px(l.p),L+6,y-8);});
  if(lp){const y=Y(lp);x.strokeStyle=col('--accent');x.setLineDash([2,3]);x.beginPath();x.moveTo(L,y);x.lineTo(L+pw,y);x.stroke();x.setLineDash([]);x.fillStyle=col('--accent');x.fillRect(L+pw+1,y-9,R-2,18);x.fillStyle=col('--accent-ink');x.fillText(px(lp),L+pw+5,y);}
  if(cv._hx!=null&&cv._hx>=L&&cv._hx<=L+pw){
    const i=Math.min(d.length-1,Math.max(0,Math.floor((cv._hx-L)/bw))),k=d[i],cx=L+bw*(i+.5);
    x.strokeStyle=col('--mute');x.setLineDash([3,3]);x.beginPath();x.moveTo(cx,T);x.lineTo(cx,yRsi+RH);x.stroke();
    if(cv._hy!=null&&cv._hy>=T&&cv._hy<=T+ph){x.beginPath();x.moveTo(L,cv._hy);x.lineTo(L+pw,cv._hy);x.stroke();const v=hi-(cv._hy-T)/ph*(hi-lo);x.setLineDash([]);x.fillStyle=col('--ink');x.fillRect(L+pw+1,cv._hy-9,R-2,18);x.fillStyle=col('--bg');x.fillText(px(v),L+pw+5,cv._hy);}
    x.setLineDash([]);
    const tm=new Date(k.t),ts=state.ui.iv==='1d'?tm.toLocaleDateString('de-DE',{day:'2-digit',month:'2-digit',year:'2-digit'}):tm.toLocaleString('de-DE',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
    const txt=`${ts}   O ${px(k.o)}  H ${px(k.h)}  L ${px(k.l)}  C ${px(k.c)}${k.v?'  V '+compact(k.v):''}`;
    x.font='11px '+col('--mono');const tw=x.measureText(txt).width+14;x.fillStyle=col('--card');x.globalAlpha=.92;x.fillRect(L+2,T+2,tw,20);x.globalAlpha=1;
    x.fillStyle=k.c>=k.o?col('--good'):col('--bad');x.textAlign='left';x.fillText(txt,L+9,T+12);
  }
}
(function(){
  const mv=e=>{const cv=e.target;if(!cv||cv.id!=='chart')return;const r=cv.getBoundingClientRect(),t=e.touches?e.touches[0]:e;cv._hx=t.clientX-r.left;cv._hy=t.clientY-r.top;drawChart();};
  document.addEventListener('mousemove',mv);document.addEventListener('touchmove',mv,{passive:true});document.addEventListener('touchstart',mv,{passive:true});
  document.addEventListener('mouseout',e=>{if(e.target&&e.target.id==='chart'){e.target._hx=null;e.target._hy=null;drawChart();}});
})();

/* ================= Muster-Panel ================= */
const BTNAME={double_top:'Doppel-Top',double_bottom:'Doppel-Boden'};
function patternStop(asset,dir,entry){
  const c=cc[asset+state.ui.iv];if(!c||!c.pat)return null;
  const want=dir>0?'bull':'bear',cand=c.pat.patterns.filter(p=>p.invalid!=null&&p.dir===want).sort((a,b)=>b.quality-a.quality);
  if(!cand.length)return null;
  const s=cand[0].invalid-dir*0.2*c.pat.ind.atr;return dir*(entry-s)>0?s:null;
}
function agoTxt(c,at){const bars=c.d.length-1-at,m=bars*IVTXT[state.ui.iv];return bars<=0?'aktuelle Kerze':m<60?m+' Min':m<1440?Math.round(m/60)+' Std':Math.round(m/1440)+' T';}
function updatePatterns(force){
  const el=document.getElementById('dPat');if(!el)return;
  const iv=state.ui.iv,c=cc[state.sel+iv];
  const sig=state.sel+iv+state.ui.pat+(c&&c.pat?c.pat.patterns.map(p=>p.type+p.at+p.status).join(','):'')+(c&&c.bt?'bt':'')+(c&&c.d?c.d.length:0);
  if(!force&&el.dataset.sig===sig)return;if(el.contains(document.activeElement))return;el.dataset.sig=sig;
  if(!c||!c.pat){el.innerHTML=`<h3 style="margin-top:12px">Muster</h3><div class="empty">${c&&!c.pend&&!c.d?'Ohne Kerzendaten keine Mustererkennung.':'Muster werden berechnet …'}</div>`;return;}
  const P=c.pat,ind=P.ind,bt=c.bt;
  const stat=p=>{if(p.dir==='neutral')return '';if(bt===null||bt===undefined)return '<span class="mute">Rückblick wird berechnet …</span>';const s=bt[p.type];
    if(!s)return '<span class="mute">Rückblick: in diesen Daten noch nie bestätigt, keine Aussage möglich.</span>';
    return `Rückblick (${s.horizon} Kerzen nach Bestätigung): ${s.n} Fälle, ${num(s.hit,0)} % im Plus, Ø ${s.avg>=0?'+':''}${num(s.avg,2)} %${s.n<10?' <b class="neg">(zu wenige Fälle, nicht belastbar)</b>':''}`;};
  el.innerHTML=`<div class="row" style="justify-content:space-between;align-items:center;margin-top:12px"><h3 style="margin:0">Muster und Niveaus · ${iv}</h3><button class="chip ${state.ui.pat?'on':''}" data-act="togglepat">im Chart zeigen</button></div>
  <div class="small mute" style="margin:4px 0 6px">ATR ${num(ind.atrPct,2)} % · RSI ${ind.rsi!=null?Math.round(ind.rsi):'–'} · SMA20 ${ind.sma20&&ind.sma50?(ind.sma20>ind.sma50?'über':'unter'):'–'} SMA50</div>
  ${P.levels.length?`<div class="chips" style="margin-bottom:4px">${P.levels.map(l=>`<span class="chip" style="cursor:default">${l.kind} ${px(l.p)} · ${l.touches}×</span>`).join('')}</div>`:''}
  ${P.patterns.length?P.patterns.slice(0,8).map(p=>`<div class="pat"><div class="top"><span class="pill ${p.dir==='bull'?'go':p.dir==='bear'?'no':'wait'}">${p.dir==='bull'?'Bullisch':p.dir==='bear'?'Bärisch':'Neutral'}</span><b>${esc(p.name)}</b><span class="grade ${p.grade}" title="Qualität ${p.quality}/100">${p.grade}</span><span class="small mute">${p.status==='confirmed'?'bestätigt vor '+agoTxt(c,p.at):'bildet sich noch'}</span></div>
    <div class="small" style="margin-top:3px">${esc(p.note||'')}</div>
    ${p.level!=null||p.invalid!=null||p.target!=null?`<div class="kv" style="margin:4px 0 0">${p.level!=null?`<div><span>Auslöser</span><b>${px(p.level)}</b></div>`:''}${p.invalid!=null?`<div><span>Ungültig bei</span><b class="neg">${px(p.invalid)}</b></div>`:''}${p.target!=null?`<div><span>Rechnerisches Ziel</span><b class="pos">${px(p.target)}</b></div>`:''}</div>`:''}
    <div class="small" style="margin-top:3px">${stat(p)}</div></div>`).join(''):'<div class="empty">Im gewählten Zeitraum erkenne ich gerade kein Muster. Das ist normal: Die meiste Zeit gibt es keins.</div>'}
  <p class="small mute" style="margin:8px 0 0">Muster sind Wahrscheinlichkeiten, keine Vorhersagen. Der Rückblick gilt nur für diesen Markt und diese Kerzenlänge, vergangene Treffer sichern nichts. Stufe A, B, C beschreibt, wie sauber das Muster geformt ist.</p>`;
}

/* ================= Strategien ================= */
function scalePrices(p,k){
  if(k===1)return p;
  p.entryZone=p.entryZone.map(v=>v*k);p.noBuyAbove*=k;
  p.tranches.forEach(t=>{if(t.trigger.v)t.trigger.v*=k;if(t.stopAfter!=null)t.stopAfter*=k;t.hint='';});
  p.targets.forEach(t=>{t.price*=k;if(t.stopTo!=null)t.stopTo*=k;});return p;
}
function stratPlans(){
  const S=state.s,st=state.strat,cap=N(st.cap)||S.capital,price=priceOf(st.asset),start=N(st.start)||price||111,k=st.scale?start/111:1;
  const mk=f=>{const p=scalePrices(f(cap),k);p.asset=st.asset;p.interestDaily=N(st.interest)??0.18;p.liqPct=S.liqPct;p.feeOpen=S.feeOpen;p.feeClose=S.feeClose;return p;};
  return {A:mk(Strat.planA),B:mk(Strat.planB),start,price,cap};
}
const trigTxt=t=>t.trigger.kind==='start'?'Start (Zone)':t.trigger.kind==='priceBelow'?`Kurs ≤ ${px(t.trigger.v)}`:`Kurs ≥ ${px(t.trigger.v)}`;
function tgtTxt(t,i){return `${i+1}. Etappe bei ${px(t.price)}${t.stopTo!=null?`: Stop auf ${px(t.stopTo)}`:''}${t.takePct?`${t.stopTo!=null?',':':'} ${t.takePct} % verkaufen`:''}`;}
function maxCredit(p){const pick=list=>{const got=[];list.forEach(t=>{if(!got.some(g=>(g.excludes||[]).includes(t.id)||(t.excludes||[]).includes(g.id)))got.push(t);});return got.reduce((a,t)=>a+t.amount*(t.lev-1),0);};return Math.max(pick(p.tranches),pick([...p.tranches].reverse()));}
function bar(v,max){const w=Math.min(100,Math.abs(v)/max*100)/2;return `<div class="bar"><i style="${v>=0?`left:50%;width:${w}%;background:var(--good)`:`right:50%;width:${w}%;background:var(--bad)`}"></i></div>`;}
function viewStrategien(){
  const S=state.s,st=state.strat,P=stratPlans(),sims={},mc={};
  ['A','B'].forEach(id=>{mc[id]=Scen.monteCarlo(P[id],P.start,{n:800,days:N(st.days)||10,volDaily:N(st.vol)||3.5,seed:11});});
  const rows=Strat.SCENARIOS.map(sc=>({sc,A:Scen.runScenario(P.A,P.start,sc),B:Scen.runScenario(P.B,P.start,sc)}));
  const max=Math.max(1,...rows.flatMap(r=>[Math.abs(r.A.pnl),Math.abs(r.B.pnl)]));
  const cur=P.price||P.start;
  const planCard=id=>{
    const p=P[id],ex=st.executed[id]||{},acts=Strat.nextActions(p,{price:cur,executed:ex}),tg=Strat.targetActions(p,cur);
    return `<div class="card"><h2>${esc(p.name)}</h2><p class="small mute" style="margin:0 0 6px">${esc(p.summary)}</p>
      ${acts.map((a,i)=>{const t=p.tranches[i];return `<div class="act ${a.lvl==='go'?'green':a.lvl==='no'||a.lvl==='caution'?'red':'amber'}" style="${a.lvl==='done'||a.lvl==='off'?'opacity:.6;':''}${a.lvl==='wait'?'background:var(--neutral-bg);color:var(--ink)':''}"><span><b>${esc(t.name)}</b> · ${money(t.amount)} × ${t.lev}x · ${trigTxt(t)}${t.stopAfter!=null?` · Stop ${px(t.stopAfter)}`:''}<br><span class="small" style="font-weight:400">${esc(a.head)}: ${esc(a.text)}</span></span>${a.lvl==='go'||a.lvl==='caution'?`<button class="s p" data-act="exec" data-plan="${id}" data-tr="${t.id}">Eintragen</button>`:a.lvl==='done'?`<button class="s" data-act="unexec" data-plan="${id}" data-tr="${t.id}">Zurück</button>`:''}</div>`;}).join('')}
      <h3 style="margin-top:12px">Etappenziele</h3><ul class="tl">${tg.map((t,i)=>`<li style="${t.reached?'color:var(--good)':''}">${esc(tgtTxt(p.targets[i],i))} <span class="mute">(${t.distPct!=null?(t.distPct>=0?'+':'')+num(t.distPct)+' %':''})</span></li>`).join('')}</ul>
      <p class="small mute" style="margin:8px 0 0">Zins ${num(p.interestDaily,2)} % pro Tag auf den Kredit: bei vollem Ausbau etwa ${money(maxCredit(p)*p.interestDaily/100)} pro Tag.</p></div>`;
  };
  const mcCard=id=>{const m=mc[id],hmax=Math.max(...m.hist.bins);return `<div class="card"><h2>${esc(P[id].name.split(' · ')[0])}: ${m.n} Zufallsverläufe</h2>
    <div class="hist" aria-hidden="true">${m.hist.bins.map((v,i)=>{const mid=m.hist.lo+(i+.5)*m.hist.w;return `<i class="${mid>=0?'pos':'neg'}" style="height:${Math.max(2,v/hmax*100)}%"></i>`;}).join('')}</div>
    <div class="small mute" style="display:flex;justify-content:space-between"><span>${money(m.worst)}</span><span>0 €</span><span>${money(m.best)}</span></div>
    <div class="kv"><div><span>Stop ausgelöst</span><b>${num(m.pStop,0)} %</b></div><div><span>Liquidiert</span><b class="${m.pLiq>3?'neg':''}">${num(m.pLiq,1)} %</b></div><div><span>Im Plus</span><b>${num(m.pPlus,0)} %</b></div><div><span>Ziel erreicht</span><b>${num(m.pTarget,0)} %</b></div>
    <div><span>Typisch (Median)</span><b class="${sgn(m.median)}">${money(m.median)}</b></div><div><span>Schlechte 5 %</span><b class="neg">${money(m.p5)}</b></div><div><span>Gute 5 %</span><b class="pos">${money(m.p95)}</b></div><div><span>Ø Zinsen</span><b>${money(m.avgInterest)}</b></div></div></div>`;};
  return `<div class="card" style="margin-bottom:12px"><h2>Strategien und Szenarien</h2>
    <p class="small mute" style="margin-top:0">Zwei Pläne für denselben Markt, durchgerechnet mit Zinsen, Gebühren, Zusammenlegung, Stop, Kurssprüngen und Liquidation. Das sind Rechenbeispiele, keine Prognosen.</p>
    <div class="row">${inp('strat.asset','Markt',{type:'text',w:'w1'})}${inp('strat.cap','Kapital € (leer = '+money(S.capital)+')',{w:'w3'})}${inp('strat.start','Startkurs (leer = '+(P.price?px(P.price):'111')+')',{w:'w2'})}${inp('strat.days','Tage',{w:'w1'})}${inp('strat.vol','Schwankung %/Tag',{w:'w2'})}${inp('strat.interest','Zins % pro Tag',{w:'w2'})}
    <label class="chk" style="padding-bottom:6px"><input type="checkbox" data-path="strat.scale" ${st.scale?'checked':''}><span class="small">Preise der Vorlage auf den Startkurs umrechnen (für andere Märkte)</span></label></div>
    ${P.price?'':`<p class="small mute" style="margin:8px 0 0">Kein Live-Kurs für ${esc(st.asset)}. Empfehlungen und Szenarien nutzen den Startkurs ${px(P.start)}.</p>`}</div>
  <div class="g2" style="margin-bottom:12px">${planCard('A')}${planCard('B')}</div>
  <div class="card" style="margin-bottom:12px"><h2>Szenarien nebeneinander</h2><div class="small mute" style="margin-bottom:4px">Ergebnis nach Zinsen und Gebühren auf ${money(P.cap)} Kapital. Klick auf eine Zeile zeigt den Ablauf.</div>
    <div class="barrow" style="cursor:default;font-size:12px;color:var(--mute)"><span>Szenario</span><span>Plan A</span><span>Plan B</span></div>
    ${rows.map(r=>`<div class="barrow" data-act="scen" data-id="${r.sc.id}"><div class="cell"><b>${esc(r.sc.name)}</b><small>${esc(r.sc.desc)}</small></div>
      <div class="cell">${bar(r.A.pnl,max)}<b class="mono ${sgn(r.A.pnl)}">${money(r.A.pnl)}</b><small>${esc(r.A.status)}</small></div><div class="cell">${bar(r.B.pnl,max)}<b class="mono ${sgn(r.B.pnl)}">${money(r.B.pnl)}</b><small>${esc(r.B.status)}</small></div></div>
      ${st.open===r.sc.id?`<div class="g2" style="padding:6px 0 10px">${['A','B'].map(id=>`<div><b class="small">Plan ${id}</b><ul class="tl">${(r[id].events.length?r[id].events:[{day:0,text:'Keine Aktion'}]).map(e=>`<li>Tag ${num(e.day,1)}: ${esc(e.text)}</li>`).join('')}</ul><div class="small mute">Zinsen ${money(r[id].interest)} · Gebühren ${money(r[id].fees)} · größter Rückgang ${money(r[id].maxDD)}</div></div>`).join('')}</div>`:''}`).join('')}</div>
  <div class="g2"><div>${mcCard('A')}</div><div>${mcCard('B')}</div></div>
  <p class="small mute">Modell: ${P.A.liqPct} % Verlust des Einsatzes bis zur Liquidation, Zinsen auf den geliehenen Teil für jeden Tag, vier Kursschritte pro Tag, ein Stop füllt nahe der Marke, außer der Kurs springt mehr als 3 % darüber hinweg. Zufallsverläufe mit der eingestellten Tagesschwankung und seltenen Sprüngen; reale Märkte können stärker ausschlagen.</p>`;
}
function execTranche(planId,trId){
  const P=stratPlans(),p=P[planId],t=p.tranches.find(x=>x.id===trId),price=P.price||P.start;
  const free=state.s.capital-usedMargin();
  if(!t||t.amount>free+0.01){alertBanner(`Nicht genug freies Kapital für ${t?t.name:trId}: frei ${money(free)}, nötig ${money(t?t.amount:0)}.`);return false;}
  const ex=state.t.ex||'Bitpanda',key=[ex,p.asset,'long'].join('|');
  state.pos.push({id:uid(),ex,asset:p.asset,side:'long',margin:t.amount,lev:t.lev,entry:price,at:Date.now()});
  if(!state.watch.some(w=>w.sym===p.asset))state.watch.push({sym:p.asset});
  state.stops[key]=state.stops[key]||{};if(t.stopAfter!=null)state.stops[key].stop=rp(t.stopAfter);
  state.strat.executed[planId][trId]=true;return true;
}
function alertBanner(msg){alerts.push({id:'m'+Date.now(),msg,l:'amber'});checkAlerts();}

/* ================= News und Fragefeld ================= */
const newsCache={};
const ago=t=>{if(!t)return '';const m=Math.round((Date.now()-t)/60000);return m<1?'gerade eben':m<60?`vor ${m} Min`:m<1440?`vor ${Math.round(m/60)} Std`:`vor ${Math.round(m/1440)} T`;};
const favs=()=>{const s=new Set([...state.watch.map(w=>w.sym),...state.pos.map(p=>p.asset)]);return [...s];};
const alias=s=>state.alias[s]||(isStock(s)?s+' Aktie':s+' Krypto');
const queryOf=s=>{const a=alias(s);return /aktie|krypto|kurs|coin/i.test(a)?a:a+(isStock(s)?' Aktie':' Krypto');};
const macroCache={t:0,pend:false,themes:null,sum:null,err:''};
let allT=0,allPend=false,allErr='';
const macroSum=()=>macroCache.themes?Nach.summarizeMacro(macroCache.themes):null;
/* Alle gespeicherten Maerkte plus Politik und Wirtschaft in zwei Aufrufen laden */
async function loadAll(force){
  if(!srvOk()||allPend)return;
  if(!force&&Date.now()-allT<180000)return;
  allPend=true;allT=Date.now();
  const syms=favs().slice(0,20),items=syms.map(s=>({s,q:queryOf(s)}));
  syms.forEach(s=>{const c=newsCache[s];newsCache[s]={t:Date.now(),pend:true,items:(c&&c.items)||[],err:''};});
  macroCache.pend=true;fillNews();
  const [a,m]=await Promise.allSettled([api('/api/newsall?limit=6&items='+encodeURIComponent(JSON.stringify(items))),api('/api/macro?limit=6')]);
  allErr=a.status==='rejected'?a.reason.message:'';
  syms.forEach(s=>{
    const r=a.status==='fulfilled'&&a.value.items&&a.value.items[s];
    newsCache[s]={t:Date.now(),items:r?r.items||[]:[],err:a.status==='rejected'?a.reason.message:(r&&r.error)||''};
  });
  macroCache.pend=false;macroCache.t=Date.now();
  if(m.status==='fulfilled'){macroCache.themes=m.value.themes;macroCache.err='';}else macroCache.err=m.reason.message;
  allPend=false;fillNews();
  try{if(tab==='terminal'&&typeof lageCompute==='function')lageCompute(true);}catch(e){}
}
async function loadNews(sym,force){
  const c=newsCache[sym];if(c&&(c.pend||(!force&&Date.now()-c.t<180000)))return;
  newsCache[sym]={t:Date.now(),pend:true,items:(c&&c.items)||[],err:''};
  try{const j=await api('/api/news?limit=6&q='+encodeURIComponent(queryOf(sym)));newsCache[sym]={t:Date.now(),items:j.items,err:''};}
  catch(e){newsCache[sym]={t:Date.now(),items:[],err:e.message};}
  fillNews();
}
const dot=s=>s>0.15?'<b class="pos" title="eher positiv">▲</b>':s<-0.15?'<b class="neg" title="eher negativ">▼</b>':'<span class="mute" title="neutral">●</span>';
function macroHtml(){
  if(!srvOk())return needSetup;
  if(macroCache.pend&&!macroCache.themes)return '<div class="empty">Politik und Wirtschaft laden …</div>';
  if(macroCache.err&&!macroCache.themes)return `<div class="banner red">${esc(macroCache.err)}</div>`;
  const m=macroSum();if(!m)return '';
  const col=m.score>0.2?'pos':m.score<-0.2?'neg':'mute';
  return `<div class="small" style="margin:0 0 8px">Gesamtstimmung: <b class="${col}">${esc(m.label)}</b> · ${m.n} Meldungen${m.hot.length?` · <b class="neg">angespannt: ${esc(m.hot.join(', '))}</b>`:''}</div>
  <div class="pgrid">${m.themes.map(t=>`<div class="card news"><h2 style="margin:0 0 4px">${esc(t.name)} ${dot(t.score)}</h2>${t.items.length?`<ul>${t.items.slice(0,4).map(i=>`<li>${dot(Nach.scoreTitle(i.title))} <a href="${esc(i.link)}" target="_blank" rel="noopener noreferrer">${esc(i.title)}</a><div class="small mute">${esc(i.source)} · ${ago(i.at)}</div></li>`).join('')}</ul>`:'<div class="empty">Keine Meldungen.</div>'}</div>`).join('')}</div>`;
}
function feedHtml(){
  const all=[];favs().forEach(s=>{const c=newsCache[s];if(c&&c.items)c.items.forEach(i=>all.push({...i,sym:s}));});
  all.sort((a,b)=>(b.at||0)-(a.at||0));
  const seen=new Set(),list=all.filter(i=>{const k=i.title.toLowerCase().slice(0,60);if(seen.has(k))return false;seen.add(k);return true;}).slice(0,40);
  if(!list.length)return srvOk()?'<div class="empty">Noch keine Meldungen.</div>':needSetup;
  return `<ul>${list.map(i=>`<li>${dot(Nach.scoreTitle(i.title))} <span class="chip on" style="padding:1px 6px;font-size:11.5px">${esc(i.sym)}</span> <a href="${esc(i.link)}" target="_blank" rel="noopener noreferrer">${esc(i.title)}</a><div class="small mute">${esc(i.source)} · ${ago(i.at)}</div></li>`).join('')}</ul>`;
}
/* ===== Wichtigste Meldungen: bewertet, farbig, mit Einschätzung und gemessener Kursreaktion ===== */
let nwFilter='alle',nwSort='wichtig',nwMax=10,briefBusy=false,briefHtml='';
const nwKind=s=>isStock(s)?'stock':'crypto';
function newsRanked(){
  const list=[];
  favs().forEach(sym=>{const c=newsCache[sym];if(c&&c.items)c.items.forEach(it=>list.push({it,sym,name:alias(sym),kind:nwKind(sym)}));});
  const k=nwKind(state.sel);
  if(macroCache.themes)Object.values(macroCache.themes).forEach(t=>(t.items||[]).forEach(it=>list.push({it,sym:null,kind:k,macro:true})));
  return Nach.rankAll(list);
}
const reactPend=new Set();
function reactionFor(e){
  if(!e.at)return null;
  const sym=(e.syms&&e.syms[0])||state.sel,iv=e.ageH<=60?'15m':'1h',key=sym+iv,c=cc[key];
  if(c&&c.d&&c.d.length>=30){const r=Nach.reaction(c.d,e.at,Date.now());return r?{...r,sym}:null;}
  if(!isStock(sym)&&!reactPend.has(key)&&typeof candles==='function'){reactPend.add(key);candles(sym,iv).catch(()=>null).then(()=>{setTimeout(()=>reactPend.delete(key),60000);if(tab==='news')fillTop();});}
  return null;
}
function nwFiltered(all){
  let r=all;
  if(nwFilter==='wichtig')r=r.filter(e=>e.score>=50);
  else if(nwFilter==='markt')r=r.filter(e=>!e.macro);
  else if(nwFilter==='politik')r=r.filter(e=>e.macro);
  if(nwSort==='neu')r=r.slice().sort((a,b)=>(b.at||0)-(a.at||0));
  return r;
}
function newsCardHtml(e){
  const react=reactionFor(e),as=Nach.assess(e,react),lv=e.level,cls=e.dir>0?'up':e.dir<0?'down':'flat';
  const tags=(e.syms&&e.syms.length?e.syms.slice(0,3).map(x=>`<span class="tag">${esc(x)}</span>`).join(''):'<span class="tag pol">Politik</span>')+(e.themes||[]).slice(0,2).map(id=>`<span class="tag th">${esc((Nach.THEMES.find(t=>t.id===id)||{}).name||id)}</span>`).join('');
  const body=`<div class="nw-wirk"><b>Wirkung auf den Kurs: ${esc(as.levelName)}</b>${react?` <span class="rx ${react.movePct>=0?'pos':'neg'} mono">${esc(react.sym)} seit Meldung ${Nach.fmtPct(react.movePct)}</span>`:''}</div>${as.text.map(t=>`<p>${esc(t)}</p>`).join('')}`;
  return `<article class="nw lv-${lv.id} d-${cls}">
    <div class="nw-top"><span class="lvb lvb-${lv.id}">${lv.name}</span><span class="dirb ${cls}">${e.dir>0?'▲ stützend':e.dir<0?'▼ belastend':'● Richtung unklar'}</span><span class="nw-score mono" title="Wichtigkeit 0 bis 100">${e.score}</span></div>
    <a class="nw-title" href="${esc(e.link)}" target="_blank" rel="noopener noreferrer">${esc(e.title)}</a>
    <div class="nw-meta">${tags}<span class="small mute">${esc(e.source||'')}${e.n>1?` · ${e.n} Quellen`:''} · ${ago(e.at)}</span></div>
    <div class="nw-bar" aria-hidden="true"><i style="width:${e.score}%"></i></div>
    ${e.score>=50?`<div class="nw-ass">${body}</div>`:`<details class="nw-ass"><summary>Einschätzung</summary>${body}</details>`}
  </article>`;
}
function briefingHtml(all){
  const rows=[];
  favs().slice(0,8).forEach(sym=>{const b=Nach.briefing(all.filter(e=>e.syms&&e.syms.includes(sym)));if(b)rows.push({sym,b});});
  const pol=Nach.briefing(all.filter(e=>e.macro));if(pol)rows.push({sym:'Politik',b:pol});
  if(!rows.length)return '';
  rows.sort((a,b)=>b.b.heat-a.b.heat);
  return `<div class="brief">${rows.map(({sym,b})=>{const c=b.net>0.2?'up':b.net<-0.2?'down':'flat';return `<div class="bf lv-${b.level.id} d-${c}"><b>${esc(sym)}</b><span class="bf-l">${b.net>0.2?'▲':b.net<-0.2?'▼':'●'} ${esc(b.label)}</span><span class="lvb lvb-${b.level.id}">${b.level.name}</span></div>`;}).join('')}</div>`;
}
function fillTop(){
  const el=document.getElementById('newsTop');if(!el)return;
  if(!srvOk()){el.innerHTML='';return;}
  const all=newsRanked(),shown=nwFiltered(all),list=shown.slice(0,nwMax);
  const chip=(v,cur,act,l)=>`<button class="chip ${v===cur?'on':''}" data-act="${act}" data-v="${v}">${l}</button>`;
  const loading=(allPend||macroCache.pend)&&!all.length;
  el.innerHTML=`${allErr?`<div class="banner red">${esc(allErr)}${/token/i.test(allErr)?' Trage unter Einstellungen das App-Token ein.':''}</div>`:''}
  <div class="card nwhead"><div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px"><h2 style="margin:0">Das Wichtigste jetzt</h2><button class="s" data-act="newsrefresh">Aktualisieren</button></div>
    ${briefingHtml(all)}
    <div class="chips" style="margin:10px 0 6px">${chip('alle',nwFilter,'nwfilter','Alle')}${chip('wichtig',nwFilter,'nwfilter','Wichtig')}${chip('markt',nwFilter,'nwfilter','Meine Märkte')}${chip('politik',nwFilter,'nwfilter','Politik')}</div>
    <div class="chips">${chip('wichtig',nwSort,'nwsort','Nach Wichtigkeit')}${chip('neu',nwSort,'nwsort','Neueste zuerst')}</div>
    <button class="p" data-act="claudebrief" style="width:100%;margin-top:10px" ${briefBusy?'disabled':''}>${briefBusy?'Claude denkt nach …':'Einschätzung von Claude zu den Top-Meldungen'}</button>
    <div id="briefout">${briefHtml}</div></div>
  ${loading?'<div class="empty">Meldungen werden geladen …</div>':list.length?list.map(newsCardHtml).join(''):'<div class="empty">Keine Meldungen für diesen Filter.</div>'}
  ${shown.length>nwMax?`<button style="width:100%" data-act="nwmore">Mehr anzeigen (${shown.length-nwMax} weitere)</button>`:''}
  <p class="small mute" style="margin:10px 2px">Wichtigkeit = Themengewicht, Stärke der Wortwahl, Frische, direkter Bezug zum Markt, Zahl der Quellen und Quelle. Die Einschätzung zur Wirkung stützt sich auf Erfahrungswerte aus früheren Marktphasen (Faustregeln, keine Messung) und auf die gemessene Kursreaktion seit der Meldung. Das ist keine Prognose und keine Anlageberatung.</p>`;
}
function leanContext(){
  const S=state.s,ms=typeof macroSum==='function'?macroSum():null;
  return {datum:new Date().toISOString(),regeln:{kapital:S.capital,maxVerlustProTradeProzent:S.riskPct,maxHebel:S.maxLev},
    positionen:groups().map(g=>({markt:g.asset,richtung:g.side,hebel:+g.m.lev.toFixed(1),kurs:g.m.price,durchschnittskurs:g.m.avg,stop:g.m.stop,ergebnisJetzt:g.m.now})),
    watchlist:favs().slice(0,10),politikUndWirtschaft:ms?{gesamt:Nach.describe(ms,'Politik und Wirtschaft'),angespannt:ms.hot}:null};
}
async function claudeBrief(){
  if(briefBusy||!srvOk())return;briefBusy=true;briefHtml='<div class="answer mute">Claude prüft die wichtigsten Meldungen. Das dauert bis zu einer Minute …</div>';fillTop();
  try{
    const all=newsRanked().slice(0,8).map(e=>{const r=reactionFor(e),as=Nach.assess(e,r);return {meldung:e.title,quelle:e.source,alter:ago(e.at),maerkte:e.syms&&e.syms.length?e.syms:['Politik/Markt allgemein'],wichtigkeit:e.score+' von 100 ('+e.level.name+')',richtungWortzaehlung:as.dirText,regelbasierteWirkung:as.levelName,kursSeitMeldungProzent:r?+r.movePct.toFixed(2):null,uebliche:r?+r.sigmaPct.toFixed(2):null};});
    if(!all.length)throw new Error('Es gibt noch keine Meldungen zum Einordnen. Warte kurz, bis die News geladen sind.');
    const ctx=leanContext();ctx.wichtigsteMeldungen=all.slice(0,6);
    const q='Ordne die wichtigsten aktuellen Meldungen (Liste wichtigsteMeldungen, dazu politikUndWirtschaft) für meine Positionen und Watchlist ein. Nenne je Meldung knapp: Richtung, wie stark und wie lange sie den Kurs wahrscheinlich beeinflusst, und ob das schon eingepreist wirkt (kursSeitMeldungProzent im Vergleich zu uebliche). Beginne mit einem Fazit in zwei Sätzen. Sage klar, wo du unsicher bist. Antworte in höchstens 220 Wörtern.';
    const j=await aiCall({question:q,context:ctx,tier:'fast',max_tokens:1100},{timeout:100000});
    state.chat.push({id:uid(),t:Date.now(),me:(state.s.me||'').trim()||'Ich',q:'Nachrichten-Einschätzung zu den Top-Meldungen',a:j.answer,model:j.model||''});state.chat=state.chat.slice(-200);save();
    briefHtml=`<div class="answer">${esc(j.answer)}</div><div class="small mute" style="margin-top:4px">Modell: ${esc(j.model||'')} · ${new Date().toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})} Uhr · Erklärung auf Basis der App-Daten, keine Anlageberatung. Gespeichert im Fragen-Verlauf.</div>`;
  }catch(e){briefHtml=`<div class="banner red" style="margin-top:8px">${esc(e.message||'Fehler')}</div>`;}
  briefBusy=false;fillTop();if(typeof fillChat==='function')fillChat();
}
function fillNews(){
  const mb=document.getElementById('macroBox');if(mb)mb.innerHTML=macroHtml();
  fillTop();
  const el=document.getElementById('newsList');if(!el)return;
  el.innerHTML=favs().map(s=>{const c=newsCache[s];return `<div class="card news"><div class="row" style="justify-content:space-between;align-items:flex-end"><h2 style="margin:0">${esc(s)} <span class="small mute" style="font-weight:400">${live[s]?px(priceOf(s))+' €':''}</span></h2>
    <div class="f w3"><label for="al-${esc(s)}">Suchbegriff</label><input id="al-${esc(s)}" data-path="alias.${esc(s)}" data-t="text" value="${esc(alias(s))}"></div></div>
    ${!srvOk()?needSetup:!c||c.pend?'<div class="empty">Lädt …</div>':c.err?`<div class="banner red" style="margin-top:8px">${esc(c.err)}</div>`:c.items.length?`<ul>${c.items.map(i=>`<li><a href="${esc(i.link)}" target="_blank" rel="noopener noreferrer">${esc(i.title)}</a><div class="small mute">${esc(i.source)} · ${ago(i.at)}</div></li>`).join('')}</ul>`:'<div class="empty">Keine aktuellen Meldungen gefunden. Probiere einen anderen Suchbegriff.</div>'}</div>`;}).join('');
}
const srvOk=()=>!!((state.s.api||'').trim()&&state.s.token);
const needSetup='<div class="empty">Auf diesem Gerät fehlen Server-Adresse und App-Token. Trage sie unter <a href="#einstellungen">Einstellungen</a> ein oder öffne den Einrichtungs-Link, den dir dein Partner schickt.</div>';
function viewNews(){
  const ok=srvOk();
  setTimeout(()=>{if(ok)loadAll();fillNews();fillChat();},0);
  return `${ok?'':`<div class="banner amber"><span><b>Dieses Gerät ist noch nicht mit dem Server verbunden.</b> Server-Adresse und App-Token gelten pro Gerät und werden nicht über die Synchronisierung geteilt. Öffne unter <a href="#einstellungen">Einstellungen</a> "Mit Code verbinden" und gib den Kopplungs-Code deines Partners ein, oder nimm seinen Einrichtungs-Link. Danach erscheinen News, Politik und das Fragefeld.</span></div>`}
  <div id="newsTop"></div>
  <details class="fold"><summary>Politik und Wirtschaft nach Themen</summary><p class="small mute" style="margin:6px 0 10px">Zinsen, Zölle, Konflikte, Regulierung, Konjunktur und Energie. Die Stimmung fließt in das Lagebild ein.</p><div id="macroBox"></div></details>
  <details class="fold"><summary>News nach Markt</summary><div class="row" style="justify-content:flex-end;margin:6px 0"><button class="s" data-act="newsrefresh">Aktualisieren</button></div><div class="pgrid" id="newsList"></div></details>
  <div class="card" style="margin:12px 0"><h2>Frag den Experten</h2>
    <p class="small mute" style="margin-top:0">Claude bekommt automatisch deine Positionen, den gewählten Markt (${esc(state.sel)}), Muster, Strategien, Risikoregeln, Schlagzeilen und die Nachrichtenlage. Antworten sind Erklärungen und Rechnungen, keine Anlageberatung.</p>
    <textarea class="q" id="askq" aria-label="Frage" placeholder="z. B. Was passiert mit meiner Position, wenn der Kurs auf 98 € fällt?"></textarea>
    <div class="row" style="margin-top:8px"><button class="p" data-act="ask" ${ok?'':'disabled'}>Fragen</button></div>
    <div class="chips" style="margin-top:8px">${['Was passiert bei einem Rückgang um 10 %?','Fasse die News zu meinen Favoriten zusammen. Was betrifft meine Positionen?','Welche Muster sind aktiv und wie belastbar sind sie?','Vergleiche Plan A und Plan B für meine Lage.'].map(q=>`<button class="chip" data-act="askex" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
    <div id="askout"></div></div>
  <div class="card" style="margin-bottom:12px"><h2>Fragen-Verlauf${state.s.sync?' (gemeinsam)':''}</h2><div id="chathist"></div></div>`;
}
function askContext(){
  const S=state.s,sym=state.sel,c=cc[sym+state.ui.iv],P=stratPlans();
  const gs=groups().map(g=>({markt:g.asset,boerse:g.ex,richtung:g.side,einsatz:Math.round(g.m.margin),volumen:Math.round(g.m.vol),hebel:+g.m.lev.toFixed(2),durchschnittskurs:g.m.avg,kurs:g.m.price,liquidation:g.m.liq,stop:g.m.stop,ziel:g.m.tp,ergebnisJetzt:g.m.now,verlustBisStop:g.m.lossStop,empfehlung:advise(g).t}));
  const pats=c&&c.pat?c.pat.patterns.slice(0,6).map(p=>({name:p.name,richtung:p.dir,status:p.status,stufe:p.grade,ausloeser:p.level,ungueltigBei:p.invalid,ziel:p.target,rueckblick:c.bt&&c.bt[p.type]?{faelle:c.bt[p.type].n,trefferProzent:Math.round(c.bt[p.type].hit)}:null})):[];
  const sc=Strat.SCENARIOS.map(x=>({szenario:x.name,planA:Math.round(Scen.runScenario(P.A,P.start,x).pnl),planB:Math.round(Scen.runScenario(P.B,P.start,x).pnl)}));
  const news={};favs().slice(0,8).forEach(s=>{const n=newsCache[s];if(n&&n.items&&n.items.length)news[s]=n.items.slice(0,4).map(i=>`${i.title} (${i.source}, ${ago(i.at)})`);});
  return {datum:new Date().toISOString(),waehrung:'EUR',regeln:{kapital:S.capital,maxVerlustProTradeProzent:S.riskPct,maxHebel:S.maxLev,liquidationBeiVerlustProzentDesEinsatzes:S.liqPct,zinsProTagProzent:state.strat.interest},
    gewaehlterMarkt:{symbol:sym,kurs:priceOf(sym),intervall:state.ui.iv,atrProzent:c&&c.pat?c.pat.ind.atrPct:null,rsi:c&&c.pat?c.pat.ind.rsi:null,niveaus:c&&c.pat?c.pat.levels.map(l=>({art:l.kind,preis:l.p,beruehrungen:l.touches})):[]},
    positionen:gs,muster:pats,strategieStartkurs:P.start,strategieSzenarienErgebnisEuro:sc,nachrichten:news,
    nachrichtenStimmung:(()=>{const o={};favs().slice(0,8).forEach(s=>{const n=newsCache[s];if(n&&n.items&&n.items.length)o[s]=Nach.describe(Nach.summarize(n.items),'Schlagzeilen');});return o;})(),
    politikUndWirtschaft:(()=>{const m=macroSum();if(!m)return null;return {gesamt:Nach.describe(m,'Politik und Wirtschaft'),angespannt:m.hot,themen:m.themes.map(t=>({thema:t.name,stimmung:t.label,schlagzeilen:t.items.slice(0,3).map(i=>`${i.title} (${i.source}, ${ago(i.at)})`)}))};})()};
}
function fillChat(){
  const el=document.getElementById('chathist');if(!el)return;
  const c=(state.chat||[]).slice().reverse();
  el.innerHTML=c.length?c.map(x=>`<div style="padding:8px 0;border-top:1px solid var(--line,#2a2f3a)"><div class="small mute"><b>${esc(x.me||'')}</b> · ${ago(x.t)}</div><div style="margin:2px 0"><b>${esc(x.q)}</b></div><div class="answer">${esc(x.a)}</div></div>`).join(''):'<div class="small mute">Noch keine Fragen.</div>';
}
async function doAsk(){
  const q=(document.getElementById('askq').value||'').trim(),out=document.getElementById('askout');if(!q)return;
  out.innerHTML='<div class="answer mute">Claude denkt nach …</div>';
  try{const best=!!state.s.bestQA;const j=await aiCall({question:q,context:askContext(),tier:best?'best':'fast',max_tokens:best?5000:1500},{timeout:best?150000:90000});
    state.chat.push({id:uid(),t:Date.now(),me:(state.s.me||'').trim()||'Ich',q,a:j.answer,model:j.model||''});state.chat=state.chat.slice(-200);save();fillChat();
    out.innerHTML=`<div class="answer">${esc(j.answer)}</div><div class="small mute" style="margin-top:4px">Modell: ${esc(j.model||'')} · Erklärung auf Basis deiner App-Daten, keine Anlageberatung.</div>`;}
  catch(e){out.innerHTML=`<div class="banner red" style="margin-top:8px">${esc(e.message)}</div>`;}
}

/* Vorschlaege: Aktien aus dem Umfeld von Arista (KI-Netzwerke, Chips, Rechenzentren). Kurse nur ueber den Server. */
const STOCK_PRESETS=[['ANET','Arista Networks'],['NVDA','Nvidia'],['AVGO','Broadcom'],['AMD','AMD'],['MRVL','Marvell'],['CSCO','Cisco'],['SMCI','Super Micro'],['VRT','Vertiv'],['CLS','Celestica'],['PLTR','Palantir'],['TSLA','Tesla'],['SPCX','SpaceX Aktie']];
function stockPresetsHtml(){
  const open=STOCK_PRESETS.filter(x=>!state.stocks.includes(x[0]));
  if(!open.length)return '<div class="small mute" style="margin-bottom:8px">Alle Vorschläge sind in deiner Liste.</div>';
  return `<div class="small mute" style="margin-bottom:4px">Vorschläge (Umfeld Arista):</div><div class="chips" style="margin-bottom:8px">${open.map(([t,n])=>`<button class="chip" data-act="addpreset" data-v="${t}" title="${n}">+ ${t}</button>`).join('')}<button class="chip" data-act="addallpresets">Alle</button></div>`;
}

/* ================= Klick-Aktionen ================= */
function featureClick(a,b,i){
  if(a==='addstock'||a==='addpreset'||a==='addallpresets'){
    const list=a==='addstock'?[(document.getElementById('newstock').value||'').trim().toUpperCase()]:a==='addpreset'?[b.dataset.v]:STOCK_PRESETS.map(x=>x[0]);
    const ok=list.filter(v=>/^[A-Z0-9._-]{1,12}$/.test(v));if(!ok.length)return true;
    ok.forEach(v=>{
      if(!state.stocks.includes(v))state.stocks.push(v);
      if(!state.watch.some(w=>w.sym===v))state.watch.push({sym:v});
      const pr=STOCK_PRESETS.find(x=>x[0]===v);if(pr&&!state.alias[v])state.alias[v]=pr[1];
    });
    save();
    if(!state.s.api){alertBanner('Aktie gemerkt. Den Kurs gibt es erst, wenn du in den Einstellungen die Server-Adresse einträgst.');checkAlerts();render();return true;}
    pollStocks(true).then(()=>{updateMarket();header();});render();return true;
  }
  if(a==='togglepat'){state.ui.pat=!state.ui.pat;save();updatePatterns(true);drawChart();return true;}
  if(a==='health'){
    const el=document.getElementById('healthmsg');el.textContent='Prüfe …';
    api('/api/health').then(j=>{el.innerHTML=`Verbunden. Aktienkurse: ${j.quotes?'ja':'<b class="neg">Schlüssel fehlt</b>'} · Fragefeld: ${j.ask?'ja ('+esc(j.model)+')':'<b class="neg">Schlüssel fehlt</b>'} · Token-Schutz: ${j.auth?'an':'aus'}`;}).catch(e=>{el.innerHTML=`<span class="neg">${esc(e.message)}</span>`;});return true;
  }
  if(a==='exec'){if(execTranche(b.dataset.plan,b.dataset.tr)){save();render();}else{checkAlerts();}return true;}
  if(a==='unexec'){delete state.strat.executed[b.dataset.plan][b.dataset.tr];save();render();return true;}
  if(a==='scen'){state.strat.open=state.strat.open===b.dataset.id?'':b.dataset.id;save();render();return true;}
  if(a==='newsrefresh'){loadAll(true);return true;}
  if(a==='nwfilter'){nwFilter=b.dataset.v;nwMax=10;fillTop();return true;}
  if(a==='nwsort'){nwSort=b.dataset.v;fillTop();return true;}
  if(a==='nwmore'){nwMax+=15;fillTop();return true;}
  if(a==='claudebrief'){claudeBrief();return true;}
  if(a==='ask'){doAsk();return true;}
  if(a==='syncnow'){syncNow();return true;}
  if(a==='setuplink'){makeSetupLink();return true;}
  if(a==='decrefresh'){decRefresh(true);return true;}
  if(a==='recrefresh'){recEnsure(state.sel,true);return true;}
  if(a==='recai'){recEnsure(b.dataset.sym,true);return true;}
  if(a==='recticket'){recTicket(b.dataset.sym);return true;}
  if(a==='chartmode'){state.ui.cm=b.dataset.v;save();buildDetail();drawChart();return true;}
  if(a==='progsym'){pgUI().sym=b.dataset.v;fillProg();return true;}
  if(a==='progdays'){pgUI().days=+b.dataset.v;save();fillProg();return true;}
  if(a==='progticket'){pgTicket(b.dataset.side);return true;}
  if(a==='decticket'){decTicket(b.dataset.sym);return true;}
  if(a==='paircreate'){makePairCode();return true;}
  if(a==='pairredeem'){redeemPairCode();return true;}
  if(a==='askex'){document.getElementById('askq').value=b.dataset.q;return true;}
  return false;
}
Object.assign(VIEWS,{strategien:viewStrategien,news:viewNews});

/* News regelmaessig im Hintergrund laden, damit das Lagebild sie nutzt */
setTimeout(()=>{if(state.s.api&&state.s.token)loadAll();},2500);
setInterval(()=>{if(document.visibilityState==='visible'&&state.s.api&&state.s.token)loadAll();},600000);
