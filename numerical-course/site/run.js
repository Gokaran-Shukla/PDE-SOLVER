// Runnable Python: an editor with Run, Stop and Reset. The code runs in worker.js, off the page's own thread.
{
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
let W=null,seq=0,ready=false;const jobs={};
const worker=()=>{if(W)return W;W=new Worker('worker.js',{type:'module'});
  W.onmessage=e=>jobs[e.data.id]?.(e.data);
  W.onerror=()=>kill('Python did not start in this browser. Reload the page, or try a current version of Chrome, Edge, Firefox or Safari.');return W};
const kill=err=>{W?.terminate();W=null;ready=false;for(const k in jobs){jobs[k]({done:1,err});delete jobs[k]}};

function chart(host,S){
  const lg=S.map(s=>s.log).join(''),box=document.createElement('div');host.append(box);
  const draw=()=>{box.replaceChildren();labKit.plot(box,{h:280,lx:lg.includes('x'),ly:lg.includes('y'),S:S.map((s,i)=>{
    const ok=s.x.map((v,j)=>v!==null&&s.y[j]!==null&&(!lg.includes('x')||v>0)&&(!lg.includes('y')||s.y[j]>0));
    return{x:s.x.filter((_,j)=>ok[j]),y:s.y.filter((_,j)=>ok[j]),n:esc(s.n),c:i%4,dash:i>3,line:s.kind!=='dots',dots:s.kind!=='line'}}).filter(s=>s.x.length)})};
  draw();let w=box.clientWidth;const ro=new ResizeObserver(()=>{if(Math.abs(box.clientWidth-w)>8){w=box.clientWidth;draw()}});ro.observe(box);
}
// o: {id, code, title, out (shown before the first run), solution, get(), set(code or null)}
window.codeCell=(el,o)=>{
  const id='py-'+o.id,start=o.code.trimEnd();
  el.classList.add('cell');
  el.innerHTML=`<div class="codebar"><label for="${id}">${esc(o.title||'Python')}</label><span><button type="button" class="reset" hidden>Undo my changes</button><button type="button" class="copyc">Copy</button></span></div>
<textarea id="${id}" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off"></textarea>
<div class="acts"><button type="button" class="go run">Run</button>${o.solution?'<button type="button" class="go alt sol-">Run the solution</button>':''}<span class="st" role="status"></span></div>
<div class="res-" hidden><pre class="out" tabindex="0" aria-label="Output"></pre><pre class="err" role="alert"></pre><div class="figs"></div></div>`;
  const $=s=>el.querySelector(s),ta=$('textarea'),out=$('.out'),err=$('.err'),figs=$('.figs'),st=$('.st'),run=$('.run'),sol=$('.sol-'),reset=$('.reset');
  const fit=()=>{ta.rows=Math.max(3,ta.value.split('\n').length)};
  let mine=null;                                                 // the reader's own code, while the solution is shown
  const mark=()=>{reset.textContent=mine===null?'Undo my changes':'Back to my code';reset.hidden=mine===null&&ta.value.trimEnd()===start};
  const put=v=>{ta.value=v;fit();mark()};
  put(o.get?.()??start);
  if(o.out){$('.res-').hidden=false;out.textContent=o.out}
  let job=0,tick=0;
  const end=()=>{delete jobs[job];job=0;clearInterval(tick);run.textContent='Run';if(sol)sol.disabled=false};
  const go=()=>{
    if(job){kill('Stopped.');return}
    const my=job=++seq,t0=performance.now();let shown='',t1=0;
    out.textContent='';err.textContent='';figs.replaceChildren();$('.res-').hidden=false;run.textContent='Stop';if(sol)sol.disabled=true;
    st.textContent=ready?'Running…':'Starting Python…';
    tick=setInterval(()=>{if(t1)st.textContent=`Running, ${((performance.now()-t1)/1000).toFixed(0)} s`},1000);
    jobs[my]=m=>{
      if(m.load!=null){if(m.load<1)st.textContent=`Loading Python, ${Math.round(m.load*100)}%`;else{ready=true;t1=performance.now();st.textContent='Running…'}}
      if(m.out){shown+=m.out;out.textContent=shown}
      if(m.chart)chart(figs,JSON.parse(m.chart));
      if(m.image){const d=JSON.parse(m.image);labKit.field(figs,d.z.map(v=>v===null?NaN:v),d.nx,d.ny,{w:420,mw:420})}
      if(m.done){err.textContent=m.err||'';st.textContent=m.err?(m.err==='Stopped.'?'':'Stopped by an error'):`Done in ${((performance.now()-(t1||t0))/1000).toFixed(2)} s`;
        if(!m.err&&!shown&&!figs.children.length)out.textContent='The code ran and printed nothing. Use print() to see a value.';end();if(m.dead)kill('')}
    };
    worker().postMessage({id:my,code:ta.value});
  };
  run.onclick=go;
  if(sol)sol.onclick=()=>{if(mine===null&&ta.value!==o.solution)mine=ta.value;put(o.solution);go()};
  reset.onclick=()=>{const v=mine??start;mine=null;put(v);o.set?.(v===start?null:v);ta.focus()};
  $('.copyc').onclick=e=>navigator.clipboard.writeText(ta.value).then(()=>{e.target.textContent='Copied';setTimeout(()=>e.target.textContent='Copy',1500)}).catch(()=>{e.target.textContent='Copy blocked'});
  let esc_=false,timer=0;
  ta.oninput=()=>{fit();mark();clearTimeout(timer);if(mine===null)timer=setTimeout(()=>o.set?.(ta.value.trimEnd()===start?null:ta.value),500)};
  ta.onkeydown=e=>{
    if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();if(!job)go();return}
    if(e.key==='Escape'){esc_=true;return}                       // Escape, then Tab, leaves the editor
    const a=ta.selectionStart,b=ta.selectionEnd;
    if(e.key==='Tab'&&!esc_&&!e.shiftKey){e.preventDefault();ta.setRangeText('    ',a,b,'end');ta.oninput()}
    else if(e.key==='Enter'){const l=ta.value.slice(ta.value.lastIndexOf('\n',a-1)+1,a),p=l.match(/^ */)[0]+(/:\s*(#.*)?$/.test(l)?'    ':'');if(p){e.preventDefault();ta.setRangeText('\n'+p,a,b,'end');ta.oninput()}}
    if(e.key!=='Shift')esc_=false;
  };
};
}
