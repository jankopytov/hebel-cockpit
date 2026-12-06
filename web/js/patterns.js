/* Mustererkennung: reine Funktionen, laufen im Browser und in Node (Tests).
   Eingabe: Kerzen [{t,o,h,l,c}] aelteste zuerst. Ausgabe: Muster mit Linien, Ausloesepreis, Ungueltigkeit, Ziel, Qualitaet. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.Patterns=factory();})(typeof self!=='undefined'?self:this,function(){
'use strict';
const TYPEFLIP={double_top:['double_bottom','Doppel-Boden'],head_shoulders:['inv_head_shoulders','Inverse Schulter-Kopf-Schulter']};
const PRIOR={head_shoulders:60,inv_head_shoulders:60,double_top:55,double_bottom:55,tri_asc:50,tri_desc:50,tri_sym:45,breakout_up:45,breakout_down:45,ma_cross_up:35,ma_cross_down:35,rsi_div_bull:40,rsi_div_bear:40,hammer:30,shooting_star:30,engulf_bull:32,engulf_bear:32,doji:20,rsi_over:20,rsi_under:20};

function sma(a,n){const o=[];let s=0;for(let i=0;i<a.length;i++){s+=a[i];if(i>=n)s-=a[i-n];o.push(i>=n-1?s/n:null);}return o;}
function rsi(closes,n=14){
  const o=new Array(closes.length).fill(null);if(closes.length<=n)return o;
  let g=0,l=0;for(let i=1;i<=n;i++){const d=closes[i]-closes[i-1];if(d>=0)g+=d;else l-=d;}
  g/=n;l/=n;o[n]=l===0?100:100-100/(1+g/l);
  for(let i=n+1;i<closes.length;i++){const d=closes[i]-closes[i-1];g=(g*(n-1)+Math.max(d,0))/n;l=(l*(n-1)+Math.max(-d,0))/n;o[i]=l===0?100:100-100/(1+g/l);}
  return o;
}
function atr(c,n=14){
  if(c.length<2)return 0;const tr=[];
  for(let i=1;i<c.length;i++)tr.push(Math.max(c[i].h-c[i].l,Math.abs(c[i].h-c[i-1].c),Math.abs(c[i].l-c[i-1].c)));
  const m=Math.min(n,tr.length);let s=0;for(let i=tr.length-m;i<tr.length;i++)s+=tr[i];return s/m;
}
function pivots(c,k=3){
  const H=[],L=[];
  for(let i=k;i<c.length-k;i++){
    let hi=true,lo=true;
    for(let j=1;j<=k;j++){
      if(c[i].h<=c[i-j].h||c[i].h<c[i+j].h)hi=false;
      if(c[i].l>=c[i-j].l||c[i].l>c[i+j].l)lo=false;
    }
    if(hi)H.push({i,p:c[i].h});if(lo)L.push({i,p:c[i].l});
  }
  return {H,L};
}
function fit(pts){
  const n=pts.length;let sx=0,sy=0,sxy=0,sxx=0;
  pts.forEach(q=>{sx+=q.i;sy+=q.p;sxy+=q.i*q.p;sxx+=q.i*q.i;});
  const d=n*sxx-sx*sx;if(!d)return {m:0,b:sy/n};
  const m=(n*sxy-sx*sy)/d;return {m,b:(sy-m*sx)/n};
}
const grade=q=>q>=65?'A':q>=45?'B':'C';
function clamp(x,a,b){return Math.max(a,Math.min(b,x));}

function invert(c){return c.map(k=>({t:k.t,o:-k.o,h:-k.l,l:-k.h,c:-k.c}));}
function flip(p){
  const f=x=>x==null?x:-x,t=TYPEFLIP[p.type];
  return {...p,type:t[0],name:t[1],dir:p.dir==='bear'?'bull':p.dir==='bull'?'bear':p.dir,level:f(p.level),invalid:f(p.invalid),target:f(p.target),
    lines:p.lines.map(l=>({...l,a:{i:l.a.i,p:f(l.a.p)},b:{i:l.b.i,p:f(l.b.p)}}))};
}

/* Doppel-Top (bearish); Doppel-Boden ueber Spiegelung */
function doubleTop(c,P,A){
  const n=c.length,H=P.H;if(H.length<2)return null;
  const h1=H[H.length-2],h2=H[H.length-1],price=c[n-1].c;
  const gap=h2.i-h1.i;if(gap<5||gap>80)return null;
  const tol=Math.max(0.8*A,0.008*h1.p);if(Math.abs(h1.p-h2.p)>tol)return null;
  let neck=Infinity,ni=h1.i;for(let i=h1.i;i<=h2.i;i++)if(c[i].l<neck){neck=c[i].l;ni=i;}
  const top=(h1.p+h2.p)/2;if(top-neck<1.5*A)return null;
  const invalid=Math.max(h1.p,h2.p);
  let at=null;for(let i=h2.i+1;i<n;i++){if(c[i].c>invalid+0.3*A)return null;if(c[i].c<neck){at=i;break;}}
  if(at!=null&&n-1-at>25)return null;
  if(at==null&&(n-1-h2.i>20||price>invalid+0.3*A))return null;
  const confirmed=at!=null;
  let q=PRIOR.double_top+(tol>0?(1-Math.abs(h1.p-h2.p)/tol)*10:0)+clamp((top-neck)/A-1.5,0,3)*4+(confirmed?12:0);
  return {type:'double_top',name:'Doppel-Top',dir:'bear',status:confirmed?'confirmed':'forming',i0:h1.i,i1:n-1,at:confirmed?at:null,
    level:neck,invalid,target:neck-(top-neck),quality:clamp(Math.round(q),0,95),
    lines:[{kind:'neckline',a:{i:h1.i,p:neck},b:{i:n-1,p:neck}},{kind:'top',a:{i:h1.i,p:h1.p},b:{i:h2.i,p:h2.p}}],
    note:confirmed?`Nackenlinie ${'bei'} gebrochen. Rechnerisches Ziel ${'unterhalb'} der Linie.`:'Zweites Hoch steht, Bruch der Nackenlinie fehlt noch.'};
}

