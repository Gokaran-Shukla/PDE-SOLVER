// Runs the solver off the main thread and streams frames as they are computed. It starts copies of itself to use more cores.
importScripts('expr.js', 'pde.js', 'mesh.js', 'lu.js', 'fem.js', 'fvm.js', 'solve.js', 'parallel.js');
const again = () => new Promise((yes, no) => {
  const w = new Worker(self.location.href), late = setTimeout(() => { w.terminate(); no(new Error('no answer')); }, 4000); let fail = no; w.onerror = e => { clearTimeout(late); fail(new Error('A solver worker stopped: ' + (e.message || 'unknown reason'))); };
  w.onmessage = e => { if (e.data.type === 'hello') { clearTimeout(late); yes({ help(job, ports, f) { fail = f; w.postMessage({ cmd: 'help', ...job }, ports); }, stop: () => w.terminate() }); } else if (e.data.type === 'error') fail(new Error(e.data.message)); }; w.postMessage({ cmd: 'hello' });
});
onmessage = async e => {
  const { cmd, model, levels, cores } = e.data; let last = 0, sent = 0, open = false; if (cmd === 'hello') { postMessage({ type: 'hello' }); return; }
  const send = live => { if (!open) { open = true; postMessage({ type: 'open', res: { kind: live.kind, sp: live.sp, fields: live.fields, model } }); } if (live.frames.length > sent) { postMessage({ type: 'frames', frames: live.frames.slice(sent) }); sent = live.frames.length; } };
  const cb = q => { const now = Date.now(); if (now - last < 80 && !q.mesh) return; last = now; if (q.live) send(q.live); postMessage({ type: 'progress', text: q.text, frac: q.frac }); };
  try {
    if (cmd === 'help') await PDE.fvmHelp(e.data);
    else if (cmd === 'convergence') postMessage({ type: 'convergence', rows: PDE.convergence(model, levels, cb) });
    else { const r = await PDE.runParallel(model, cb, cores ?? self.navigator.hardwareConcurrency, again); send(r); postMessage({ type: 'done', stats: r.stats }); }
  } catch (err) { postMessage({ type: 'error', message: err instanceof RangeError ? 'Not enough memory for this model. Use a bigger element size.' : err.message }); }
};
