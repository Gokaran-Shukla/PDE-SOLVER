// Browser check: opens every chapter, exercises labs and quizzes, reports errors, takes screenshots.
import {chromium} from 'playwright-core';import {readFileSync} from 'fs';import http from 'http';import path from 'path';
const root=new URL('../site/',import.meta.url).pathname,types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2'};
const srv=http.createServer((q,r)=>{try{const f=path.join(root,q.url==='/'?'index.html':q.url.split('?')[0]);r.setHeader('content-type',types[path.extname(f)]||'text/plain');r.end(readFileSync(f))}catch{r.statusCode=404;r.end()}}).listen(8123);
const out=process.argv[2]||'/tmp/shots',only=process.argv.slice(3);
const b=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--no-sandbox']});
let bad=0;const idx=JSON.parse(readFileSync(root+'index.json'));
for(const [w,h,scheme] of [[1300,850,'light'],[390,800,'dark']]){
  const p=await b.newPage({viewport:{width:w,height:h},colorScheme:scheme});
  await p.route(/googleapis|gstatic/,r=>r.abort());
  p.on('pageerror',e=>{bad++;console.log('ERROR',p.url(),e.message)});p.on('console',m=>{if(m.type()==='error'&&!/ERR_FAILED/.test(m.text())){bad++;console.log('CONSOLE',p.url(),m.text())}});
  await p.goto('http://localhost:8123/');await p.waitForSelector('.hero');await p.waitForTimeout(2500);await p.screenshot({path:`${out}/home-${w}.png`});
  for(const c of [...idx.ch.map(c=>c.id),'practice','books']){
    if(only.length&&!only.includes(c))continue;
    await p.goto('http://localhost:8123/#'+c);await p.waitForTimeout(350);
    const r=await p.evaluate(async()=>{const o={over:document.documentElement.scrollWidth-innerWidth,labs:document.querySelectorAll('.lab').length,svg:document.querySelectorAll('.lab svg,.lab canvas').length,katexErr:document.querySelectorAll('.katex-error').length,nan:0,say:[]};
      for(const l of document.querySelectorAll('.lab')){for(const i of l.querySelectorAll('input,select'))for(const v of i.tagName==='SELECT'?[...i.options].map(o=>o.value):[i.min,i.max,i.defaultValue]){i.value=v;i.dispatchEvent(new Event('input',{bubbles:true}));await new Promise(r=>setTimeout(r,30));if(/NaN|undefined/.test(l.innerHTML))o.nan++}
        for(const s of l.querySelectorAll('select')){s.selectedIndex=[...s.options].findIndex(o=>o.defaultSelected);s.dispatchEvent(new Event('input',{bubbles:true}))}await new Promise(r=>setTimeout(r,40));o.say.push(l.querySelector('.say').textContent)}return o});
    if(r.over>0||r.svg<r.labs||r.katexErr||r.nan){bad++;console.log('PROBLEM',w,c,JSON.stringify(r))}else if(w>1000&&r.labs)console.log(c,'|',r.say.join(' / '));
    if(r.labs){await (await p.$('.lab')).screenshot({path:`${out}/lab-${c}-${w}.png`}).catch(()=>{})}
  }
  await p.close();
}
console.log('problems:',bad);await b.close();srv.close();
