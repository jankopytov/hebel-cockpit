/* Baut dist/standalone.html: alles in einer Datei (fuer Weitergabe oder Vorschau). Aufruf: node scripts/build.js */
const fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..','web');
let html=fs.readFileSync(path.join(root,'index.html'),'utf8');
html=html.replace(/<script src="(js\/[^"?]+)(?:\?[^"]*)?"><\/script>\n?/g,(m,f)=>'<script>\n'+fs.readFileSync(path.join(root,f),'utf8')+'\n</script>\n');
fs.mkdirSync(path.join(__dirname,'..','dist'),{recursive:true});
fs.writeFileSync(path.join(__dirname,'..','dist','standalone.html'),html);
console.log('dist/standalone.html',(html.length/1024).toFixed(0)+' KB');
