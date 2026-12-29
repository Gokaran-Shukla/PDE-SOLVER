"""Put Python for the browser into site/py: Pyodide, NumPy, SciPy and SymPy from the Pyodide release on GitHub.
Text files go into one .json per package and native modules into one .wasm file per package, so any static host can serve them.
Usage: python tools/get_python.py [folder with an unpacked release]"""
import json, pathlib, re, shutil, sys, tarfile, tempfile, urllib.request, zipfile
VERSION = '314.0.8'
URL = f'https://github.com/pyodide/pyodide/releases/download/{VERSION}/pyodide-{VERSION}.tar.bz2'
OUT = pathlib.Path(__file__).resolve().parent.parent/'site/py'
# Parts of SciPy that the course does not use
SKIP = re.compile(r'(^|/)(tests?|testing/tests|conftest\.py|_examples|cython)(/|$)|^scipy/(cluster|datasets|differentiate|fftpack|io|misc|ndimage|odr|signal|stats)/')
TEXT = re.compile(r'\.(py|ini|txt|typed)$|LICEN[CS]E|/METADATA$')

def pack(archive, name):
    text, native, blob = {}, {}, b''
    with zipfile.ZipFile(archive) as z:
        for i in z.infolist():
            f = i.filename
            if i.is_dir() or SKIP.search(f) and 'LICEN' not in f: continue
            if f.endswith('.so'):
                data = z.read(f); native[f] = [len(blob), len(data)]; blob += data
            elif TEXT.search(f):
                text[f] = z.read(f).decode('utf-8', 'replace')
    (OUT/f'{name}.json').write_text(json.dumps({'text': text, 'native': native}, ensure_ascii=False, separators=(',', ':')))
    if blob: (OUT/f'{name}.wasm').write_bytes(blob)
    size = (OUT/f'{name}.json').stat().st_size + len(blob)
    print(f'{name}: {len(text)} text files, {len(native)} native modules, {size/1e6:.1f} MB')
    return size

def main(src):
    shutil.rmtree(OUT, ignore_errors=True); OUT.mkdir(parents=True)
    for f in ('pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm'): shutil.copyfile(src/f, OUT/f)
    lock = json.loads((src/'pyodide-lock.json').read_text()); lock['packages'] = {}
    (OUT/'pyodide-lock.json').write_text(json.dumps(lock))
    sizes = {'core': sum((OUT/f).stat().st_size for f in ('pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm'))}
    sizes['stdlib'] = pack(src/'python_stdlib.zip', 'stdlib')
    for n in ('numpy', 'scipy', 'mpmath', 'sympy'): sizes[n] = pack(next(src.glob(n + '-*.whl')), n)
    (OUT/'sizes.json').write_text(json.dumps(sizes))

if len(sys.argv) > 1: main(pathlib.Path(sys.argv[1]))
else:
    with tempfile.TemporaryDirectory() as d:
        print('Downloading', URL); f = pathlib.Path(d)/'p.tar.bz2'; urllib.request.urlretrieve(URL, f)
        with tarfile.open(f) as t:
            t.extractall(d, [m for m in t if re.search(r'pyodide/(pyodide\.mjs|pyodide\.asm\.\w+|pyodide-lock\.json|python_stdlib\.zip|(numpy|scipy|mpmath|sympy)-.*\.whl)$', m.name)], filter='data')
        main(pathlib.Path(d)/'pyodide')
