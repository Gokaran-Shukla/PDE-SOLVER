// Runs the solver off the main thread and streams frames as they are computed.
importScripts('expr.js', 'pde.js', 'mesh.js', 'lu.js', 'fem.js', 'fvm.js', 'solve.js');
onmessage = e => {
  const { cmd, model, levels } = e.data; let last = 0, sent = 0, open = false;
  const send = live => { if (!open) { open = true; postMessage({ type: 'open', res: { kind: live.kind, sp: live.sp, fields: live.fields, model } }); } if (live.frames.length > sent) { postMessage({ type: 'frames', frames: live.frames.slice(sent) }); sent = live.frames.length; } };
  const cb = q => { const now = Date.now(); if (now - last < 80 && !q.mesh) return; last = now; if (q.live) send(q.live); postMessage({ type: 'progress', text: q.text, frac: q.frac }); };
  try {
    if (cmd === 'convergence') postMessage({ type: 'convergence', rows: PDE.convergence(model, levels, cb) });
    else { const r = PDE.run(model, cb); send(r); postMessage({ type: 'done', stats: r.stats }); }
  } catch (err) { postMessage({ type: 'error', message: err instanceof RangeError ? 'Not enough memory for this model. Use a bigger element size.' : err.message }); }
};
