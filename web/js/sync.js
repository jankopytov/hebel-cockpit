/* Gemeinsamer Zustand (Partner-Sync): reine Funktionen, Browser und Node.
   Jeder Bereich (Positionen, Watchlist, Log ...) hat einen Zeitstempel; der neuere gewinnt. Der Fragen-Verlauf wird vereinigt.
   Geraetespezifisch bleiben: Server-Adresse, Token, Name, Ansicht, Ticket. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.Sync=factory();})(typeof self!=='undefined'?self:this,function(){
  const SHARED=['watch','stocks','alias','pos','stops','log','checks','events','exchanges','strat','chat','cfg','dec'];
  const LOCAL_ONLY=['api','token','me','sync'];
  const fresh=()=>({mod:{},sent:{},snap:{},init:false});
  function cfgOf(s){const c=Object.assign({},s);LOCAL_ONLY.forEach(k=>delete c[k]);return c;}
  function extract(st){const o={};SHARED.forEach(k=>{o[k]=k==='cfg'?cfgOf(st.s||{}):st[k];});return o;}
  function setKey(st,k,v){
    if(k==='cfg'){const keep={};LOCAL_ONLY.forEach(x=>{keep[x]=st.s[x];});st.s=Object.assign({},v,keep);}
    else st[k]=v;
  }
  function unionById(a,b,max=200){
    const m=new Map();for(const x of [...(Array.isArray(a)?a:[]),...(Array.isArray(b)?b:[])]){if(x&&x.id!=null&&!m.has(x.id))m.set(x.id,x);}
    return [...m.values()].sort((p,q)=>(p.t||0)-(q.t||0)).slice(-max);
  }
  /* Aenderungen seit dem letzten Aufruf erkennen und mit Zeitstempel versehen. Gibt geaenderte Bereiche zurueck. */
  function track(st,now){
    if(!st.sy)st.sy=fresh();const sy=st.sy,cur=extract(st),changed=[];
    SHARED.forEach(k=>{
      const j=JSON.stringify(cur[k]);
      if(sy.snap[k]===undefined){sy.snap[k]=j;return;}
      if(sy.snap[k]!==j){sy.snap[k]=j;sy.mod[k]=Math.max(now,(sy.mod[k]||0)+1);changed.push(k);}
    });
    return changed;
  }
  /* Zu sendende Bereiche: geaenderte, beim ersten Abgleich zusaetzlich die, die dem Server noch fehlen. */
  function buildChanges(st,remoteKeys,now){
    const cur=extract(st),sy=st.sy,ch={};
    SHARED.forEach(k=>{
      const m=sy.mod[k]||0;
      if(m>(sy.sent[k]||0))ch[k]={ts:m,v:cur[k]};
      else if(remoteKeys&&!remoteKeys[k])ch[k]={ts:Math.max(now,m),v:cur[k]};
    });
    return ch;
  }
  function markSent(st,ch){Object.keys(ch).forEach(k=>{st.sy.sent[k]=ch[k].ts;st.sy.mod[k]=Math.max(st.sy.mod[k]||0,ch[k].ts);});}
  /* Antwort des Servers einarbeiten. Gibt die Bereiche zurueck, die lokal geaendert wurden. */
  function applyRemote(st,keys){
    const sy=st.sy,applied=[];
    SHARED.forEach(k=>{
      const r=keys&&keys[k];if(!r)return;
      const m=sy.mod[k]||0;
      if(k==='chat'){
        const loc=extract(st).chat||[],u=unionById(loc,r.v);
        if(JSON.stringify(u)!==JSON.stringify(loc)){setKey(st,k,u);sy.snap[k]=JSON.stringify(u);sy.mod[k]=Math.max(m,r.ts);sy.sent[k]=Math.max(sy.sent[k]||0,r.ts);applied.push(k);}
      }else if(r.ts>m){
        setKey(st,k,r.v);sy.snap[k]=JSON.stringify(extract(st)[k]);sy.mod[k]=r.ts;sy.sent[k]=r.ts;applied.push(k);
      }
    });
    return applied;
  }
  return {SHARED,fresh,extract,track,buildChanges,markSent,applyRemote,unionById};
});