/* Kopf-Schulter-Kopf (bearish) */
function headShoulders(c,P,A){
  const n=c.length,H=P.H;if(H.length<3)return null;
  const ls=H[H.length-3],hd=H[H.length-2],rs=H[H.length-1];
  if(rs.i-ls.i>120||hd.i-ls.i<4||rs.i-hd.i<4)return null;
  const hh=hd.p-Math.min(ls.p,rs.p);if(hd.p-ls.p<0.8*A||hd.p-rs.p<0.8*A)return null;
  if(Math.abs(ls.p-rs.p)>Math.max(0.8*A,0.35*hh))return null;
  const low=(a,b)=>{let m=Infinity,mi=a;for(let i=a;i<=b;i++)if(c[i].l<m){m=c[i].l;mi=i;}return {i:mi,p:m};};
  const t1=low(ls.i,hd.i),t2=low(hd.i,rs.i);if(t1.i===t2.i)return null;
  const line=fit([t1,t2]),nk=i=>line.m*i+line.b;
  const invalid=hd.p;
  let at=null;for(let i=rs.i+1;i<n;i++){if(c[i].c>invalid)return null;if(c[i].c<nk(i)){at=i;break;}}
  if(at!=null&&n-1-at>25)return null;
  if(at==null&&n-1-rs.i>15)return null;
  const confirmed=at!=null,height=hd.p-nk(hd.i);
  const q=PRIOR.head_shoulders+(1-Math.abs(ls.p-rs.p)/Math.max(0.8*A,0.35*hh))*8+clamp(height/A-1.5,0,3)*4+(confirmed?12:0);
  return {type:'head_shoulders',name:'Schulter-Kopf-Schulter',dir:'bear',status:confirmed?'confirmed':'forming',i0:ls.i,i1:n-1,at:confirmed?at:null,
    level:nk(n-1),invalid,target:nk(n-1)-height,quality:clamp(Math.round(q),0,95),
    lines:[{kind:'neckline',a:{i:t1.i,p:nk(t1.i)},b:{i:n-1,p:nk(n-1)}},{kind:'shape',a:{i:ls.i,p:ls.p},b:{i:hd.i,p:hd.p}},{kind:'shape',a:{i:hd.i,p:hd.p},b:{i:rs.i,p:rs.p}}],
    note:confirmed?'Nackenlinie nach unten gebrochen.':'Rechte Schulter steht, Bruch der Nackenlinie fehlt noch.'};
}

