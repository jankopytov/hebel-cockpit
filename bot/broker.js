/* Papier-Broker: simuliert Hebel-Positionen mit Gebuehren, Schlupf, Zinsen, Stop, Ziel, Liquidation und Schutzregeln.
   Reine Logik ohne Netzwerk, dadurch testbar. Alle Betraege in Euro-Gegenwert (USDT wird 1:1 angesetzt). */
'use strict';
const dayKey=ts=>new Date(ts).toISOString().slice(0,10);
const round=(v,n=2)=>Math.round(v*10**n)/10**n;

class PaperBroker{
  constructor(cfg,state){this.cfg=cfg;this.s=state||PaperBroker.fresh(cfg.startCapital);}
  static fresh(cap){return {start:cap,cash:cap,positions:[],closed:[],day:{key:'',pnl:0,trades:0,startEquity:cap},halted:null,nextId:1,created:Date.now(),lastClose:{},curve:[],pending:[],blocked:{}};}
  free(){return this.s.cash-this.s.positions.reduce((a,p)=>a+p.margin,0);}
  unrealized(p,price){return p.dir*(price-p.entry)*p.qty;}
  equity(prices){return this.s.cash+this.s.positions.reduce((a,p)=>a+this.unrealized(p,(prices&&prices[p.sym])||p.entry),0);}
  rollDay(now,prices){const k=dayKey(now);if(this.s.day.key!==k)this.s.day={key:k,pnl:0,trades:0,startEquity:this.equity(prices)};}
  /* Darf eine neue Position eroeffnet werden? */
  canOpen(sym,side,now,extra){
    const r=this.cfg.risk,s=this.s;
    if(s.halted)return {ok:false,reason:s.halted};
    if(s.positions.some(p=>p.sym===sym))return {ok:false,reason:'Position in diesem Markt läuft schon'};
    if(s.positions.length>=r.maxOpen)return {ok:false,reason:`Höchstzahl offener Positionen (${r.maxOpen}) erreicht`};
    if(s.positions.filter(p=>p.side===side).length>=(r.maxSameDirection||r.maxOpen))return {ok:false,reason:'Zu viele Positionen in dieselbe Richtung'};
    if(s.day.trades>=r.maxTradesPerDay)return {ok:false,reason:`Tageslimit von ${r.maxTradesPerDay} Trades erreicht`};
    if(s.day.pnl<=-(s.day.startEquity*r.maxDailyLossPct/100))return {ok:false,reason:`Tagesverlust-Grenze von ${r.maxDailyLossPct} % erreicht, Pause bis morgen`};
    const lc=s.lastClose[sym];if(lc&&now-lc<r.cooldownHours*3600e3)return {ok:false,reason:`Wartezeit nach dem letzten Trade (${r.cooldownHours} Std.)`};
    if(r.maxTotalRiskPct&&extra&&extra.eq>0){const open=s.positions.reduce((a,p)=>a+(p.riskEur||0),0);if(open+(extra.riskEur||0)>extra.eq*r.maxTotalRiskPct/100)return {ok:false,reason:`Gesamtrisiko über ${r.maxTotalRiskPct} % des Kontos`};}
    return {ok:true};
  }
  open(sym,side,mid,plan,now,meta){
    const c=this.cfg.costs,slip=plan.slip!=null?plan.slip:c.slippage,eslip=plan.entrySlip!=null?plan.entrySlip:slip,dir=side==='long'?1:-1,entry=mid*(1+dir*eslip),volume=plan.margin*plan.lev,qty=volume/entry,feeOpen=volume*c.feeRate;
    if(plan.margin+feeOpen>this.free())return {ok:false,reason:'Zu wenig freies Kapital'};
    const liqMove=plan.liqMove!=null?plan.liqMove:(this.cfg.risk.liqPct/100)/plan.lev,pr=this.cfg.protect||{};
    const pos={id:this.s.nextId++,sym,side,dir,entry,qty,volume,margin:plan.margin,lev:plan.lev,stopPct:plan.stopPct,tpPct:plan.tpPct,
      stop:entry*(1-dir*plan.stopPct/100),tp:entry*(1+dir*plan.tpPct/100),liq:entry*(1-dir*liqMove),slip,openedAt:now,feeOpen,best:entry,be:false,checkedTo:now,riskEur:volume*plan.stopPct/100,riskFull:volume*plan.stopPct/100,entryMid:mid,maxMs:(plan.maxHours||pr.maxHours||0)*3600e3,meta:meta||null};
    this.s.cash-=feeOpen;this.s.positions.push(pos);this.s.day.trades++;
    return {ok:true,pos};
  }
  /* Position schliessen; price = Marktpreis, bei Stop mit Schlupf */
  close(pos,price,now,reason){
    const c=this.cfg.costs,exit=(reason==='tp'||reason==='teil')?price:price*(1-pos.dir*(pos.slip!=null?pos.slip:c.slippage)),feeClose=pos.qty*exit*c.feeRate,days=Math.max(0,(now-pos.openedAt)/864e5);
    const rate=pos.dir>0?c.interestPerDay:(c.interestShortPerDay!=null?c.interestShortPerDay:c.interestPerDay),interest=(pos.volume-pos.margin)*rate*days,gross=pos.dir*(exit-pos.entry)*pos.qty;
    const cashDelta=reason==='liq'?-pos.margin-feeClose:gross-feeClose-interest;
    const pnl=cashDelta-pos.feeOpen;
    /* Schlupf und Spanne in Euro: Abstand zwischen Mittelkurs und tatsaechlichem Ausfuehrungspreis bei Ein- und Ausstieg */
    const limitExit=(reason==='tp'||reason==='teil'),slipEur=(pos.entryMid?pos.dir*(pos.entry-pos.entryMid)*pos.qty:0)+(limitExit?0:pos.dir*(price-exit)*pos.qty),rf=pos.riskFull||pos.riskEur;
    this.s.cash+=cashDelta;this.s.positions=this.s.positions.filter(p=>p.id!==pos.id);
    const rec={id:pos.id,sym:pos.sym,side:pos.side,entry:pos.entry,exit,lev:pos.lev,margin:round(pos.margin),openedAt:pos.openedAt,closedAt:now,reason,gross:round(gross,3),fees:round(pos.feeOpen+feeClose,3),interest:round(interest,3),slip:round(slipEur,3),costR:rf?round((pos.feeOpen+feeClose+interest+slipEur)/rf,3):null,pnl:round(pnl,3),r:(pos.riskFull||pos.riskEur)?round(pnl/(pos.riskFull||pos.riskEur),3):null,meta:pos.meta};
    this.s.closed.push(rec);this.s.day.pnl+=pnl;this.s.lastClose[pos.sym]=now;
    return rec;
  }
  /* Kerzen seit dem letzten Pruefen durchgehen. Konservativ: bei Stop und Ziel in derselben Kerze gilt der Stop.
     Die naeher liegende Marke (Stop oder Liquidation) wird zuerst erreicht; Luecken (Gap) fuellen zum Eroeffnungskurs. */
  sweep(pos,candles){
    const dir=pos.dir,out=[],p=this.cfg.protect||{};
    for(const k of candles){
      if(k.t<=pos.checkedTo)continue;
      const end=k.t+(k.dur||60e3),liqFirst=dir>0?pos.liq>pos.stop:pos.liq<pos.stop;
      const level=liqFirst?pos.liq:pos.stop,hit=dir>0?k.l<=level:k.h>=level;
      if(hit){
        const gap=dir>0?k.o<=level:k.o>=level;let price=gap?k.o:level,reason=liqFirst?'liq':(pos.be?'breakeven':'stop');
        if(!liqFirst&&(dir>0?price<=pos.liq:price>=pos.liq)){reason='liq';price=pos.liq;}
        out.push(this.close(pos,price,end,reason));return out;
      }
      if(p.partialAtR&&!pos.partial){
        const lv=pos.entry*(1+dir*p.partialAtR*pos.stopPct/100);
        if(dir>0?k.h>=lv:k.l<=lv){out.push(this.partial(pos,lv,end,p.partialFrac||0.5));pos.partial=true;const nb=pos.entry*(1+dir*(2*this.cfg.costs.feeRate+0.0005));if(dir*(nb-pos.stop)>0){pos.stop=nb;pos.be=true;}}
      }
      if(dir>0?k.h>=pos.tp:k.l<=pos.tp){out.push(this.close(pos,pos.tp,end,'tp'));return out;}
      const fav=dir>0?k.h:k.l;if(dir*(fav-pos.best)>0)pos.best=fav;
      const moveR=(dir*(pos.best-pos.entry)/pos.entry*100)/pos.stopPct;
      if(p.breakevenAtR&&!pos.be&&moveR>=p.breakevenAtR){const nb=pos.entry*(1+dir*(2*this.cfg.costs.feeRate+0.0005));if(dir*(nb-pos.stop)>0)pos.stop=nb;pos.be=true;pos.beAt=end;}
      if(p.trailAtR&&moveR>=p.trailAtR){const ns=pos.best*(1-dir*((p.trailDistR||1)*pos.stopPct/100));if(dir*(ns-pos.stop)>0){pos.stop=ns;pos.trail=true;}}
      if(pos.maxMs&&end-pos.openedAt>=pos.maxMs){out.push(this.close(pos,k.c,end,'zeit'));return out;}
      pos.checkedTo=k.t;
    }
    return out;
  }
  /* Teilgewinn: ein Teil der Position wird zum Zielpreis (Limit, ohne Schlupf) verkauft, der Rest laeuft weiter */
  partial(pos,price,now,frac){
    const part={...pos,id:pos.id+'.t',qty:pos.qty*frac,volume:pos.volume*frac,margin:pos.margin*frac,feeOpen:pos.feeOpen*frac,riskEur:pos.riskEur*frac};
    const rec=this.close(part,price,now,'teil'),f=1-frac;
    pos.qty*=f;pos.volume*=f;pos.margin*=f;pos.feeOpen*=f;pos.riskEur*=f;
    return rec;
  }
  /* Limit-Auftrag: wartet auf einen besseren Einstiegspreis und verfaellt nach expires */
  limitOrder(sym,side,limit,plan,now,expires,meta){
    const o={id:this.s.nextId++,sym,side,limit,plan,t:now,expires,meta:meta||null};(this.s.pending=this.s.pending||[]).push(o);return o;
  }
  fillPending(sym,candles,eq){
    const opened=[],list=(this.s.pending||[]).filter(o=>o.sym===sym);
    for(const o of list){
      const dir=o.side==='long'?1:-1;
      for(const k of candles){
        if(k.t<o.t)continue;
        if(k.t>=o.expires){this.dropPending(o,'abgelaufen');break;}
        if(dir>0?k.l<=o.limit:k.h>=o.limit){
          const px=dir>0?Math.min(o.limit,k.o):Math.max(o.limit,k.o),gate=this.canOpen(sym,o.side,k.t,{eq,riskEur:o.plan.maxLoss});
          if(!gate.ok){this.dropPending(o,gate.reason);break;}
          const r=this.open(sym,o.side,px,{...o.plan,entrySlip:0},k.t,{...(o.meta||{}),limit:true});
          this.s.pending=this.s.pending.filter(x=>x.id!==o.id);
          if(r.ok){r.pos.checkedTo=k.t-1;opened.push(r.pos);}
          break;
        }
      }
    }
    return opened;
  }
  dropPending(o,why){this.s.pending=(this.s.pending||[]).filter(x=>x.id!==o.id);const b=this.s.blocked=this.s.blocked||{};b.limit=(b.limit||0)+1;}
  /* Notbremse: Gesamtverlust zu gross */
  checkBrake(prices,now){
    const eq=this.equity(prices),lim=this.s.start*(1-this.cfg.risk.maxDrawdownPct/100);
    if(!this.s.halted&&eq<=lim){this.s.halted=`Notbremse: Konto unter ${round(lim)} € gefallen. Bot gestoppt, bitte prüfen.`;return true;}
    return false;
  }
  snapshot(prices,now){const eq=round(this.equity(prices),2);this.s.curve.push([now,eq]);if(this.s.curve.length>6000)this.s.curve.splice(0,this.s.curve.length-6000);return eq;}
}
module.exports={PaperBroker,dayKey,round};
