'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm');
/* Die Bot-Seite läuft im Browser; hier wird nur die Rechnung mbLive mit künstlichen Kursen geprüft */
function load(prices,src){
  const ctx={isStock:s=>s==='SPCX',priceOf:s=>prices[s],src,VIEWS:{},ago:()=>'',esc:x=>x,px:x=>x,bEur:x=>x,bEurS:x=>x,bPct:x=>x,bCol:()=>'',curveSvg:()=>'',srvOk:()=>true,botSnap:null,botSnap2:null,botAt:0,botAt2:0,state:{ui:{}},document:{getElementById:()=>null,visibilityState:'visible'},setInterval:()=>0,setTimeout:()=>0,window:{},Object,Math,Date,JSON,Array};
  vm.createContext(ctx);vm.runInContext(fs.readFileSync(__dirname+'/../web/js/meinbot.js','utf8')+';this.mbLive=mbLive;',ctx);return ctx.mbLive;
}
const snap=()=>({mode:'meinbot',start:1000,equity:1000,ret:0,open:[
  {sym:'SPCX',side:'short',lev:7,margin:54.33,entry:100,price:100,pnl:0,pnlPct:0},
  {sym:'XRP',side:'long',lev:10,margin:70,entry:1,price:1,pnl:0,pnlPct:0}]});
test('Live-Rechnung: Short gewinnt bei fallendem Kurs, Long bei steigendem, Konto folgt',()=>{
  const live=load({SPCX:99,XRP:1.01},'KuCoin')(snap());
  const sp=live.open[0],xr=live.open[1];
  assert.ok(Math.abs(sp.pnl-(-1*(99/100-1)*54.33*7))<0.01&&sp.pnl>0,'Short +');assert.ok(Math.abs(xr.pnl-(1.01-1)*70*10)<0.01&&xr.pnl>0,'Long +');
  assert.ok(Math.abs(live.equity-(1000+sp.pnl+xr.pnl))<0.02);assert.ok(live.ret>0);assert.equal(sp.price,99);
});
test('Ohne Kurs oder bei Krypto ohne KuCoin-Quelle bleibt der Stand des Bots unverändert',()=>{
  const a=load({},'KuCoin')(snap());assert.equal(a.equity,1000);assert.equal(a.open[0].pnl,0);
  const b=load({SPCX:99,XRP:2},'Binance')(snap());assert.equal(b.open[1].price,1,'Krypto in Euro-Quelle wird nicht mit USDT vermischt');assert.ok(b.open[0].pnl>0,'Aktie rechnet weiter live');
  assert.equal(load({}, 'KuCoin')(null),null);
});