/* Dreiecke */
function triangle(c,P,A){
  const n=c.length,from=n-70;
  const Hs=P.H.filter(x=>x.i>=from).slice(-4),Ls=P.L.filter(x=>x.i>=from).slice(-4);
  if(Hs.length<2||Ls.length<2)return null;
  const first=Math.min(Hs[0].i,Ls[0].i),last=Math.max(Hs[Hs.length-1].i,Ls[Ls.length-1].i),span=last-first;
  if(span<12)return null;
  const fh=fit(Hs),fl=fit(Ls),H=i=>fh.m*i+fh.b,L=i=>fl.m*i+fl.b;
  const dh=fh.m*span,dl=fl.m*span,w0=H(first)-L(first),w1=H(n-1)-L(n-1);
  if(w0<=0||w1<=0||w1>w0*0.85)return null;
  let type=null,name,bias;
  if(Math.abs(dh)<0.6*A&&dl>0.8*A){type='tri_asc';name='Aufsteigendes Dreieck';bias='bull';}
  else if(Math.abs(dl)<0.6*A&&dh<-0.8*A){type='tri_desc';name='Absteigendes Dreieck';bias='bear';}
  else if(dh<-0.5*A&&dl>0.5*A){type='tri_sym';name='Symmetrisches Dreieck';bias='neutral';}
  if(!type)return null;
  let at=null,dir=bias;
  for(let i=Math.max(last,n-12);i<n;i++){
    if(c[i].c>H(i)+0.2*A){at=i;dir='bull';break;}
    if(c[i].c<L(i)-0.2*A){at=i;dir='bear';break;}
  }
  if(at==null&&n-1-last>25)return null;
  const conf=at!=null,hgt=w0;
  const q=PRIOR[type]+clamp((w0-w1)/w0,0,1)*10+(Hs.length+Ls.length-4)*3+(conf?10:0);
  return {type,name,dir,status:conf?'confirmed':'forming',i0:first,i1:n-1,at,
    level:dir==='bear'?L(n-1):H(n-1),invalid:dir==='bear'?H(n-1):L(n-1),
    target:dir==='bear'?L(n-1)-hgt:H(n-1)+hgt,quality:clamp(Math.round(q),0,95),
    lines:[{kind:'trend',a:{i:first,p:H(first)},b:{i:n-1,p:H(n-1)}},{kind:'trend',a:{i:first,p:L(first)},b:{i:n-1,p:L(n-1)}}],
    note:conf?`Ausbruch ${dir==='bull'?'nach oben':'nach unten'}.`:'Kurs wird enger, Ausbruch steht noch aus.'};
}

