// Every ready-made example must run; those with a published or exact answer are compared with it.
const test = require('node:test'), assert = require('node:assert');
for (const f of ['expr', 'pde', 'mesh', 'lu', 'fem', 'fvm', 'solve', 'presets']) require(`../js/${f}.js`);
const { PDE } = globalThis;
const d = (r, i) => PDE.derived(r, r.frames.length - 1, r.model.derived)[i].value, lam = r => r.frames.map(f => f.lambda), peak = (r, e) => PDE.derived(r, r.frames.length - 1, [{ type: 'max', expr: e }])[0].value;
function coleHopf(x, t, nu) { let a = 0, b = 0; const c = 1 / (2 * Math.PI * nu); for (let e = -2; e <= 2; e += 1e-4) { const y = Math.PI * (x - e), w = Math.exp(-(Math.cos(y) + 1) * c - e * e / (4 * nu * t)); a -= Math.sin(y) * w; b += w; } return a / b; }
const WANT = {
  cylinder: r => [['drag', d(r, 0), 5.57953523, .005], ['lift', d(r, 1), .010618948, .01], ['pressure drop', PDE.sampler(r, 0, 'p')([.1499, .2]) - PDE.sampler(r, 0, 'p')([.2501, .2]), .11752, .01]],
  cavity: r => [['centre velocity, Ghia', d(r, 0), -.20581, .02]], convection: r => [['Nusselt number', d(r, 0), 2.245, .002]],
  bow: r => [['stagnation pressure', peak(r, 'p*g'), 12.061, .04]], hole: r => [['stress concentration', d(r, 0), 3, .06]], beam: r => [['tip deflection, beam theory', d(r, 0), -.04, .02]],
  drum: r => [[5.7832, .005], [14.682, .005], [14.682, .005], [26.375, .005]].map(([v, t], i) => ['mode ' + (i + 1), lam(r)[i], v, t]), oscillator: r => [0, 1, 2, 3].map(i => ['level ' + i, lam(r)[i], i + .5, 1e-3]),
  option: r => [['Black-Scholes formula', d(r, 0), 10.4506, 1e-4]], tunnel: r => [['probability is conserved', d(r, 0), 1, .003]], kdv: r => [['tall soliton keeps its height', peak(r, 'u'), 4.5, .03]], poisson: r => [['peak', peak(r, 'u'), 1, .002]],
  burgers: r => [.05, .25, .6].map(x => [`u(${x}, 1), Cole-Hopf formula`, PDE.sampler(r, r.frames.length - 1, 'u')([x]), coleHopf(x, 1, .01 / Math.PI), .01]),
};
for (const m of PDE.presets) test(`example: ${m.title}`, t => { const r = PDE.run(m); for (const f of r.frames) for (const a of f.u) for (const v of a) if (!Number.isFinite(v)) assert.fail('not finite'); PDE.nodal(r, r.frames.length - 1, m.plot.expr); for (const q of PDE.derived(r, r.frames.length - 1, m.derived)) assert.ok(!q.error, q.error); t.diagnostic(`${r.stats.seconds} s, ${r.stats.unknowns} unknowns`); for (const [n, v, w, tol] of WANT[m.id] ? WANT[m.id](r) : []) { t.diagnostic(`${n}: ${v.toPrecision(5)}, reference ${w}`); assert.ok(Math.abs(v - w) <= tol * Math.abs(w), `${n}: ${v}, reference ${w}`); } });
