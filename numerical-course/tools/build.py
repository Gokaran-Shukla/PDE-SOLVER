"""Build the course: run every code sample, compute every number, write site/ch/*.json.
Usage: python tools/build.py [chapter-id ...]"""
import warnings; warnings.simplefilter("ignore")
import sys,re,io,json,html,contextlib,pathlib,subprocess,traceback
from markdown_it import MarkdownIt
R=pathlib.Path(__file__).resolve().parent.parent
md=MarkdownIt('commonmark',{'html':True}).enable('table')
PARTS=['Foundations of computation','Approximation and calculus','Ordinary differential equations','Finite difference methods','Finite volume methods and CFD','Finite element methods','Other ways to discretise','Large scale and trust']
def tab(head,rows,fmts=None):
    out=['|'+'|'.join(head)+'|','|'+'|'.join(['---:']*len(head))+'|']
    for r in rows:
        out.append('|'+'|'.join((format(v,f) if f and not isinstance(v,str) else str(v)) for v,f in zip(r,fmts or ['']*len(r)))+'|')
    return '\n'.join(out)
def sci(x,d=3):
    if x==0: return '0'
    m,e=f'{x:.{d}e}'.split('e'); return m+r'\times10^{'+str(int(e))+'}'
maths=[]
def render(s,ns,where):
    def ev(m):
        e=m.group(1); f=''
        k=re.match(r'^(.*?)::([^:]*)$',e,re.S)
        if k: e,f=k.groups()
        v=eval(e,ns)
        return format(v,f) if f else str(v)
    s=re.sub(r'«(.+?)»',ev,s,flags=re.S)
    keep=[]
    def stash(h): keep.append(h); return f'\x02{len(keep)-1}\x03'
    def code(m):
        lang,c=m.group(1),m.group(2)
        out=ns['__out__'].get(c,'')
        h=f'<figure class="code{" py" if lang=="python" else ""}"><div class="codebar"><span>{"Python" if lang=="python" else "Algorithm"}</span><button class="copy">Copy</button></div><pre><code>{html.escape(c.rstrip())}</code></pre>'
        if out: h+=f'<div class="codebar"><span>Output</span></div><pre class="out">{html.escape(out.rstrip())}</pre>'
        return '\n\n'+stash(h+'</figure>')+'\n\n'
    s=re.sub(r'^```(\w*)\n(.*?)^```\s*$',code,s,flags=re.S|re.M)
    def mm(d):
        def f(m):
            t=m.group(1).strip(); maths.append((where,t,d))
            h=f'<span class="m{" d" if d else ""}">{html.escape(t)}</span>'
            return ('\n\n'+stash(f'<div class="eq">{h}</div>')+'\n\n') if d else stash(h)
        return f
    s=re.sub(r'\$\$(.+?)\$\$',mm(1),s,flags=re.S)
    s=re.sub(r'(?<!\\)\$([^$\n]+?)\$',mm(0),s)
    s=s.replace('\\$','$')
    s=re.sub(r'\{\{lab:([\w-]+)\}\}',lambda m:stash(f'<div class="lab" data-lab="{m.group(1)}"></div>'),s)
    h=md.render(s)
    h=re.sub(r'<p>(\x02\d+\x03)</p>',lambda m:m.group(1) if keep[int(m.group(1)[1:-1])].startswith(('<div','<figure')) else m.group(0),h)
    h=h.replace('<table>','<div class="scroll"><table>').replace('</table>','</table></div>')
    return re.sub(r'\x02(\d+)\x03',lambda m:keep[int(m.group(1))],h)
def inline(s,ns,w):
    h=render(s.strip(),ns,w).strip()
    return h[3:-4] if h.startswith('<p>') and h.count('<p>')==1 and h.endswith('</p>') else h
