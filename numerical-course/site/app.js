// Course shell: routing, reading view, quizzes, progress. Interactive labs live in labs.js.
{
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const main=$('#main'),side=$('#side');
let C,byId={},cache={},route='';
const get=u=>fetch(u).then(r=>{if(!r.ok)throw Error(u+' '+r.status);return r.json()});
const chapter=id=>cache[id]??=get(`ch/${id}.json`).catch(e=>{delete cache[id];throw e});

// Progress. P.q[quizKey]={t:time,a:{questionIndex:answer},ok:count,n:total}; P.r[chapter]={t,v}
let P={q:{},r:{}},remote=null,timer=0;
// Edited code, one private document per chapter: {cellId: code}
const codes={};let store=null;
const codeKey=id=>'numerical-course-code-'+id;
async function loadCode(id){
  if(codes[id])return codes[id];
  let c={};try{c=JSON.parse(localStorage.getItem(codeKey(id))||'{}')}catch{}
  if(store)try{const s=await Promise.race([store(id).get(),new Promise((_,r)=>setTimeout(r,4000))]);if(s?.exists)c={...c,...s.data().cells}}catch{}
  return codes[id]=c;
}
const codeTimers={};
function saveCode(id,cell,v){
  const c=codes[id]??={};c[cell]=v;                               // null means "back to the original"
  try{localStorage.setItem(codeKey(id),JSON.stringify(c))}catch{}
  clearTimeout(codeTimers[id]);if(store)codeTimers[id]=setTimeout(()=>store(id).set({cells:{...c}}).catch(()=>{}),1200);
}
const cell=(el,ch,k,o)=>codeCell(el,{...o,id:ch+'-'+k,get:()=>codes[ch]?.[k]??undefined,set:v=>saveCode(ch,k,v)});
const KEY='numerical-course-progress';
const merge=(a,b)=>{const o={q:{...a.q},r:{...a.r}};for(const k of['q','r'])for(const[i,v]of Object.entries(b?.[k]||{}))if(!o[k][i]||v.t>o[k][i].t)o[k][i]=v;return o};
try{P=merge(P,JSON.parse(localStorage.getItem(KEY)||'{}'))}catch{}
function save(){
  try{localStorage.setItem(KEY,JSON.stringify(P))}catch{}
  drawToc();
  clearTimeout(timer);if(remote)timer=setTimeout(()=>remote.set(JSON.parse(JSON.stringify(P))).catch(()=>{}),800);
}
(async()=>{try{
  const db=await window.claude?.use?.('db'),user=await window.claude?.use?.('user');if(!db||!user)return;
  const id=await user.id();if(!id)return;
  store=ch=>db.doc(`data/users/${id}/code-${ch}`);
  const doc=db.doc(`data/users/${id}/progress`),s=await doc.get();
  if(s.exists)P=merge(P,s.data());
  remote=doc;save();if(route==='home')home();
}catch{}})();
const score=c=>{let ok=0;for(let z=0;z<c.nz;z++)ok+=P.q[c.id+'/'+z]?.ok||0;return ok/c.nq};

function maths(root){
  for(const e of $$('.m',root)){const t=e.textContent;try{katex.render(t,e,{displayMode:e.classList.contains('d'),throwOnError:false})}catch{}e.classList.remove('m')}
}
function drawToc(){
  if(!C)return;
  $('#toc').innerHTML=C.parts.map((p,i)=>{const L=C.ch.filter(c=>c.part===i+1);return L.length?`<h2>${esc(p)}</h2>`+L.map(c=>`<a href="#${c.id}"${route===c.id?' aria-current="page"':''}><span class="n">${c.n}</span><span>${esc(c.title)}</span><span class="p">${score(c)?Math.round(score(c)*100)+'%':P.r[c.id]?.v?'Read':''}</span></a>`).join(''):''}).join('');
}
function show(html,title){main.innerHTML=html;maths(main);document.title=title||'Numerical computation course'}

function home(){
  const next=C.ch.find(c=>score(c)<.6&&!P.r[c.id]?.v)||C.ch[0],began=Object.keys(P.q).length||Object.keys(P.r).length;
  const sum=k=>C.ch.reduce((s,c)=>s+c[k],0);
  show(`<section class="hero"><div><h1>Learn to compute what you cannot solve by hand</h1>
<p>${C.ch.length} chapters take you from rounding error to finite differences, finite volumes, finite elements and beyond. Each has a full explanation, a lab to play with, exercises you solve in Python on the page, and questions that are marked at once.</p>
<p>${sum('np')} runnable exercises and ${sum('nq')} questions. Your scores and code are saved as you go.</p>
<a class="go" href="#${next.id}">${began?'Continue: ':'Start: '}${esc(next.title)}</a></div>
<figure><canvas id="hero" width="720" height="400" role="img" aria-label="Contour plot of flow in a box driven by a sliding lid"></canvas><figcaption>Fluid in a box whose lid slides to the right. Your browser is solving the flow equations now, by finite differences.</figcaption></figure></section>
<section class="band"><div class="in">${C.parts.map((p,i)=>{const L=C.ch.filter(c=>c.part===i+1);return L.length?`<div class="part"><div><h2>${esc(p)}</h2><p>About ${L.reduce((s,c)=>s+c.time,0)/60|0} hours</p></div><ul>${L.map(c=>`<li><a href="#${c.id}"><span class="n">${c.n}</span><span>${esc(c.title)}</span><span class="bar" role="img" aria-label="${Math.round(score(c)*100)}% of quiz answers right"><i style="width:${score(c)*100}%"></i></span></a></li>`).join('')}</ul></div>`:''}).join('')}<p class="hint">Python runs in your browser with <a href="https://pyodide.org" target="_blank" rel="noopener">Pyodide</a>, NumPy, SciPy and SymPy. The first run takes a few seconds while they load.</p></div></section>`);
  heroFlow($('#hero'));
}

const TABS=[['','Explanation'],['-exercises','Exercises'],['-questions','Questions']];
async function open(id,tab){
  const c=byId[id],[d]=await Promise.all([chapter(id),loadCode(id)]);if(route!==id)return;
  if($('.chead')?.dataset.id===id){pick(id,tab);return}
  const nx=C.ch[c.n],bk=C.books.filter(b=>b.c.includes(id));
  show(`<header class="band chead" data-id="${id}"><div class="in"><p>Chapter ${c.n}, ${esc(C.parts[c.part-1])}. About ${c.time} minutes.</p><h1>${esc(d.title)}</h1><ul>${d.goals.map(g=>`<li>${g}</li>`).join('')}</ul></div></header>
<nav class="tabs" aria-label="Parts of this chapter">${TABS.map(([k,t],i)=>`<a href="#${id}${k}">${t}${i?` <span>${i===1?c.np:c.nq}</span>`:''}</a>`).join('')}</nav>
<div data-tab=""><nav class="jump" aria-label="In this explanation">${d.text.map((s,i)=>`<button data-to="s${i}">${esc(s.t)}</button>`).join('')}</nav>
<div class="band"><div class="prose">${d.text.map((s,i)=>`<section id="s${i}"><h2>${esc(s.t)}</h2>${s.h}</section>`).join('')}</div></div>
<div class="band sec"><div class="in"><h2>Read further</h2><p>${bk.map(b=>`${esc(b.a)}, <cite>${esc(b.t)}</cite>`).join('. ')}.</p><div class="end"><button class="go alt" id="read">${P.r[id]?.v?'Marked as read':'Mark as read'}</button><a class="go" href="#${id}-exercises">Go to the exercises</a></div></div></div></div>
<div data-tab="-exercises" hidden><div class="band" id="problems"><div class="in"><h2 class="lead">Exercises</h2><p class="hint">Write your own Python under the data and press Run, or run the solution and change its numbers. <code>plot(x, y, "name")</code> draws a chart and <code>image(Z)</code> draws a 2D array. Ctrl or Cmd with Enter also runs.</p>${d.problems.map((p,i)=>`<article class="prob"><h3>${i+1}. ${esc(p.t)}</h3>${p.q}<div data-cell="p${i}"></div><details><summary>Show the worked solution</summary><div class="sol">${p.a}</div></details></article>`).join('')}<div class="end"><a class="go" href="#${id}-questions">Go to the questions</a></div></div></div></div>
<div data-tab="-questions" hidden><div class="band quizzes" id="quizzes"><div class="in"><h2 class="lead">Questions</h2><p class="hint">Answers are marked at once with the reason. For calculations, a few significant figures are enough, and you can type 3e-4 or 1/6.</p>${d.quizzes.map((z,i)=>`<div class="quiz" data-k="${id}/${i}"></div>`).join('')}<div class="end">${nx?`<a class="go" href="#${nx.id}">Next: ${esc(nx.title)}</a>`:`<a class="go" href="#practice">Questions from the whole course</a>`}</div></div></div></div>`,d.title+' | Numerical computation');
  d.quizzes.forEach((z,i)=>quiz($(`[data-k="${id}/${i}"]`),z.t,z.q,id+'/'+i));
  d.problems.forEach((p,i)=>cell($(`[data-cell=p${i}]`),id,'p'+i,{title:'Your Python',code:p.run.s,solution:p.run.c}));
  $$('figure.code.py').forEach((f,i)=>{const e=document.createElement('div'),o=$('.out',f)?.textContent;cell(e,id,'s'+i,{code:$('code',f).textContent,out:o});f.replaceWith(e)});
  $('#read').onclick=e=>{P.r[id]={t:Date.now(),v:P.r[id]?.v?0:1};e.target.textContent=P.r[id].v?'Marked as read':'Mark as read';save()};
  $$('.lab').forEach(el=>{try{lab(el)}catch(e){console.error(el.dataset.lab,e)}});
  const J=$('.jump'),io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){$$('button',J).forEach(b=>{const on=b.dataset.to===e.target.id;b.classList.toggle('on',on);if(on)J.scrollTo({left:b.offsetLeft-J.clientWidth/3})})}}),{rootMargin:'-160px 0px -65% 0px'});
  $$('.prose section').forEach(s=>io.observe(s));
  pick(id,tab);
}
function pick(id,tab){
  $$('[data-tab]').forEach(e=>e.hidden=e.dataset.tab!==tab);
  $$('.tabs a').forEach((a,i)=>TABS[i][0]===tab?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));
}

