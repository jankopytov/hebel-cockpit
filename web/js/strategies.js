/* Strategie-Vorlagen und aktive Empfehlungen. Betraege als Anteil am Kapital, damit jede Summe passt. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.Strat=factory();})(typeof self!=='undefined'?self:this,function(){
'use strict';
const base=(id,name,cap,extra)=>Object.assign({id,name,capital:cap,dir:1,liqPct:80,feeOpen:0.1,feeClose:0.1,interestDaily:0.18,asset:'SPCX',exchange:'Bitpanda'},extra);
const TARGETS=[
  {price:128,stopTo:123,label:'1. Etappe 128–132 €: Stop nachziehen auf 122–124 €'},
  {price:137,stopTo:128,label:'2. Etappe 136–137,5 €: oberes 30-Tage-Hoch'},
  {price:145,takePct:30,stopTo:134,label:'3. Etappe 142–145 €: schrittweise Teilgewinne'}];
function planA(cap=10000){
  return base('A','Plan A · Basis 65 % + Turbo 35 %',cap,{
    summary:'65 % des Kapitals mit 4x am Dienstagabend, 35 % mit 10x beim Ausbruch über 115 €. Danach ein gemeinsamer Stop bei 112,25 €.',
    entryZone:[110,112],noBuyAbove:116,
    tranches:[
      {id:'basis',name:'Basis (4x)',amount:cap*0.65,lev:4,trigger:{kind:'start'},stopAfter:null,hint:'Dienstag 18:30–20:00 Uhr, nur in der Zone 110–112 €.'},
      {id:'turbo',name:'Turbo (10x)',amount:cap*0.35,lev:10,trigger:{kind:'priceAbove',v:115},requires:['basis'],stopAfter:112.25,hint:'Nur bei bestätigtem Ausbruch. Danach sofort Stop auf die Gesamtposition.'}],
    targets:TARGETS});
}
function planB(cap=10000){
  return base('B','Plan B · Sonde 25 % + Reserve 75 %',cap,{
    summary:'Nur 25 % mit 4x als Sonde. Der Rest kommt erst bei einem Rücksetzer auf etwa 102 € oder bei bestätigtem Ausbruch über 115,5 €.',
    entryZone:[110,112],noBuyAbove:116,
    tranches:[
      {id:'sonde',name:'Sonde (4x)',amount:cap*0.25,lev:4,trigger:{kind:'start'},stopAfter:null,hint:'Dienstag 18:30–20:00 Uhr in der Zone 110–112 €.'},
      {id:'dip',name:'Nachkauf Rücksetzer (4x)',amount:cap*0.35,lev:4,trigger:{kind:'priceBelow',v:102},requires:['sonde'],excludes:['brk1','brk2'],stopAfter:null,hint:'Bei 100–102 €. Senkt den Durchschnittspreis, 4.000 € bleiben frei.'},
      {id:'brk1',name:'Ausbruch Teil 1 (5x)',amount:cap*0.50,lev:5,trigger:{kind:'priceAbove',v:115.5},requires:['sonde'],excludes:['dip'],stopAfter:112.5,hint:'Nach Fed und Inflationsdaten, nur bei bestätigtem Aufwärtstrend.'},
      {id:'brk2',name:'Ausbruch Teil 2 (8x)',amount:cap*0.25,lev:8,trigger:{kind:'priceAbove',v:115.5},requires:['sonde'],excludes:['dip'],stopAfter:112.5,hint:'Zusammen mit Teil 1. Gemeinsamer Stop 112,50 €.'}],
    targets:TARGETS});
}
const SCENARIOS=[
  {id:'fall',name:'Weiter fallen',desc:'−10 % in drei Tagen, danach leichte Erholung',wp:[[0,0],[1,-3],[2,-7],[3,-10],[5,-8],[8,-9]]},
  {id:'dip',name:'Rücksetzer, dann Erholung',desc:'Tief bei etwa −9 %, danach über den Start',wp:[[0,0],[1,-5],[2,-9],[4,-5],[7,2],[10,6]]},
  {id:'side',name:'Seitwärts',desc:'Schwankung um ±2 % ohne Richtung',wp:[[0,0],[2,-2],[4,2],[6,-1],[8,1],[10,0]]},
  {id:'break',name:'Direkter Ausbruch',desc:'Über 115 € innerhalb von zwei Tagen, Anstieg bis +15 %',wp:[[0,0],[1,2],[2,5],[4,8],[8,15],[10,15]]},
  {id:'fake',name:'Fehlausbruch',desc:'Kurz über 116 €, danach zurück unter den Start',wp:[[0,0],[2,5],[3,5],[4,-1],[6,-6],[10,-5]]},
  {id:'rally',name:'Weihnachtsrallye',desc:'Stufenweise bis +30 % (ca. 145 €)',wp:[[0,0],[2,3],[5,10],[10,23],[16,31]]},
  {id:'gap',name:'Nacht-Gap −12 %',desc:'Eine Nachricht lässt den Kurs über Nacht um 12 % fallen',wp:[[0,0],[1,2],[1.1,-10],[4,-10]]}];

/* Aktive Empfehlungen: ctx = {price, executed:{id:true}, hour}. Liefert je Tranche Status und Klartext. */
function nextActions(st,ctx){
  const out=[],px=ctx.price,done=ctx.executed||{};
  st.tranches.forEach(t=>{
    if(done[t.id]){out.push({id:t.id,lvl:'done',head:'Ausgeführt',text:`${t.name} ist eingetragen.`});return;}
    const blocked=(t.requires||[]).find(x=>!done[x]),excl=(t.excludes||[]).find(x=>done[x]);
    if(excl){out.push({id:t.id,lvl:'off',head:'Entfällt',text:`${t.name} entfällt, weil ein alternativer Schritt schon ausgeführt wurde.`});return;}
    if(blocked){out.push({id:t.id,lvl:'wait',head:'Später',text:`Erst nach „${(st.tranches.find(x=>x.id===blocked)||{}).name||blocked}“.`});return;}
    const tr=t.trigger;
    if(!px){out.push({id:t.id,lvl:'wait',head:'Kurs fehlt',text:'Ohne Kurs keine Empfehlung.'});return;}
    if(tr.kind==='start'){
      if(st.noBuyAbove&&px>st.noBuyAbove)out.push({id:t.id,lvl:'no',head:'Nicht kaufen',text:`Kurs ${px.toFixed(2)} liegt über deiner Obergrenze ${st.noBuyAbove}.`});
      else if(st.entryZone&&px>st.entryZone[1])out.push({id:t.id,lvl:'wait',head:'Warten',text:`Kurs liegt über der Zone ${st.entryZone[0]}–${st.entryZone[1]}. Auf Rücksetzer warten.`});
      else if(st.entryZone&&px<st.entryZone[0])out.push({id:t.id,lvl:'caution',head:'Unter der Zone',text:'Kurs liegt unter der Zielzone. Trend prüfen, Plan bewusst anpassen.'});
      else out.push({id:t.id,lvl:'go',head:'Jetzt möglich',text:`${t.name}: Kurs liegt in der Zone. ${t.hint||''}`});
    }else if(tr.kind==='priceBelow'){
      px<=tr.v?out.push({id:t.id,lvl:'go',head:'Ausgelöst',text:`Kurs ${px.toFixed(2)} ≤ ${tr.v}. ${t.hint||''}`}):out.push({id:t.id,lvl:'wait',head:'Wartet',text:`Noch ${((px/tr.v-1)*100).toFixed(1)} % bis ${tr.v}. ${t.hint||''}`});
    }else if(tr.kind==='priceAbove'){
      px>=tr.v?out.push({id:t.id,lvl:'go',head:'Ausgelöst',text:`Kurs ${px.toFixed(2)} ≥ ${tr.v}. ${t.hint||''}`}):out.push({id:t.id,lvl:'wait',head:'Wartet',text:`Noch ${((tr.v/px-1)*100).toFixed(1)} % bis ${tr.v}. ${t.hint||''}`});
    }
  });
  return out;
}
function targetActions(st,price,avg){
  return (st.targets||[]).map(t=>({label:t.label,price:t.price,reached:price!=null&&price>=t.price,distPct:price?(t.price/price-1)*100:null}));
}
function scaleStrategy(st,cap){
  const k=cap/st.capital,c=JSON.parse(JSON.stringify(st));c.capital=cap;c.tranches.forEach(t=>t.amount*=k);return c;
}
return {planA,planB,SCENARIOS,nextActions,targetActions,scaleStrategy,TEMPLATES:{A:planA,B:planB}};
});
