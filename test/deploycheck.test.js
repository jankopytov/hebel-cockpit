const test=require('node:test'),assert=require('node:assert');
const D=require('../bot/deploycheck.js'),T=Date.UTC(2026,11,7,12,0,0);
test('Versionsnummer wird aus der Seite gelesen',()=>{assert.equal(D.buildOf('<meta name="build" content="a32759f"><x>'),'a32759f');assert.equal(D.buildOf('<meta name="build" content="__BUILD__">'),null);assert.equal(D.buildOf(''),null);});
test('Prüfung: gleich = in Ordnung, kurzer Unterschied noch kein Alarm, ab 20 Minuten Alarm, Rückkehr zu in Ordnung',()=>{
  assert.deepEqual(D.evaluate('a','a',null,T),{ok:true,pages:'a',head:'a',since:null,minutes:0});
  const e1=D.evaluate('a','b',null,T);assert.equal(e1.ok,true);assert.equal(e1.since,T);
  const e2=D.evaluate('a','b',e1,T+10*60e3);assert.equal(e2.ok,true);assert.equal(e2.since,T);
  const e3=D.evaluate('a','b',e2,T+25*60e3);assert.equal(e3.ok,false);assert.equal(e3.minutes,25);
  const e4=D.evaluate('a','c',e3,T+30*60e3);assert.equal(e4.since,T+30*60e3,'neuer Stand startet die Zeit neu');
  assert.equal(D.evaluate('b','b',e3,T+40*60e3).ok,true);assert.equal(D.evaluate(null,'b',null,T).unknown,true);
});
test('Prüfung mit Seite und Git-Stand',async()=>{
  const r=await D.check('https://x/','/nonexistent',null,T,async()=>({text:async()=>'<meta name="build" content="a32759f">'}));assert.equal(r.unknown,true);
});
