/* KI-Konto: die Regelanalyse liefert Kandidaten, die KI prueft sie zusaetzlich, mit deinem Wissen aus wissen.md.
   Eingebautes Tagesbudget: ist es aufgebraucht, laeuft das Konto nur noch mit den Regeln (also gar nicht, es steigt dann nicht ein). */
'use strict';
const fs=require('fs'),path=require('path'),B=require('./brain');
const day=ts=>new Date(ts).toISOString().slice(0,10);
function loadKnowledge(file,max=3500){try{return fs.readFileSync(file,'utf8').replace(/^\s*#.*$/gm,'').replace(/\n{3,}/g,'\n\n').trim().slice(0,max);}catch(e){return '';}}
class AiAccount{
  /* o: {remote, cfg (cfg.ai), state (wird veraendert), knowledgeFile, log} */
  constructor(o){this.remote=o.remote;this.c={budgetPerDay:0.3,maxCallsPerDay:40,maxPerScan:3,minMinutes:30,priceInPerM:3,priceOutPerM:15,defaultCost:0.01,...(o.cfg||{})};this.s=o.state;this.file=o.knowledgeFile;this.log=o.log||(()=>{});this.scanCalls=0;
    if(!this.s.ai)this.s.ai={day:'',spent:0,calls:0,total:0,totalCalls:0,last:{},hist:[],log:[]};}
  startScan(){this.scanCalls=0;}
  roll(now){const a=this.s.ai,d=day(now);if(a.day!==d){if(a.day)a.hist.push({day:a.day,spent:Math.round(a.spent*1000)/1000,calls:a.calls});if(a.hist.length>30)a.hist.shift();a.day=d;a.spent=0;a.calls=0;}}
  cost(usage){if(!usage)return this.c.defaultCost;return ((usage.in||0)*this.c.priceInPerM+(usage.out||0)*this.c.priceOutPerM)/1e6;}
  avgCost(){const a=this.s.ai;return a.totalCalls?a.total/a.totalCalls:this.c.defaultCost;}
  left(now){this.roll(now);return Math.max(0,this.c.budgetPerDay-this.s.ai.spent);}
  /* Darf jetzt gefragt werden? */
  allowed(sym,now){
    this.roll(now);const a=this.s.ai;
    if(!this.remote||!this.remote.ok)return {ok:false,why:'kein App-Token, KI nicht erreichbar'};
    if(a.calls>=this.c.maxCallsPerDay)return {ok:false,why:`Tageslimit von ${this.c.maxCallsPerDay} Fragen erreicht`};
    if(this.scanCalls>=this.c.maxPerScan)return {ok:false,why:'pro Durchlauf höchstens '+this.c.maxPerScan+' Fragen'};
    if(a.spent+this.avgCost()>this.c.budgetPerDay)return {ok:false,why:`Tagesbudget von ${this.c.budgetPerDay} € aufgebraucht`};
    if(a.last[sym]&&now-a.last[sym]<this.c.minMinutes*60e3)return {ok:false,why:'dieser Markt wurde erst vor Kurzem geprüft'};
    return {ok:true};
  }
  /* Prueft einen Kandidaten. Rueckgabe {ok,side,note,cost} oder {ok:false,why} */
  async check(sym,res,price,now){
    const gate=this.allowed(sym,now);if(!gate.ok)return gate;
    const a=this.s.ai;a.last[sym]=now;this.scanCalls++;
    const wissen=loadKnowledge(this.file),q=B.AI_Q+(wissen?`\n\nRegeln und Wissen des Nutzers (unbedingt beachten):\n${wissen}`:'');
    let j;try{j=await this.remote.post('/api/ask',{format:'json',tier:'fast',max_tokens:700,question:q,context:B.aiContext(sym,res,price)});}
    catch(e){return {ok:false,why:'KI nicht erreichbar ('+e.message+')'};}
    const cost=this.cost(j&&j.usage);a.spent+=cost;a.calls++;a.total+=cost;a.totalCalls++;
    let parsed=null;try{parsed=B.Decide.parseAI(j.answer);}catch(e){}
    const it=parsed&&Object.values(parsed.items||{})[0];
    const rec={t:now,sym:sym.replace('-USDT',''),rule:res.rule.verdict,cost:Math.round(cost*10000)/10000};
    if(!it){rec.ai='unlesbar';rec.final='ABWARTEN';this.push(rec);return {ok:false,why:'KI-Antwort nicht lesbar',cost};}
    const m=B.Decide.merge(res.rule,it);rec.ai=it.verdict;rec.aiConf=it.conf;rec.final=m.verdict;rec.agree=m.agree;this.push(rec);
    if(m.verdict==='ABWARTEN')return {ok:false,why:`KI: ${it.verdict} (${it.conf} %), kein Einstieg`,cost};
    return {ok:true,side:m.verdict==='LONG'?'long':'short',note:`KI: ${it.verdict} (${it.conf} %), ${m.agree==='ja'?'einig':'nicht einig'}`,cost};
  }
  push(rec){const l=this.s.ai.log;l.push(rec);if(l.length>40)l.shift();}
  info(now){this.roll(now);const a=this.s.ai;return {budget:this.c.budgetPerDay,spent:Math.round(a.spent*1000)/1000,calls:a.calls,maxCalls:this.c.maxCallsPerDay,total:Math.round(a.total*1000)/1000,totalCalls:a.totalCalls,hist:a.hist.slice(-7),log:a.log.slice(-8).reverse(),knowledge:!!loadKnowledge(this.file)};}
}
module.exports={AiAccount,loadKnowledge};