/* Unterstuetzungen und Widerstaende */
function levels(c,P,A){
  const n=c.length,price=c[n-1].c,pts=[...P.H,...P.L].filter(x=>x.i>=n-200).sort((a,b)=>a.p-b.p);
  const tol=Math.max(0.5*A,0.004*price),cl=[];
  pts.forEach(q=>{const g=cl[cl.length-1];if(g&&q.p-g.max<=tol){g.pts.push(q);g.max=q.p;}else cl.push({pts:[q],max:q.p});});
  return cl.filter(g=>g.pts.length>=2).map(g=>{const p=g.pts.reduce((a,q)=>a+q.p,0)/g.pts.length;
    return {p,touches:g.pts.length,kind:p>price?'Widerstand':'Unterstützung',last:Math.max(...g.pts.map(q=>q.i))};})
    .sort((a,b)=>b.touches-a.touches||Math.abs(a.p-price)-Math.abs(b.p-price)).slice(0,6);
}
function breakouts(c,lv,A){
  const n=c.length,out=[];
  lv.filter(l=>l.touches>=3).forEach(l=>{
    for(let j=n-1;j>=Math.max(1,n-3);j--){
      if(c[j].c>l.p+0.25*A&&c[j-1].c<=l.p){out.push({type:'breakout_up',name:'Ausbruch über Widerstand',dir:'bull',status:'confirmed',i0:Math.max(0,j-10),i1:n-1,at:j,level:l.p,invalid:l.p-0.5*A,target:l.p+(l.p-Math.min(...c.slice(Math.max(0,j-20),j).map(k=>k.l))),quality:clamp(PRIOR.breakout_up+l.touches*6,0,95),lines:[{kind:'level',a:{i:Math.max(0,j-20),p:l.p},b:{i:n-1,p:l.p}}],note:`${l.touches} Berührungen auf dem Niveau.`});break;}
      if(c[j].c<l.p-0.25*A&&c[j-1].c>=l.p){out.push({type:'breakout_down',name:'Bruch der Unterstützung',dir:'bear',status:'confirmed',i0:Math.max(0,j-10),i1:n-1,at:j,level:l.p,invalid:l.p+0.5*A,target:l.p-(Math.max(...c.slice(Math.max(0,j-20),j).map(k=>k.h))-l.p),quality:clamp(PRIOR.breakout_down+l.touches*6,0,95),lines:[{kind:'level',a:{i:Math.max(0,j-20),p:l.p},b:{i:n-1,p:l.p}}],note:`${l.touches} Berührungen auf dem Niveau.`});break;}
    }
  });
  return out;
}
function maCross(c,s20,s50){
  const n=c.length,out=[];
  for(let j=n-1;j>=Math.max(1,n-3);j--){
    if(s20[j]==null||s50[j]==null||s20[j-1]==null||s50[j-1]==null)continue;
    if(s20[j-1]<=s50[j-1]&&s20[j]>s50[j]){out.push({type:'ma_cross_up',name:'Golden Cross (SMA 20/50)',dir:'bull',status:'confirmed',i0:j-1,i1:n-1,at:j,level:s50[j],invalid:null,target:null,quality:PRIOR.ma_cross_up,lines:[],note:'Kurzer Durchschnitt kreuzt den langen von unten.'});break;}
    if(s20[j-1]>=s50[j-1]&&s20[j]<s50[j]){out.push({type:'ma_cross_down',name:'Death Cross (SMA 20/50)',dir:'bear',status:'confirmed',i0:j-1,i1:n-1,at:j,level:s50[j],invalid:null,target:null,quality:PRIOR.ma_cross_down,lines:[],note:'Kurzer Durchschnitt kreuzt den langen von oben.'});break;}
  }
  return out;
}
function rsiPatterns(c,P,R){
  const n=c.length,out=[],r=R[n-1];if(r==null)return out;
  if(r>=75)out.push({type:'rsi_over',name:`RSI überkauft (${Math.round(r)})`,dir:'neutral',status:'confirmed',i0:n-1,i1:n-1,at:n-1,level:null,invalid:null,target:null,quality:PRIOR.rsi_over,lines:[],note:'Hohe Kurse laufen oft weiter. Nur ein Warnsignal.'});
  if(r<=25)out.push({type:'rsi_under',name:`RSI überverkauft (${Math.round(r)})`,dir:'neutral',status:'confirmed',i0:n-1,i1:n-1,at:n-1,level:null,invalid:null,target:null,quality:PRIOR.rsi_under,lines:[],note:'Fallende Kurse laufen oft weiter. Nur ein Warnsignal.'});
  const L=P.L.slice(-2),H=P.H.slice(-2);
  if(L.length===2&&L[1].i>=n-25&&R[L[0].i]!=null&&R[L[1].i]!=null&&c[L[1].i].l<c[L[0].i].l&&R[L[1].i]>R[L[0].i]+3&&R[L[0].i]<45)
    out.push({type:'rsi_div_bull',name:'Bullische RSI-Divergenz',dir:'bull',status:'confirmed',i0:L[0].i,i1:n-1,at:L[1].i+3,level:null,invalid:L[1].p,target:null,quality:PRIOR.rsi_div_bull,lines:[{kind:'shape',a:L[0],b:L[1]}],note:'Neues Tief im Kurs, aber nicht im RSI.'});
  if(H.length===2&&H[1].i>=n-25&&R[H[0].i]!=null&&R[H[1].i]!=null&&c[H[1].i].h>c[H[0].i].h&&R[H[1].i]<R[H[0].i]-3&&R[H[0].i]>55)
    out.push({type:'rsi_div_bear',name:'Bärische RSI-Divergenz',dir:'bear',status:'confirmed',i0:H[0].i,i1:n-1,at:H[1].i+3,level:null,invalid:H[1].p,target:null,quality:PRIOR.rsi_div_bear,lines:[{kind:'shape',a:H[0],b:H[1]}],note:'Neues Hoch im Kurs, aber nicht im RSI.'});
  return out;
}
function candlePatterns(c,A,s10){
  const n=c.length;if(n<12)return [];
  const k=c[n-1],p=c[n-2],body=Math.abs(k.c-k.o),rng=k.h-k.l,up=k.h-Math.max(k.o,k.c),lo=Math.min(k.o,k.c)-k.l;
  const down=s10[n-1]!=null&&k.c<s10[n-1]&&c[n-6].c>k.c,upT=s10[n-1]!=null&&k.c>s10[n-1]&&c[n-6].c<k.c,out=[];
  const add=(type,name,dir,note)=>out.push({type,name,dir,status:'confirmed',i0:n-2,i1:n-1,at:n-1,level:null,invalid:dir==='bull'?k.l:k.h,target:null,quality:PRIOR[type],lines:[],note});
  if(rng>=0.7*A){
    if(down&&lo>=2*body&&up<=0.35*Math.max(body,rng*0.1))add('hammer','Hammer','bull','Lange untere Lunte nach Abwärtsbewegung.');
    if(upT&&up>=2*body&&lo<=0.35*Math.max(body,rng*0.1))add('shooting_star','Shooting Star','bear','Lange obere Lunte nach Aufwärtsbewegung.');
    const pb=Math.abs(p.c-p.o);
    if(p.c<p.o&&k.c>k.o&&k.c>=p.o&&k.o<=p.c&&body>pb)add('engulf_bull','Bullisches Engulfing','bull','Grüne Kerze verschluckt die vorherige rote.');
    if(p.c>p.o&&k.c<k.o&&k.c<=p.o&&k.o>=p.c&&body>pb)add('engulf_bear','Bärisches Engulfing','bear','Rote Kerze verschluckt die vorherige grüne.');
  }
  if(rng>=0.5*A&&body<=0.1*rng)add('doji','Doji','neutral','Unentschieden: Käufer und Verkäufer halten sich die Waage.');
  return out;
}

