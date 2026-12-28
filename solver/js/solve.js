// Runs a model and evaluates results: fields at nodes, integrals, errors, sampling.
(function (root) {
  const P = root.PDE, X = P.x, { slotter, nV, F0, FB, Q, points, fillAt, EDGES } = P.fem;
  P.run = function (model, cb = () => { }, scale = 1) {
    const t0 = Date.now(), an = P.analyse(model); cb({ text: 'Building the mesh' }); const mesh = P.makeMesh(model, scale); cb({ text: `Solving on ${mesh.ne.toLocaleString('en')} elements`, mesh });
    const pr = model.study.method === 'fvm' ? new P.Fvm(model, mesh, an) : new P.fem.Problem(model, mesh, an), r = pr.solve(cb); r.model = model; r.stats.seconds = (Date.now() - t0) / 1000; return r;
  };
  // dof vector for a stored frame, in the numbering used by fillAt (node based, no periodic merging)
  function view(res) {
    if (res.view) return res.view; const sp = P.fem.finish({ ...res.sp }), nf = sp.fields.length, st = sp.fields.map((f, k) => k * sp.nn); sp.LD = new Int32Array(sp.mesh.ne * sp.nl);
    for (let e = 0; e < sp.mesh.ne; e++) for (let k = 0; k < nf; k++) for (let a = 0; a < sp.cnt[k]; a++) sp.LD[e * sp.nl + sp.off[k] + a] = st[k] + sp.EN[e * sp.npe + a];
    return res.view = { sp, vec: fr => { const U = new Float64Array(nf * sp.nn); fr.u.forEach((a, k) => U.set(a, st[k])); return U; } };
  }
  function exprOf(res, s) { const an = P.scope(res.model), e = typeof s === 'string' ? an.value(s) : s; for (const v of X.vars(e)) { const o = v.split('.')[1]; if (o && o.length > 1 || o === 't') throw new Error('Plots can use the unknowns and their first derivatives in space'); } return X.compile([e], slotter(an.fields)); }
  const setup = (V, fr) => { V[3] = fr.t || 0; V[9] = fr.lambda || 0; };
  // value at mesh nodes (vertices, then edge midpoints when present), averaged over neighbouring elements
  P.nodal = function (res, frame, s) {
    const fr = res.frames[frame], k = res.fields.findIndex(f => f.name === s); if (k >= 0 && fr.u[k].length === res.sp.nn) return fr.u[k];
    const { sp, vec } = view(res), U = vec(fr), f = exprOf(res, s), d = sp.d, L = []; for (let i = 0; i <= d; i++) L.push(Array.from({ length: d + 1 }, (_, j) => i === j ? 1 : 0)); if (sp.npe > d + 1) for (const [i, j] of EDGES[d]) L.push(Array.from({ length: d + 1 }, (_, q) => q === i || q === j ? .5 : 0));
    const pts = points(sp, L, L.map(() => 1)), V = new Float64Array(nV(sp.fields.length)), O = [0], sum = new Float64Array(sp.nn), w = new Float64Array(sp.nn); setup(V, fr);
    for (let e = 0; e < sp.mesh.ne; e++) { V[4] = sp.hE[e]; V[5] = sp.mesh.dom[e]; for (let q = 0; q < L.length; q++) { fillAt(sp, e, q, pts, V, sp.G, U); f(V, O); const n = sp.EN[e * sp.npe + q]; sum[n] += O[0] * sp.vol[e]; w[n] += sp.vol[e]; } } return sum.map((v, i) => v / w[i]);
  };
  P.integrate = function (res, frame, s, dom) {
    const fr = res.frames[frame], { sp, vec } = view(res), U = vec(fr), f = exprOf(res, s), q = Q[sp.d](2), pts = points(sp, q.L, q.w), V = new Float64Array(nV(sp.fields.length)), O = [0]; setup(V, fr); let I = 0;
    for (let e = 0; e < sp.mesh.ne; e++) { V[4] = sp.hE[e]; V[5] = sp.mesh.dom[e]; if (dom && dom !== V[5]) continue; for (let i = 0; i < q.w.length; i++) { fillAt(sp, e, i, pts, V, sp.G, U); f(V, O); I += O[0] * sp.vol[e] * q.w[i]; } } return I;
  };
  P.boundaryIntegral = function (res, frame, s, on) {
    const fr = res.frames[frame], { sp, vec } = view(res), U = vec(fr), f = exprOf(res, s), { d, nd, mesh } = sp, fq = Q[d - 1](2), V = new Float64Array(nV(sp.fields.length)), O = [0], want = [].concat(on); setup(V, fr); let I = 0;
    for (let i = 0; i < mesh.nb; i++) { if (!want.includes('all') && !want.includes(mesh.tags[mesh.BT[i]])) continue; const e = mesh.BE[i], vs = mesh.BF.subarray(i * d, i * d + d); let opp = 0; for (let a = 0; a < nd; a++) if (!vs.includes(mesh.T[e * nd + a])) opp = a; const g = sp.gradL.subarray((e * nd + opp) * d, (e * nd + opp + 1) * d), len = Math.hypot(...g); for (let k = 0; k < d; k++) V[6 + k] = -g[k] / len; V[4] = sp.hE[e]; V[5] = mesh.dom[e];
      const pts = points(sp, fq.L.map(l => { const r = [...l]; r.splice(opp, 0, 0); return r; }), fq.w); for (let q = 0; q < fq.w.length; q++) { fillAt(sp, e, q, pts, V, sp.G, U); f(V, O); I += O[0] * sp.vol[e] * d * len * fq.w[q]; } } return I;
  };
  // barycentric location of a point
  P.locate = function (res, p, hint) {
    const { sp } = view(res), { d, nd, mesh, gradL } = sp, l = new Array(nd), test = e => { let s = 0; for (let i = 1; i < nd; i++) { let v = 0; for (let k = 0; k < d; k++) v += gradL[(e * nd + i) * d + k] * (p[k] - mesh.X[d * mesh.T[nd * e] + k]); l[i] = v; s += v; } l[0] = 1 - s; return Math.min(...l) > -1e-9; };
    if (hint !== undefined && hint >= 0 && test(hint)) return { e: hint, l: [...l] }; 
    if (!sp.bins) { const lo = [], hi = []; for (let k = 0; k < d; k++) { lo.push(Infinity); hi.push(-Infinity); for (let i = 0; i < mesh.nv; i++) { lo[k] = Math.min(lo[k], mesh.X[i * d + k]); hi[k] = Math.max(hi[k], mesh.X[i * d + k]); } } const m = Math.max(1, Math.round(Math.pow(mesh.ne, 1 / d) / 1.5)), map = new Map(), at = (v, k) => Math.max(0, Math.min(m - 1, Math.floor((v - lo[k]) / (hi[k] - lo[k]) * m))); for (let e = 0; e < mesh.ne; e++) { const a = [], b = []; for (let k = 0; k < d; k++) { let u = Infinity, v = -Infinity; for (let i = 0; i < nd; i++) { const c = mesh.X[d * mesh.T[nd * e + i] + k]; u = Math.min(u, c); v = Math.max(v, c); } a.push(at(u, k)); b.push(at(v, k)); } const rec = (k, key) => { if (k === d) { let q = map.get(key); if (!q) map.set(key, q = []); q.push(e); return; } for (let i = a[k]; i <= b[k]; i++) rec(k + 1, key * m + i); }; rec(0, 0); } sp.bins = { map, key: q => { let r = 0; for (let k = 0; k < d; k++) r = r * m + at(q[k], k); return r; } }; }
    for (const e of sp.bins.map.get(sp.bins.key(p)) || []) if (test(e)) return { e, l: [...l] }; return null;
  };
  P.sampler = function (res, frame, s) {
    const fr = res.frames[frame], { sp, vec } = view(res), U = vec(fr), f = exprOf(res, s), V = new Float64Array(nV(sp.fields.length)), O = [0]; setup(V, fr);
    return p => { const at = P.locate(res, p); if (!at) return NaN; V[4] = sp.hE[at.e]; V[5] = sp.mesh.dom[at.e]; fillAt(sp, at.e, 0, points(sp, [at.l], [1]), V, sp.G, U); f(V, O); return O[0]; };
  };
  // L2 error of each field that has an exact solution
  P.errors = function (res, frame, exact) {
    const sc = P.scope(res.model), ex = P.assignments(exact, sc, sc.fields, 'Exact solution'), out = {}; for (const n in ex) { const d = X.sub(X.vr(n), ex[n]), a = Math.sqrt(P.integrate(res, frame, X.mul(d, d))), b = Math.sqrt(P.integrate(res, frame, X.mul(ex[n], ex[n]))); out[n] = { abs: a, rel: a / (b || 1) }; } return out;
  };
  P.convergence = function (model, levels = 3, cb = () => { }) {
    const rows = []; for (let i = 0; i < levels; i++) { const s = 2 ** -i, m = JSON.parse(JSON.stringify(model)); if (m.study.type === 'time') { m.study.dt *= s; m.study.frames = 1; } const r = P.run(m, q => cb({ ...q, mesh: null, text: `Level ${i + 1} of ${levels}: ${q.text}` }), s), e = P.errors(r, r.frames.length - 1, model.exact), row = { h: model.h * s, unknowns: r.stats.unknowns, err: {} }; for (const n in e) row.err[n] = { ...e[n], rate: i ? Math.log2(rows[i - 1].err[n].abs / e[n].abs) : null }; rows.push(row); } return rows;
  };
  P.derived = function (res, frame, list) {
    return (list || []).map(q => { let v; try { if (q.type === 'flux') { const fr = res.frames[frame], k = res.fields.findIndex(f => f.name === q.expr); if (k < 0) throw new Error('The flux value needs the name of an unknown'); v = fr.flux ? [].concat(q.on).reduce((s, t) => { if (!fr.flux[t]) throw new Error(`There is no boundary called "${t}"`); return s + fr.flux[t][k]; }, 0) * (q.scale || 1) : NaN; } else if (q.type === 'boundary') v = P.boundaryIntegral(res, frame, q.expr, q.on); else if (q.type === 'point') v = P.sampler(res, frame, q.expr)(q.at); else if (q.type === 'max' || q.type === 'min') { const a = P.nodal(res, frame, q.expr); v = q.type === 'max' ? a.reduce((x, y) => Math.max(x, y), -Infinity) : a.reduce((x, y) => Math.min(x, y), Infinity); } else v = P.integrate(res, frame, q.expr); } catch (e) { return { ...q, error: e.message }; } return { ...q, value: v }; });
  };
})(typeof self !== 'undefined' ? self : globalThis);
