// Splitting a finite volume run over several workers must not change the answer.
const test = require('node:test'), assert = require('node:assert'); for (const f of ['expr', 'pde', 'mesh', 'lu', 'fem', 'fvm', 'solve', 'presets', 'parallel']) require(`../js/${f}.js`); const { PDE } = globalThis;
const spawn = async () => ({ help(job, ports, fail) { PDE.fvmHelp(job).catch(fail); } });
for (const [id, t1, cores] of [['bow', .3, 4], ['dam', .12, 3], ['sod', .2, 2]]) test(`${id} on ${cores} workers equals one worker`, async () => {
  const m = structuredClone(PDE.presets.find(p => p.id === id)); m.study.t1 = t1; m.study.frames = 3; if (id === 'sod') m.h = .001; const cf = PDE.coresFor; PDE.coresFor = () => cores;
  try { const a = PDE.run(structuredClone(m)), b = await PDE.runParallel(structuredClone(m), () => { }, 8, spawn); assert.equal(b.stats.cores, cores); assert.equal(a.stats.steps, b.stats.steps); a.frames.forEach((f, k) => f.cell.forEach((c, i) => c.forEach((v, e) => { if (Math.abs(v - b.frames[k].cell[i][e]) > 1e-11) assert.fail(`frame ${k}, cell ${e}: ${v} and ${b.frames[k].cell[i][e]}`); }))); } finally { PDE.coresFor = cf; }
});
test('falls back to one core when more workers cannot start', async () => { const m = structuredClone(PDE.presets.find(p => p.id === 'bow')); m.study.t1 = .02; const r = await PDE.runParallel(m, () => { }, 8, () => Promise.reject(new Error('blocked'))); assert.equal(r.stats.cores, undefined); assert.ok(r.frames.length > 1); });