def build(p):
    raw=p.read_text(); head,*blocks=re.split(r'^===',raw,flags=re.M)
    C=dict(l.split(': ',1) for l in head.strip().splitlines())
    ns={'__name__':'__main__','tab':tab,'sci':sci,'__out__':{}}
    for c in re.findall(r'^```python\n(.*?)^```\s*$',raw,flags=re.S|re.M):
        b=io.StringIO()
        with contextlib.redirect_stdout(b): exec(c,ns)
        ns['__out__'][c]=b.getvalue()
    for b in blocks:
        if b.startswith('py\n'): exec(b[3:],ns)
    ns['tab']=tab; ns['sci']=sci
    runs=re.split(r'^@@\n',(R/'src/run'/(p.name[:2]+'.txt')).read_text(),flags=re.M)[1:]
    o={'id':C['id'],'title':C['title'],'part':int(C['part']),'time':int(C['time']),'goals':[inline(g,ns,C['id']) for g in C['goals'].split(' | ')],'books':C['books'].split(),'text':[],'problems':[],'quizzes':[]}
    outputs=[]
    for r in runs:                      # the runnable solution of each problem, on its own
        out=io.StringIO()
        with contextlib.redirect_stdout(out): exec(r.replace('#---\n',''),{'__name__':'__main__','plot':lambda *a,**k:None,'image':lambda *a,**k:None})
        assert out.getvalue() and r.count('#---\n')==1,(p.name,r[:80])
        given,solve=r.split('#---\n'); outputs.append({'s':given.rstrip()+'\n\n# Your solution\n','c':(given+solve).rstrip()})
    for b in blocks:
        kind,_,body=b.partition('\n'); kind,_,name=kind.strip().partition(' '); w=C['id']+'/'+kind+'/'+name
        if kind=='text':
            for sec in re.split(r'^## ',body,flags=re.M):
                if not sec.strip(): continue
                t,_,x=sec.partition('\n'); o['text'].append({'t':t.strip(),'h':render(x,ns,w)})
        elif kind=='problem':
            q,a=re.split(r'^---$',body,maxsplit=1,flags=re.M); o['problems'].append({'t':name,'q':render(q,ns,w),'a':render(a,ns,w),'run':outputs[len(o['problems'])]})
        elif kind=='quiz':
            Q=[]
            for it in re.split(r'^Q ',body,flags=re.M)[1:]:
                L=re.split(r'^(?=[+\-=E] )',it,flags=re.M); q={'q':inline(L[0],ns,w)}
                for l in L[1:]:
                    k,v=l[0],l[2:].strip()
                    if k in '+-':
                        q.setdefault('o',[]).append(inline(v,ns,w))
                        if k=='+': q['c']=len(q['o'])-1
                    elif k=='=':
                        a=[s.strip() for s in v.split(';')]; val=float(eval(a[0],ns)); q['n']=float(f'{val:.8g}'); q['tol']=float(a[1]) if len(a)>1 else .01; q['show']=a[2] if len(a)>2 else '.4g'
                        q['show']=format(val,q['show'])
                    else: q['e']=inline(v,ns,w)
                assert 'e' in q and (('o' in q and 'c' in q and len(q['o'])>=3) or 'n' in q),(w,q)
                Q.append(q)
            o['quizzes'].append({'t':name,'q':Q})
    assert o['problems'] and len(o['quizzes'])>=2,p
    assert all(k in BK for k in o['books']),[k for k in o['books'] if k not in BK]
    return o
BK={};topic=''
for l in (R/'src/books.txt').read_text().splitlines():
    if l.startswith('#'): topic=l[2:]
    elif l: k,a,t,u=l.split('|'); BK[k]={'a':a,'t':t,'s':topic,'c':[],'u':u.removeprefix('review '),'r':int(u.startswith('review '))}
if __name__=='__main__':
    only=sys.argv[1:]; idx=[]; bad=0
    for p in sorted((R/'src/chapters').glob('*.txt')):
        if only and not any(o in p.name for o in only): continue
        try: c=build(p)
        except Exception: print('FAIL',p.name); traceback.print_exc(limit=-3); bad+=1; continue
        (R/'site/ch'/(c['id']+'.json')).write_text(json.dumps(c,ensure_ascii=False,indent=0))
        for k in c['books']: BK[k]['c'].append(c['id'])
        words=len(re.sub('<[^>]+>',' ',' '.join(s['h'] for s in c['text'])).split())
        n=sum(len(q['q']) for q in c['quizzes'])
        idx.append({k:c[k] for k in('id','title','part','time')}|{'sec':[s['t'] for s in c['text']],'np':len(c['problems']),'nq':n,'nz':len(c['quizzes'])})
        print(p.name,words,'words',len(c['problems']),'problems',n,'questions')
    if not only and not bad: (R/'site/index.json').write_text(json.dumps({'parts':PARTS,'ch':idx,'books':list(BK.values())},ensure_ascii=False,indent=0)); print(len(idx),'chapters',sum(i['np'] for i in idx),'problems',sum(i['nq'] for i in idx),'questions; unused books:',[b['t'] for b in BK.values() if not b['c']])
    (R/'tools/math.json').write_text(json.dumps(maths))
    r=subprocess.run(['node','-e','''const k=require("katex");let b=0;for(const[w,t,d]of JSON.parse(require("fs").readFileSync("math.json")))try{k.renderToString(t,{displayMode:!!d,throwOnError:true,strict:"error"})}catch(e){b++;console.log(w,"|",t.slice(0,90),"|",e.message.slice(0,120))}console.log("math errors",b)'''],cwd=R/'tools',capture_output=True,text=True); print(r.stdout[-3000:],r.stderr[-500:])
    sys.exit(bad)
