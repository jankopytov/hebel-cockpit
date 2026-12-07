const test=require('node:test'),assert=require('node:assert');
const {autoFindHot,AUTO}=require('../web/js/auto.js');
const NOW=Date.UTC(2026,11,7,10,0,0),e=(key,score,minAgo,o={})=>({key,title:'T '+key,score,at:NOW-minAgo*60e3,syms:['BTC'],dir:1,...o});
test('Autopilot: neue wichtige frische Meldung zu eigenem Markt wird gemeldet, schwache, alte und bekannte nicht',()=>{
  const seen=new Set(['alt']),r=autoFindHot([e('a',70,20),e('b',50,20),e('c',80,400),e('alt',90,5),e('m',75,30,{syms:[],macro:true}),e('m2',65,30,{syms:[],macro:true})],seen,false,NOW);
  assert.deepEqual(r.map(x=>x.key),['a','m']);assert.ok(seen.has('b')&&seen.has('c')&&seen.has('m2'));
  assert.deepEqual(autoFindHot([e('a',70,20)],seen,false,NOW),[]);
});
test('Autopilot: beim ersten Start nur ganz frische Meldungen melden, der Rest gilt als bekannt',()=>{
  const seen=new Set(),r=autoFindHot([e('x',70,10),e('y',80,90),e('z',90,25)],seen,true,NOW);
  assert.deepEqual(r.map(x=>x.key),['x','z']);assert.ok(seen.has('y'));assert.equal(seen.size,3);
});
