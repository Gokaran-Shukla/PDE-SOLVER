// Python in the browser. Loads Pyodide from py/, then NumPy, SciPy and SymPy when the code needs them.
// Messages in: {id, code}. Messages out: {id, load|out|chart|image|done}.
const base=self.location.href.replace(/[^/]*$/,'')+'py/';
let py,now=0,sizes,chain;const have={};
const say=m=>postMessage({id:now,...m});
let want=0,got=0;
const need=n=>{want+=sizes[n]};
const load=async(f,as)=>{const r=await fetch(base+f);if(!r.ok)throw Error(`${f} did not load (${r.status})`);
  const d=r.body.getReader(),L=[];let n=0;for(;;){const{done,value}=await d.read();if(done)break;L.push(value);n+=value.length;got+=value.length;say({load:Math.min(.99,got/want)})}
  const a=new Uint8Array(n);let o=0;for(const c of L){a.set(c,o);o+=c.length}return as==='json'?JSON.parse(new TextDecoder().decode(a)):a};

// Python reads its standard library from a zip file, so build an uncompressed one in memory
function zip(files){
  const T=new Uint32Array(256).map((_,n)=>{for(let k=0;k<8;k++)n=n&1?0xEDB88320^(n>>>1):n>>>1;return n}),E=new TextEncoder(),parts=[],dir=[];let at=0;
  const head=(sig,b)=>{const v=new DataView(new ArrayBuffer(b.reduce((s,x)=>s+x[1],4)));let o=4;v.setUint32(0,sig,true);for(const[x,w]of b){w===2?v.setUint16(o,x,true):v.setUint32(o,x,true);o+=w}return new Uint8Array(v.buffer)};
  for(const[name,s]of Object.entries(files)){const n=E.encode(name),d=E.encode(s);let c=~0;for(let i=0;i<d.length;i++)c=T[(c^d[i])&255]^(c>>>8);c=~c>>>0;
    const m=[[20,2],[0,2],[0,2],[0,2],[0x21,2],[c,4],[d.length,4],[d.length,4],[n.length,2],[0,2]];
    dir.push(head(0x02014b50,[[20,2],...m,[0,2],[0,2],[0,2],[0,4],[at,4]]),n);const h=head(0x04034b50,m);parts.push(h,n,d);at+=h.length+n.length+d.length}
  const size=dir.reduce((s,x)=>s+x.length,0),k=Object.keys(files).length;
  return new Blob([...parts,...dir,head(0x06054b50,[[0,2],[0,2],[k,2],[k,2],[size,4],[at,4],[0,2]])]);
}
async function add(name){
  if(have[name])return;
  const m=await load(name+'.json','json'),root=py.runPython('import site; site.getsitepackages()[0]')+'/',dirs=new Set;
  const put=(f,d)=>{const p=root+f,k=p.slice(0,p.lastIndexOf('/'));if(!dirs.has(k)){py.FS.mkdirTree(k);dirs.add(k)}py.FS.writeFile(p,d)};
  const N=Object.entries(m.native);if(N.length){const b=await load(name+'.wasm');for(const[f,[at,n]]of N)put(f,b.subarray(at,at+n))}
  for(const f in m.text)put(f,m.text[f]);
  py.runPython('import importlib; importlib.invalidate_caches()');have[name]=1;
}
const SETUP=`
import sys, json, math, traceback
def _run(code, chart, image):
    S = []
    def nums(a):
        import numpy as np
        return [v if math.isfinite(v) else None for v in np.asarray(a, dtype=float).ravel().tolist()]
    def plot(x, y=None, label="", kind="line", log=""):
        """plot(x, y, "label", kind="line", "dots" or "both", log="x", "y" or "xy")"""
        if y is None: x, y = range(len(x)), x
        x, y = nums(x), nums(y)
        if len(x) != len(y): raise ValueError(f"plot needs x and y of the same length, not {len(x)} and {len(y)}")
        S.append(dict(x=x, y=y, n=str(label), kind=kind, log=log))
    def show(Z):
        """image(Z) draws a 2D array, with the first row at the bottom"""
        import numpy as np
        Z = np.asarray(Z, dtype=float)
        if Z.ndim != 2 or min(Z.shape) < 2: raise ValueError("image needs a 2D array")
        Z = Z[::max(1, Z.shape[0]//300), ::max(1, Z.shape[1]//300)]
        image(json.dumps(dict(nx=Z.shape[1], ny=Z.shape[0], z=nums(Z))))
    err = ""
    try:
        exec(compile(code, "your code", "exec"), dict(__name__="__main__", plot=plot, image=show))
    except SystemExit: pass
    except BaseException as e:
        tb = e.__traceback__
        while tb and tb.tb_frame.f_code.co_filename != "your code": tb = tb.tb_next
        lines = code.split("\\n"); out = []
        for f in traceback.extract_tb(tb):
            if f.filename == "your code": out.append(f"Line {f.lineno}: {lines[f.lineno - 1].strip()}")
        if isinstance(e, SyntaxError) and e.filename == "your code": out = [f"Line {e.lineno}: {(e.text or '').strip()}"]
        err = "\\n".join(out + [f"{type(e).__name__}: {e.msg if isinstance(e, SyntaxError) else e}"])
        if isinstance(e, ModuleNotFoundError): err += "\\nThis page has NumPy, SymPy and the main parts of SciPy. Use plot(x, y) for charts."
    sys.stdout.flush()
    if S: chart(json.dumps(S))
    return err
`;
async function start(){
  sizes=await(await fetch(base+'sizes.json')).json();need('core');need('stdlib');need('numpy');
  const [{loadPyodide},std]=await Promise.all([import(base+'pyodide.mjs'),load('stdlib.json','json')]);
  const url=URL.createObjectURL(zip(std.text));
  const f=self.fetch;self.fetch=(u,o)=>String(u?.url||u).endsWith('pyodide.asm.wasm')?f(u,o).then(r=>{got+=sizes.core;return r}):f(u,o);
  py=await loadPyodide({indexURL:base,stdLibURL:url});self.fetch=f;
  await add('numpy');py.runPython(SETUP);
}
async function run({id,code}){
  now=id;
  try{
    const extra=/\bscipy\b/.test(code)&&!have.scipy?['scipy']:[];if(/\bsympy\b/.test(code)&&!have.sympy)extra.push('mpmath','sympy');
    if(!py){const p=start();await p}
    if(extra.length){want=got=0;extra.forEach(need);for(const n of extra)await add(n)}
    say({load:1});
    // Collect output and send it a few times a second, so a long loop cannot flood the page
    let buf='',t=0,sent=0;const flush=()=>{if(buf&&sent<200000){sent+=buf.length;say({out:sent>=200000?buf+'\n… output stopped at 200,000 characters\n':buf})}buf='';t=Date.now()};
    const dec=new TextDecoder(),write=b=>{buf+=dec.decode(b,{stream:true});if(Date.now()-t>120)flush();return b.length};
    py.setStdout({write});py.setStderr({write});
    const err=py.globals.get('_run')(code,s=>{flush();say({chart:s})},s=>{flush();say({image:s})});
    flush();say({done:1,err});
  }catch(e){say({done:1,err:'Python did not start: '+(e.message||e),dead:!py})}
}
self.onmessage=e=>{chain=(chain||Promise.resolve()).then(()=>run(e.data))};
