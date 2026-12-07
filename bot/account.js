/* Nur-Lese-Zugriff auf dein KuCoin-Konto, ausschließlich für zwei Dinge: deine Gebührenstufe und die aktuellen Leih-Zinssätze.
   Damit rechnet das Labor mit deinen echten Kosten statt mit Schätzungen.
   SICHERHEIT: Es gibt hier nur GET-Anfragen auf eine feste Liste von Lese-Adressen. Kein Handel, keine Übertragung, keine Auszahlung.
   Der Schlüssel muss bei KuCoin nur das Recht "Allgemein" (General) haben. Er steht nur in bot/.env auf deinem Mac und wird nie ausgegeben oder gesendet. */
'use strict';
const crypto=require('crypto');
const ALLOWED=['/api/v1/trade-fees','/api/v1/base-fee','/api/v3/margin/borrowRate','/api/v3/margin/currencies'];
function creds(env){const key=env.KUCOIN_KEY||'',secret=env.KUCOIN_SECRET||'',pass=env.KUCOIN_PASSPHRASE||'';return {ok:!!(key&&secret&&pass),key,secret,pass,base:(env.KUCOIN_API||'https://api.kucoin.com').replace(/\/+$/,'')};}
const hmac=(secret,text)=>crypto.createHmac('sha256',secret).update(text).digest('base64');
/* Eine signierte Lese-Anfrage. path inklusive Parameter. */
async function get(c,path,f=fetch,now=Date.now()){
  const base=path.split('?')[0];
  if(!ALLOWED.includes(base))throw new Error('Adresse nicht erlaubt (nur Lesen von Gebühren und Zinsen)');
  const ts=String(now),sign=hmac(c.secret,ts+'GET'+path);
  const r=await f(c.base+path,{method:'GET',headers:{'KC-API-KEY':c.key,'KC-API-SIGN':sign,'KC-API-TIMESTAMP':ts,'KC-API-PASSPHRASE':hmac(c.secret,c.pass),'KC-API-KEY-VERSION':'2','user-agent':'hebel-bot/1.0'}});
  let j=null;try{j=await r.json();}catch(e){}
  if(!r.ok||!j||j.code!=='200000')throw new Error((j&&j.msg)||('KuCoin antwortet mit HTTP '+r.status));
  return j.data;
}
const num=x=>{const n=+x;return isFinite(n)&&n>=0?n:null;};
/* Gebühren: Rate je Seite (nimmt die höhere von Taker und Maker, also vorsichtig) */
async function fees(c,symbols,f){
  const d=await get(c,'/api/v1/trade-fees?symbols='+encodeURIComponent(symbols.join(',')),f);
  const rows=Array.isArray(d)?d:[],t=rows.map(x=>num(x.takerFeeRate)).filter(x=>x!=null),m=rows.map(x=>num(x.makerFeeRate)).filter(x=>x!=null);
  return t.length?{taker:Math.max(...t),maker:m.length?Math.max(...m):null}:null;
}
/* Leih-Zins je Stunde für eine Währung (die Felder heißen je nach Version verschieden, deshalb tolerant gelesen) */
async function borrowHourly(c,currency,f){
  const d=await get(c,'/api/v3/margin/borrowRate?currency='+encodeURIComponent(currency),f);
  const o=Array.isArray(d)?d[0]:d;if(!o)return null;
  const h=num(o.hourlyBorrowRate!=null?o.hourlyBorrowRate:o.hourlyInterestRate!=null?o.hourlyInterestRate:o.borrowRate);
  if(h!=null)return h;
  const a=num(o.annualizedBorrowRate!=null?o.annualizedBorrowRate:o.annualInterestRate);return a!=null?a/365/24:null;
}
/* Alles zusammen: {fee:{taker,maker}, usdtDay, shortDay, at} oder Teile davon; Fehler einzelner Teile brechen nichts ab */
async function fetchRates(env,o={},f=fetch){
  const c=creds(env);if(!c.ok)return {ok:false,why:'kein Schlüssel in bot/.env'};
  const out={ok:true,at:o.now||Date.now(),errors:[]};
  try{const x=await fees(c,['BTC-USDT','ETH-USDT'],f);if(x)out.fee=x;}catch(e){out.errors.push('Gebühren: '+e.message);}
  try{const h=await borrowHourly(c,'USDT',f);if(h!=null)out.usdtDay=h*24;}catch(e){out.errors.push('Zins USDT: '+e.message);}
  const coins=o.coins||['BTC','ETH','SOL','XRP'],rates=[];
  for(const k of coins){try{const h=await borrowHourly(c,k,f);if(h!=null)rates.push(h*24);}catch(e){}}
  if(rates.length)out.shortDay=rates.reduce((a,b)=>a+b,0)/rates.length;
  if(out.fee==null&&out.usdtDay==null&&out.shortDay==null)out.ok=false;
  return out;
}
/* Sätze in die Kosten-Einstellung übernehmen (nur wenn gültig und plausibel) */
function applyRates(costs,r){
  if(!r||!r.ok)return {...costs,source:'Schätzung'};
  const o={...costs,source:'dein Konto'};
  if(r.fee&&r.fee.taker!=null&&r.fee.taker<0.01)o.feeRate=r.fee.taker;
  if(r.usdtDay!=null&&r.usdtDay<0.05)o.interestPerDay=r.usdtDay;
  if(r.shortDay!=null&&r.shortDay<0.05)o.interestShortPerDay=r.shortDay;
  return o;
}
module.exports={creds,get,fetchRates,applyRates,ALLOWED,hmac};
if(require.main===module){
  const fs=require('fs'),path=require('path'),env={};
  try{fs.readFileSync(path.join(__dirname,'.env'),'utf8').split(/\r?\n/).forEach(l=>{const m=/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(l);if(m)env[m[1]]=m[2].replace(/^["']|["']$/g,'');});}catch(e){}
  Object.assign(env,{...process.env,...env});
  const c=creds(env);if(!c.ok){console.log('Es fehlen KUCOIN_KEY, KUCOIN_SECRET und KUCOIN_PASSPHRASE in bot/.env.');process.exit(1);}
  console.log('Schlüssel gefunden ('+c.key.slice(0,4)+'…), Adresse '+c.base+'. Frage Gebühren und Zinsen ab (nur Lesen) …');
  fetchRates(env).then(r=>{
    if(!r.ok){console.log('Das hat nicht geklappt:',r.errors.join(' | ')||r.why);process.exit(1);}
    const p=x=>x==null?'nicht abrufbar':(x*100).toFixed(4).replace('.',',')+' %';
    console.log('Gebühr je Seite (höhere von Taker/Maker):',r.fee?p(r.fee.taker):'nicht abrufbar');
    console.log('Leih-Zins USDT pro Tag (für Long):',p(r.usdtDay));
    console.log('Leih-Zins Coins pro Tag (für Short, Mittel BTC/ETH/SOL/XRP):',p(r.shortDay));
    if(r.errors.length)console.log('Hinweise:',r.errors.join(' | '));
    console.log('\nSo rechnet das Labor ab dem nächsten Start.');
  }).catch(e=>{console.log('Fehler:',e.message);process.exit(1);});
}