// Read a typed number: 0.25, 3e-4, 1/6, 2.1x10^-8
function num(s){s=s.trim().replace(/\s/g,'').replace(/,/g,'.').replace(/−/g,'-').replace(/[x×*]10\^?\(?([+-]?\d+)\)?/i,'e$1');const p=s.split('/');if(!s||p.length>2||p.some(v=>v===''||isNaN(v)))return NaN;return p.length===2?p[0]/p[1]:+s}
const good=(q,v)=>q.o?v===q.c:Math.abs(num(String(v))-q.n)<=Math.max(Math.abs(q.n)*q.tol,1e-12);
// Fixed shuffle per question, so the right answer has no usual place
function order(q){const a=q.o.map((_,i)=>i);let h=7;for(const c of q.q)h=(h*31+c.charCodeAt(0))>>>0;for(let i=a.length-1;i>0;i--){h=(h*1103515245+12345)>>>0;const j=(h>>>8)%(i+1);[a[i],a[j]]=[a[j],a[i]]}return a}

function quiz(el,title,Q,key){
  const temp={a:{}},rec=()=>key?P.q[key]||{a:{}}:temp;
  const put=(i,v)=>{const open=$('.padcell .cell,.padcell.cell',$$('.q',el)[i]);const a={...rec().a,[i]:v},ok=Q.filter((q,j)=>j in a&&good(q,a[j])).length;if(key){P.q[key]={t:Date.now(),a,ok,n:Q.length};save()}else temp.a=a;const kept=open?.closest('.padcell');one(i);if(kept){$('.pad',$$('.q',el)[i]).hidden=true;$('.padcell',$$('.q',el)[i]).replaceWith(kept)}head()};
  const head=()=>{const a=rec().a,n=Object.keys(a).length,ok=Q.filter((q,j)=>j in a&&good(q,a[j])).length;$('output',el).textContent=n?`${ok} right, ${n} of ${Q.length} answered`:`${Q.length} questions`;$('.again',el).hidden=!n};
  const one=i=>{
    const q=Q[i],a=rec().a,done=i in a,f=$$('.q',el)[i],right=done&&good(q,a[i]);
    f.innerHTML=`<legend>${i+1}. ${q.q}</legend>`+(q.o?`<div>${order(q).map(j=>`<button type="button" class="opt${done&&j===q.c?' right':done&&j===a[i]?' wrong':''}" data-j="${j}"${done?' disabled':''}><span>${q.o[j]}</span>${done&&j===q.c?'<small>Right answer</small>':done&&j===a[i]?'<small>Your answer</small>':''}</button>`).join('')}</div>`
      :`<form class="num"><input id="a-${esc((key||'mix').replace('/','-'))}-${i}" aria-label="Your answer" inputmode="text" autocomplete="off" value="${done?esc(a[i]):''}"${done?' readonly':''}>${done?'':'<button class="go">Check</button>'}<span role="alert"></span></form><button type="button" class="plain pad">Work it out in Python</button><div class="padcell"></div>`)
      +(done?`<p class="why"><b class="${right?'ok':'no'}">${right?'Correct.':'Not quite.'}</b> ${q.o?'':`Answer: ${esc(q.show)}. `}${q.e}</p>`:'');
    maths(f);
  };
  el.innerHTML=`<header><h3>${esc(title)}</h3><output></output></header>${Q.map(()=>'<fieldset class="q"></fieldset>').join('')}<button class="plain again">Clear my answers and try again</button>`;
  Q.forEach((_,i)=>one(i));head();
  const pads={};
  const pad=i=>{const h=$('.padcell',$$('.q',el)[i]);$('.pad',$$('.q',el)[i]).hidden=true;codeCell(h,{id:(key||'mix').replace('/','-')+'-q'+i,title:'Scratchpad',code:'from math import *\n\nprint()',get:()=>pads[i],set:v=>{pads[i]=v??undefined}})};
  el.onclick=e=>{const w=e.target.closest('.pad');if(w){pad($$('.q',el).indexOf(w.closest('.q')));$('textarea',w.parentNode).focus();return}
    const b=e.target.closest('.opt');if(b){const i=$$('.q',el).indexOf(b.closest('.q'));put(i,+b.dataset.j);$$('.q',el)[i].querySelector('.why').scrollIntoView({block:'nearest'})}
    if(e.target.closest('.again')){if(key){P.q[key]={t:Date.now(),a:{},ok:0,n:Q.length};save()}else temp.a={};Q.forEach((_,i)=>one(i));head();el.scrollIntoView({block:'start'})}};
  el.onsubmit=e=>{e.preventDefault();const i=$$('.q',el).indexOf(e.target.closest('.q')),v=$('input',e.target).value;if(isNaN(num(v))){$('[role=alert]',e.target).textContent='Type a number, such as 0.25 or 3e-4';return}put(i,v.trim())};
}

