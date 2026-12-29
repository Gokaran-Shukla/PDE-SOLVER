// Interactive labs. Each entry: t title, s what to try, c controls, d(p,A) draws.
// Control: [key,label,min,max,step,start,format?,'play'?] or [key,label,[options],start].
const LABS={};
{
const NS='http://www.w3.org/2000/svg',COL=['var(--s1)','var(--s2)','var(--s3)','var(--s4)'];
const range=(n,f)=>Array.from({length:n},(_,i)=>f(i));
const lin=(a,b,n)=>range(n,i=>a+(b-a)*i/(n-1));
const {sin,cos,tan,exp,log,log10,abs,sqrt,PI,min,max,round,floor,ceil,pow,hypot,sinh,cosh,atan2,tanh,random}=Math;
const f3=x=>x===0?'0':abs(x)<1e-3||abs(x)>=1e5?x.toExponential(1).replace('e','e'):String(+x.toPrecision(3));
const e10=x=>{const k=round(log10(x));return '1e'+k};
function ticks(a,b,n=5){const s=(b-a)/n,m=pow(10,floor(log10(s))),r=s/m,st=(r<1.5?1:r<3.5?2:r<7.5?5:10)*m,o=[];for(let v=ceil(a/st-1e-9)*st;v<=b+st*1e-6;v+=st)o.push(abs(v)<st*1e-6?0:v);return o}
// Line/dot plot with a crosshair readout. S: [{x,y,n:name,c:index,dash,dots,line:false,bars,step}]
function plot(host,o){
  const W=max(300,host.clientWidth||680),H=o.h||max(230,min(340,W*.5)),L=54,R=o.end?96:14,T=12,B=40;
  const fx=o.lx?log10:v=>v,fy=o.ly?log10:v=>v;
  let xs=o.S.flatMap(s=>s.x).filter(isFinite),ys=o.S.flatMap(s=>s.y).filter(v=>isFinite(v)&&(!o.ly||v>0));
  let [x0,x1]=(o.x||[min(...xs),max(...xs)]).map(fx),[y0,y1]=(o.y||[min(...ys),max(...ys)]).map(fy);
  if(!o.y){const p=(y1-y0||1)*.06;y0-=p;y1+=p}
  const X=v=>L+(fx(v)-x0)/(x1-x0)*(W-L-R),Y=v=>H-B-(fy(v)-y0)/(y1-y0)*(H-T-B),id='c'+random().toString(36).slice(2);
  const tk=(a,b,lg,n)=>lg?range(floor(b+1e-9)-ceil(a-1e-9)+1,i=>pow(10,ceil(a-1e-9)+i)).filter((_,i,A)=>i%ceil(A.length/n)===0):ticks(a,b,n);
  let g='';
  if(!o.bare){for(const v of tk(y0,y1,o.ly,5))g+=`<line x1="${L}" x2="${W-R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L-8}" y="${Y(v)+4}" text-anchor="end">${o.ly?e10(v):f3(v)}</text>`;
  for(const v of tk(x0,x1,o.lx,W<420?4:7))g+=`<text x="${X(v)}" y="${H-B+18}" text-anchor="middle">${o.lx?e10(v):f3(v)}</text>`;
  g+=`<text x="${(L+W-R)/2}" y="${H-3}" text-anchor="middle">${o.xl||''}</text>`}
  g+=`<clipPath id="${id}"><rect x="${L-5}" y="${T-5}" width="${W-L-R+10}" height="${H-T-B+10}"/></clipPath><g clip-path="url(#${id})">${o.under?.(X,Y)||''}`;
  o.S.forEach((s,i)=>{const c=COL[s.c??i];const P=s.x.map((v,j)=>[X(v),Y(s.y[j])]).filter(p=>isFinite(p[0])&&isFinite(p[1])).map(p=>[p[0],max(-1e4,min(1e4,p[1]))]);
    if(s.bars)g+=P.map(p=>`<rect x="${p[0]-s.bars/2}" width="${s.bars}" y="${min(p[1],Y(0))}" height="${abs(p[1]-Y(0))}" fill="${c}"/>`).join('');
    else if(s.fill)g+=`<path d="M${P.map(p=>p.join()).join('L')}Z" fill="${c}" fill-opacity=".16"/>`;
    else{if(s.line!==false)g+=`<path d="M${P.map(p=>p[0].toFixed(1)+','+p[1].toFixed(1)).join('L')}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round"${s.dash?' stroke-dasharray="6 5"':''}/>`;
    if(s.dots)g+=P.map(p=>`<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="${c}" stroke="var(--card)" stroke-width="1.5"/>`).join('')}});
  g+=`</g>${o.over?.(X,Y)||''}<line class="ch" y1="${T}" y2="${H-B}" stroke="var(--soft)" visibility="hidden"/>`;
  const named=o.S.filter(s=>s.n),svg=document.createElementNS(NS,'svg');svg.setAttribute('viewBox',`0 0 ${W} ${H}`);svg.setAttribute('role','img');svg.setAttribute('aria-label',o.a||named.map(s=>s.n).join(', ')||o.xl||'Plot');svg.innerHTML=g;
  if(named.length>1){const k=document.createElement('div');k.className='key';k.innerHTML=o.S.map((s,i)=>s.n?`<span><i class="${s.line===false?'dot':s.dash?'dash':''}" style="--c:${COL[s.c??i]}"></i>${s.n}</span>`:'').join('');host.append(k)}
  if(o.yl){const p=document.createElement('div');p.className='key';p.textContent=o.yl;host.append(p)}
  host.append(svg);
  const tip=document.getElementById('tip'),ch=svg.querySelector('.ch');
  if(!o.bare){svg.onpointermove=e=>{const r=svg.getBoundingClientRect(),u=(e.clientX-r.left)*W/r.width;let rows=[],bx=null;
    named.concat(named.length?[]:o.S).forEach(s=>{let b=-1,d=1e9;s.x.forEach((v,i)=>{const q=abs(X(v)-u);if(q<d&&isFinite(s.y[i])){d=q;b=i}});if(b>=0&&d<40){bx??=s.x[b];rows.push((s.n?s.n+': ':'')+f3(s.y[b]))}});
    if(bx===null){tip.hidden=true;return}ch.setAttribute('x1',X(bx));ch.setAttribute('x2',X(bx));ch.setAttribute('visibility','visible');
    tip.textContent=`${o.xl||'x'} = ${f3(bx)}\n`+rows.join('\n');tip.hidden=false;tip.style.left=min(e.clientX+14,innerWidth-190)+'px';tip.style.top=e.clientY+14+'px'};
  svg.onpointerleave=()=>{tip.hidden=true;ch.setAttribute('visibility','hidden')}}
}
// Filled contour bands, light to dark in one hue family
const RAMP=[[253,238,232],[250,208,190],[243,166,144],[228,117,98],[198,66,84],[150,38,98],[98,26,86],[58,20,64]];
function field(host,a,nx,ny,o={}){
  const cv=host.tagName==='CANVAS'?host:document.createElement('canvas'),W=o.w||480,H=o.hh||round(W*(o.asp||(ny-1)/(nx-1)));cv.width=W;cv.height=H;
  if(cv!==host){cv.setAttribute('role','img');cv.setAttribute('aria-label',o.a||'Contour plot');if(o.mw)cv.style.maxWidth=o.mw+'px';host.append(cv)}
  let lo=o.lo??Infinity,hi=o.hi??-Infinity;if(o.lo==null)for(const v of a)if(isFinite(v)&&v<lo)lo=v;if(o.hi==null)for(const v of a)if(isFinite(v)&&v>hi)hi=v;
  const g=cv.getContext('2d'),im=g.createImageData(W,H),D=im.data,K=o.bands||16;
  for(let q=0;q<H;q++)for(let p=0;p<W;p++){const x=p/(W-1)*(nx-1),y=(1-q/(H-1))*(ny-1),i=min(nx-2,floor(x)),j=min(ny-2,floor(y)),u=x-i,v=y-j,k=j*nx+i;
    let z=(a[k]*(1-u)+a[k+1]*u)*(1-v)+(a[k+nx]*(1-u)+a[k+nx+1]*u)*v,m=(q*W+p)*4;
    if(!isFinite(z)){D[m+3]=0;continue}
    let t=max(0,min(.9999,(z-lo)/(hi-lo||1)));if(!o.smooth)t=floor(t*K)/(K-1);t*=RAMP.length-1;const b=min(RAMP.length-2,floor(t)),w=t-b;
    for(let c=0;c<3;c++)D[m+c]=RAMP[b][c]*(1-w)+RAMP[b+1][c]*w;D[m+3]=255}
  g.putImageData(im,0,0);
  if(cv!==host&&!o.nokey){const k=document.createElement('div');k.className='key';k.innerHTML=`<span>${f3(lo)}</span><span style="flex:0 1 160px;height:12px;align-self:center;background:linear-gradient(90deg,${RAMP.map(c=>`rgb(${c})`)})"></span><span>${f3(hi)}</span>${o.n?`<span>${o.n}</span>`:''}`;host.append(k)}
  return cv;
}
function lab(el){
  const d=LABS[el.dataset.lab];if(!d){el.remove();return}
  const p={},id='l-'+el.dataset.lab;
  el.innerHTML=`<h3>${d.t}</h3><p>${d.s}</p><div class="ctl">${d.c.map(c=>Array.isArray(c[2])?`<label for="${id}-${c[0]}">${c[1]}<select id="${id}-${c[0]}">${c[2].map((o,i)=>`<option value="${i}"${i===(c[3]||0)?' selected':''}>${o}</option>`).join('')}</select></label>`
    :`<label for="${id}-${c[0]}">${c[1]}: <b></b><input type="range" id="${id}-${c[0]}" min="${c[2]}" max="${c[3]}" step="${c[4]}" value="${c[5]}"></label>${c[7]?`<button type="button" class="play">Play</button>`:''}`).join('')}</div><div class="out-"></div><p class="say" aria-live="polite"></p>`;
  const host=el.querySelector('.out-'),say=el.querySelector('.say');
  const run=()=>{d.c.forEach(c=>{const i=el.querySelector(`#${id}-${c[0]}`);p[c[0]]=+i.value;if(!Array.isArray(c[2]))i.previousElementSibling.textContent=c[6]?c[6](+i.value):f3(+i.value)});
    host.replaceChildren();d.d(p,{plot:o=>plot(host,o),field:(a,nx,ny,o)=>field(host,a,nx,ny,o),say:h=>say.innerHTML=h,host})};
  let q=0;el.addEventListener('input',()=>{cancelAnimationFrame(q);q=requestAnimationFrame(run)});
  const b=el.querySelector('.play');if(b){const c=d.c.find(c=>c[7]),i=el.querySelector(`#${id}-${c[0]}`);let on=0;
    const stop=()=>{clearInterval(on);on=0;b.textContent='Play'};
    b.onclick=()=>{if(on)return stop();if(+i.value>=c[3])i.value=c[2];b.textContent='Pause';on=setInterval(()=>{if(!el.isConnected)return stop();i.value=+i.value+max(c[4],(c[3]-c[2])/120);run();if(+i.value>=c[3])stop()},50)}}
  run();let w=host.clientWidth;const ro=new ResizeObserver(()=>{if(abs(host.clientWidth-w)>8){w=host.clientWidth;run()}});ro.observe(host);
}
window.lab=lab;
const L=(k,o)=>LABS[k]=o,pw=v=>pow(10,v).toExponential(1);
// Tridiagonal solve
const tri=(a,b,c,d)=>{const n=b.length,C=[],D=[];for(let i=0;i<n;i++){const m=b[i]-(i?a[i]*C[i-1]:0);C[i]=c[i]/m;D[i]=(d[i]-(i?a[i]*D[i-1]:0))/m}for(let i=n-2;i>=0;i--)D[i]-=C[i]*D[i+1];return D};
Object.assign(window,{labKit:{plot,range,lin,tri,f3,pw,L,field,COL,RAMP}});

L('float',{t:'Truncation against rounding',s:'Error of the central difference for the derivative of sin x at x = 1. Move the step size and find the bottom of the valley.',c:[['h','Step h',-14,0,.1,-5,pw]],d(p,A){
  const E=h=>max(abs((sin(1+h)-sin(1-h))/(2*h)-cos(1)),1e-17),X=lin(-14,0,141).map(v=>pow(10,v)),h=pow(10,p.h);
  A.plot({lx:1,ly:1,y:[1e-13,1],xl:'step h',yl:'Error',S:[{n:'Measured error',x:X,y:X.map(E)},{n:'Truncation, h²/6 · cos 1',x:X,y:X.map(h=>h*h/6*cos(1)),dash:1,c:2},{n:'Rounding, about u/h',x:X,y:X.map(h=>1.1e-16/h),dash:1,c:3},{x:[h],y:[E(h)],dots:1,c:1}]});
  A.say(`At h = ${pw(p.h)} the error is <b>${E(h).toExponential(1)}</b>. ${p.h>-4.6?'Truncation dominates: a smaller step helps.':p.h<-5.6?'Rounding dominates: a smaller step makes it worse.':'This is close to the best this formula can do.'}`)}});
L('newton',{t:'Newton’s tangents',s:'Follow the tangent lines on f(x) = x³ − 2x − 2. Try starting near x = 0.8, where the slope almost vanishes.',c:[['x','Start x₀',-1.5,3,.01,2.6],['n','Steps',1,8,1,3]],d(p,A){
  const f=x=>x*x*x-2*x-2,g=x=>3*x*x-2;let x=p.x,P=[],R=[x];for(let i=0;i<p.n;i++){const n=x-f(x)/g(x);P.push([x,0],[x,f(x)],[n,0]);x=n;R.push(x)}
  const X=lin(-2,3,120);A.plot({x:[-2,3],y:[-6,16],xl:'x',S:[{n:'f(x)',x:X,y:X.map(f)},{x:[-2,3],y:[0,0],c:0,dash:1},{n:'Newton steps',x:P.map(v=>v[0]),y:P.map(v=>v[1]),c:1}]});
  const e=abs(x-1.7692923542386314);A.say(`Iterates: ${R.map(v=>+v.toFixed(5)).join(', ')}. ${e<1e-8?'Converged to the root 1.76929.':e>1?'Still far from the root 1.76929.':`Distance to the root: <b>${e.toExponential(1)}</b>.`}`)}});
L('condition',{t:'Nearly parallel lines',s:'Two equations are two lines and the solution is where they cross. Shrink the angle, then nudge one line slightly.',c:[['a','Angle between lines (degrees)',1,90,1,12],['d','Shift of one line',-.1,.1,.005,.05]],d(p,A){
  const t=p.a*PI/180,k=(1+cos(t))/sin(t),X=[-3,3],u=t/2,l=(s,d)=>X.map(x=>s*tan(u)*x+d/cos(u)),x=-p.d/2/sin(u);
  A.plot({x:[-3,3],y:[-1.6,1.6],xl:'x₁',yl:'x₂',S:[{n:'Equation 1',x:X,y:l(1,0)},{n:'Equation 2, shifted',x:X,y:l(-1,-p.d),c:1},{n:'Equation 2, original',x:X,y:l(-1,0),c:1,dash:1},{x:[0,x],y:[0,tan(u)*x],dots:1,line:false,c:2}]});
  A.say(`Condition number κ = <b>${k.toFixed(1)}</b>. A shift of ${abs(p.d)} moved the solution by <b>${hypot(x,tan(u)*x).toFixed(3)}</b>.`)}});
L('relax',{t:'What relaxation removes, and what it leaves',s:'The error in a 1D Poisson problem, starting from a smooth wave plus a jagged one. Sweep and watch which part goes.',c:[['m','Method',['Jacobi','Gauss–Seidel','SOR, optimal ω']],['k','Sweeps',0,60,1,4,,'play']],d(p,A){
  const N=48,x=lin(0,1,N+1),w=2/(1+sin(PI/N)),e0=x.map(v=>sin(PI*v)+.5*sin(20*PI*v));let e=[...e0];
  for(let s=0;s<p.k;s++){const o=[...e];for(let i=1;i<N;i++)e[i]=p.m===0?(o[i-1]+o[i+1])/2:(p.m===1?0:1-w)*e[i]+(p.m===1?1:w)*(e[i-1]+e[i+1])/2}
  A.plot({y:[-1.6,1.6],xl:'x',S:[{n:'Error at the start',x,y:e0,c:2},{n:`After ${p.k} sweeps`,x,y:e,c:1}]});A.say(`Largest error: <b>${f3(max(...e.map(abs)))}</b>.`)}});
L('cg',{t:'Zigzag or straight to the bottom',s:'Both methods minimise the same bowl. Stretch the bowl by raising the condition number.',c:[['k','Condition number κ',1,40,1,12],['n','Steepest descent steps',1,30,1,10]],d(p,A){
  const k=p.k,b=sqrt(k),go=cg=>{let x=[-3,3/k*1.2],P=[[...x]],d=null,r=[-x[0],-k*x[1]];for(let i=0;i<(cg?2:p.n);i++){const rr=r[0]**2+r[1]**2;if(rr<1e-20)break;if(!d||!cg)d=[...r];const a=(r[0]*d[0]+r[1]*d[1])/(d[0]**2+k*d[1]**2);x=[x[0]+a*d[0],x[1]+a*d[1]];P.push([...x]);const q=[-x[0],-k*x[1]],be=(q[0]**2+q[1]**2)/rr;r=q;if(cg)d=[r[0]+be*d[0],r[1]+be*d[1]]}return P};
  const S=go(0),C=go(1),m=max(.4,3.6/k*1.3),u=(X,Y)=>[.5,1,1.7,2.4,3.1].map(r=>`<ellipse cx="${X(0)}" cy="${Y(0)}" rx="${X(r)-X(0)}" ry="${Y(0)-Y(r/b)}" fill="none" stroke="var(--line)" stroke-width="1.5"/>`).join('');
  A.plot({x:[-3.4,1.5],y:[-m,m],xl:'x₁',yl:'x₂',under:u,S:[{n:'Steepest descent',x:S.map(v=>v[0]),y:S.map(v=>v[1]),dots:1,c:1},{n:'Conjugate gradients',x:C.map(v=>v[0]),y:C.map(v=>v[1]),dots:1,c:2}]});
  const z=S.at(-1);A.say(`After ${S.length-1} steps, steepest descent is <b>${f3(hypot(...z))}</b> from the minimum. Conjugate gradients arrives in 2.`)}});
L('fit',{t:'Fitting noisy data',s:'Twelve points from a smooth curve plus noise. Raise the degree and compare the fit at the points with the true curve between them.',c:[['d','Polynomial degree',0,11,1,3]],d(p,A){
  const n=12,x=lin(-1,1,n),z=[.12,-.2,.16,.05,-.18,.1,.2,-.12,-.06,.18,-.15,.08],f=v=>sin(2.6*v),y=x.map((v,i)=>f(v)+z[i]),Q=[],T=v=>range(p.d+1,k=>cos(k*Math.acos(max(-1,min(1,v)))));
  const M=x.map(T),q=[],c=[];for(let j=0;j<=p.d;j++){let v=M.map(r=>r[j]);q.forEach((u,i)=>{const s=v.reduce((a,b,m)=>a+b*u[m],0);v=v.map((b,m)=>b-s*u[m]);(Q[i]??=[])[j]=s});const s=hypot(...v);(Q[j]??=[])[j]=s;q.push(v.map(b=>b/s))}
  for(let j=p.d;j>=0;j--){let s=q[j].reduce((a,b,m)=>a+b*y[m],0);for(let k=j+1;k<=p.d;k++)s-=Q[j][k]*c[k];c[j]=s/Q[j][j]}
  const e=v=>T(v).reduce((a,b,i)=>a+b*c[i],0),X=lin(-1,1,200);A.plot({y:[-2,2],xl:'x',S:[{n:'True curve',x:X,y:X.map(f),dash:1,c:2},{n:'Fit',x:X,y:X.map(e),c:0},{n:'Data',x,y,dots:1,line:false,c:1}]});
  A.say(`Misfit at the data: <b>${sqrt(x.reduce((s,v,i)=>s+(e(v)-y[i])**2,0)/n).toFixed(3)}</b>. Largest distance from the true curve: <b>${max(...X.map(v=>abs(e(v)-f(v)))).toFixed(3)}</b>.`)}});
L('power',{t:'Power iteration turns a vector',s:'Each step multiplies by A and rescales. The vector swings towards the dominant eigenvector, faster when the second eigenvalue is smaller.',c:[['r','Second eigenvalue (first is 1)',.05,.98,.01,.7],['n','Steps',0,30,1,5,,'play']],d(p,A){
  const a=PI/6,b=a+PI*.42,th=0.0,R=[];let c1=sin(b-th)/sin(b-a),c2=sin(th-a)/sin(b-a);c1=.12;c2=1;const P=[];
  for(let i=0;i<=p.n;i++){const x=c1*cos(a)+c2*pow(p.r,i)*cos(b),y=c1*sin(a)+c2*pow(p.r,i)*sin(b),m=hypot(x,y);P.push([x/m,y/m])}
  const u=X=>'',S=[{n:'Dominant eigenvector',x:[0,1.15*cos(a)],y:[0,1.15*sin(a)],dash:1,c:2},{n:'Second eigenvector',x:[0,1.15*cos(b)],y:[0,1.15*sin(b)],dash:1,c:3},{n:'Iterates',x:P.map(v=>v[0]),y:P.map(v=>v[1]),dots:1,line:false,c:0},{n:'Current vector',x:[0,P.at(-1)[0]],y:[0,P.at(-1)[1]],c:1}];
  A.plot({x:[-.9,1.9],y:[-.1,1.3],xl:'x₁',yl:'x₂',S});const g=abs(atan2(P.at(-1)[1],P.at(-1)[0])-a)*180/PI;A.say(`Angle to the dominant eigenvector after ${p.n} steps: <b>${f3(g)}°</b>.`)}});
L('runge',{t:'Runge’s phenomenon',s:'Interpolate 1/(1 + 25x²) with more and more nodes. Then switch the node type.',c:[['m','Nodes',['Equally spaced','Chebyshev']],['n','Number of nodes',3,31,1,11]],d(p,A){
  const f=x=>1/(1+25*x*x),n=p.n,x=p.m?range(n,i=>cos((2*i+1)*PI/(2*n))):lin(-1,1,n),w=x.map((a,i)=>1/x.reduce((s,b,j)=>j===i?s:s*(a-b)*2,1)),y=x.map(f);
  const P=t=>{let a=0,b=0;for(let i=0;i<n;i++){if(abs(t-x[i])<1e-14)return y[i];const q=w[i]/(t-x[i]);a+=q*y[i];b+=q}return a/b},X=lin(-1,1,401);
  A.plot({y:[-1,2],xl:'x',S:[{n:'Function',x:X,y:X.map(f),dash:1,c:2},{n:'Interpolant',x:X,y:X.map(P)},{x,y,dots:1,line:false,c:1}]});A.say(`Largest error: <b>${f3(max(...X.map(t=>abs(P(t)-f(t)))))}</b>.`)}});
L('gibbs',{t:'Adding harmonics',s:'Partial Fourier sums of three waves. The smoother the wave, the fewer terms it needs.',c:[['m','Wave',['Square (jump)','Triangle (corner)','Smooth']],['n','Harmonics',1,50,1,7,,'play']],d(p,A){
  const F=[x=>x>0?1:-1,x=>2/PI*Math.asin(sin(x)),x=>exp(sin(x))*sin(x)/2][p.m],N=512,G=range(N,i=>-PI+2*PI*(i+.5)/N),a=[],b=[];for(let k=0;k<=p.n;k++){a[k]=b[k]=0;for(const g of G){a[k]+=F(g)*cos(k*g)*2/N;b[k]+=F(g)*sin(k*g)*2/N}}
  const X=lin(-PI,PI,600),Y=X.map(x=>{let s=a[0]/2;for(let k=1;k<=p.n;k++)s+=a[k]*cos(k*x)+b[k]*sin(k*x);return s});
  A.plot({y:[-1.5,1.5],xl:'x',S:[{n:'Wave',x:X,y:X.map(F),dash:1,c:2},{n:'Partial sum',x:X,y:Y}]});A.say(p.m===0?`Peak value <b>${max(...Y).toFixed(3)}</b>. The overshoot narrows but stays near 0.18 above 1.`:`Largest error: <b>${f3(max(...X.map((x,i)=>abs(Y[i]-F(x)))))}</b>.`)}});
L('order',{t:'Reading the order from a slope',s:'Error against step size on log scales. The slope is the order. Watch rounding take over at the left.',c:[['f','Function',['sin x at x = 1','exp x at x = 1','1/x at x = 1']],['h','Step h',-6,-.3,.1,-1,pw]],d(p,A){
  const f=[sin,exp,x=>1/x][p.f],d=[cos(1),Math.E,-1][p.f],D=[h=>(f(1+h)-f(1))/h,h=>(f(1+h)-f(1-h))/2/h,h=>(-f(1+2*h)+8*f(1+h)-8*f(1-h)+f(1-2*h))/12/h],X=lin(-6,-.4,80).map(v=>pow(10,v)),h=pow(10,p.h),E=(g,h)=>max(abs(g(h)-d),1e-16);
  A.plot({lx:1,ly:1,y:[1e-14,10],xl:'step h',yl:'Error',S:D.map((g,i)=>({n:['Forward, order 1','Central, order 2','Five-point, order 4'][i],x:X,y:X.map(v=>E(g,v))})).concat({x:[h,h,h],y:D.map(g=>E(g,h)),dots:1,line:false,c:3})});
  A.say(`Error ratio when h is halved from ${pw(p.h)}: ${D.map((g,i)=>`${['forward','central','five-point'][i]} <b>${(E(g,h)/E(g,h/2)).toFixed(1)}</b>`).join(', ')}.`)}});
L('quad',{t:'Panels under a curve',s:'Compare the area captured by three rules on the same number of panels.',c:[['m','Rule',['Trapezoid','Midpoint','Simpson'],0],['n','Panels',2,24,2,4]],d(p,A){
  const f=x=>1+.8*sin(3*x)*exp(-.3*x)+.15*x,a=0,b=4,h=(b-a)/p.n,X=lin(a,b,300);let I=0,P=[[a,0]];const S=(n,r)=>{const k=(b-a)/n;let s=0;for(let i=0;i<n;i++){const l=a+i*k;s+=r===0?k*(f(l)+f(l+k))/2:k*f(l+k/2)}return s};
  if(p.m===2){const T=S(p.n,0),T2=S(p.n/2,0);I=(4*T-T2)/3;for(let i=0;i<p.n;i+=2){const l=a+i*h,y=[f(l),f(l+h),f(l+2*h)];for(const u of lin(0,2,20))P.push([l+u*h,y[0]*(u-1)*(u-2)/2-y[1]*u*(u-2)+y[2]*u*(u-1)/2])}}
  else{I=S(p.n,p.m);for(let i=0;i<p.n;i++){const l=a+i*h;p.m?P.push([l,f(l+h/2)],[l+h,f(l+h/2)]):P.push([l,f(l)],[l+h,f(l+h)])}}P.push([b,0]);
  const ex=(4*S(4000,0)-S(2000,0))/3;A.plot({y:[0,2.4],xl:'x',S:[{x:P.map(v=>v[0]),y:P.map(v=>v[1]),fill:1,c:1},{n:'Rule',x:P.slice(1,-1).map(v=>v[0]),y:P.slice(1,-1).map(v=>v[1]),c:1},{n:'Function',x:X,y:X.map(f),c:0}]});A.say(`Estimate <b>${I.toFixed(5)}</b>, exact ${ex.toFixed(5)}, error <b>${f3(abs(I-ex))}</b>.`)}});
L('descent',{t:'Three ways downhill',s:'Minimise Rosenbrock’s curved valley, (1 − x)² + 20(y − x²)², from the same start.',c:[['m','Method',['Gradient descent, line search','Newton, line search','BFGS'],0],['n','Steps',1,60,1,12,,'play']],d(p,A){
  const F=([x,y])=>(1-x)**2+20*(y-x*x)**2,G=([x,y])=>[-2*(1-x)-80*x*(y-x*x),40*(y-x*x)];let x=[-1.2,1],P=[[...x]],B=[[1,0],[0,1]];
  for(let i=0;i<p.n;i++){const g=G(x);if(hypot(...g)<1e-9)break;let s;if(p.m===0)s=[-g[0],-g[1]];else if(p.m===1){const a=2-80*(x[1]-3*x[0]**2),b=-80*x[0],c=40,D=a*c-b*b;s=D>0?[-(c*g[0]-b*g[1])/D,-(a*g[1]-b*g[0])/D]:[-g[0],-g[1]]}else s=[-(B[0][0]*g[0]+B[0][1]*g[1]),-(B[1][0]*g[0]+B[1][1]*g[1])];
    let t=1,m=g[0]*s[0]+g[1]*s[1];while(F([x[0]+t*s[0],x[1]+t*s[1]])>F(x)+1e-4*t*m&&t>1e-12)t/=2;const n=[x[0]+t*s[0],x[1]+t*s[1]];
    if(p.m===2){const h=G(n),y=[h[0]-g[0],h[1]-g[1]],d=[n[0]-x[0],n[1]-x[1]],r=y[0]*d[0]+y[1]*d[1];if(r>1e-14){const By=[B[0][0]*y[0]+B[0][1]*y[1],B[1][0]*y[0]+B[1][1]*y[1]],q=1+(y[0]*By[0]+y[1]*By[1])/r;B=[0,1].map(i=>[0,1].map(j=>B[i][j]+q*d[i]*d[j]/r-(By[i]*d[j]+d[i]*By[j])/r))}}x=n;P.push([...n])}
  const lv=[.5,2,5,12,30].map(c=>{const X=lin(1-sqrt(c),1+sqrt(c),90),q=v=>sqrt(max(0,(c-(1-v)**2)/20));return[...X.map(v=>[v,v*v+q(v)]),...X.reverse().map(v=>[v,v*v-q(v)])]});
  A.plot({x:[-1.7,1.6],y:[-.6,2.4],xl:'x',yl:'y',under:(X,Y)=>lv.map(c=>`<path d="M${c.map(v=>X(v[0])+','+Y(v[1])).join('L')}Z" fill="none" stroke="var(--line)" stroke-width="1.5"/>`).join(''),S:[{x:P.map(v=>v[0]),y:P.map(v=>v[1]),dots:1,c:1},{x:[1],y:[1],dots:1,c:2}]});
  A.say(`After ${P.length-1} steps the point is <b>${f3(hypot(x[0]-1,x[1]-1))}</b> from the minimum at (1, 1).`)}});
L('ode',{t:'Same step, four methods',s:'A swinging oscillator, x″ = −x, for six periods. Raise the step and see who gains energy, who loses it and who keeps it.',c:[['m','Method',['Euler','Heun','RK4','Verlet (symplectic)'],1],['h','Step h',.05,1.2,.05,.4]],d(p,A){
  let y=[1,0],t=0,X=[0],Y=[1],h=p.h,f=y=>[y[1],-y[0]],ad=(y,k,s)=>[y[0]+s*k[0],y[1]+s*k[1]];while(t<12*PI){const k=f(y);if(p.m===0)y=ad(y,k,h);else if(p.m===1){const q=f(ad(y,k,h));y=[y[0]+h/2*(k[0]+q[0]),y[1]+h/2*(k[1]+q[1])]}else if(p.m===2){const a=f(ad(y,k,h/2)),b=f(ad(y,a,h/2)),c=f(ad(y,b,h));y=[0,1].map(i=>y[i]+h/6*(k[i]+2*a[i]+2*b[i]+c[i]))}else{const v=y[1]-h/2*y[0],x=y[0]+h*v;y=[x,v-h/2*x]}t+=h;X.push(t);Y.push(y[0])}
  const Z=lin(0,12*PI,400);A.plot({y:[-3,3],x:[0,12*PI],xl:'time',S:[{n:'Exact',x:Z,y:Z.map(cos),dash:1,c:2},{n:['Euler','Heun','RK4','Verlet'][p.m],x:X,y:Y}]});A.say(`Energy at the end, relative to the start: <b>${f3((y[0]**2+y[1]**2))}</b>. A perfect method gives 1.`)}});
L('stability',{t:'Stability regions',s:'The shaded set is where |R(z)| < 1. The dot is z = hλ for your problem. Keep it in the shade.',c:[['m','Method',['Explicit Euler','Heun','RK4','Backward Euler','Trapezoid'],2],['r','Real part of hλ',-6,1,.05,-2.2],['i','Imaginary part of hλ',0,4,.05,.8]],d(p,A){
  const R=(x,y)=>{const mul=(a,b)=>[a[0]*b[0]-a[1]*b[1],a[0]*b[1]+a[1]*b[0]],z=[x,y],z2=mul(z,z),z3=mul(z2,z),z4=mul(z3,z);if(p.m<3){let a=[1+x,y];if(p.m>0)a=[a[0]+z2[0]/2,a[1]+z2[1]/2];if(p.m>1)a=[a[0]+z3[0]/6+z4[0]/24,a[1]+z3[1]/6+z4[1]/24];return hypot(...a)}return p.m===3?1/hypot(1-x,y):hypot(1+x/2,y/2)/hypot(1-x/2,y/2)};
  const u=(X,Y)=>{let s='';const d=.05;for(let y=-4;y<4;y+=d){let a=null;for(let x=-6;x<=3+d;x+=d){const i=R(x+d/2,y+d/2)<1&&x<3;if(i&&a===null)a=x;if(!i&&a!==null){s+=`M${X(a)},${Y(y)}H${X(x)}V${Y(y+d)}H${X(a)}Z`;a=null}}}return`<path d="${s}" fill="var(--s1)" fill-opacity=".28"/>`};
  A.plot({x:[-6,3],y:[-4,4],xl:'Re(hλ)',yl:'Im(hλ)',under:u,S:[{x:[0,0],y:[-4,4],c:0},{x:[p.r,p.r],y:[p.i,-p.i],dots:1,line:false,c:1}]});const v=R(p.r,p.i);A.say(`|R| = <b>${v.toFixed(3)}</b>: each step ${v<1?'shrinks':'grows'} this component.${p.r>0&&v<1?' But the true solution grows here, so the damping is false.':''}`)}});
L('shoot',{t:'Aim, fire, correct',s:'A ball is thrown from (0, 0) with air drag and must pass x = 30 m at height 5 m. Find the angle by hand, as the secant method would.',c:[['a','Launch angle (degrees)',5,80,.5,30],['v','Speed (m/s)',18,35,1,24]],d(p,A){
  const k=.012,a=p.a*PI/180;let s=[0,0,p.v*cos(a),p.v*sin(a)],X=[0],Y=[0],h=.01;while(s[0]<30&&s[1]>-6){const q=hypot(s[2],s[3]);s=[s[0]+h*s[2],s[1]+h*s[3],s[2]-h*k*q*s[2],s[3]-h*(9.81+k*q*s[3])];X.push(s[0]);Y.push(s[1])}
  A.plot({x:[0,32],y:[-6,26],xl:'distance (m)',yl:'Height (m)',S:[{n:'Flight',x:X,y:Y},{n:'Target',x:[30],y:[5],dots:1,line:false,c:1}]});const m=s[1]-5;A.say(s[0]<29.9?'Falls short of the target.':abs(m)<.15?'<b>Hit.</b> There is a second angle that works too. A nonlinear problem can have two solutions.':`Misses by <b>${abs(m).toFixed(2)} m</b> ${m>0?'above':'below'}.`)}});
L('vonneumann',{t:'Amplification of every wave',s:'|g| for each wave on the grid, from long waves at the left to the sawtooth at π. Any point above 1 means blow-up.',c:[['m','Scheme',['Heat, FTCS','Heat, Crank–Nicolson','Heat, BTCS','Advection, upwind','Advection, Lax–Wendroff','Advection, centred'],0],['r','r for heat, or Courant number',.05,1.5,.01,.6]],d(p,A){
  const r=p.r,T=lin(0,PI,150),g=T.map(t=>{const s=sin(t/2)**2;return[()=>abs(1-4*r*s),()=>abs((1-2*r*s)/(1+2*r*s)),()=>1/(1+4*r*s),()=>hypot(1-r*(1-cos(t)),r*sin(t)),()=>hypot(1-r*r*(1-cos(t)),r*sin(t)),()=>hypot(1,r*sin(t))][p.m]()}),m=max(...g);
  A.plot({y:[0,max(1.6,min(5,m*1.05))],xl:'θ = wavenumber × spacing',yl:'|g|',S:[{n:'Limit',x:[0,PI],y:[1,1],dash:1,c:2},{n:'|g(θ)|',x:T,y:g,c:m>1.0001?1:0}]});A.say(m>1.0001?`<b>Unstable.</b> The worst wave grows ${m.toFixed(3)} times per step, or ${f3(pow(m,50))} times in 50 steps.`:`<b>Stable.</b> No wave grows.`)}});
L('heat',{t:'A hot spot cooling',s:'Raise r past 0.5 with the explicit scheme. Then try the implicit ones at the same r.',c:[['m','Scheme',['FTCS (explicit)','BTCS (implicit)','Crank–Nicolson']],['r','r = αΔt/Δx²',.1,3,.01,.45],['n','Time steps',0,120,1,20,,'play']],d(p,A){
  const N=40,x=lin(0,1,N+1);let u=x.map(v=>v>.4&&v<.6?1:0);const u0=[...u],r=p.r,th=[0,1,.5][p.m];for(let k=0;k<p.n;k++){const q=range(N-1,i=>u[i+1]+(1-th)*r*(u[i]-2*u[i+1]+u[i+2])),v=th?tri(q.map(()=>-th*r),q.map(()=>1+2*th*r),q.map(()=>-th*r),q):q;u=[0,...v,0]}
  A.plot({y:[-.5,1.3],xl:'x',yl:'Temperature',S:[{n:'Start',x,y:u0,dash:1,c:2},{n:`After ${p.n} steps`,x,y:u,c:0,dots:N<60}]});const m=max(...u.map(abs));A.say(m>1.01?`<b>Blown up:</b> largest value ${f3(m)}.`:min(...u)<-.001?`Bounded, but it has negative values (lowest <b>${min(...u).toFixed(3)}</b>), which no real cooling gives.`:`Largest value <b>${m.toFixed(3)}</b>. Everything stays between 0 and 1.`)}});
L('laplace',{t:'Relaxing towards a steady state',s:'A plate with two heated edges, the other two at 0, starting cold. Each sweep replaces every point by the average of its neighbours.',c:[['t','Top edge',0,100,1,100],['l','Left edge',0,100,1,40],['n','Gauss–Seidel sweeps',0,400,2,60,,'play']],d(p,A){
  const N=33,a=new Float64Array(N*N);for(let i=0;i<N;i++){a[(N-1)*N+i]=p.t;a[i*N]=i===N-1?(p.t+p.l)/2:p.l}for(let k=0;k<p.n;k++)for(let j=1;j<N-1;j++)for(let i=1;i<N-1;i++){const m=j*N+i;a[m]=(a[m-1]+a[m+1]+a[m-N]+a[m+N])/4}
  let r=0;for(let j=1;j<N-1;j++)for(let i=1;i<N-1;i++){const m=j*N+i;r=max(r,abs(4*a[m]-a[m-1]-a[m+1]-a[m-N]-a[m+N]))}A.field(a,N,N,{lo:0,hi:100,bands:21,w:420,mw:420,n:'temperature'});A.say(`Centre <b>${a[(N*N-1)/2].toFixed(2)}</b>. The exact value is a quarter of the edge sum, ${((p.t+p.l)/4).toFixed(2)}. Largest residual ${f3(r)}.`)}});
L('advect',{t:'Carrying a shape once around',s:'A block and a smooth hump travel around a periodic domain. With a perfect scheme they come back unchanged.',c:[['m','Scheme',['Upwind','Lax–Friedrichs','Lax–Wendroff','Van Leer limited'],0],['v','Courant number ν',.1,1.1,.05,.8],['n','Distance travelled',0,2,.02,1,,'play']],d(p,A){
  const N=120,x=range(N,i=>(i+.5)/N),f=s=>{s=((s%1)+1)%1;return s>.1&&s<.3?1:exp(-300*(s-.65)**2)},v=p.v;let u=x.map(f);const K=round(p.n*N/v),at=(u,i)=>u[(i+N)%N],phi=r=>(r+abs(r))/(1+abs(r));
  for(let k=0;k<K;k++)u=u.map((c,i)=>{const l=at(u,i-1),r=at(u,i+1);if(p.m===0)return c-v*(c-l);if(p.m===1)return(l+r)/2-v/2*(r-l);if(p.m===2)return c-v/2*(r-l)+v*v/2*(r-2*c+l);const F=j=>{const a=at(u,j-1),b=at(u,j),d=at(u,j+1)-b;return b+(1-v)/2*(d?phi((b-a)/d)*d:0)};return c-v*(F(i)-F(i-1))});
  A.plot({y:[-.5,1.5],xl:'x',S:[{n:'Exact',x,y:x.map(s=>f(s-K*v/N)),dash:1,c:2},{n:'Computed',x,y:u}]});const m=max(...u.map(abs));A.say(m>3?'<b>Unstable:</b> ν is above 1.':`Peak <b>${max(...u).toFixed(3)}</b>, lowest <b>${min(...u).toFixed(3)}</b>. The exact range is 0 to 1.`)}});

// Home page picture: lid-driven cavity, streamfunction and vorticity, explicit upwind-free centred scheme
window.heroFlow=cv=>{
  if(!cv)return;const nx=97,ny=55,h=1/(ny-1),Re=400,s=new Float64Array(nx*ny),w=new Float64Array(nx*ny),q=new Float64Array(nx*ny),sp=new Float64Array(nx*ny),dt=.2*h*h*Re/1;
  const DT=min(dt,.35*h),om=1.88;
  const step=()=>{for(let i=0;i<nx;i++){w[i]=-2*s[nx+i]/h/h;const t=(ny-1)*nx+i;w[t]=-2*(s[t-nx]+h)/h/h}for(let j=1;j<ny-1;j++){w[j*nx]=-2*s[j*nx+1]/h/h;w[j*nx+nx-1]=-2*s[j*nx+nx-2]/h/h}
    for(let j=1;j<ny-1;j++)for(let i=1;i<nx-1;i++){const k=j*nx+i,u=(s[k+nx]-s[k-nx])/2/h,v=-(s[k+1]-s[k-1])/2/h;q[k]=w[k]+DT*(-(u*(w[k+1]-w[k-1])+v*(w[k+nx]-w[k-nx]))/2/h+(w[k+1]+w[k-1]+w[k+nx]+w[k-nx]-4*w[k])/h/h/Re)}
    for(let j=1;j<ny-1;j++)for(let i=1;i<nx-1;i++)w[j*nx+i]=q[j*nx+i];
    for(let g=0;g<6;g++)for(let j=1;j<ny-1;j++)for(let i=1;i<nx-1;i++){const k=j*nx+i;s[k]+=om*((s[k+1]+s[k-1]+s[k+nx]+s[k-nx]+h*h*w[k])/4-s[k])}};
  const draw=()=>{for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){const k=j*nx+i;sp[k]=j===ny-1?1:i===0||j===0||i===nx-1?0:hypot((s[k+nx]-s[k-nx])/2/h,(s[k+1]-s[k-1])/2/h)}field(cv,sp,nx,ny,{w:720,hh:400,lo:0,hi:.7,bands:15})};
  if(matchMedia('(prefers-reduced-motion:reduce)').matches){for(let i=0;i<2500;i++)step();return draw()}
  for(let i=0;i<500;i++)step();draw();let n=0;const go=()=>{if(!cv.isConnected||n++>420)return;for(let i=0;i<6;i++)step();if(n%2===0)draw();requestAnimationFrame(go)};go();
};
}
