// Finite element solver for the general system  S_i - div(G_i) = 0  on simplices in 1D, 2D and 3D.
// Weak form: integral of S_i v + G_i . grad(v) - (boundary) g_i v = 0, with g_i = n . G_i.
(function (root) {
  const P = root.PDE, X = P.x, { num, isN, add, sub, mul, div } = X, AX = ['x', 'y', 'z'];
  // variable slots seen by compiled expressions
  const BASE = { x: 0, y: 1, z: 2, t: 3, h: 4, dom: 5, nx: 6, ny: 7, nz: 8, lambda: 9 }, F0 = 10, FB = 9, SUB = { '': 0, x: 1, y: 2, z: 3, t: 4, xt: 5, yt: 6, zt: 7, tt: 8 };
  const slotter = fields => s => { if (s in BASE) return BASE[s]; const [f, o = ''] = s.split('.'), k = fields.indexOf(f); return k < 0 || SUB[o] === undefined ? undefined : F0 + k * FB + SUB[o]; };
  const nV = n => F0 + n * FB;

  // ---------- quadrature in barycentric coordinates, weights sum to 1 ----------
  const perm = (a, d) => Array.from({ length: d + 1 }, (_, i) => Array.from({ length: d + 1 }, (_, j) => j === i ? 1 - d * a : a));
  const rule = (...g) => ({ L: g.flatMap(q => q[0]), w: g.flatMap(q => q[0].map(() => q[1])) });
  const g3 = Math.sqrt(0.6) / 2, line3 = rule([[[.5 - g3, .5 + g3], [.5 + g3, .5 - g3]], 5 / 18], [[[.5, .5]], 8 / 18]);
  const Q = {
    0: () => rule([[[1]], 1]), 1: () => line3,
    2: p => p < 2 ? rule([perm(1 / 6, 2), 1 / 3]) : rule([perm(0.445948490915965, 2), 0.223381589678011], [perm(0.091576213509771, 2), 0.109951743655322]),
    3: p => p < 2 ? rule([perm(0.1381966011250105, 3), .25]) : (() => { const a = 0.045503704125649649, b = .5 - a, e = []; for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) { const v = [a, a, a, a]; v[i] = v[j] = b; e.push(v); } return rule([perm(0.310885919263300610, 3), 0.112687925718015851], [perm(0.092735250310891226, 3), 0.073493043116361950], [e, 0.042546020777081466]); })(),
  };
  const edges = d => { const e = []; for (let i = 0; i <= d; i++) for (let j = i + 1; j <= d; j++) e.push([i, j]); return e; };
  const EDGES = [null, edges(1), edges(2), edges(3)];
  // value of each shape function and its derivative by each barycentric coordinate
  function shape(order, d, L) {
    const v = [], D = []; const unit = i => Array.from({ length: d + 1 }, (_, j) => i === j ? 1 : 0);
    if (order === 1) for (let i = 0; i <= d; i++) { v.push(L[i]); D.push(unit(i)); }
    else { for (let i = 0; i <= d; i++) { v.push(L[i] * (2 * L[i] - 1)); D.push(unit(i).map(q => q * (4 * L[i] - 1))); } for (const [i, j] of EDGES[d]) { v.push(4 * L[i] * L[j]); D.push(unit(i).map((_, q) => q === i ? 4 * L[j] : q === j ? 4 * L[i] : 0)); } }
    return { v, D };
  }

  // ---------- mesh geometry and nodes ----------
  function space(mesh, fields, periodic = []) {
    const { dim: d, nv, X: XV, ne, T } = mesh, nd = d + 1, gradL = new Float64Array(ne * nd * d), vol = new Float64Array(ne), hE = new Float64Array(ne);
    for (let e = 0; e < ne; e++) {
      const p = i => XV.subarray(d * T[nd * e + i], d * T[nd * e + i] + d), o = p(0), J = []; for (let i = 1; i <= d; i++) { const q = p(i); J.push(Array.from(q, (v, k) => v - o[k])); }
      let det, I; // rows of J are edge vectors; columns of the inverse are the gradients
      if (d === 1) { det = J[0][0]; I = [[1 / det]]; }
      else if (d === 2) { det = J[0][0] * J[1][1] - J[0][1] * J[1][0]; I = [[J[1][1] / det, -J[1][0] / det], [-J[0][1] / det, J[0][0] / det]]; }
      else { const c = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], k = c(J[1], J[2]); det = J[0][0] * k[0] + J[0][1] * k[1] + J[0][2] * k[2]; I = [k, c(J[2], J[0]), c(J[0], J[1])].map(r => r.map(v => v / det)); }
      vol[e] = Math.abs(det) / [1, 1, 2, 6][d]; let mx = 0;
      for (let k = 0; k < d; k++) { let s = 0; for (let i = 1; i <= d; i++) { gradL[(e * nd + i) * d + k] = I[i - 1][k]; s -= I[i - 1][k]; } gradL[(e * nd) * d + k] = s; }
      for (const [i, j] of EDGES[d]) { let s = 0; for (let k = 0; k < d; k++) s += (p(i)[k] - p(j)[k]) ** 2; mx = Math.max(mx, s); } hE[e] = Math.sqrt(mx);
    }
    const p2 = fields.some(f => f.order === 2), E = EDGES[d], npe = nd + (p2 ? E.length : 0), EN = new Int32Array(ne * npe); let XN = XV, nn = nv; const mids = [];
    if (p2) {
      const map = new Map(); for (let e = 0; e < ne; e++) { for (let i = 0; i < nd; i++) EN[e * npe + i] = T[e * nd + i]; E.forEach(([i, j], q) => { const a = T[e * nd + i], b = T[e * nd + j], k = a < b ? a * nv + b : b * nv + a; let id = map.get(k); if (id === undefined) { id = nn++; map.set(k, id); mids.push([a, b]); } EN[e * npe + nd + q] = id; }); }
      XN = new Float64Array(nn * d); XN.set(XV); mids.forEach(([a, b], i) => { for (let k = 0; k < d; k++) XN[(nv + i) * d + k] = (XV[a * d + k] + XV[b * d + k]) / 2; });
    } else EN.set(T);
    // periodic sides: map every node on the far side to its partner
    const master = Int32Array.from({ length: nn }, (_, i) => i);
    for (const ax of periodic) {
      const k = AX.indexOf(ax); if (k < 0 || k >= d) throw new Error(`Cannot make "${ax}" periodic on this domain`); let lo = Infinity, hi = -Infinity; for (let i = 0; i < nn; i++) { lo = Math.min(lo, XN[i * d + k]); hi = Math.max(hi, XN[i * d + k]); }
      const eps = 1e-7 * (hi - lo), key = i => { const s = []; for (let q = 0; q < d; q++) if (q !== k) s.push(Math.round(XN[i * d + q] / (eps * 100))); return s; }, map = new Map();
      for (let i = 0; i < nn; i++) if (XN[i * d + k] < lo + eps) map.set(key(i).join() + (i < nv ? 'v' : 'm'), i);
      const find = i => { const s = key(i), t = i < nv ? 'v' : 'm'; const rec = (q, a) => { if (q === s.length) return map.get(a.join() + t); for (const o of [0, -1, 1]) { const r = rec(q + 1, [...a, s[q] + o]); if (r !== undefined) return r; } }; return rec(0, []); };
      for (let i = 0; i < nn; i++) if (XN[i * d + k] > hi - eps) { const j = find(i); if (j === undefined) throw new Error(`The two ${ax} sides do not match, so they cannot be periodic. Use a single rectangle for periodic problems.`); master[i] = j; }
    }
    for (let i = 0; i < nn; i++) { let j = i; while (master[j] !== j) j = master[j]; master[i] = j; }
    // unknown numbering: grouped by node
    const dof = fields.map(() => new Int32Array(nn).fill(-1)); let ndof = 0; const nodeOf = [], fieldOf = [];
    for (let i = 0; i < nn; i++) if (master[i] === i) fields.forEach((f, k) => { if (f.order === 2 || i < nv) { dof[k][i] = ndof++; nodeOf.push(i); fieldOf.push(k); } });
    for (let i = 0; i < nn; i++) if (master[i] !== i) fields.forEach((f, k) => { dof[k][i] = dof[k][master[i]]; });
    const off = []; let nl = 0; for (const f of fields) { off.push(nl); nl += f.order === 2 ? npe : nd; }
    const LD = new Int32Array(ne * nl); for (let e = 0; e < ne; e++) fields.forEach((f, k) => { const c = f.order === 2 ? npe : nd; for (let a = 0; a < c; a++) LD[e * nl + off[k] + a] = dof[k][EN[e * npe + a]]; });
    return { mesh, d, nd, fields, gradL, vol, hE, npe, EN, XN, nn, nv, mids, dof, ndof, nodeOf, fieldOf, off, nl, LD, cnt: fields.map(f => f.order === 2 ? npe : nd) };
  }
  // element-point evaluator: fills V with coordinates and fields at a barycentric point
  function points(sp, L, w) { return { w, L, sh: L.map(l => [null, shape(1, sp.d, l), shape(2, sp.d, l)]) }; }
  function fillAt(sp, e, q, pts, V, G, U, Ut, Utt) { // G[order]: physical gradients of shape functions
    const { d, nd, gradL, mesh, LD, nl, off, cnt, fields } = sp, l = pts.L[q], T = mesh.T, XV = mesh.X;
    for (let k = 0; k < d; k++) { let s = 0; for (let i = 0; i < nd; i++) s += l[i] * XV[d * T[nd * e + i] + k]; V[k] = s; }
    for (let o = 1; o <= 2; o++) if (sp.has[o]) { const D = pts.sh[q][o].D; for (let a = 0; a < D.length; a++) for (let k = 0; k < d; k++) { let s = 0; for (let i = 0; i < nd; i++) s += D[a][i] * gradL[(e * nd + i) * d + k]; G[o][a * d + k] = s; } }
    for (let f = 0; f < fields.length; f++) {
      const o = fields[f].order, ph = pts.sh[q][o].v, g = G[o], b = F0 + f * FB, n = cnt[f], at = e * nl + off[f]; let v = 0, vt = 0, vtt = 0;
      for (let a = 0; a < n; a++) { const i = LD[at + a]; v += ph[a] * U[i]; if (Ut) { vt += ph[a] * Ut[i]; vtt += ph[a] * Utt[i]; } }
      V[b] = v; V[b + 4] = vt; V[b + 8] = vtt;
      for (let k = 0; k < d; k++) { let s = 0, r = 0; for (let a = 0; a < n; a++) { const i = LD[at + a]; s += g[a * d + k] * U[i]; if (Ut) r += g[a * d + k] * Ut[i]; } V[b + 1 + k] = s; V[b + 5 + k] = r; }
    }
  }
  const finish = sp => { sp.has = [0, sp.fields.some(f => f.order === 1), sp.fields.some(f => f.order === 2)]; sp.G = [null, new Float64Array((sp.d + 1) * sp.d), new Float64Array(10 * 3)]; return sp; };

  // compiled kernel: value terms [i][p] and their derivatives by every field slot
  function kernel(terms, fields, d) { // terms: [{i, p, e}] p=0 test value, p=1+k test gradient
    const slot = slotter(fields), list = terms.map(t => t.e), jac = [];
    for (const t of terms) { const vs = X.vars(t.e); for (const v of vs) { const [f, o = ''] = v.split('.'), k = fields.indexOf(f); if (k < 0) continue; const D = X.diff(t.e, v); if (isN(D, 0)) continue; jac.push({ i: t.i, p: t.p, k, q: o === '' || o === 't' || o === 'tt' ? 0 : 1 + AX.indexOf(o[0]), tm: o.endsWith('tt') ? 2 : o.endsWith('t') ? 1 : 0, n: list.length }); list.push(D); } }
    const varying = new Set(); list.slice(terms.length).forEach(e => X.vars(e, varying));
    const linear = ![...varying].some(v => fields.includes(v.split('.')[0]));
    return { terms, jac, res: X.compile(terms.map(t => t.e), slot), full: X.compile(list, slot), nout: list.length, linear, steady: !varying.has('t') };
  }

  class Problem {
    constructor(model, mesh, an) {
      this.model = model; this.an = an; const d = this.d = mesh.dim, names = an.fields;
      const fields = this.fields = model.fields.map(f => ({ name: f.name, order: +f.order === 2 ? 2 : 1 }));
      const sp = this.sp = finish(space(mesh, fields, model.periodic || []));
      let sys = an.sys; if (model.study.stab) sys = sys.map((s, i) => this.streamline(s, i));
      const terms = []; sys.forEach((s, i) => { if (!isN(s.S, 0)) terms.push({ i, p: 0, e: s.S }); s.G.forEach((g, k) => { if (!isN(g, 0)) terms.push({ i, p: 1 + k, e: g }); }); });
      this.K = kernel(terms, names, d); const pm = Math.max(...fields.map(f => f.order)); const q = Q[d](pm); this.pts = points(sp, q.L, q.w);
      this.boundary(); this.pattern(); this.V = new Float64Array(nV(names.length)); this.O = new Float64Array(Math.max(1, this.K.nout, ...this.bk.map(b => b.K.nout))); this.lu = null;
      this.linear = this.K.linear && this.bk.every(b => b.K.linear); this.steady = this.K.steady && this.bk.every(b => b.K.steady);
    }
    // streamline-upwind stabilisation written as an extra flux: tau * (beta . grad v) * residual
    streamline(s, i) {
      const d = this.d, u = this.an.fields[i], beta = [], kap = []; let R = s.S;
      for (let k = 0; k < d; k++) { beta.push(sub(X.diff(s.S, u + '.' + AX[k]), X.diff(s.G[k], u))); kap.push(X.diff(s.G[k], u + '.' + AX[k])); R = sub(R, X.diff(s.G[k], AX[k])); for (const f of this.an.fields) { const c = X.diff(s.G[k], f); if (!isN(c, 0)) R = sub(R, mul(c, X.vr(f + '.' + AX[k]))); } }
      if (beta.every(b => isN(b, 0))) return s;
      const sum = a => a.reduce((p, q) => add(p, q), num(0)), sq = e => X.pow(e, num(2)), h = X.vr('h');
      const tau = div(num(1), X.fn('sqrt', add(num(1e-30), add(mul(div(num(4), sq(h)), sum(beta.map(sq))), sq(div(mul(num(12 / d), sum(kap)), sq(h)))))));
      return { S: s.S, G: s.G.map((g, k) => isN(beta[k], 0) ? g : add(g, mul(mul(tau, beta[k]), R))) };
    }
    facesOf(on) {
      const { mesh } = this.sp, want = Array.isArray(on) ? on : [on], out = []; for (const w of want) if (w !== 'all' && !mesh.tags.includes(w)) throw new Error(`There is no boundary called "${w}". Boundaries here: ${mesh.tags.join(', ')}`);
      const ok = mesh.tags.map(t => want.includes('all') || want.includes(t)); for (let i = 0; i < mesh.nb; i++) if (ok[mesh.BT[i]]) out.push(i); return out;
    }
    boundary() {
      const { sp, an, model } = this, { mesh, d, nd, dof, EN, npe } = sp, names = an.fields, slot = slotter(names); this.fix = new Map(); this.bk = []; const cache = new Map(), fr = Q[d - 1](Math.max(...this.fields.map(f => f.order)));
      // nodes on each boundary face, normal and area
      this.face = i => {
        if (cache.has(i)) return cache.get(i); const e = mesh.BE[i], vs = mesh.BF.subarray(i * d, i * d + d), loc = []; for (let a = 0; a < nd; a++) if (vs.includes(mesh.T[e * nd + a])) loc.push(a);
        const opp = [...Array(nd).keys()].find(a => !loc.includes(a)), g = Array.from(sp.gradL.subarray((e * nd + opp) * d, (e * nd + opp + 1) * d)), len = Math.hypot(...g), n = g.map(v => -v / len), nodes = loc.map(a => EN[e * npe + a]);
        if (npe > nd) EDGES[d].forEach(([p, q], k) => { if (loc.includes(p) && loc.includes(q)) nodes.push(EN[e * npe + nd + k]); });
        const r = { e, loc, opp, n, area: sp.vol[e] * d * len, nodes }; cache.set(i, r); return r;
      };
      this.fpts = Array.from({ length: nd }, (_, opp) => points(sp, fr.L.map(l => { const r = [...l]; r.splice(opp, 0, 0); return r; }), fr.w));
      const bad = (e, what) => { for (const v of X.vars(e)) if (names.includes(v.split('.')[0]) || v === 'lambda') throw new Error(`${what} can depend only on position and time. Use a flux condition for values that depend on the unknowns.`); };
      const normalDep = e => ['nx', 'ny', 'nz'].some(v => X.vars(e).has(v));
      for (const b of model.bcs || []) {
        const i = names.indexOf(b.field); if (i < 0) throw new Error(`Boundary condition for unknown "${b.field}", which does not exist`); const e = an.sc.value(b.expr), fs = this.facesOf(b.on);
        if (b.type === 'value') { bad(e, 'A fixed value'); const et = X.diff(e, 't'), fn = X.compile([e, et, X.diff(et, 't')], slot), nd2 = normalDep(e); for (const f of fs) { const F = this.face(f); for (const n of F.nodes) { const j = dof[i][n]; if (j >= 0) this.fix.set(j, { fn, node: n, n: nd2 ? F.n : null }); } } }
        else if (b.type === 'flux') { if (isN(e, 0)) continue; if (names.some(f => X.vars(e).has(f + '.tt'))) throw new Error('A flux condition cannot contain a second time derivative'); this.bk.push({ faces: fs, K: kernel([{ i, p: 0, e: X.neg(e) }], names, d) }); }
        else throw new Error(`Finite elements accept "value" and "flux" boundary conditions, not "${b.type}"`);
      }
      for (const p of model.points || []) {
        const i = names.indexOf(p.field); if (i < 0) throw new Error(`Point condition for unknown "${p.field}", which does not exist`); const e = an.sc.value(p.expr); bad(e, 'A fixed point value'); const et = X.diff(e, 't'); let best = 0, bd = Infinity;
        for (let n = 0; n < sp.nv; n++) { let s = 0; for (let k = 0; k < d; k++) s += (sp.XN[n * d + k] - (p.at[k] || 0)) ** 2; if (s < bd) { bd = s; best = n; } } this.fix.set(dof[i][best], { fn: X.compile([e, et, X.diff(et, 't')], slot), node: best });
      }
    }
    pattern() {
      const { sp } = this, { ndof, LD, nl, mesh } = sp, free = this.free = new Int32Array(ndof).fill(-1); let n = 0; for (let i = 0; i < ndof; i++) if (!this.fix.has(i)) free[i] = n++; this.n = n; this.freeList = new Int32Array(n); for (let i = 0; i < ndof; i++) if (free[i] >= 0) this.freeList[free[i]] = i;
      if (n > 250000) throw new Error(`This model has ${n.toLocaleString('en')} unknowns, which is too many for a browser. Use a bigger element size.`);
      // element lists per unknown, then merge
      const cnt = new Int32Array(n + 1); for (let q = 0; q < LD.length; q++) { const f = free[LD[q]]; if (f >= 0) cnt[f + 1]++; } for (let i = 0; i < n; i++) cnt[i + 1] += cnt[i]; const el = new Int32Array(cnt[n]), nx = cnt.slice(); for (let e = 0; e < mesh.ne; e++) for (let a = 0; a < nl; a++) { const f = free[LD[e * nl + a]]; if (f >= 0) el[nx[f]++] = e; }
      const rp = new Int32Array(n + 1), mark = new Int32Array(n).fill(-1); let cap = LD.length * nl, ci = new Int32Array(cap), z = 0;
      for (let i = 0; i < n; i++) { const st = z; for (let p = cnt[i]; p < cnt[i + 1]; p++) { const e = el[p]; for (let b = 0; b < nl; b++) { const j = free[LD[e * nl + b]]; if (j >= 0 && mark[j] !== i) { mark[j] = i; ci[z++] = j; } } } ci.subarray(st, z).sort(); rp[i + 1] = z; }
      ci = ci.slice(0, z); this.A = { n, rp, ci, val: new Float64Array(z) }; const pos = this.pos = new Int32Array(mesh.ne * nl * nl).fill(-1), at = new Int32Array(n);
      for (let e = 0; e < mesh.ne; e++) for (let a = 0; a < nl; a++) { const i = free[LD[e * nl + a]]; if (i < 0) continue; for (let b = 0; b < nl; b++) { const j = free[LD[e * nl + b]]; if (j < 0) continue; let lo = rp[i], hi = rp[i + 1] - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (ci[m] < j) lo = m + 1; else hi = m; } pos[(e * nl + a) * nl + b] = lo; } }
      this.sym = null;
    }
    // integrate one kernel over (element e, points pts, weight w) into R and optionally the matrix
    local(K, e, pts, wt, st, R, val) {
      const { sp, V, O } = this, { d, nl, off, cnt, LD, fields, G } = sp, base = e * nl; V[4] = sp.hE[e]; V[5] = sp.mesh.dom[e];
      const Le = this.Le || (this.Le = new Float64Array(nl * nl)); if (val) Le.fill(0);
      for (let q = 0; q < pts.w.length; q++) {
        fillAt(sp, e, q, pts, V, G, st.U, st.Ut, st.Utt); const w = wt * pts.w[q]; (val ? K.full : K.res)(V, O);
        for (let m = 0; m < K.terms.length; m++) { const { i, p } = K.terms[m], c = w * O[m], o = off[i], or = fields[i].order; if (c === 0) continue; if (p === 0) { const f = pts.sh[q][or].v; for (let a = 0; a < cnt[i]; a++) R[LD[base + o + a]] += c * f[a]; } else { const g = G[or]; for (let a = 0; a < cnt[i]; a++) R[LD[base + o + a]] += c * g[a * d + p - 1]; } }
        if (val) for (let m = 0; m < K.jac.length; m++) {
          const j = K.jac[m], c = w * O[j.n] * (j.tm === 0 ? st.a0[j.k] : j.tm === 1 ? st.a1[j.k] : st.a2[j.k]); if (c === 0) continue; const na = cnt[j.i], nb = cnt[j.k], oa = off[j.i], ob = off[j.k], ra = fields[j.i].order, rb = fields[j.k].order, fa = pts.sh[q][ra].v, fb = pts.sh[q][rb].v, ga = G[ra], gb = G[rb];
          for (let a = 0; a < na; a++) { const t = c * (j.p === 0 ? fa[a] : ga[a * d + j.p - 1]), r = (oa + a) * nl + ob; if (j.q === 0) for (let b = 0; b < nb; b++) Le[r + b] += t * fb[b]; else for (let b = 0; b < nb; b++) Le[r + b] += t * gb[b * d + j.q - 1]; }
        }
      }
      if (val) { const pos = this.pos, at = e * nl * nl; for (let k = 0; k < nl * nl; k++) { const p = pos[at + k]; if (p >= 0) val[p] += Le[k]; } }
    }
    assemble(st, jac, react) {
      const { sp } = this, R = new Float64Array(sp.ndof), val = jac ? this.A.val.fill(0) : null, V = this.V; V[3] = st.t; V[9] = st.lambda || 0; V[6] = V[7] = V[8] = 0;
      for (let e = 0; e < sp.mesh.ne; e++) this.local(this.K, e, this.pts, sp.vol[e], st, R, val); if (react) react(R);
      for (const b of this.bk) for (const f of b.faces) { const F = this.face(f); for (let k = 0; k < this.d; k++) V[6 + k] = F.n[k]; this.local(b.K, F.e, this.fpts[F.opp], F.area, st, R, val); }
      return R;
    }
    setFixed(st, dt2) { const V = new Float64Array(this.V.length), O = [0, 0, 0], { d, XN, fieldOf } = this.sp; V[3] = st.t; for (const [i, b] of this.fix) { for (let k = 0; k < d; k++) { V[k] = XN[b.node * d + k]; V[6 + k] = b.n ? b.n[k] : 0; } b.fn(V, O); st.U[i] = O[0]; if (dt2 && dt2[fieldOf[i]] === 2) { st.fixT = st.fixT || new Map(); st.fixT.set(i, [O[1], O[2]]); } } }
    refactor() { const A = this.A; if (!this.sym) { const { nodeOf, XN, d } = this.sp, node = Int32Array.from(this.freeList, i => nodeOf[i]); this.sym = P.LU.symbolic(A, node, g => Array.from(XN.subarray(g * d, g * d + d)), d); } this.lu = P.LU.factor(this.sym, A.val); this.stats.factors++; this.rowScale = new Float64Array(A.n); for (let i = 0; i < A.n; i++) { let m = 0; for (let p = A.rp[i]; p < A.rp[i + 1]; p++) m = Math.max(m, Math.abs(A.val[p])); this.rowScale[i] = m ? 1 / m : 1; } }
    rates(st) { if (!st.Ht) return; const { fieldOf } = this.sp; for (let i = 0; i < st.U.length; i++) { const k = fieldOf[i]; st.Ut[i] = st.a1[k] * st.U[i] + st.Ht[i]; st.Utt[i] = st.a2[k] * st.U[i] + st.Htt[i]; } if (st.fixT) for (const [i, [v, a]] of st.fixT) { st.Ut[i] = v; st.Utt[i] = a; } }
    // Newton's method with line search; the factorisation is kept while it still converges fast
    newton(st, { tol = 1e-8, max = 40, key = '', log } = {}) {
      const { freeList: fl, n } = this, { fieldOf } = this.sp, nf = this.fields.length; if (!n) { this.rates(st); return 0; }
      const nrm = R => { let s = 0; for (let i = 0; i < n; i++) s += (R[fl[i]] * (this.rowScale ? this.rowScale[i] : 1)) ** 2; return Math.sqrt(s / n); };
      const reuse = this.lu && this.key === key; let fresh = false, prev = Infinity; this.rates(st);
      if (this.linear) {
        const R = this.assemble(st, !(reuse && this.steady)); if (!(reuse && this.steady)) { this.refactor(); this.key = key; } const x = this.lu.solve(Float64Array.from(fl, i => -R[i])); for (let i = 0; i < n; i++) st.U[fl[i]] += x[i]; this.rates(st); this.check(st.U); return 1;
      }
      let need = !reuse, R = this.assemble(st, need);
      for (let it = 1; it <= max; it++) {
        if (need) { if (it > 1) R = this.assemble(st, true); this.refactor(); this.key = key; fresh = true; need = false; }
        const r0 = nrm(R), x = this.lu.solve(Float64Array.from(fl, i => -R[i]), true), old = st.U.slice(); let s = 1, r1;
        for (let k = 0; ; k++) { for (let i = 0; i < n; i++) st.U[fl[i]] = old[fl[i]] + s * x[i]; this.rates(st); R = this.assemble(st, false); r1 = nrm(R); if (r1 <= r0 * (1 - 0.1 * s) || r0 < 1e-13 || k >= 7) break; s /= 2; }
        const du = new Float64Array(nf), uu = new Float64Array(nf), c = new Float64Array(nf); for (let i = 0; i < n; i++) { const g = fl[i], k = fieldOf[g]; du[k] += (s * x[i]) ** 2; } for (let i = 0; i < st.U.length; i++) { const k = fieldOf[i]; uu[k] += st.U[i] ** 2; c[k]++; }
        const top = Math.max(...uu.map((v, k) => Math.sqrt(v / c[k]))); let err = 0; for (let k = 0; k < nf; k++) err = Math.max(err, Math.sqrt(du[k] / c[k]) / Math.max(Math.sqrt(uu[k] / c[k]), 1e-4 * top, 1e-14));
        if (log) log(it, err, s); this.stats.newton++;
        if (!(r1 < Infinity)) { if (!fresh) { st.U.set(old); need = true; continue; } throw new Error('The solution became infinite or undefined (NaN). Check for division by zero, or start from a better initial value.'); }
        const rate = it > 1 && prev < Infinity ? err / prev : 1; if (s === 1 && (err < tol || rate < 0.5 && err * rate / (1 - rate) < tol)) return it; if (s === 1 && err > 0.2 * prev || s < 1 || err > 0.1 && it > 1) { need = true; if (s < 1 && !fresh) st.U.set(old), this.rates(st), R = this.assemble(st, false); } prev = err; fresh = false;
        if (it > 3 && this.stats.newton && !need && err > 0.05) need = true;
      }
      const e = new Error('Newton iterations did not converge. Try a better initial value, a finer mesh, or reach the final parameter in smaller steps.'); e.newton = true; throw e;
    }
    check(U) { for (let i = 0; i < U.length; i++) if (!(Math.abs(U[i]) < 1e200)) throw new Error('The solution grew without limit. Check the signs in the equation, or use a smaller time step.'); }
    init(text) {
      const { an, sp } = this, names = an.fields, a = P.assignments(text, an.sc, [...names, ...names.map(n => n + 't')], 'Initial values'), slot = slotter(names), V = new Float64Array(this.V.length), O = [0], U = new Float64Array(sp.ndof), W = new Float64Array(sp.ndof);
      names.forEach((n, k) => [[n, U], [n + 't', W]].forEach(([q, A]) => { if (!a[q]) return; const f = X.compile([a[q]], slot); for (let i = 0; i < sp.nn; i++) { const g = sp.dof[k][i]; if (g < 0) continue; for (let c = 0; c < sp.d; c++) V[c] = sp.XN[i * sp.d + c]; f(V, O); A[g] = O[0]; } })); return { U, W };
    }
    frame(st, extra) { // values on nodes for each field, plus boundary fluxes from the residual
      const { sp } = this, u = this.fields.map((f, k) => { const n = f.order === 2 ? sp.nn : sp.nv, a = new Float64Array(n); for (let i = 0; i < n; i++) a[i] = st.U[sp.dof[k][i]]; return a; }); let flux = null;
      if (!extra) { flux = {}; this.assemble(st, false, R => { sp.mesh.tags.forEach((t, ti) => { const seen = new Set(); for (let i = 0; i < sp.mesh.nb; i++) if (sp.mesh.BT[i] === ti) for (const n of this.face(i).nodes) this.fields.forEach((f, k) => { if (sp.dof[k][n] >= 0) seen.add(sp.dof[k][n]); }); const s = this.fields.map(() => 0); for (const g of seen) s[sp.fieldOf[g]] += R[g]; flux[t] = s; }); }); }
      return { t: st.t, u, flux, ...extra };
    }
    solve(cb = () => { }) {
      const { model, sp, an } = this, nf = this.fields.length, s = model.study; this.stats = { unknowns: this.n, elements: sp.mesh.ne, factors: 0, newton: 0, steps: 0 }; const { U, W } = this.init(model.init), one = v => new Array(nf).fill(v), frames = [];
      const st = { t: 0, U, Ut: new Float64Array(U.length), Utt: new Float64Array(U.length), a0: one(1), a1: one(0), a2: one(0) };
      if (s.type === 'eigen') { frames.push(...this.eigen(st, s)); }
      else if (s.type !== 'time') { this.setFixed(st); this.newton(st, { log: (i, e) => cb({ text: `Newton iteration ${i}, change ${e.toExponential(1)}` }) }); frames.push(this.frame(st)); }
      else this.march(st, W, s, cb, frames);
      return { kind: 'fem', sp: { ...sp }, fields: this.fields, frames, stats: this.stats };
    }
    march(st, W, s, cb, frames) {
      const { an, sp } = this, ord = an.torder, nf = ord.length, T1 = s.t1, n = st.U.length, fo = sp.fieldOf; if (!(T1 > 0 && s.dt > 0)) throw new Error('End time and time step must be positive');
      const nF = Math.max(1, Math.min(s.frames || 40, 400)); let t = 0, dt = Math.min(s.dt, T1), U0 = st.U.slice(), U1 = null, dtp = 0, Vn = W, An = new Float64Array(n); if (T1 / dt > 200000) throw new Error('Too many time steps. Use a larger time step.');
      if (ord.every(o => o === 2)) { // initial acceleration from the equation itself
        const a0 = { ...st, U: U0, Ut: Vn, Utt: An, a0: ord.map(() => 0), a2: ord.map(() => 1) }, R = this.assemble(a0, true); let ok = true; try { this.refactor(); } catch (e) { ok = false; } if (ok) { const x = this.lu.solve(Float64Array.from(this.freeList, i => -R[i])); this.freeList.forEach((g, i) => { An[g] = x[i]; }); } this.key = 'x';
      }
      st.Ht = new Float64Array(n); st.Htt = new Float64Array(n); frames.push(this.frame({ ...st, U: U0, Ut: Vn, Utt: An })); let next = 1, step = 0; const tol = s.tol || 1e-3; let base = dt;
      while (t < T1 * (1 - 1e-10)) {
        const tn = T1 * next / nF; let h = s.adaptive ? base : dt; const left = tn - t; h = s.adaptive || nF * dt > T1 * 1.0001 ? (h >= left * (1 - 1e-9) ? left : left < 2 * h ? left / 2 : h) : left / Math.max(1, Math.round(left / dt - 1e-9)); // land on every output time
        const w = U1 && s.scheme !== 'euler' ? h / dtp : 0, e1 = (1 + 2 * w) / (1 + w) / h, c0 = -(1 + w) / h, cm = w * w / (1 + w) / h; ord.forEach((o, k) => { st.a1[k] = o === 2 ? 2 / h : o === 1 ? e1 : 0; st.a2[k] = o === 2 ? 4 / (h * h) : 0; });
        for (let i = 0; i < n; i++) { const o = ord[fo[i]]; if (o === 1) { st.Ht[i] = c0 * U0[i] + (w ? cm * U1[i] : 0); st.Htt[i] = 0; } else if (o === 2) { st.Ht[i] = -2 / h * U0[i] - Vn[i]; st.Htt[i] = -4 / (h * h) * U0[i] - 4 / h * Vn[i] - An[i]; } }
        const pred = new Float64Array(n); for (let i = 0; i < n; i++) pred[i] = U1 ? U0[i] + h / dtp * (U0[i] - U1[i]) : U0[i]; st.U = this.linear ? U0.slice() : pred.slice(); st.t = t + h; this.setFixed(st, ord);
        let bad = false, err = 0; try { this.newton(st, { tol: 1e-5, max: s.adaptive ? 12 : 25, key: st.a1.map(v => v.toPrecision(8)).join() }); } catch (e) { if (!s.adaptive || h < 1e-9 * T1) throw e; bad = true; }
        if (!bad && s.adaptive && U1) { const mx = new Float64Array(nf), df = new Float64Array(nf); for (let i = 0; i < n; i++) if (ord[fo[i]]) { mx[fo[i]] = Math.max(mx[fo[i]], Math.abs(st.U[i])); df[fo[i]] = Math.max(df[fo[i]], Math.abs(st.U[i] - pred[i])); } for (let k = 0; k < nf; k++) if (mx[k]) err = Math.max(err, df[k] / mx[k] / (10 * tol)); if (err > 2) bad = true; }
        if (bad) { base = h * 0.4; if (base < 1e-10 * T1) throw new Error('The time step became too small. The solution may be blowing up at t = ' + t.toPrecision(4)); this.stats.rejected = (this.stats.rejected || 0) + 1; continue; }
        if (s.adaptive) base = h >= base * 0.5 ? h * Math.min(1.6, Math.max(0.4, 0.8 / Math.sqrt(err + 1e-3))) : base; if (s.dtmax) base = Math.min(base, s.dtmax); this.check(st.U);
        Vn = st.Ut.slice(); An = st.Utt.slice(); U1 = U0; U0 = st.U.slice(); dtp = h; t = Math.abs(t + h - tn) < 1e-9 * T1 ? tn : t + h; st.t = t; step++; this.stats.steps = step;
        if (t >= tn * (1 - 1e-12)) { frames.push(this.frame(st)); next++; } cb({ text: `t = ${t.toPrecision(4)} of ${T1}`, frac: t / T1, live: { kind: 'fem', sp, fields: this.fields, frames } });
      }
    }
    // ---------- eigenvalues: shift-invert block Krylov for symmetric K x = lambda M x ----------
    eigen(st, s) {
      const { A, n, freeList: fl } = this, want = Math.min(Math.max(1, s.count || 6), Math.max(1, n - 1)); if (!this.linear) throw new Error('Eigenvalue studies need equations that are linear in the unknowns'); st.U.fill(0); this.setFixed(st); if (st.U.some(v => v !== 0)) throw new Error('Eigenvalue studies need fixed values of 0 on the boundary');
      st.lambda = 0; let R = this.assemble(st, true); if (R.some((v, i) => this.free[i] >= 0 && Math.abs(v) > 1e-14)) throw new Error('Eigenvalue studies need equations without source terms'); const K = A.val.slice(); st.lambda = 1; this.assemble(st, true); const M = K.map((v, i) => v - A.val[i]); st.lambda = 2; this.assemble(st, true); let nl = 0, mk = 0; K.forEach((v, i) => { nl = Math.max(nl, Math.abs(v - 2 * M[i] - A.val[i])); mk = Math.max(mk, Math.abs(v), Math.abs(M[i])); }); if (nl > 1e-9 * mk) throw new Error('"lambda" must enter the equations linearly');
      const { rp, ci } = A; let asK = 0, asM = 0, mm = 0; mk = 0; const find = (i, j) => { let lo = rp[i], hi = rp[i + 1] - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (ci[m] < j) lo = m + 1; else hi = m; } return lo; };
      const dK = [], dM = []; for (let i = 0; i < n; i++) for (let p = rp[i]; p < rp[i + 1]; p++) { const q = find(ci[p], i); asK = Math.max(asK, Math.abs(K[p] - K[q])); asM = Math.max(asM, Math.abs(M[p] - M[q])); mk = Math.max(mk, Math.abs(K[p])); mm = Math.max(mm, Math.abs(M[p])); if (ci[p] === i) { dK.push(K[p]); dM.push(M[p]); } }
      if (asK > 1e-8 * mk || asM > 1e-8 * mm) throw new Error('This version finds eigenvalues only for symmetric problems. Convection terms or one-way coupling make this one unsymmetric.');
      const mv = (B, x) => { const y = new Float64Array(n); for (let i = 0; i < n; i++) { let t = 0; for (let p = rp[i]; p < rp[i + 1]; p++) t += B[p] * x[ci[p]]; y[i] = t; } return y; }, dot = (a, b) => { let t = 0; for (let i = 0; i < n; i++) t += a[i] * b[i]; return t; };
      let sig = +s.shift || 0; const sizeR = dK.reduce((a, v) => a + Math.abs(v), 0) / dM.reduce((a, v) => a + Math.abs(v), 0); for (let k = 0; ; k++) { for (let p = 0; p < K.length; p++) A.val[p] = K[p] - sig * M[p]; try { this.refactor(); break; } catch (e) { if (k > 3) throw e; sig -= 1e-4 * sizeR * (k + 1); } }
      const bs = 4; let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - .5; let start = Array.from({ length: bs }, () => Float64Array.from({ length: n }, rnd)), best;
      for (let round = 0; round < 6; round++) {
        const m = Math.min(n, Math.max(2 * want + 24, 40)), Vs = [], MV = [], T = []; const push = x => { const n0 = Math.sqrt(Math.abs(dot(x, mv(M, x)))); for (let r = 0; r < 2; r++) for (let j = 0; j < Vs.length; j++) { const c = dot(x, MV[j]); for (let i = 0; i < n; i++) x[i] -= c * Vs[j][i]; } const y = mv(M, x), q = Math.sqrt(Math.max(0, dot(x, y))); if (!(q > 1e-10 * n0) || !(q > 0)) return; Vs.push(x.map(v => v / q)); MV.push(y.map(v => v / q)); };
        start.forEach(x => push(this.lu.solve(mv(M, x)))); const OP = []; for (let j = 0; j < Vs.length; j++) { OP.push(this.lu.solve(MV[j])); if (Vs.length < m) push(OP[j].slice()); }
        const k = Vs.length; for (let i = 0; i < k; i++) T.push(Vs.map((_, j) => (dot(MV[i], OP[j]) + dot(MV[j], OP[i])) / 2)); const { w, Z } = jacobi(T), id = w.map((v, i) => i).sort((a, b) => Math.abs(w[b]) - Math.abs(w[a])).slice(0, Math.min(k, want + bs));
        const ritz = id.map(q => { const x = new Float64Array(n); for (let j = 0; j < k; j++) for (let i = 0; i < n; i++) x[i] += Z[j][q] * Vs[j][i]; return { x, lam: sig + 1 / w[q] }; }); best = ritz.slice(0, want); let worst = 0;
        for (const r of best) { const a = mv(K, r.x), b = mv(M, r.x); let u = 0, v = 0; for (let i = 0; i < n; i++) { u += (a[i] - r.lam * b[i]) ** 2; v += a[i] ** 2 + (r.lam * b[i]) ** 2; } worst = Math.max(worst, Math.sqrt(u / (v + 1e-300) )); } if (worst < 1e-7 || k >= n) break; start = ritz.map(r => r.x);
      }
      return best.sort((a, b) => a.lam - b.lam).map(r => { const U = new Float64Array(st.U.length); let m = 0; r.x.forEach((v, i) => { U[fl[i]] = v; if (Math.abs(v) > Math.abs(m)) m = v; }); for (let i = 0; i < U.length; i++) U[i] /= m; return this.frame({ ...st, U }, { lambda: r.lam }); });
    }
  }
  function jacobi(A) { // dense symmetric eigenproblem
    const n = A.length, a = A.map(r => Float64Array.from(r)), Z = Array.from({ length: n }, (_, i) => Float64Array.from({ length: n }, (_, j) => i === j ? 1 : 0));
    for (let sweep = 0; sweep < 60; sweep++) {
      let off = 0, dg = 0; for (let i = 0; i < n; i++) { dg += a[i][i] ** 2; for (let j = 0; j < i; j++) off += a[i][j] ** 2; } if (off <= 1e-28 * dg) break;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) { if (Math.abs(a[p][q]) < 1e-300) continue; const th = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c; for (let k = 0; k < n; k++) { const u = a[k][p], v = a[k][q]; a[k][p] = c * u - s * v; a[k][q] = s * u + c * v; } for (let k = 0; k < n; k++) { const u = a[p][k], v = a[q][k]; a[p][k] = c * u - s * v; a[q][k] = s * u + c * v; } for (let k = 0; k < n; k++) { const u = Z[k][p], v = Z[k][q]; Z[k][p] = c * u - s * v; Z[k][q] = s * u + c * v; } }
    } return { w: a.map((r, i) => r[i]), Z };
  }
  P.fem = { Problem, kernel, space, finish, points, fillAt, shape, slotter, nV, F0, FB, Q, EDGES, BASE };
})(typeof self !== 'undefined' ? self : globalThis);
