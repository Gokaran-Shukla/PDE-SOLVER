// Run with: node --test solver/test/*.test.js
const test = require('node:test'), assert = require('node:assert');
require('../js/expr.js'); require('../js/pde.js');
const { PDE } = globalThis, X = PDE.x;
const val = (e, vars) => { const k = Object.keys(vars), o = [0]; X.compile([e], s => k.indexOf(s))(Object.values(vars), o); return o[0]; };
const an = (dim, f, eqs, defs = '', type = 'time') => PDE.analyse({ dim, fields: f.map(name => ({ name })), eqs, defs, study: { type } });

test('operator precedence', () => {
  assert.equal(val(X.parse('-2^2 + 3*4/2 - 1'), {}), 1);
  assert.equal(val(X.parse('2^3^2'), {}), 512);
  assert.equal(val(X.parse('if(x > 1 && x < 3, 10, 20)'), { x: 2 }), 10);
});
test('symbolic derivatives match finite differences', () => {
  for (const s of ['sin(x)*exp(-x^2)', 'x^x', 'sqrt(1+x^2)/x', 'tanh(3*x)+erf(x)', 'max(x,1)*atan2(x,2)', 'log(x)^3', 'acos(x/9)'])
    for (const x of [0.7, 1.9]) {
      const e = X.parse(s), h = 1e-5, d = val(X.diff(e, 'x'), { x });
      const fd = (val(e, { x: x + h }) - val(e, { x: x - h })) / (2 * h);
      assert.ok(Math.abs(d - fd) < 1e-2 * Math.max(1, Math.abs(d)) * (s.includes('erf') ? 1 : 1e-4), `${s} at ${x}: ${d} vs ${fd}`);
    }
});
test('both compiler back ends agree', () => {
  const e = X.parse('if(x<y, sin(x)^2, mod(x,y)) + x^2.5 + noise(x,y)'), sl = s => ({ x: 0, y: 1 })[s], a = [0], b = [0];
  X.compile([e], sl)([1.3, 0.4], a); X.compile([e], sl, true)([1.3, 0.4], b); assert.equal(a[0], b[0]);
});
test('variable coefficients in front of second derivatives are integrated by parts', () => {
  const s = an(2, ['u'], 'x*uxx + uyy = sin(x)', '', 'steady').sys[0];
  assert.equal(X.str(s.G[0]), 'x*ux'); assert.equal(X.str(s.G[1]), 'uy');
});
test('clear errors', () => {
  assert.throws(() => an(2, ['u'], 'laplacian(laplacian(u)) = 1', '', 'steady'), /extra unknown/);
  assert.throws(() => an(2, ['u'], 'ut = q*laplacian(u)'), /Unknown name "q"/);
  assert.throws(() => an(2, ['u', 'v'], 'ut = laplacian(u)'), /2 unknowns but 1 equation/);
});
