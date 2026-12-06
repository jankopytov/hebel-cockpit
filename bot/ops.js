/* Betrieb: Sicherung, Archiv, Log-Rotation und Selbstschutz des Labors (Datenausfall, unplausible Kurse, Not-Aus). Nur lokale Dateien. */
'use strict';
const fs=require('fs'),path=require('path');
const day=ts=>new Date(ts).toISOString().slice(0,10);
/* Taegliche Kopie des Standes; behaelt die letzten keep Tage */
function backup(dataDir,now,keep=14){
  const src=path.join(dataDir,'lab.json');if(!fs.existsSync(src))return null;
  const dir=path.join(dataDir,'backup'),dst=path.join(dir,`lab-${day(now)}.json`);
  fs.mkdirSync(dir,{recursive:true});let made=null;
  if(!fs.existsSync(dst)){fs.copyFileSync(src,dst);made=dst;}
  const files=fs.readdirSync(dir).filter(f=>/^lab-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  files.slice(0,Math.max(0,files.length-keep)).forEach(f=>{try{fs.unlinkSync(path.join(dir,f));}catch(e){}});
  return made;
}
/* Jeder abgeschlossene Trade wird zusaetzlich einzeln angehaengt (JSON-Zeilen): geht der Stand verloren, bleibt die Trade-Liste erhalten */
function archiveTrade(dataDir,id,rec){try{fs.mkdirSync(dataDir,{recursive:true});fs.appendFileSync(path.join(dataDir,'trades.jsonl'),JSON.stringify({konto:id,...rec})+'\n');}catch(e){}}
function rotate(file,maxBytes=5e6,keep=3){
  try{if(fs.statSync(file).size<maxBytes)return false;}catch(e){return false;}
  for(let i=keep-1;i>=1;i--){try{fs.renameSync(`${file}.${i}`,`${file}.${i+1}`);}catch(e){}}
  fs.renameSync(file,file+'.1');return true;
}
/* Not-Aus: existiert die Datei data/STOP, steigt das Labor nirgends neu ein */
const killSwitch=dataDir=>fs.existsSync(path.join(dataDir,'STOP'));
/* Zustand der Datenversorgung: Alter der letzten Kurse und Durchlaeufe, Fehlerzaehler, unplausible Spruenge */
class Health{
  constructor(now=Date.now(),o={}){this.start=now;this.priceAt=0;this.scanAt=0;this.priceFails=0;this.scanFails=0;this.anom={};this.anomalies=0;this.errors=[];this.maxPriceAge=o.maxPriceAge||5*60e3;this.maxScanAge=o.maxScanAge||20*60e3;this.maxJump=o.maxJump||0.25;}
  priceOk(now){this.priceAt=now;this.priceFails=0;}
  priceFail(now,msg){this.priceFails++;this.err(now,'Kurse: '+msg);}
  scanOk(now){this.scanAt=now;this.scanFails=0;}
  scanFail(now,msg){this.scanFails++;this.err(now,'Durchlauf: '+msg);}
  err(now,msg){this.errors.push([now,String(msg).slice(0,120)]);if(this.errors.length>50)this.errors.shift();}
  /* Ein Kurs springt um mehr als maxJump gegenueber dem letzten: erst nach 3 Bestaetigungen in Folge glauben wir ihn */
  accept(sym,prev,p){
    if(!(prev>0)||Math.abs(p/prev-1)<=this.maxJump){delete this.anom[sym];return true;}
    const a=this.anom[sym]=(this.anom[sym]||0)+1;this.anomalies++;
    if(a>=3){delete this.anom[sym];return true;}
    return false;
  }
  /* Grund fuer eine Pause beim Einstieg, sonst null */
  pause(now,killed){
    if(killed)return 'Not-Aus aktiv (Datei data/STOP)';
    if(this.priceAt&&now-this.priceAt>this.maxPriceAge)return 'Kursdaten veraltet (keine Daten seit '+Math.round((now-this.priceAt)/60e3)+' Min.)';
    if(this.priceFails>=5)return 'Kurs-Abruf schlägt wiederholt fehl';
    return null;
  }
  status(now,killed){
    const p=this.pause(now,killed),scanAge=this.scanAt?now-this.scanAt:null,priceAge=this.priceAt?now-this.priceAt:null;
    const late=scanAge!=null&&scanAge>this.maxScanAge;
    return {ok:!p&&!late,label:p?'Pause: '+p:late?'Durchlauf verspätet':'gesund',priceAgeSec:priceAge==null?null:Math.round(priceAge/1e3),scanAgeSec:scanAge==null?null:Math.round(scanAge/1e3),
      priceFails:this.priceFails,scanFails:this.scanFails,anomalies:this.anomalies,errors:this.errors.slice(-5),since:this.start,uptimeH:Math.round((now-this.start)/36e5*10)/10};
  }
}
module.exports={backup,archiveTrade,rotate,killSwitch,Health,day};
