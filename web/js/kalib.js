/* Trefferprüfung in der App: lädt die Ergebnisse der Prüfung (vom Mac mini gesendet) und wendet vorsichtige Korrekturen an:
   Spannen werden so skaliert, dass sie in der Vergangenheit wirklich getroffen haben, und Richtungs-Wahrscheinlichkeiten werden gedämpft,
   wenn sie nachweislich nicht mehr wert waren, als sie versprachen. Zusätzlich Stimmungsdaten (Angst-Gier-Index, Finanzierungsrate). */
'use strict';
let calibData=null,extraData=null,futData=null;const kalibAt={};
async function kalibLoad(force){
  if(typeof srvOk!=='function'||!srvOk())return;
  const jobs=[['calib',async()=>{const j=await api('/api/bot?k=calib');calibData=j.snap;applyCalib();}],
    ['extras',async()=>{extraData=await api('/api/kc?what=extras');}],
    ['fut',async()=>{const j=await api('/api/bot?k=fut');futData=j.snap;}]];
  for(const [k,fn] of jobs){if(!force&&Date.now()-(kalibAt[k]||0)<(k==='calib'?30:5)*60e3)continue;kalibAt[k]=Date.now();try{await fn();}catch(e){}}
  if(tab==='strategien'&&typeof fillProg==='function')fillProg();
  if(tab==='entscheidung'&&typeof fillDecision==='function')fillDecision();
}
/* Korrektur für einen Zeitraum in Tagen: zwischen den geprüften Zeiträumen (1, 3, 7 Tage) wird verbunden */
function kalibVal(map,days,def){
  if(!map)return def;const ks=Object.keys(map).map(Number).sort((a,b)=>a-b);if(!ks.length)return def;
  if(days<=ks[0])return map[ks[0]];if(days>=ks[ks.length-1])return map[ks[ks.length-1]];
  for(let i=0;i<ks.length-1;i++)if(days>=ks[i]&&days<=ks[i+1]){const t=(days-ks[i])/(ks[i+1]-ks[i]);return map[ks[i]]+(map[ks[i+1]]-map[ks[i]])*t;}
  return def;
}
const calibVol=d=>calibData&&calibData.corrections?kalibVal(calibData.corrections.vol,d,1):1;
const calibTilt=d=>calibData&&calibData.corrections?kalibVal(calibData.corrections.tilt,d,1):1;
function applyCalib(){
  if(typeof Decide!=='undefined'&&Decide.setCalibration&&calibData&&calibData.corrections&&calibData.n>2000){
    const f=calibData.corrections.fazit&&calibData.corrections.fazit.all;if(typeof f==='number')Decide.setCalibration({shrink:Math.max(0.25,Math.min(1,f))});
  }
}
const calibPct=n=>n==null||!isFinite(n)?'–':Math.round(n*100)+' %';
/* Karte "Trefferprüfung" für die Szenarien-Seite */
function kalibHtml(days){
  const c=calibData;if(!c)return '<p class="small mute" style="margin:6px 0">Die Trefferprüfung wurde noch nicht gesendet. Auf dem Mac mini starten mit <span class="mono">cd ~/Projekte/trading/bot &amp;&amp; node calibrate.js</span> (dauert etwa 8 Minuten).</p>';
  const hs=Object.keys(c.horizons).map(Number).sort((a,b)=>a-b),h=hs.reduce((b,x)=>Math.abs(x-days)<Math.abs(b-days)?x:b,hs[0]),e=c.horizons[h]||{};
  const rows=hs.filter(x=>c.horizons[x].cov80!=null).map(x=>{const q=c.horizons[x];return `<div class="bk"><span>${x} Tag${x>1?'e':''}</span><span class="small mute">80 %-Bereich trifft</span><b class="mono ${Math.abs(q.cov80-0.8)<0.04?'pos':'neg'}">${calibPct(q.cov80)}</b></div>`;}).join('');
  const dir=hs.filter(x=>c.horizons[x].slope!=null).map(x=>{const q=c.horizons[x];const v=q.slope;return `<div class="bk"><span>${x} Tag${x>1?'e':''}</span><span class="small mute">Treffer bei klarer Tendenz ${calibPct(q.hit)}</span><b class="mono ${v>0.5?'pos':v>0.15?'':'neg'}">Wert ${Math.max(0,Math.min(1,v)).toFixed(2).replace('.',',')}</b></div>`;}).join('');
  const st=(c.studies||[]).map(s=>{const r=s.h&&(s.h[1]||s.h[3]);return `<div class="bk"><span>${esc(s.name)}</span><span class="small mute">${r&&r.n>=50?esc(r.verdict):'zu wenig Daten'}</span><b class="mono ${r&&r.sig&&r.ic>0?'pos':r&&r.sig?'neg':'mute'}">${r&&r.n>=50?(r.ic>=0?'+':'−')+Math.abs(r.ic).toFixed(2).replace('.',','):'–'}</b></div>`;}).join('');
  return `<p class="small mute" style="margin:6px 0">Auf ${c.days} Tagen und ${c.markets} Märkten (${c.n.toLocaleString('de-DE')} Prognosen) mit dem verglichen, was danach wirklich passiert ist. Stand ${typeof ago==='function'?ago(c.at):''}.</p>
  <div class="k">Spannen: trifft der angegebene Bereich?</div>${rows}
  <p class="small mute" style="margin:4px 0 8px">Soll: 80 %. Liegt der Wert deutlich darunter, waren die Bereiche zu eng, deutlich darüber zu weit. Die App passt sie deshalb automatisch an (Faktor ${(calibVol(days)||1).toFixed(2).replace('.',',')} für ${days} Tage; unter 1 = enger, über 1 = weiter).</p>
  <div class="k">Richtung: wie viel ist die Tendenz wert?</div>${dir}
  <p class="small mute" style="margin:4px 0 8px">„Wert“ 1,00 hieße: Die genannten Prozente stimmen genau. 0 hieße: wertlos, so gut wie Münzwurf. Die App dämpft ihre Tendenz entsprechend (Faktor ${(calibTilt(days)||0).toFixed(2).replace('.',',')} für ${days} Tage).</p>
  <div class="k">Zusatzdaten: haben sie Vorhersagewert?</div>${st}
  <p class="small mute" style="margin:4px 0 0">Rechts die Korrelation mit der späteren Bewegung (0 = keiner, 0,1 = klein, 0,3 = stark). Nur Werte mit Farbe sind statistisch belastbar. Vergangenheit sagt nichts Sicheres über die Zukunft.</p>`;
}
/* Stimmung: Angst-Gier-Index und Finanzierungsrate des gewählten Marktes */
function stimmungHtml(sym){
  const parts=[];
  if(extraData&&extraData.fng){const f=extraData.fng,t=f.value<=25?'extreme Angst':f.value<=45?'Angst':f.value<=55?'neutral':f.value<=75?'Gier':'extreme Gier';parts.push(`<div class="tpl-r"><span class="tpl-l">Stimmung</span><span><b>Angst-Gier-Index ${f.value}</b> <span class="small mute">(${t}${f.prev!=null?`, gestern ${f.prev}`:''})</span></span></div>`);}
  const row=futData&&futData.fut&&futData.fut[sym];
  if(row&&row[0]!=null){const fr=+row[0]*100,ann=fr*3*365,t=Math.abs(fr)<0.02?'normal':fr>0?'viele Käufer mit Hebel':'viele Verkäufer mit Hebel';
    parts.push(`<div class="tpl-r"><span class="tpl-l">Futures ${esc(sym)}</span><span><b>Finanzierungsrate ${fr>=0?'+':'−'}${Math.abs(fr).toFixed(3).replace('.',',')} %</b> <span class="small mute">je 8 Std. (${t}, hochgerechnet ${ann>=0?'+':'−'}${Math.abs(ann).toFixed(0)} % im Jahr)${row[2]!=null?` · offene Positionen ${Math.round(row[2]).toLocaleString('de-DE')} Kontrakte`:''}</span></span></div>`);}
  return parts.join('');
}
if(typeof document!=='undefined'){setTimeout(kalibLoad,1500);setInterval(()=>{if(document.visibilityState==='visible')kalibLoad();},5*60e3);}
if(typeof module==='object'&&module.exports)module.exports={kalibVal};
