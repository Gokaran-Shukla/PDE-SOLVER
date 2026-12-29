// Finite volumes on several processor cores. Each worker owns a part of the cells and keeps a copy of the nearby ones;
// copies are refreshed by messages after every stage, so the answer is the same as on one core.
(function (root) {
  const P = root.PDE;
  function split(cen, d, ne, parts) { // recursive bisection across the longest side
    const own = new Uint8Array(ne), rec = (ids, a, b) => { if (b - a === 1) { for (const e of ids) own[e] = a; return; } let ax = 0, best = -1; for (let k = 0; k < d; k++) { let lo = Infinity, hi = -Infinity; for (const e of ids) { const v = cen[e * d + k]; if (v < lo) lo = v; if (v > hi) hi = v; } if (hi - lo > best) { best = hi - lo; ax = k; } } ids.sort((p, q) => cen[p * d + ax] - cen[q * d + ax] || p - q); const m = (a + b) >> 1, c = Math.round(ids.length * (m - a) / (b - a)); rec(ids.slice(0, c), a, m); rec(ids.slice(c), m, b); };
    rec(Uint32Array.from({ length: ne }, (_, i) => i), 0, parts); return own;
  }
  // the piece of a full problem that worker `me` works on: its own cells first, then copies
  function piece(full, own, me) {
    const { mesh, d, faces, sp, cen } = full, ne = mesh.ne, nd = d + 1, S = new Uint8Array(ne), byFace = () => { const a = []; for (const f of faces) if (f.r >= 0) { if (S[f.l] && !S[f.r]) a.push(f.r); if (S[f.r] && !S[f.l]) a.push(f.l); } for (const e of a) S[e] = 1; };
    const byVertex = () => { const v = new Uint8Array(mesh.nv); for (let e = 0; e < ne; e++) if (S[e]) for (let a = 0; a < nd; a++) v[mesh.T[e * nd + a]] = 1; for (let e = 0; e < ne; e++) if (!S[e]) for (let a = 0; a < nd; a++) if (v[mesh.T[e * nd + a]]) { S[e] = 1; break; } };
    for (let e = 0; e < ne; e++) S[e] = own[e] === me ? 1 : 0; byFace(); byVertex(); byFace(); // slopes next door need the limits at their corners, which need one more ring
    const ids = [], at = new Int32Array(ne).fill(-1); for (let e = 0; e < ne; e++) if (own[e] === me) ids.push(e); const owned = ids.length; for (let e = 0; e < ne; e++) if (S[e] && own[e] !== me) ids.push(e); ids.forEach((e, i) => { at[e] = i; });
    const vt = new Int32Array(mesh.nv).fill(-1); let nv = 0; const T = new Int32Array(ids.length * nd), pick = (a, w = 1) => { const r = new a.constructor(ids.length * w); ids.forEach((e, i) => { for (let k = 0; k < w; k++) r[i * w + k] = a[e * w + k]; }); return r; }; ids.forEach((e, i) => { for (let a = 0; a < nd; a++) { const v = mesh.T[e * nd + a]; if (vt[v] < 0) vt[v] = nv++; T[i * nd + a] = vt[v]; } });
    const s = Object.create(full); s.mesh = { ...mesh, ne: ids.length, nv, T, dom: pick(mesh.dom) }; s.sp = { ...sp, vol: pick(sp.vol), hE: pick(sp.hE) }; s.cen = pick(cen, d); s.owned = owned; s.ids = ids; s.faces = []; for (const f of faces) if (S[f.l] && (f.r < 0 || S[f.r])) s.faces.push({ ...f, l: at[f.l], r: f.r < 0 ? f.r : at[f.r] }); s.alloc(); s.at = at; return s;
  }
  // links: one message port per worker (none at `me`). talk() sends one message to everyone and waits for theirs.
  function talker(links, me) {
    const q = links.map(() => []); let wake = null; const ready = () => links.every((l, i) => i === me || q[i].length); links.forEach((l, i) => { if (i !== me) l.onmessage = e => { q[i].push(e.data); if (wake && ready()) { const w = wake; wake = null; w(); } }; });
    return async make => { links.forEach((l, i) => { if (i !== me) { const m = make(i); l.postMessage(m); } }); if (!ready()) await new Promise(r => { wake = r; }); return q.map((a, i) => i === me ? null : a.shift()); };
  }
  async function march(full, links, me, cb) {
    const n = links.length, { N, mesh } = full, s = full.model.study, T1 = s.t1, nF = Math.max(1, Math.min(s.frames || 40, 400)), cfl = s.cfl || .4, own = split(full.cen, full.d, mesh.ne, n), w = piece(full, own, me), talk = talker(links, me), m = w.ids.length * N, mo = w.owned * N;
    const want = links.map(() => []); for (let i = w.owned; i < w.ids.length; i++) want[own[w.ids[i]]].push(i); const give = (await talk(i => want[i].map(j => w.ids[j]))).map(a => a ? a.map(e => w.at[e]) : []);
    const swap = async (U, x) => { const r = await talk(i => { const a = new Float64Array(give[i].length * N + 1); a[0] = x; give[i].forEach((e, j) => { for (let k = 0; k < N; k++) a[1 + j * N + k] = U[e * N + k]; }); return a; }); r.forEach((a, i) => { if (!a) return; x = Math.max(x, a[0]); want[i].forEach((e, j) => { for (let k = 0; k < N; k++) U[e * N + k] = a[1 + j * N + k]; }); }); return x; };
    const wrong = U => { const u = new Float64Array(N); for (let e = 0; e < w.owned; e++) { for (let i = 0; i < N; i++) { u[i] = U[e * N + i]; if (!(Math.abs(u[i]) < 1e200)) return 1; } if (w.valid.length && !w.ok(u)) return 1; } return 0; };
    const settle = async U => { const bad = await swap(U, wrong(U)); if (bad) w.flag(U); return bad; };
    const lead = me === 0, F = full.initial(), frames = [], stats = { unknowns: mesh.ne * N, elements: mesh.ne, steps: 0, cores: n }, R = new Float64Array(m), R0 = new Float64Array(m); let U = new Float64Array(m), U1 = new Float64Array(m), t = 0; w.ids.forEach((e, i) => { for (let k = 0; k < N; k++) U[i * N + k] = F[e * N + k]; });
    const FR = lead ? new Float64Array(mesh.ne * N) : null, theirs = lead ? links.map((_, p) => { const a = []; own.forEach((o, e) => { if (o === p) a.push(e); }); return a; }) : null; if (lead) { full.alloc(); frames.push(full.frame(F, 0, null)); }
    for (let k = 1; k <= nF; k++) {
      const tn = T1 * k / nF; while (t < tn * (1 - 1e-12)) {
        w.rhs(U, t, R, true); let dt = w.step(cfl); if (!(dt > 0)) dt = NaN; for (const v of await talk(() => dt)) if (v !== null) dt = Math.min(dt, v); if (!(dt > 0)) throw new Error('The solution became infinite or undefined (NaN). Lower the CFL number, or check the initial and boundary values.'); if (dt < 1e-9 * T1) throw new Error('The time step became too small at t = ' + t.toPrecision(4)); dt = t + dt >= tn ? tn - t : t + 2 * dt > tn ? (tn - t) / 2 : dt;
        for (let tries = 0; ; tries++) {
          R0.set(R); for (let i = 0; i < mo; i++) U1[i] = U[i] + dt * R[i]; let bad = await settle(U1); if (!bad) { w.rhs(U1, t + dt, R, false); for (let i = 0; i < mo; i++) U1[i] = U[i] + dt / 2 * (R0[i] + R[i]); bad = await settle(U1); }
          if (!bad) break; if (tries > 12) throw new Error(`The solution left its physical range at t = ${t.toPrecision(4)}. Lower the CFL number, or check the initial and boundary values.`); if (tries > 1) dt /= 2; w.rhs(U, t, R, true);
        }
        if (w.anyLow) { w.anyLow = false; w.low.fill(0); } [U, U1] = [U1, U]; t = t + dt >= tn * (1 - 1e-12) ? tn : t + dt; stats.steps++; if (stats.steps > 400000) throw new Error('Too many time steps'); if (lead && stats.steps % 10 === 0) cb({ text: `t = ${t.toPrecision(4)} of ${T1}, ${n} cores`, frac: t / T1 });
      }
      const all = await talk(i => i === 0 ? U.slice(0, mo) : 0); if (lead) { all[0] = U; all.forEach((a, p) => theirs[p].forEach((e, i) => { for (let q = 0; q < N; q++) FR[e * N + q] = a[i * N + q]; })); full.rhs(FR, t, new Float64Array(FR.length), true); frames.push(full.frame(FR, t, full.out)); cb({ text: `t = ${t.toPrecision(4)} of ${T1}, ${n} cores`, frac: t / T1, live: { kind: 'fvm', sp: full.sp, fields: full.fields, frames } }); }
    }
    if (!lead) links.forEach((l, i) => { if (l && i > 0) l.close(); });
    return lead ? { kind: 'fvm', sp: { ...full.sp }, fields: full.fields, frames, stats } : null;
  }
  P.coresFor = (cells, have) => Math.max(1, Math.min(have || 1, 16, Math.floor(cells / 800)));
  // runs in each extra worker; ports[i] leads to worker i
  P.fvmHelp = ({ model, mesh, me, ports }) => march(new P.Fvm(model, mesh, P.analyse(model)), ports, me, () => { });
  // spawn() resolves to an object with help(job, transfer), or rejects when more workers cannot be started
  P.runParallel = async function (model, cb, have, spawn, scale = 1) {
    if (model.study.method !== 'fvm' || model.study.type !== 'time' || !(have > 1)) return P.run(model, cb, scale);
    const t0 = Date.now(), an = P.analyse(model); cb({ text: 'Building the mesh' }); const mesh = P.makeMesh(model, scale); cb({ text: `Solving on ${mesh.ne.toLocaleString('en')} elements`, mesh }); const full = new P.Fvm(model, mesh, an), n = P.coresFor(mesh.ne, have); let r = null, help = null;
    if (n > 1) try { help = await Promise.all(Array.from({ length: n - 1 }, spawn)); } catch { help = null; }
    if (help) { const L = Array.from({ length: n }, () => Array(n).fill(null)); for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) { const c = new MessageChannel(); L[i][j] = c.port1; L[j][i] = c.port2; } let fail; const broken = new Promise((_, no) => { fail = no; }); help.forEach((h, i) => h.help({ model, mesh, me: i + 1, ports: L[i + 1] }, L[i + 1].filter(Boolean), fail)); try { r = await Promise.race([march(full, L[0], 0, cb), broken]); } finally { help.forEach(h => h.stop && h.stop()); L[0].forEach(p => p && p.close()); } }
    else r = full.solve(cb); r.model = model; r.stats.seconds = (Date.now() - t0) / 1000; return r;
  };
})(typeof self !== 'undefined' ? self : globalThis);
