#!/usr/bin/env node
// node run.js <example id or model.json> [--np 4] [--refine 2] [--dt ..] [--t1 ..] [--frames ..] [--out folder] [--build-only]
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process'), { generate, PDE } = require('./generate.js');
function build(model, dir, opt = {}) { const g = generate(model, dir, opt); execFileSync(process.env.MPICXX || 'mpicxx', ['-std=c++17', '-O3', ...(process.env.ARCH || '-march=native').split(' '), '-ffp-contract=off', '-I', dir, '-I', __dirname, path.join(__dirname, 'main.cpp'), '-o', path.join(dir, 'solve')], { stdio: ['ignore', 'inherit', 'inherit'] }); return g; }
function run(dir, np, args = [], quiet) { const js = path.join(dir, 'result.json'), mpi = (process.env.MPIRUN || 'mpirun --oversubscribe').split(' '); execFileSync(mpi[0], [...mpi.slice(1), '-np', String(np), path.join(dir, 'solve'), '--mesh', path.join(dir, 'mesh.bin'), '--json', js, ...args.map(String)], { stdio: ['ignore', quiet ? 'ignore' : 'inherit', 'inherit'] }); return JSON.parse(fs.readFileSync(js, 'utf8').replace(/-?\b(inf|nan)\b/g, 'null')); }
module.exports = { build, run, PDE };
if (require.main === module) {
  const a = process.argv.slice(2), take = (n, d) => { const i = a.indexOf(n); if (i < 0) return d; const v = a[i + 1]; a.splice(i, 2); return v; }, np = +take('--np', require('os').cpus().length), only = a.indexOf('--build-only'); if (only >= 0) a.splice(only, 1); const what = a.shift();
  if (!what || what.startsWith('--')) { console.log(`Usage: node run.js <example or model.json> [--np 4] [--refine 2] [--dt 0.01] [--t1 1] [--frames 10] [--out folder]\nExamples: ${PDE.presets.filter(p => p.study.type !== 'eigen').map(p => p.id).join(', ')}`); process.exit(1); }
  const model = PDE.presets.find(p => p.id === what) || JSON.parse(fs.readFileSync(what, 'utf8')), dir = path.resolve('build', path.basename(what, '.json')), i = a.indexOf('--out'); if (i >= 0) { a[i + 1] = path.resolve(a[i + 1]); fs.mkdirSync(a[i + 1], { recursive: true }); }
  try { const g = build(model, dir); for (const n of g.notes) console.log('Note: ' + n); console.log(`Built ${path.join(dir, 'solve')}`); if (only < 0) run(dir, np, a); } catch (e) { console.error(e.status ? 'The run failed.' : e.message); process.exit(1); }
}
