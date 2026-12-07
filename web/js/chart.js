/* Chart: Kerzen mit klarer Gliederung. Der Kursbereich richtet sich nur nach den Kerzen, ferne Linien werden am Rand angezeigt,
   alle Etiketten werden ohne Ueberlappung gestapelt. Ansichten: klar, analyse, alles (state.ui.cm). */
'use strict';
function drawChart(){
  const cv=document.getElementById('chart');if(!cv)return;
  const sym=state.sel,c=cc[sym+state.ui.iv],dpr=window.devicePixelRatio||1,W=cv.clientWidth,H=cv.clientHeight;
  if(!W||!H)return;
  if(cv.width!==Math.round(W*dpr)||cv.height!==Math.round(H*dpr)){cv.width=Math.round(W*dpr);cv.height=Math.round(H*dpr);}
  const x=cv.getContext('2d');x.setTransform(dpr,0,0,dpr,0,0);x.clearRect(0,0,W,H);
  const cs=getComputedStyle(document.documentElement),col=n=>cs.getPropertyValue(n).trim();
  const MONO=col('--mono'),font=(s,w)=>`${w||500} ${s}px ${MONO}`;
  x.font=font(11);x.textBaseline='middle';x.textAlign='left';
  if(!c||!c.d){x.fillStyle=col('--mute');x.fillText(c&&!c.pend&&!c.d?(isStock(sym)?(srvOk()?'Chart lädt nicht sofort, die App versucht es gleich noch einmal …':(HOSTED?'Kein Chart: Zugang fehlt. Öffne deinen Einladungs-Link oder gib unter Einstellungen den Code ein.':'Kein Chart: Server-Adresse und Schlüssel prüfen.')):'Kein Chart verfügbar für diesen Markt.'):'Chart lädt …',14,H/2);return;}
  const ui=state.ui,mode=ui.cm||'klar',narrow=W<520,analyse=mode!=='klar',alles=mode==='alles';
  const ZN=narrow?[24,40,64,100,160]:[40,70,110,180,300],zi=ui.zc==null?2:Math.max(0,Math.min(4,ui.zc)),full=c.d,NC=Math.min(ZN[zi],full.length),off=Math.max(0,full.length-NC),d=full.slice(off),lp=priceOf(sym);
  if(lp){const Lc={...d[d.length-1]};Lc.c=lp;Lc.h=Math.max(Lc.h,lp);Lc.l=Math.min(Lc.l,lp);d[d.length-1]=Lc;}
  const last=d[d.length-1].c;
  {const zl=document.getElementById('czl');if(zl)zl.textContent=NC+' Kerzen';}
  /* ---- Linien: eigene Position oder Ticket, dazu die Empfehlung ---- */
  const L0=[],g=groups().find(q=>q.asset===sym);
  if(g&&g.m){L0.push({p:g.m.avg,c:'--mute',l:'Einstieg',short:'Einstieg'});if(g.m.stop)L0.push({p:g.m.stop,c:'--warn',l:'Stop'});if(g.m.tp)L0.push({p:g.m.tp,c:'--good',l:'Ziel'});L0.push({p:g.m.liq,c:'--bad',l:'Liquidation',short:'Liq.',liq:1});}
  else{const a=assist();if(a.m&&a.asset===sym){L0.push({p:a.entry,c:'--mute',l:'Einstieg'},{p:a.stop,c:'--warn',l:'Stop'},{p:a.tp,c:'--good',l:'Ziel'},{p:a.m.liq,c:'--bad',l:'Liquidation',short:'Liq.',liq:1});}}
  let rec=null;try{const e=typeof decEntry==='function'?decEntry(sym):null;if(e&&e.d&&e.d.plan&&!(g&&g.m))rec=e.d;}catch(e){}
  if(rec&&analyse){L0.push({p:rec.plan.stop,c:'--warn',l:'Empfohlener Stop',short:'Empf. Stop',soft:1},{p:rec.plan.tp,c:'--good',l:'Empfohlenes Ziel',short:'Empf. Ziel',soft:1});}
  /* ---- Fächer ---- */
  const LR=(typeof lage!=='undefined'&&lage&&lage.sym===sym&&lage.res)?lage.res:null;
  let FAN=null,fprob=null;
  if(alles&&LR&&LR.sigmaDaily){
    const tilt=Math.max(-0.25,Math.min(0.25,LR.score/100*0.25*LR.confidence/60));
    FAN=Prog.fan(last,LR.sigmaDaily,tilt,1,20);fprob=Decide.probs(LR.score,LR.confidence);
  }
  /* ---- Kursbereich: nur Kerzen, Linien nur wenn sie nah genug liegen ---- */
  let lo=Math.min(...d.map(k=>k.l)),hi=Math.max(...d.map(k=>k.h));const R0=(hi-lo)||hi*0.02;
  L0.forEach(l=>{const near=l.p>=lo-0.6*R0&&l.p<=hi+0.6*R0;l.out=!near;if(near&&!l.liq){lo=Math.min(lo,l.p);hi=Math.max(hi,l.p);}});
  const pad=(hi-lo)*0.07||hi*0.01;lo-=pad;hi+=pad;
  /* ---- Aufteilung ---- */
  const FW=FAN?Math.round(W*(narrow?0.2:0.15)):0;
  const L=6,R=narrow?66:74,T=8,TA=20,GAP=6,RH=analyse?Math.round(H*(narrow?0.16:0.14)):0,VH=Math.round(H*0.08);
  const pw=W-L-R-FW,ph=H-T-TA-VH-RH-GAP*(analyse?3:2),Y=v=>T+(hi-v)/(hi-lo)*ph,bw=pw/d.length,X=i=>L+bw*(i-off+.5),yVol=T+ph+GAP,yRsi=yVol+VH+GAP,fullW=L+pw+FW;
  const clampY=y=>Math.max(T+9,Math.min(T+ph-9,y));
  const rr=(rx,ry,rw,rh,r)=>{x.beginPath();if(x.roundRect)x.roundRect(rx,ry,rw,rh,r);else x.rect(rx,ry,rw,rh);};
  const pill=(txt,xr,y,bg,fg,size,bold)=>{x.font=font(size||11,bold?700:600);const w=Math.ceil(x.measureText(txt).width)+12;x.fillStyle=bg;rr(xr-w,y-8,w,16,4);x.fill();x.fillStyle=fg;x.textAlign='left';x.fillText(txt,xr-w+6,y);return w;};
  /* ---- Raster und Preisskala ---- */
  x.lineWidth=1;x.strokeStyle=col('--hair');x.fillStyle=col('--mute');x.font=font(11);x.textAlign='left';
  for(let i=0;i<=4;i++){const v=lo+(hi-lo)*i/4,y=Y(v);x.beginPath();x.moveTo(L,y);x.lineTo(fullW,y);x.stroke();x.fillText(px(v),fullW+6,y);}
  /* ---- Fächer ---- */
  if(FAN){
    const fx=u=>L+pw+FW*u;
    x.save();x.beginPath();x.rect(L+pw,T,FW,ph);x.clip();
    x.fillStyle=col('--accent-bg');x.globalAlpha=.5;x.fillRect(L+pw,T,FW,ph);x.globalAlpha=1;
    const band=(a,b,al)=>{x.beginPath();FAN.t.forEach((t,k)=>{const X_=fx(t),Y_=Y(FAN[a][k]);k?x.lineTo(X_,Y_):x.moveTo(X_,Y_);});for(let k=FAN.t.length-1;k>=0;k--)x.lineTo(fx(FAN.t[k]),Y(FAN[b][k]));x.closePath();x.globalAlpha=al;x.fillStyle=col('--accent');x.fill();x.globalAlpha=1;};
    band('p10','p90',.16);band('p25','p75',.26);
    x.strokeStyle=col('--accent');x.lineWidth=2;x.beginPath();FAN.t.forEach((t,k)=>{const X_=fx(t),Y_=Y(FAN.p50[k]);k?x.lineTo(X_,Y_):x.moveTo(X_,Y_);});x.stroke();x.lineWidth=1;
    x.restore();
    x.textAlign='center';x.font=font(11.5,700);
    x.fillStyle=col('--good');x.fillText('▲ '+fprob.up+' %',L+pw+FW/2,T+12);
    x.fillStyle=col('--bad');x.fillText('▼ '+fprob.down+' %',L+pw+FW/2,T+ph-11);
    x.font=font(10,700);x.textAlign='right';x.fillStyle=col('--accent');
    {const ys=['p90','p50','p10'].map(k=>{const v=FAN[k][FAN[k].length-1];return {k,v,y:clampY(Y(v))};});
     ys[0].y=Math.max(ys[0].y,T+24);ys[2].y=Math.min(ys[2].y,T+ph-24);
     if(Math.abs(ys[1].y-ys[0].y)<14||Math.abs(ys[1].y-ys[2].y)<14)ys.splice(1,1);
     ys.forEach(o=>x.fillText(px(o.v),fullW-3,o.y));}
    x.textAlign='left';
  }
  /* ---- Zeichenfläche ---- */
  x.save();x.beginPath();x.rect(L,T,pw,ph);x.clip();
  if(ui.iv!=='1d'&&ui.iv!=='4h'){let pd=null;d.forEach((k,i)=>{const dk=new Date(k.t).toDateString();if(pd!==null&&dk!==pd){const xx=L+bw*i;x.strokeStyle=col('--line');x.lineWidth=1;x.setLineDash([2,3]);x.beginPath();x.moveTo(xx,T);x.lineTo(xx,T+ph);x.stroke();x.setLineDash([]);x.fillStyle=col('--mute');x.font=font(9.5,600);x.textAlign='left';x.fillText(new Date(k.t).toLocaleDateString('de-DE',{day:'2-digit',month:'2-digit'}),xx+3,T+ph-7);}pd=dk;});x.font=font(11);}
  /* Marken (nur nächste, damit es ruhig bleibt) */
  const pats=ui.pat&&analyse&&c.pat?c.pat:null,lvTags=[],legend=[];
  if(FAN)legend.push({color:col('--accent'),text:'Fächer: wahrscheinliche Spanne der nächsten 24 Std. (dunkel 50 %, hell 80 %)'});
  if(pats){
    const lv=pats.levels.filter(l=>l.p>=lo&&l.p<=hi),above=lv.filter(l=>l.p>last).sort((a,b)=>a.p-b.p),below=lv.filter(l=>l.p<=last).sort((a,b)=>b.p-a.p);
    [...above.slice(0,alles?2:1),...below.slice(0,alles?2:1)].forEach(l=>{
      const y=Y(l.p);x.strokeStyle=col('--mute');x.globalAlpha=.7;x.setLineDash([2,4]);x.beginPath();x.moveTo(L,y);x.lineTo(L+pw,y);x.stroke();x.setLineDash([]);x.globalAlpha=1;
      legend.push({color:col('--mute'),text:`${l.kind==='Widerstand'?'Widerstand':'Unterstützung'} ${px(l.p)}`,dash:1});
    });
  }
  /* Kerzen */
  d.forEach((k,i)=>{const up=k.c>=k.o,cl=up?col('--good'):col('--bad'),cx=L+bw*(i+.5),bwid=Math.max(1.6,Math.min(bw*.72,14));x.strokeStyle=cl;x.fillStyle=cl;x.lineWidth=1;x.beginPath();x.moveTo(cx,Y(k.h));x.lineTo(cx,Y(k.l));x.stroke();const y1=Y(Math.max(k.o,k.c)),y2=Y(Math.min(k.o,k.c));x.fillRect(cx-bwid/2,y1,bwid,Math.max(1,y2-y1));});
  /* gleitende Durchschnitte */
  if(analyse){
    const cl=full.map(k=>k.c);if(lp)cl[cl.length-1]=lp;
    [[Patterns.sma(cl,20),'--warn'],[Patterns.sma(cl,50),'--info']].forEach(([arr,cn])=>{
      x.strokeStyle=col(cn);x.lineWidth=1.6;x.beginPath();let st=false;
      for(let i=off;i<full.length;i++){const v=arr[i];if(v==null)continue;const X_=X(i),Y_=Y(v);st?x.lineTo(X_,Y_):(x.moveTo(X_,Y_),st=true);}
      x.stroke();x.lineWidth=1;
    });
  }
  /* Muster: Linien, Namen kommen in die Infoleiste */
  if(pats){
    pats.patterns.filter(p=>p.lines.length&&(p.at??p.i1)>=full.length-60).slice(0,alles?2:1).forEach(p=>{
      const cl=p.dir==='bull'?col('--good'):p.dir==='bear'?col('--bad'):col('--accent');
      p.lines.forEach(ln=>{x.strokeStyle=cl;x.lineWidth=ln.kind==='shape'?2:1.4;x.setLineDash(ln.kind==='shape'?[]:[6,3]);x.beginPath();x.moveTo(X(ln.a.i),Y(ln.a.p));x.lineTo(X(ln.b.i),Y(ln.b.p));x.stroke();});
      x.setLineDash([]);x.lineWidth=1;
      legend.push({color:cl,text:(p.dir==='bull'?'▲ ':p.dir==='bear'?'▼ ':'')+p.name+(p.status==='confirmed'?' (bestätigt)':' (bildet sich)'),bold:1});
    });
  }
  /* Gewinn-/Verlustzone der offenen Position */
  if(g&&g.m&&lp){
    const dir=g.side==='short'?-1:1,pnl=(lp/g.m.avg-1)*dir*100,y1=Y(g.m.avg),y2=Y(lp);
    x.globalAlpha=.14;x.fillStyle=pnl>=0?col('--good'):col('--bad');x.fillRect(L,Math.min(y1,y2),pw,Math.abs(y2-y1));x.globalAlpha=1;
    const lv=pnl*(g.m.lev||1),sg=v=>(v>=0?'+':'−')+Math.abs(v).toFixed(Math.abs(v)<10?1:0).replace('.',',');
    legend.unshift({color:pnl>=0?col('--good'):col('--bad'),text:`Deine Position: ${dir>0?'Long':'Short'} ${sg(pnl)} % · mit ${Math.round(g.m.lev||1)}x Hebel ${sg(lv)} %`,bold:1,solid:1});
  }
  /* Linien */
  const lineTags=[];
  L0.forEach(l=>{
    const clr=col(l.c);
    legend.push({color:clr,text:`${l.l} ${px(l.p)}`,soft:l.soft});
    if(l.out){const up=l.p>hi;lineTags.push({y:up?T+9:T+ph-9,text:`${l.short||l.l} ${up?'▲':'▼'}`,color:clr,out:1});return;}
    const y=Y(l.p);if(y<T||y>T+ph)return;
    x.strokeStyle=clr;x.globalAlpha=l.soft?.55:1;x.lineWidth=1.3;x.setLineDash(l.soft?[2,4]:[6,4]);x.beginPath();x.moveTo(L,y);x.lineTo(L+pw,y);x.stroke();x.setLineDash([]);x.lineWidth=1;x.globalAlpha=1;
    const dp=(l.p/last-1)*100;lineTags.push({y,text:(l.short||l.l)+(Math.abs(dp)<0.05?'':' '+(dp>=0?'+':'−')+Math.abs(dp).toFixed(Math.abs(dp)<10?1:0).replace('.',',')+' %'),color:clr,soft:l.soft,ly:y});
  });
  x.restore();
  /* Etiketten rechts am Rand der Zeichenfläche, ohne Ueberlappung */
  {
    const all=lineTags.map(t=>({...t,kind:'line'})).sort((a,b)=>a.y-b.y),GAPY=18;
    for(let i=0;i<all.length;i++){all[i].py=Math.max(all[i].y,i?all[i-1].py+GAPY:T+9);}
    for(let i=all.length-1;i>=0;i--){const maxY=T+ph-9-(all.length-1-i)*GAPY;if(all[i].py>maxY)all[i].py=maxY;}
    all.forEach(t=>{
      const xr=L+pw-11,bg=t.kind==='level'?col('--card'):t.color,fg=t.kind==='level'?col('--mute'):'#fff';
      x.globalAlpha=t.soft?.8:1;
      if(t.ly!=null){x.fillStyle=t.color;x.beginPath();x.moveTo(L+pw,t.ly);x.lineTo(L+pw-8,t.ly-4.5);x.lineTo(L+pw-8,t.ly+4.5);x.closePath();x.fill();if(Math.abs(t.py-t.ly)>2){x.strokeStyle=t.color;x.lineWidth=1;x.beginPath();x.moveTo(L+pw-8,t.ly);x.lineTo(xr,t.py);x.stroke();}}
      pill(t.text,xr,t.py,bg,fg,10.5,0);x.globalAlpha=1;
      if(t.kind==='level'){x.strokeStyle=col('--line');x.lineWidth=1;}
    });
  }
  /* Legende unter dem Chart (HTML): Preise, Muster, Position, Durchschnitte */
  if(analyse){legend.push({color:col('--warn'),text:'SMA20',line:1},{color:col('--info'),text:'SMA50',line:1});}
  {const el=document.getElementById('chartLegend');if(el){const sig=JSON.stringify(legend.map(i=>[i.text,i.color]));if(el.dataset.sig!==sig){el.dataset.sig=sig;el.innerHTML=legend.map(i=>`<span class="${i.solid?'sol':''}${i.bold?' b':''}"${i.solid?` style="background:${i.color};color:#fff"`:''}>${i.solid?'':`<i style="background:${i.color}${i.dash?';opacity:.6':''}"></i>`}${esc(i.text)}</span>`).join('');}}}
  /* Kursmarke auf der Skala */
  if(lp){const y=Y(lp);x.strokeStyle=col('--accent');x.setLineDash([2,3]);x.beginPath();x.moveTo(L,y);x.lineTo(L+pw,y);x.stroke();x.setLineDash([]);x.fillStyle=col('--accent');rr(fullW+1,y-9,R-3,18,3);x.fill();x.fillStyle=col('--accent-ink');x.font=font(11,700);x.textAlign='left';x.fillText(px(lp),fullW+5,y);}
  /* Volumen */
  {const mv=Math.max(...d.map(k=>k.v||0));if(mv>0){d.forEach((k,i)=>{if(!k.v)return;const h=Math.max(1,k.v/mv*VH),bwid=Math.max(1.6,Math.min(bw*.72,14));x.globalAlpha=.5;x.fillStyle=k.c>=k.o?col('--good'):col('--bad');x.fillRect(L+bw*(i+.5)-bwid/2,yVol+VH-h,bwid,h);});x.globalAlpha=1;}}
  /* RSI */
  if(analyse&&RH>20){
    const rs=Patterns.rsi(full.map(k=>k.c),14),ry=v=>yRsi+RH-(v/100)*RH;
    x.fillStyle=col('--row');x.fillRect(L,ry(70),pw,ry(30)-ry(70));
    x.strokeStyle=col('--mute');x.setLineDash([3,3]);[30,70].forEach(v=>{x.beginPath();x.moveTo(L,ry(v));x.lineTo(L+pw,ry(v));x.stroke();});x.setLineDash([]);
    x.strokeStyle=col('--accent');x.lineWidth=1.6;x.beginPath();let st=false;
    for(let i=off;i<full.length;i++){const v=rs[i];if(v==null||isNaN(v))continue;const X_=X(i),Y_=ry(v);st?x.lineTo(X_,Y_):(x.moveTo(X_,Y_),st=true);}
    x.stroke();x.lineWidth=1;
    const lr=rs[full.length-1];x.font=font(10.5);x.fillStyle=col('--mute');x.textAlign='left';x.fillText('RSI',L+4,yRsi+9);
    if(lr!=null&&!isNaN(lr)){x.font=font(11,700);x.fillStyle=lr>=70?col('--bad'):lr<=30?col('--good'):col('--ink');x.fillText(Math.round(lr)+(lr>=70?' heiß':lr<=30?' kalt':''),fullW+6,ry(lr));}
  }
  /* Zeitachse */
  {
    const ivk=ui.iv,spanD=(d[d.length-1].t-d[0].t)>18*3600e3,fmt=t=>{const D=new Date(t),dd=D.toLocaleDateString('de-DE',{day:'2-digit',month:'2-digit'}),hh=D.toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'});return ivk==='1d'||ivk==='4h'?dd:ivk==='1h'?(narrow?dd:dd+' '+hh):(spanD?(narrow?dd:dd+' '+hh):hh);};
    const ty=H-TA/2,n=narrow?(FAN?2:3):5;x.fillStyle=col('--mute');x.textAlign='center';x.font=font(10.5);
    for(let k=0;k<n;k++){const idx=Math.round(k*(d.length-1)/(n-1)),X_=Math.min(Math.max(L+bw*(idx+.5),L+24),L+pw-24);x.fillText(fmt(d[idx].t),X_,ty);}
    if(FAN)x.fillText('+24 Std.',L+pw+FW/2,ty);
    x.textAlign='left';
  }
  /* Fadenkreuz mit Kerzendaten */
  if(cv._hx!=null&&cv._hx>=L&&cv._hx<=L+pw){
    const i=Math.min(d.length-1,Math.max(0,Math.floor((cv._hx-L)/bw))),k=d[i],cx=L+bw*(i+.5);
    x.strokeStyle=col('--mute');x.setLineDash([3,3]);x.beginPath();x.moveTo(cx,T);x.lineTo(cx,(analyse?yRsi+RH:yVol+VH));x.stroke();
    if(cv._hy!=null&&cv._hy>=T&&cv._hy<=T+ph){x.beginPath();x.moveTo(L,cv._hy);x.lineTo(L+pw,cv._hy);x.stroke();const v=hi-(cv._hy-T)/ph*(hi-lo);x.setLineDash([]);x.fillStyle=col('--ink');rr(fullW+1,cv._hy-9,R-3,18,3);x.fill();x.fillStyle=col('--bg');x.font=font(11,700);x.fillText(px(v),fullW+5,cv._hy);}
    x.setLineDash([]);
    const tm=new Date(k.t),ts=ui.iv==='1d'?tm.toLocaleDateString('de-DE',{day:'2-digit',month:'2-digit',year:'2-digit'}):tm.toLocaleString('de-DE',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
    const l1=`${ts}`,l2=`O ${px(k.o)}  H ${px(k.h)}  T ${px(k.l)}  S ${px(k.c)}${k.v?'  V '+compact(k.v):''}`;
    x.font=font(11,600);const tw=Math.max(x.measureText(l1).width,x.measureText(l2).width)+14,bx=Math.min(Math.max(cx+10,L+2),L+pw-tw-2);
    x.fillStyle=col('--card');x.globalAlpha=.96;rr(bx,T+ph-42,tw,38,5);x.fill();x.globalAlpha=1;x.strokeStyle=col('--line');rr(bx,T+ph-42,tw,38,5);x.stroke();
    x.fillStyle=col('--mute');x.textAlign='left';x.fillText(l1,bx+7,T+ph-31);x.fillStyle=k.c>=k.o?col('--good'):col('--bad');x.fillText(l2,bx+7,T+ph-15);
  }
}
