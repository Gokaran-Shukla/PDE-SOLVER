const test = require('node:test'), assert = require('node:assert');
require('../js/expr.js'); require('../js/lu.js');
const { PDE } = globalThis;
// Grid graph with `b` unknowns per node; optional zero diagonal block (saddle point)
function grid(k, b, saddle, rnd) {
  const n = k * k * b, rows = [], node = Int32Array.from({ length: n }, (_, i) => Math.floor(i / b));
  for (let i = 0; i < n; i++) { const g = node[i], x = g % k, y = (g - x) / k, r = []; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (x + dx >= 0 && x + dx < k && y + dy >= 0 && y + dy < k) for (let q = 0; q < b; q++) { const j = ((y + dy) * k + x + dx) * b + q; let v = rnd() - .5; if (saddle && i % b === b - 1 && q === b - 1) v = 0; r.push([j, v]); } rows.push(r); }
  const rp = new Int32Array(n + 1); rows.forEach((r, i) => { rp[i + 1] = rp[i] + r.length; });
  return { n, rp, ci: Int32Array.from(rows.flatMap(r => r.map(e => e[0]))), val: Float64Array.from(rows.flatMap(r => r.map(e => e[1]))), node, k };
}
let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
for (const [k, b, sad] of [[3, 1, 0], [12, 2, 0], [30, 3, 1], [45, 1, 0]]) test(`sparse LU, random ${k}x${k} grid, ${b} per node${sad ? ', saddle point' : ''}`, () => {
  const A = grid(k, b, sad, rnd), S = PDE.LU.symbolic(A, A.node, g => [g % k, Math.floor(g / k)], 2), F = PDE.LU.factor(S, A.val);
  const x = Float64Array.from({ length: A.n }, rnd), rhs = x.map((_, i) => { let t = 0; for (let p = A.rp[i]; p < A.rp[i + 1]; p++) t += A.val[p] * x[A.ci[p]]; return t; }), y = F.solve(rhs);
  const e = Math.max(...y.map((v, i) => Math.abs(v - x[i]))); assert.ok(e < 1e-6, 'error ' + e);
});
test('sparse LU reports a singular matrix', () => {
  const A = grid(10, 1, 0, rnd); for (let i = 0; i < A.n; i++) { let d = -1; for (let p = A.rp[i]; p < A.rp[i + 1]; p++) { if (A.ci[p] === i) d = p; A.val[p] = -1; } A.val[d] = A.rp[i + 1] - A.rp[i] - 1; }
  assert.throws(() => PDE.LU.factor(PDE.LU.symbolic(A, A.node, g => [g % 10, Math.floor(g / 10)], 2), A.val), /singular/);
});
