/* Versionsabgleich: erkennt eine veraltete Seitenhuelle (index.html) im Zwischenspeicher und laedt einmal frisch nach.
   Die Platzhalter werden beim Veroeffentlichen durch die Commit-Nummer ersetzt (siehe .github/workflows/pages.yml). */
'use strict';
const APP_BUILD='__BUILD__';
(function(){
  try{
    const PH='__BUI'+'LD__',m=document.querySelector('meta[name="build"]');
    const f=document.querySelector('footer');if(f&&APP_BUILD!==PH)f.insertAdjacentHTML('beforeend',' <span class="mute">Version '+APP_BUILD+'</span>');
    if(m&&m.content&&m.content!==APP_BUILD&&m.content!==PH&&APP_BUILD!==PH){
      const k='hebel-reloaded-for';
      if(sessionStorage.getItem(k)!==APP_BUILD){sessionStorage.setItem(k,APP_BUILD);location.replace(location.pathname+'?b='+Date.now()+location.hash);}
    }
  }catch(e){}
})();