function detect(c){
  const empty={patterns:[],levels:[],ind:{}};
  if(!c||c.length<40)return empty;
  const n=c.length,closes=c.map(k=>k.c),A=atr(c,14),P=pivots(c,3);
  const R=rsi(closes,14),s20=sma(closes,20),s50=sma(closes,50),s10=sma(closes,10),lv=levels(c,P,A),pats=[];
  const push=p=>{if(p)pats.push(p);};
  push(doubleTop(c,P,A));push(headShoulders(c,P,A));
  const ci=invert(c),Pi=pivots(ci,3);
  const f1=doubleTop(ci,Pi,A);if(f1)push(flip(f1));
  const f2=headShoulders(ci,Pi,A);if(f2)push(flip(f2));
  push(triangle(c,P,A));
  breakouts(c,lv,A).forEach(push);maCross(c,s20,s50).forEach(push);rsiPatterns(c,P,R).forEach(push);candlePatterns(c,A,s10).forEach(push);
  pats.forEach(p=>{p.grade=grade(p.quality);});
  pats.sort((a,b)=>(b.at??b.i1)-(a.at??a.i1)||b.quality-a.quality);
  return {patterns:pats,levels:lv,ind:{atr:A,rsi:R[n-1],sma20:s20[n-1],sma50:s50[n-1],atrPct:A/closes[n-1]*100}};
}

/* Rueckblick: wie oft hat ein Muster danach in Musterrichtung funktioniert? Nur fuer bestaetigte Muster, jeweils am Bestaetigungstag. */
function backtest(c,opts={}){
  const h=opts.horizon||12,start=opts.minBars||60,st={};
  for(let i=start;i<c.length-h;i++){
    const res=detect(c.slice(0,i+1));
    res.patterns.forEach(p=>{
      if(p.status!=='confirmed'||p.dir==='neutral'||p.at!==i)return;
      const ret=(c[i+h].c/c[i].c-1)*(p.dir==='bull'?1:-1)*100;
      (st[p.type]=st[p.type]||[]).push(ret);
    });
  }
  const out={};
  Object.entries(st).forEach(([t,a])=>{
    const s=[...a].sort((x,y)=>x-y);
    out[t]={n:a.length,hit:a.filter(x=>x>0).length/a.length*100,avg:a.reduce((x,y)=>x+y,0)/a.length,median:s[Math.floor(s.length/2)],horizon:h};
  });
  return out;
}

return {sma,rsi,atr,pivots,fit,detect,backtest,levels,grade};
});
