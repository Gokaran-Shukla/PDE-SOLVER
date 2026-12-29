// Turns a model (the same plain data the app uses) into C++ kernels and a starting mesh.
// Used by run.js. Every formula, including exact Jacobians, comes from the typed equations.
const fs = require('fs'), path = require('path');
for (const f of ['expr', 'pde', 'mesh', 'lu', 'fem', 'fvm', 'solve', 'presets']) require(`../js/${f}.js`);
const { PDE } = globalThis, X = PDE.x, AX = ['x', 'y', 'z'], { isN, num, add, sub, mul, div } = X;

function cpp(name, list, slot, sig = 'const double* V, double* O') {
  const { code, outs } = X.tape(list, slot), B = { '+': '+', '-': '-', '*': '*', '/': '/' }, L = [], T = i => 't' + i, C = new Map(code.map(([op, a], i) => [i, op === 'num' ? lit(a[0]) : null]));
  const ref = i => C.get(i) || T(i), cmp = { '<': '<', '>': '>', '<=': '<=', '>=': '>=', '==': '==', '!=': '!=', '&&': '&&', '||': '||' };
  code.forEach(([op, a], i) => {
    if (op === 'num') return; const t = op === 'var' ? [] : a.map(ref); let c;
    if (op === 'var') c = `V[${a[0]}]`; else if (op === 'neg') c = `-${t[0]}`; else if (B[op]) c = `${t[0]}${op}${t[1]}`; else if (op === '^') c = `std::pow(${t})`; else if (op === 'if') c = `(${t[0]}!=0.0?${t[1]}:${t[2]})`;
    else if (op === 'step') c = `(${t[0]}>=0?1.0:0.0)`; else if (op === 'mod') c = `(${t[0]}-${t[1]}*std::floor(${t[0]}/${t[1]}))`; else if (op === 'sign') c = `(double)((${t[0]}>0)-(${t[0]}<0))`; else if (op === 'noise') c = `noise(${t})`; else if (op === 'abs' || op === 'min' || op === 'max') c = `std::${{ abs: 'fabs', min: 'fmin', max: 'fmax' }[op]}(${t})`;
    else if (cmp[op]) c = op === '&&' || op === '||' ? `((${t[0]}!=0.0)${op}(${t[1]}!=0.0)?1.0:0.0)` : `(${t[0]}${op}${t[1]}?1.0:0.0)`; else c = `std::${op}(${t})`;
    L.push(`  const double t${i}=${c};`);
  });
  return `static inline void ${name}(${sig}){ (void)V;\n${L.join('\n')}\n${outs.map((r, i) => `  O[${i}]=${ref(r)};`).join('')}\n}\n`;
}
const lit = v => { if (!Number.isFinite(v)) return 'NAN'; let s = String(v); if (!/[.e]/.test(s)) s += '.0'; return v < 0 ? `(${s})` : s; };
const arr = a => `{${a.join(',')}}`;

// Equal-order elements need help with constraints such as div(u) = 0: add the momentum residual to the constraint (PSPG).
function stabilise(an) {
  const d = an.dim, F = an.fields, on = (e, f) => [...X.vars(e)].some(v => v.split('.')[0] === f); let used = false;
  const sys = an.sys.map((s, i) => {
    if (on(s.S, F[i]) || s.G.some(g => on(g, F[i]))) return s; const G = [...s.G];
    for (let k = 0; k < d; k++) {
      const m = F.findIndex((f, j) => j !== i && !isN(X.diff(s.S, f + '.' + AX[k]), 0) && !isN(X.diff(an.sys[j].G[k], F[i]), 0)); if (m < 0) return s;
      const M = an.sys[m], c = X.diff(s.S, F[m] + '.' + AX[k]), sq = e => X.pow(e, num(2)), h = X.vr('h'); let R = M.S, b2 = num(0);
      for (let q = 0; q < d; q++) { b2 = add(b2, sq(X.diff(M.S, F[m] + '.' + AX[q]))); R = sub(R, X.diff(M.G[q], AX[q])); for (const f of F) { const w = X.diff(M.G[q], f); if (!isN(w, 0)) R = sub(R, mul(w, X.vr(f + '.' + AX[q]))); } }
      const kap = X.diff(M.G[(k + 1) % d], F[m] + '.' + AX[(k + 1) % d]), tau = div(num(1), X.fn('sqrt', add(num(1e-30), add(mul(div(num(4), sq(h)), b2), sq(div(mul(num(12), kap), sq(h)))))));
      G[k] = add(G[k], mul(mul(c, tau), R)); used = true;
    } return { ...s, G };
  }); return { sys, used };
}