function practice(){
  show(`<header class="band chead"><div class="in"><h1>Questions</h1><p>${C.ch.reduce((s,c)=>s+c.nq,0)} questions from the whole course. Draw a mixed set here, or open one chapter's questions below, where your score is saved.</p></div></header>
<div class="band"><div class="pick"><label>From<select id="from"><option value="0">The whole course</option>${C.parts.map((p,i)=>`<option value="${i+1}">${esc(p)}</option>`).join('')}</select></label><label>Kind<select id="kind"><option value="">Concepts and calculations</option><option value="o">Concepts</option><option value="n">Calculations</option></select></label><button class="go" id="deal">New set of ten</button></div><div id="mix" class="quiz"></div></div>
<div class="band sec"><div class="in"><h2>By chapter</h2><div class="qlist">${C.ch.map(c=>`<a href="#${c.id}-questions"><span>${c.n}</span><span>${esc(c.title)}</span><small>${Math.round(score(c)*c.nq)} of ${c.nq} right</small></a>`).join('')}</div></div></div>`,'Questions | Numerical computation');
  const deal=async()=>{
    const el=$('#mix'),f=+$('#from').value,k=$('#kind').value;el.innerHTML='<p>Drawing questions…</p>';
    const L=C.ch.filter(c=>!f||c.part===f).sort(()=>Math.random()-.5).slice(0,10);
    const D=await Promise.all(L.map(c=>chapter(c.id)));if(route!=='practice')return;
    const pool=D.map(d=>d.quizzes.flatMap(z=>z.q.filter(q=>!k||k in q).map(q=>({...q}))).sort(()=>Math.random()-.5)),Q=[];
    for(let i=0;Q.length<10&&pool.some(p=>p.length);i++){const q=pool[i%pool.length].pop();if(q)Q.push(q)}
    quiz(el,f?C.parts[f-1]:'The whole course',Q,'');
  };
  $('#deal').onclick=deal;$('#from').onchange=deal;$('#kind').onchange=deal;deal();
}
function books(){
  const T=[...new Set(C.books.map(b=>b.s))];
  show(`<header class="band chead"><div class="in"><h1>The 100 books behind the course</h1><p>These set the coverage and are where to read further. The explanations, problems and code here are original. The list is an editorial choice, not an official ranking. Every title and author was checked in December 2026 against a publisher's, library's or bibliographic record, or a published review of the book, and links to it.</p></div></header>
<div class="band"><div class="books in">${T.map(t=>`<section><h2>${esc(t)}</h2>${C.books.filter(b=>b.s===t).map(b=>`<p><a href="${esc(b.u)}" target="_blank" rel="noopener"><cite>${esc(b.t)}</cite></a>, ${esc(b.a)}${b.r?' (link to a review)':''}${b.c.length?`<small>For ${b.c.map(i=>`<a href="#${i}">${esc(byId[i].title)}</a>`).join('; ')}</small>`:''}</p>`).join('')}</section>`).join('')}</div></div>`,'100 books | Numerical computation');
}
let seq=0;
async function find(q){
  q=q.trim().toLowerCase();const my=++seq;if(q.length<2){if(route==='search')go();return}
  const D=await Promise.all(C.ch.map(c=>chapter(c.id)));if(my!==seq)return;route='search';
  const R=[],strip=h=>new DOMParser().parseFromString(h,'text/html').body.textContent;
  D.forEach((d,i)=>{for(const s of [...d.text.map((s,j)=>[s.t,s.h,'s'+j]),...d.problems.map(p=>[p.t,p.q,'problems'])]){const t=strip(s[1]),k=t.toLowerCase().indexOf(q),inT=(d.title+' '+s[0]).toLowerCase().includes(q);if(inT||k>=0)R.push({w:inT?0:1,c:C.ch[i],s,x:k>=0?t.slice(Math.max(0,k-60),k+90):t.slice(0,140)})}});
  R.sort((a,b)=>a.w-b.w);
  show(`<div class="band"><div class="in res"><h1>${R.length} ${R.length===1?'place':'places'} for “${esc(q)}”</h1>${R.slice(0,40).map(r=>`<a href="#${r.c.id}${r.s[2]==='problems'?'-exercises':''}" data-sec="${r.s[2]}">${esc(r.s[0])}<small>Chapter ${r.c.n}, ${esc(r.c.title)}</small><small>${esc(r.x.replace(/\s+/g,' '))}…</small></a>`).join('')||'<p>Nothing matches. Try a shorter word.</p>'}</div></div>`,'Search | Numerical computation');
}
let jumpTo='';
async function go(){
  const h=location.hash.slice(1)||'home',m=h.match(/^(.+?)(-exercises|-questions)$/),tab=m&&byId[m[1]]?m[2]:'';
  route=tab?m[1]:byId[h]||['practice','books'].includes(h)?h:'home';
  side.classList.remove('open');$('#menu').setAttribute('aria-expanded','false');$('#tip').hidden=true;$('#find').value='';drawToc();
  try{if(route==='home')home();else if(route==='practice')practice();else if(route==='books')books();else await open(route,tab)}
  catch(e){console.error(e);main.innerHTML='<div class="band"><p>This page did not load. Check your connection.</p><button class="go" id="retry">Try again</button></div>';$('#retry').onclick=go}
  const j=jumpTo;jumpTo='';if(j&&$('#'+j))$('#'+j).scrollIntoView();else{const t=$('.tabs');if(t&&tab)scrollTo(0,t.offsetTop-56);else scrollTo(0,0)}
  $('#toc [aria-current]')?.scrollIntoView({block:'nearest'});
}
addEventListener('hashchange',go);
document.addEventListener('click',e=>{
  const a=e.target.closest('[data-sec]');if(a){jumpTo=a.dataset.sec;if(location.hash===a.getAttribute('href')){e.preventDefault();go()}}
  const j=e.target.closest('.jump button');if(j)$('#'+j.dataset.to).scrollIntoView();
  const c=e.target.closest('.copy');if(c)navigator.clipboard.writeText($('code',c.closest('figure')).textContent).then(()=>{c.textContent='Copied';setTimeout(()=>c.textContent='Copy',1500)}).catch(()=>{c.textContent='Copy blocked'});
  if(e.target.id==='menu'){const o=side.classList.toggle('open');e.target.setAttribute('aria-expanded',o)}
  else if(side.classList.contains('open')&&!side.contains(e.target)){side.classList.remove('open');$('#menu').setAttribute('aria-expanded','false')}
});
addEventListener('keydown',e=>{if(e.key==='Escape')side.classList.remove('open')});
let ft;$('#find').oninput=e=>{clearTimeout(ft);const v=e.target.value;ft=setTimeout(()=>find(v),250)};
get('index.json').then(d=>{C=d;C.ch.forEach((c,i)=>{c.n=i+1;byId[c.id]=c});go()}).catch(e=>{console.error(e);main.innerHTML='<p class="wait">The course did not load. Reload the page to try again.</p>'});
}
