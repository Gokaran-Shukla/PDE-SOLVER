// Runs every exercise solution and every code sample on the page itself, in the browser's own Python. Usage: node check-run.mjs [shots folder] [chapter ids]
import {chromium} from 'playwright-core';import {readFileSync} from 'fs';import http from 'http';import path from 'path';
const root=new URL('../site/',import.meta.url).pathname,types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.woff2':'font/woff2'};
const srv=http.createServer((q,r)=>{try{const f=path.join(root,q.url==='/'?'index.html':q.url.split('?')[0]);r.setHeader('content-type',types[path.extname(f)]||'text/plain');r.end(readFileSync(f))}catch{r.statusCode=404;r.end()}}).listen(0);
const at='http://localhost:'+srv.address().port+'/',out=process.argv[2]||'/tmp/shots',only=process.argv.slice(3);
const b=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--no-sandbox']});
const p=await b.newPage({viewport:{width:1200,height:900}});await p.route(/googleapis|gstatic/,r=>r.abort());
let bad=0,n=0,slow=[];p.on('pageerror',e=>{bad++;console.log('ERROR',e.message)});
await p.goto(at);await p.waitForSelector('.hero');
for(const c of JSON.parse(readFileSync(root+'index.json')).ch){
  if(only.length&&!only.includes(c.id))continue;
  await p.goto(at+'#'+c.id);await p.waitForSelector(`.chead[data-id="${c.id}"] ~ .tabs`);await p.waitForTimeout(150);
  for(const tab of['','-exercises']){
    await p.goto(at+'#'+c.id+tab);await p.waitForSelector(`[data-tab="${tab}"]:not([hidden])`);
    const cells=await p.$$(`[data-tab="${tab}"] .cell`);if(!cells.length||tab&&cells.length!==c.np){bad++;console.log('COUNT',c.id,tab,cells.length)}
    for(const [i,e] of cells.entries()){
      const want=tab?null:await e.$eval('.out',x=>x.textContent),t=Date.now();
      await(await e.$(tab?'.sol-':'.run')).click();
      await p.waitForFunction(e=>e.querySelector('.run').textContent==='Run',e,{timeout:120000});
      const r=await e.evaluate(e=>({o:e.querySelector('.out').textContent,e:e.querySelector('.err').textContent,f:e.querySelector('.figs').children.length,x:/NaN|undefined/.test(e.querySelector('.figs').innerHTML)}));n++;
      if(r.e||r.x||!r.o){bad++;console.log('FAILED',c.id,tab,i,r.e,r.o.slice(0,200))}
      if(want!==null&&want.trim()!==r.o.trim())console.log('differs from the printed output',c.id,'\n<',want.trim().slice(0,400),'\n>',r.o.trim().slice(0,400));
      if(Date.now()-t>6000)slow.push(c.id+tab+i+' '+((Date.now()-t)/1000).toFixed(1)+'s');
    }
    await p.screenshot({path:`${out}/run-${c.id}${tab}.png`,fullPage:tab!==''});
  }
}
console.log(n,'programs run, problems:',bad,'slow:',slow.join(', '));await b.close();srv.close();
