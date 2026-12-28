// Sparse direct solver: multifrontal LU with nested dissection and threshold pivoting.
// Pivots that are too small in one front are passed up to the parent front, so saddle-point
// systems (Stokes, mixed forms) work without special treatment.
(function (root) {
  const P = root.PDE;
  // A: {n, rp, ci} with a symmetric pattern. node[i]: mesh node of unknown i. xyz(node) -> coordinates.
  function symbolic(A, node, xyz, dim) {
    const { n, rp, ci } = A, ids = new Map(), members = [];
    for (let i = 0; i < n; i++) { let g = ids.get(node[i]); if (g === undefined) { ids.set(node[i], g = members.length); members.push([]); } members[g].push(i); }
    const ng = members.length, gOf = new Int32Array(n); members.forEach((m, g) => m.forEach(i => { gOf[i] = g; }));
    const co = members.map(m => xyz(node[m[0]])), adj = members.map((m, g) => { const s = new Set(); for (const i of m) for (let p = rp[i]; p < rp[i + 1]; p++) if (gOf[ci[p]] !== g) s.add(gOf[ci[p]]); return Int32Array.from(s); });
    const per = n / ng, side = new Int32Array(ng), fronts = []; let stamp = 0;
    const build = list => {
      const kids = []; let own = list;
      if (list.length * per > 36) {
        let ax = 0, ext = -1; for (let d = 0; d < dim; d++) { let a = Infinity, b = -Infinity; for (const g of list) { a = Math.min(a, co[g][d]); b = Math.max(b, co[g][d]); } if (b - a > ext) { ext = b - a; ax = d; } }
        const s = [...list].sort((a, b) => co[a][ax] - co[b][ax] || a - b), m = s.length >> 1; let best = null;
        for (const cut of s.length > 400 ? [m, Math.floor(s.length * .46), Math.floor(s.length * .54)] : [m]) {
          const sa = ++stamp, sb = ++stamp; s.forEach((g, i) => { side[g] = i < cut ? sa : sb; });
          const pick = (lo, hi, o) => s.slice(lo, hi).filter(g => adj[g].some(q => side[q] === o)), a = pick(0, cut, sb), b = pick(cut, s.length, sa), sep = a.length <= b.length ? a : b;
          if (!best || sep.length < best.sep.length) best = { sep, cut };
        }
        const S = new Set(best.sep), L = s.slice(0, best.cut).filter(g => !S.has(g)), R = s.slice(best.cut).filter(g => !S.has(g));
        if (L.length && R.length) { own = best.sep; kids.push(build(L), build(R)); }
      }
      fronts.push({ own: Int32Array.from(own.flatMap(g => members[g])), kids }); return fronts.length - 1;
    };
    build([...Array(ng).keys()]);
    const fOf = new Int32Array(n); fronts.forEach((f, k) => f.own.forEach(i => { fOf[i] = k; }));
    // position of the transposed entry
    const tp = new Int32Array(ci.length), next = Int32Array.from(rp.subarray(0, n));
    for (let i = 0; i < n; i++) for (let p = rp[i]; p < rp[i + 1]; p++) tp[p] = next[ci[p]]++; // columns sorted + symmetric pattern
    return { n, rp, ci, fronts, fOf, tp };
  }
  function factor(S, val) {
    const { n, rp, ci, fronts, fOf, tp } = S, rs = new Float64Array(n), cs = new Float64Array(n);
    for (let i = 0; i < n; i++) { let m = 0; for (let p = rp[i]; p < rp[i + 1]; p++) { const v = Math.abs(val[p]); if (v > m) m = v; } if (!(m < Infinity)) throw new Error('The solution became infinite or undefined (NaN). Check for division by zero, or use a smaller time step.'); rs[i] = m > 0 ? 1 / m : 1; }
    for (let i = 0; i < n; i++) for (let p = rp[i]; p < rp[i + 1]; p++) { const v = Math.abs(val[p]) * rs[i]; if (v > cs[ci[p]]) cs[ci[p]] = v; }
    for (let i = 0; i < n; i++) cs[i] = cs[i] > 0 ? 1 / cs[i] : 1;
    const rpos = new Int32Array(n).fill(-1), cpos = new Int32Array(n).fill(-1), out = [], cbs = []; let flops = 0;
    for (let f = 0; f < fronts.length; f++) {
      const { own, kids } = fronts[f], ch = kids.map(k => { const c = cbs[k]; cbs[k] = null; return c; });
      const R = Array.from(own), C = Array.from(own);
      for (const c of ch) for (let i = 0; i < c.nd; i++) { R.push(c.R[i]); C.push(c.C[i]); }
      const nf = R.length; R.forEach((i, k) => { rpos[i] = k; }); C.forEach((i, k) => { cpos[i] = k; });
      const addB = j => { if (rpos[j] < 0) { rpos[j] = cpos[j] = R.length; R.push(j); C.push(j); } };
      for (const i of own) for (let p = rp[i]; p < rp[i + 1]; p++) if (fOf[ci[p]] > f) addB(ci[p]);
      // a delayed row index may also be waiting only on the row side, so boundary entries are found by front number
      for (const c of ch) for (let i = c.nd; i < c.R.length; i++) if (fOf[c.R[i]] > f) addB(c.R[i]);
      const m = R.length, W = new Float64Array(m * m);
      for (const i of own) {
        const a = rpos[i] * m, ic = cpos[i];
        for (let p = rp[i]; p < rp[i + 1]; p++) { const j = ci[p]; if (fOf[j] < f) continue; W[a + cpos[j]] += val[p] * rs[i] * cs[j]; if (fOf[j] > f) W[rpos[j] * m + ic] += val[tp[p]] * rs[j] * cs[i]; }
      }
      for (const c of ch) { const k = c.R.length, cp = c.C.map(j => cpos[j]); for (let i = 0; i < k; i++) { const a = rpos[c.R[i]] * m, b = i * k; for (let j = 0; j < k; j++) W[a + cp[j]] += c.W[b + j]; } }
      for (const i of R) rpos[i] = -1; for (const j of C) cpos[j] = -1;
      // partial factorisation of the first nf rows and columns
      let k = 0, end = nf; const last = f === fronts.length - 1, tau = last ? 0 : 0.01;
      while (k < end) {
        let mf = 0, r = -1, ma = 0;
        for (let i = k; i < m; i++) { const v = Math.abs(W[i * m + k]); if (i < nf && v > mf) { mf = v; r = i; } if (v > ma) ma = v; }
        if (r < 0 || mf < tau * ma || mf < 1e-13) { // unusable column: try it later, or hand it to the parent
          end--; if (end > k) { for (let i = 0; i < m; i++) { const q = i * m, t = W[q + k]; W[q + k] = W[q + end]; W[q + end] = t; } const t = C[k]; C[k] = C[end]; C[end] = t; } continue;
        }
        end = nf; // a new pivot may make skipped columns usable again
        if (r !== k) { const a = k * m, b = r * m; for (let j = 0; j < m; j++) { const t = W[a + j]; W[a + j] = W[b + j]; W[b + j] = t; } const t = R[k]; R[k] = R[r]; R[r] = t; }
        const a = k * m, pv = 1 / W[a + k];
        for (let i = k + 1; i < m; i++) { const b = i * m, l = W[b + k] * pv; if (l === 0) { W[b + k] = 0; continue; } W[b + k] = l; const e = i < nf ? m : nf; for (let j = k + 1; j < e; j++) W[b + j] -= l * W[a + j]; }
        k++;
      }
      const np = k, nc = m - np; if (last && np < nf) throw new Error('The system is singular, so there is no unique solution. Usually a value must be fixed somewhere: set a "value" boundary condition, or fix the value at one point.');
      // trailing block of the non-pivot rows and columns
      for (let kb = 0; kb < np; kb += 48) {
        const ke = Math.min(np, kb + 48);
        for (let i = nf; i < m; i++) {
          const b = i * m; let q = kb;
          for (; q + 3 < ke; q += 4) { const l0 = W[b + q], l1 = W[b + q + 1], l2 = W[b + q + 2], l3 = W[b + q + 3], a0 = q * m, a1 = a0 + m, a2 = a1 + m, a3 = a2 + m; if (l0 === 0 && l1 === 0 && l2 === 0 && l3 === 0) continue; for (let j = nf; j < m; j++) W[b + j] -= l0 * W[a0 + j] + l1 * W[a1 + j] + l2 * W[a2 + j] + l3 * W[a3 + j]; }
          for (; q < ke; q++) { const l = W[b + q], a = q * m; if (l !== 0) for (let j = nf; j < m; j++) W[b + j] -= l * W[a + j]; }
        }
      }
      flops += 2 * np * nc * nc;
      const cb = new Float64Array(nc * nc); for (let i = 0; i < nc; i++) cb.set(W.subarray((np + i) * m + np, (np + i + 1) * m), i * nc);
      cbs[f] = { W: cb, R: R.slice(np), C: C.slice(np), nd: nf - np };
      const L = new Float64Array(m * np); for (let i = 0; i < m; i++) L.set(W.subarray(i * m, i * m + np), i * np); // L below, U on/above the diagonal of the pivot block
      const U = new Float64Array(np * nc); for (let i = 0; i < np; i++) U.set(W.subarray(i * m + np, (i + 1) * m), i * nc);
      out.push({ np, m, R: Int32Array.from(R), C: Int32Array.from(C), L, U });
    }
    const work = new Float64Array(n);
    const once = b => {
      const y = work; for (let i = 0; i < n; i++) y[i] = b[i] * rs[i]; const x = new Float64Array(n), z = out.map(o => new Float64Array(o.np));
      for (let f = 0; f < out.length; f++) { const { np, m, R, L } = out[f], w = z[f]; for (let i = 0; i < m; i++) { const a = i * np, e = Math.min(i, np); let s = y[R[i]]; for (let j = 0; j < e; j++) s -= L[a + j] * w[j]; if (i < np) w[i] = s; else y[R[i]] = s; } }
      for (let f = out.length - 1; f >= 0; f--) { const { np, m, C, L, U } = out[f], w = z[f], nc = m - np; for (let i = np - 1; i >= 0; i--) { let s = w[i]; const a = i * nc; for (let j = 0; j < nc; j++) s -= U[a + j] * x[C[np + j]]; const q = i * np; for (let j = i + 1; j < np; j++) s -= L[q + j] * x[C[j]]; x[C[i]] = s / L[q + i]; } }
      for (let i = 0; i < n; i++) x[i] *= cs[i]; return x;
    };
    const solve = (b, quick) => { // one step of iterative refinement unless quick
      const x = once(b); if (quick) return x; const r = new Float64Array(n); for (let i = 0; i < n; i++) { let s = b[i]; for (let p = rp[i]; p < rp[i + 1]; p++) s -= val[p] * x[ci[p]]; r[i] = s; }
      const d = once(r); for (let i = 0; i < n; i++) x[i] += d[i]; return x;
    };
    return { solve, flops, nnz: out.reduce((s, o) => s + o.L.length + o.U.length, 0) };
  }
  P.LU = { symbolic, factor };
})(typeof self !== 'undefined' ? self : globalThis);
