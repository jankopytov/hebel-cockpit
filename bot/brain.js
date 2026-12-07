/* Gehirn des Bots: nutzt dieselbe Analyse wie das Cockpit (Technik ueber vier Zeitebenen, Muster, Nachrichten, Politik)
   und optional die KI-Gegenpruefung ueber deinen Server. Gibt LONG, SHORT oder ABWARTEN mit Vorschlag zurueck. */
'use strict';
const Patterns=require('../web/js/patterns.js'),Analysis=require('../web/js/analysis.js'),Decide=require('../web/js/entscheidung.js');
const IVS=['15m','1h','4h','1d'];
function buildInput(byIv,price,extras,ivs){
  const tfs={};
  (ivs||IVS).forEach(iv=>{const c=byIv[iv];if(c&&c.length>=60)tfs[iv]={c,pat:Patterns.detect(c),bt:Patterns.backtest(c,{horizon:12})};});
  if(!Object.keys(tfs).length)return null;
  return {price,tfs,news:(extras&&extras.news)||null,macro:(extras&&extras.macro)||null};
}
function analyse(inp,settings){
  const an=Analysis.analyze(inp);if(!an)return null;
  return {an,rule:Decide.ruleVerdict(an,{price:inp.price,settings,macro:inp.macro})};
}
/* Vorschlag auf die Bot-Regeln zuschneiden: Hebel zwischen minLev und maxLev, Risiko bleibt gleich */
function sizePlan(rule,cfg,equity){
  const pl=rule.plan;if(!pl)return null;
  const r=cfg.risk,lev=Math.max(r.minLev,Math.min(r.maxLev,pl.lev));
  let margin=pl.volume/lev;const maxMargin=equity*0.5;if(margin>maxMargin)margin=maxMargin;
  const volume=margin*lev;
  return {lev,margin,volume,stopPct:pl.stopPct,tpPct:pl.tpPct,maxLoss:volume*pl.stopPct/100};
}
/* Eingabe fuer die KI (ein Markt, kompakt) */
function aiContext(sym,res,price){
  const a=res.an,r=res.rule;
  return {datum:new Date().toISOString(),maerkte:[{symbol:sym.replace('-USDT',''),art:'Krypto',preis:price,
    technik:{score:a.score,sicherheit:a.confidence,einigkeitZeitebenenProzent:a.agreement,zeitebenen:a.tf.map(t=>({ebene:t.name,score:t.score,rsi:Math.round(t.rsi),regime:t.regime})),schwankungTagProzent:a.sigmaDaily?+(a.sigmaDaily*100).toFixed(2):null,gruendeDafuer:a.pros.slice(0,3).map(f=>f.text),gruendeDagegen:a.cons.slice(0,3).map(f=>f.text),warnungen:a.caveats},
    regelentscheidung:{entscheidung:r.verdict,wahrscheinlichkeitenProzent:r.probs},offenePositionen:[]}]};
}
const AI_Q='Kreuze alle Signale und entscheide für den Markt in der Liste maerkte. Antworte nur mit dem JSON nach Schema und fasse dich kurz.';
module.exports={buildInput,analyse,sizePlan,aiContext,AI_Q,IVS,Decide};
/* Vorschlag je Konto: Stop in Schwankungen (stopAtr), Ziel als Vielfaches (rr), Hebel automatisch oder fest; Risiko bleibt riskPct vom Konto */
function makePlan(atrPct,cfg,vplan,equity,slip){
  const pl={...cfg.plan,...(vplan||{})},r=cfg.risk;
  const stopPct=Math.max(pl.minStop,Math.min(pl.maxStop,pl.stopAtr*atrPct)),tpPct=pl.rr*stopPct;
  const lev=pl.lev?pl.lev:Math.max(r.minLev,Math.min(r.maxLev,Math.floor(r.liqPct/(stopPct*2))));
  let margin=(equity*r.riskPct/100/(stopPct/100))/lev;const maxMargin=equity*0.5;if(margin>maxMargin)margin=maxMargin;
  const volume=margin*lev;
  return {lev,margin,volume,stopPct,tpPct,maxLoss:volume*stopPct/100,slip};
}
module.exports.makePlan=makePlan;