function generate(model, dir, { refine = 0 } = {}) {
  model = JSON.parse(JSON.stringify(model)); model.fields = model.fields.map(f => ({ name: f.name, order: 1 })); model.bcs = model.bcs || []; if (model.study.type === 'eigen') throw new Error('The parallel solver handles steady and time studies, not eigenvalues'); const fvm = model.study.method === 'fvm';
  const an = PDE.analyse(model), names = an.fields, N = names.length, d = an.dim, slot = PDE.fem.slotter(names), mesh = PDE.makeMesh(model), sp = PDE.fem.space(mesh, model.fields, model.periodic || []), out = [];
  const only = (e, what) => { for (const v of X.vars(e)) if (names.includes(v.split('.')[0]) || /^n[xyz]$|lambda/.test(v)) throw new Error(`${what} can depend only on position and time in the parallel solver`); return e; };
  const s = model.study, consts = { DIM: d, N, FVM: fvm ? 1 : 0, STEADY_STUDY: s.type === 'time' ? 0 : 1 }; let notes = [];
  for (const [k, v] of Object.entries(consts)) out.push(k === 'FVM' ? `#define FVM ${v}` : `constexpr int ${k}=${v};`);
  out.push(`static const char* NAMES[]=${arr(names.map(n => JSON.stringify(n)))}; static const double T1_=${lit(+s.t1 || 0)}, DT_=${lit(s.adaptive ? 0 : +s.dt || 0)}, CFL_=${lit(+s.cfl || .4)}; static const int FRAMES_=${Math.round(+s.frames || 40)};`, `static const int TORD[]=${arr(an.torder)};`);
  if (!fvm) {
    let sys = an.sys, st = stabilise(an); if (st.used) notes.push('pressure stabilisation added for equal-order elements'); const F = PDE.fem.Problem.prototype.streamline; if (s.stab || st.used) sys = an.sys.map((q, i) => F.call({ d, an }, q, i)); sys = sys.map((q, i) => st.sys[i] === an.sys[i] ? q : st.sys[i]);
    const terms = []; sys.forEach((q, i) => { if (!isN(q.S, 0)) terms.push({ i, p: 0, e: q.S }); q.G.forEach((g, k) => { if (!isN(g, 0)) terms.push({ i, p: 1 + k, e: g }); }); });
    const emit = (nm, terms) => { const K = PDE.fem.kernel(terms, names, d), jac = K.jac.map(j => X.diff(terms.filter(t => t.i === j.i && t.p === j.p)[0].e, names[j.k] + (j.q || j.tm ? '.' : '') + (j.q ? AX[j.q - 1] : '') + ['', 't', 'tt'][j.tm])); out.push(cpp(nm + '_res', terms.map(t => t.e), slot), cpp(nm + '_full', [...terms.map(t => t.e), ...jac], slot)); out.push(`static const Term ${nm}_T[]=${arr([...terms.map(t => `{${t.i},${t.p}}`), '{0,0}'])}; static const Jac ${nm}_J[]=${arr([...K.jac.map(j => `{${j.i},${j.p},${j.k},${j.q},${j.tm}}`), '{0,0,0,0,0}'])};`); return { n: terms.length, m: jac.length, linear: K.linear, steady: K.steady }; };
    const k0 = emit('vol', terms), bk = []; model.bcs.filter(b => b.type === 'flux').forEach((b, i) => { const f = names.indexOf(b.field); if (f < 0) throw new Error(`Boundary condition for unknown "${b.field}", which does not exist`); const e = an.sc.value(b.expr); if (!isN(e, 0)) bk.push({ ...emit('bf' + i, [{ i: f, p: 0, e: X.neg(e) }]), i, on: b.on }); });
    const mask = on => { const w = [].concat(on); let m = 0n; for (const t of w) if (t !== 'all' && !mesh.tags.includes(t)) throw new Error(`There is no boundary called "${t}". Boundaries here: ${mesh.tags.join(', ')}`); mesh.tags.forEach((t, i) => { if (w.includes('all') || w.includes(t)) m |= 1n << BigInt(i); }); return m + 'ULL'; };
    out.push(`static const Kernel VOL={vol_res,vol_full,vol_T,vol_J,${k0.n},${k0.m},0};`, `static const Kernel BFK[]=${arr([...bk.map(b => `{bf${b.i}_res,bf${b.i}_full,bf${b.i}_T,bf${b.i}_J,${b.n},${b.m},${mask(b.on)}}`), 'Kernel{}'])}; constexpr int NBFK=${bk.length};`, `constexpr int MAXO=${Math.max(k0.n + k0.m, ...bk.map(b => b.n + b.m), 1)};`);
    out.push(`constexpr bool STAB=${!!(st.used || s.stab)};`); out.push(`static const bool LINEAR=${k0.linear && bk.every(b => b.linear)}, STEADY=${k0.steady && bk.every(b => b.steady)};`); const vb = model.bcs.filter(b => b.type === 'value');
    const fx = [...vb.map(b => ({ f: b.field, m: mask(b.on), at: null, expr: b.expr })), ...(model.points || []).map(p => ({ f: p.field, m: '0ULL', at: p.at, expr: p.expr }))]; if (fx.length > 60) throw new Error('Too many fixed-value conditions');
    fx.forEach((b, i) => { const e = only(an.sc.value(b.expr), 'A fixed value'), et = X.diff(e, 't'); out.push(cpp('fix' + i, [e, et, X.diff(et, 't')], slot)); }); out.push(`static const Fixed FIX[]=${arr([...fx.map((b, i) => `{fix${i},${names.indexOf(b.f)},${b.m},${b.at ? 1 : 0},{${[0, 1, 2].map(k => lit(b.at && b.at[k] || 0))}}}`), 'Fixed{}'])}; constexpr int NFIX=${fx.length};`);
  } else {
    out.push('constexpr bool STAB=false;'); const q = PDE.fvmTerms(model, an), z = l => l || [num(0)]; out.push(cpp('fconv', q.conv, slot), cpp('fvisc', z(q.visc), slot), cpp('fsrc', z(q.src), slot), cpp('fspeed', q.speed ? [q.speed] : q.jac, slot), cpp('fkap', z(q.kap), slot), cpp('fvalid', q.valid.length ? q.valid : [num(1)], slot));
    q.ghost(mesh.tags).forEach((g, i) => out.push(cpp('gh' + i, g, slot))); out.push(`typedef void(*GhostFn)(const double*,double*); static const GhostFn GHOST[]=${arr([...mesh.tags.map((_, i) => 'gh' + i), 'nullptr'])}; constexpr bool HAS_VISC=${!!q.visc}, HAS_SRC=${!!q.src}, OWN_SPEED=${!!q.speed}; constexpr int NVALID=${q.valid.length};`);
  }
  const ini = PDE.assignments(model.init, an.sc, [...names, ...names.map(n => n + 't')], 'Initial values'); out.push(cpp('finit', [...names.map(n => ini[n] || num(0)), ...names.map(n => ini[n + 't'] || num(0))], slot));
  const ex = model.exact ? PDE.assignments(model.exact, an.sc, names, 'Exact solution') : {}; const E = names.filter(n => ex[n]); const Q = []; // reported values: sum, max or min of an expression
  for (const n of E) { const D = sub(X.vr(n), ex[n]); Q.push({ name: `L2 error of ${n}`, kind: 0, e: mul(D, D), post: 1 }, { name: `L2 size of ${n}`, kind: 0, e: mul(ex[n], ex[n]), post: 1 }); }
  for (const v of model.derived || []) { const nm = v.name || v.expr; if (v.type === 'flux') Q.push({ name: nm, kind: 4, e: num(0), on: v.on, f: names.indexOf(v.expr), scale: v.scale || 1 }); else Q.push({ name: nm, kind: { domain: 0, max: 1, min: 2, point: 3, boundary: 5 }[v.type], e: an.sc.value(v.expr), on: v.on, at: v.at }); }
  const px = model.plot && model.plot.expr && !names.includes(model.plot.expr) ? model.plot.expr : null; out.push(cpp('fplot', [px ? an.sc.value(px) : num(0)], slot), `static const char* PLOT=${px ? JSON.stringify(px) : 'nullptr'};`);
  const mk = on => { const w = [].concat(on || []); let m = 0n; mesh.tags.forEach((t, i) => { if (w.includes('all') || w.includes(t)) m |= 1n << BigInt(i); }); return m + 'ULL'; }; Q.forEach((q, i) => out.push(cpp('val' + i, [q.e], slot)));
  out.push(`static const Value VALS[]=${arr([...Q.map((q, i) => `{${JSON.stringify(q.name)},val${i},${q.kind},${mk(q.on)},${q.f || 0},${lit(q.scale || 1)},${q.post || 0},{${[0, 1, 2].map(k => lit(q.at && q.at[k] || 0))}}}`), 'Value{}'])}; constexpr int NVALS=${Q.length};`, `static const char* TAGS[]=${arr([...mesh.tags.map(t => JSON.stringify(t)), 'nullptr'])}; constexpr int NTAGS=${mesh.tags.length};`);
  // round boundaries: new points are moved onto the true curve
  const R = mesh.tags.map(t => { const q = d > 1 && model.shapes.map((s, i) => ({ ...s, name: s.name || s.type + (i + 1) })).find(s => t === s.name + '.edge'); return q ? `{1,${[q.cx, q.cy, q.r || q.rx, q.r || q.ry].map(lit)}}` : '{0,0,0,0,0}'; }); out.push(`static const Round ROUND[]=${arr([...R, '{0,0,0,0,0}'])};`);
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'model.h'), `// Generated from "${String(model.title || 'model').replace(/["\\\n]/g, ' ')}". Do not edit.\n${out.join('\n')}\n`);
  const I = a => Buffer.from(Int32Array.from(a).buffer), node = Int32Array.from({ length: mesh.nv }, (_, i) => sp.dof[0][i] / N), nn = node.reduce((a, b) => Math.max(a, b), 0) + 1;
  fs.writeFileSync(path.join(dir, 'mesh.bin'), Buffer.concat([I([d, mesh.nv, mesh.ne, mesh.nb, nn]), Buffer.from(mesh.X.buffer, mesh.X.byteOffset, mesh.X.byteLength), I(node), I(mesh.T), I(mesh.dom), I(mesh.BF), I(mesh.BE), I(mesh.BT)])); return { notes, elements: mesh.ne };
}
module.exports = { generate, PDE };
