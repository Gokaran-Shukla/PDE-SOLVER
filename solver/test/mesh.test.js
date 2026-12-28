const test = require('node:test'), assert = require('node:assert');
require('../js/expr.js'); require('../js/pde.js'); require('../js/mesh.js');
const { PDE } = globalThis;
const measure = m => { let A = 0, B = 0; for (let e = 0; e < m.ne; e++) { const p = i => [m.X[2 * m.T[3 * e + i]], m.X[2 * m.T[3 * e + i] + 1]], [a, b, c] = [p(0), p(1), p(2)], s = ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2; assert.ok(s > 0, 'positive triangle'); A += s; } for (let i = 0; i < m.nb; i++) B += Math.hypot(m.X[2 * m.BF[2 * i]] - m.X[2 * m.BF[2 * i + 1]], m.X[2 * m.BF[2 * i] + 1] - m.X[2 * m.BF[2 * i + 1] + 1]); return { A, B }; };
const R = (x, y, w, h, op = '+', o = {}) => ({ op, type: 'rect', x, y, w, h, ...o }), C = (cx, cy, r, op = '-', o = {}) => ({ op, type: 'circle', cx, cy, r, ...o });
const cases = {
  'square': [[R(0, 0, 1, 1)], .1, 1, 4],
  'plate with hole': [[R(0, 0, 2, 1), C(.7, .5, .2, '-', { size: .02 })], .08, 2 - Math.PI * .04, 6 + Math.PI * .4],
  'L shape from union': [[R(0, 0, 2, 1), R(0, 0, 1, 2)], .1, 3, 8],
  'disc': [[C(0, 0, 1, '+')], .05, Math.PI, 2 * Math.PI],
  'hole through an edge': [[R(0, 0, 1, 1), C(0, 0, .5)], .03, 1 - Math.PI / 16, 3 + Math.PI / 4],
  'two materials': [[R(0, 0, 1, 1), R(0, 0, .5, 1, 'region'), C(.7, .5, .15, 'region')], .07, 1, 4],
  'polygon': [[{ op: '+', type: 'polygon', pts: [[0, 0], [3, 0], [3, 1], [1, .3]] }], .1, 1.45, null],
  'channel': [[R(0, 0, 2.2, .41), C(.2, .2, .05, '-', { size: .006 })], .04, 2.2 * .41 - Math.PI * .0025, 5.22 + .1 * Math.PI],
};
for (const [n, [shapes, h, A, B]] of Object.entries(cases)) test('mesh: ' + n, t => {
  const m = PDE.makeMesh({ dim: 2, shapes, h }), g = measure(m), q = PDE.meshQuality(m);
  t.diagnostic(`${m.ne} triangles, quality min ${q.min.toFixed(2)} mean ${q.mean.toFixed(2)}, area ${g.A.toFixed(4)}, tags ${m.tags}, domains ${[...new Set(m.dom)]}`);
  assert.ok(Math.abs(g.A - A) < .006 * A, `area ${g.A} vs ${A}`); if (B) assert.ok(Math.abs(g.B - B) < .01 * B, `perimeter ${g.B} vs ${B}`);
  assert.ok(q.min > .3 && q.mean > .85, `quality ${q.min} ${q.mean}`);
});
test('mesh: extrusion fills the volume and tags every face', () => {
  const m = PDE.makeMesh({ dim: 3, shapes: [R(0, 0, 1, 1), C(.5, .5, .2)], h: .15, height: 2, layers: 4 }); let V = 0;
  for (let e = 0; e < m.ne; e++) { const p = i => [0, 1, 2].map(k => m.X[3 * m.T[4 * e + i] + k] - m.X[3 * m.T[4 * e] + k]), [a, b, c] = [p(1), p(2), p(3)]; const v = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]); assert.ok(v > 0); V += v / 6; }
  assert.ok(Math.abs(V - 2 * (1 - Math.PI * .04)) < .02, String(V)); assert.ok(!m.BT.includes(-1)); assert.equal(m.tags.length, 7);
});
