// Finite volume solver for conservation laws  u_t + div(F(u, grad u)) = source  with shocks.
// Cell averages, limited linear reconstruction, Rusanov (local Lax-Friedrichs) flux, two-stage Runge-Kutta.
(function (root) {
  const P = root.PDE, X = P.x, AX = ['x', 'y', 'z'];
  // Expressions the scheme needs, shared with the C++ generator
  P.fvmTerms = function (model, an) {
    const { sc, sys, fields: names } = an, d = an.dim, { isN, num, mul, add, neg, sub } = X, src = [], flux = [];
    sys.forEach((s, i) => { // u_i,t must appear alone with a constant coefficient
      const c = X.diff(s.S, names[i] + '.t'); if (!isN(c) || c.v === 0) throw new Error(`Finite volumes need equation ${i + 1} in the form ${names[i]}t + div(flux) = source`);
      const k = num(1 / c.v), clean = e => e.k === 'c' ? X.rebuild(e.f, e.a.map(clean)) : e.k === 'v' && e.s === names[i] + '.t' ? num(0) : e, S = clean(s.S);
      for (const e of [S, ...s.G]) for (const v of X.vars(e)) if (/\.(t|tt|[xyz]t)$/.test(v)) throw new Error('Finite volumes allow one time derivative per equation');
      src.push(neg(mul(k, S))); flux.push(s.G.map(g => neg(mul(k, g))));
    });
    const nr = ['nx', 'ny', 'nz'].slice(0, d).map(X.vr), Fn = flux.map(f => f.reduce((a, g, j) => add(a, mul(nr[j], g)), num(0))), viscous = Fn.some(e => [...X.vars(e)].some(v => v.includes('.')));
    const z = q => q.k === 'v' && q.s.includes('.') ? num(0) : q.k === 'c' ? X.rebuild(q.f, q.a.map(z)) : q, conv = Fn.map(z), speed = model.speed ? sc.value(model.speed) : null; // the part without gradients needs upwinding
    const ghost = tags => { const by = tags.map(() => names.map(n => X.vr(n))); for (const b of model.bcs || []) { const i = names.indexOf(b.field); if (i < 0) throw new Error(`Boundary condition for unknown "${b.field}", which does not exist`); if (b.type === 'flux') throw new Error('Finite volumes accept "value" boundary conditions. The value may use the unknowns, nx and ny, for example a reflecting wall.'); const e = sc.value(b.expr), w = [].concat(b.on); for (const t of w) if (t !== 'all' && !tags.includes(t)) throw new Error(`There is no boundary called "${t}". Boundaries here: ${tags.join(', ')}`); tags.forEach((t, k) => { if (w.includes('all') || w.includes(t)) by[k][i] = e; }); } return by; };
    return { conv, visc: viscous ? Fn.map((e, i) => sub(e, conv[i])) : null, src: src.every(e => isN(e, 0)) ? null : src, speed, jac: speed ? null : conv.flatMap(e => names.map(n => X.diff(e, n))),
      kap: viscous ? Fn.flatMap(e => names.flatMap(n => AX.slice(0, d).map((a, j) => mul(nr[j], X.diff(e, n + '.' + a))))) : null, valid: model.valid ? P.lines(model.valid.replace(/,/g, '\n')).map(s => sc.value(s)) : [], ghost };
  };
  P.Fvm = class {
    constructor(model, mesh, an) {
      const { sc, sys, fields: names } = an, N = names.length, d = mesh.dim, slot = P.fem.slotter(names);
      Object.assign(this, { model, mesh, an, N, d, names }); this.fields = names.map(name => ({ name, order: 1 }));
      if (model.study.type !== 'time') throw new Error('The finite volume method here marches in time. Choose a time study, and run it long enough to reach a steady state.');
      const q = P.fvmTerms(model, an), V = this.V = new Float64Array(P.fem.nV(N)), C = l => X.compile(l, slot); this.O = new Float64Array(Math.max(N * N, 2 * N, 4)); this.viscous = !!q.visc;
      this.conv = C(q.conv); this.visc = q.visc && C(q.visc); this.src = q.src && C(q.src); this.speed = q.speed && C([q.speed]); this.jac = q.jac && C(q.jac); if (q.kap) { this.kap = C(q.kap); this.O2 = new Float64Array(N * N * d); } this.valid = q.valid.map(e => C([e])); this.ghostTerms = q.ghost;
      this.geometry(); this.conditions(slot);
    }
    geometry() {
      const { mesh, d } = this, nd = d + 1, { ne, T, X: XV } = mesh, dummy = this.model.fields.map(f => ({ name: f.name, order: 1 })); this.sp = P.fem.finish(P.fem.space(mesh, dummy, [])); const { gradL, vol } = this.sp;
      const cen = this.cen = new Float64Array(ne * d); for (let e = 0; e < ne; e++) for (let k = 0; k < d; k++) { let s = 0; for (let i = 0; i < nd; i++) s += XV[d * T[e * nd + i] + k]; cen[e * d + k] = s / nd; }
      const map = new Map(), F = []; for (let e = 0; e < ne; e++) for (let o = 0; o < nd; o++) {
        const vs = []; for (let i = 0; i < nd; i++) if (i !== o) vs.push(T[e * nd + i]); const key = [...vs].sort((a, b) => a - b).join(); const q = map.get(key); if (q) { q.r = e; map.delete(key); continue; }
        const g = Array.from(gradL.subarray((e * nd + o) * d, (e * nd + o + 1) * d)), len = Math.hypot(...g), c = Array(d).fill(0); vs.forEach(v => { for (let k = 0; k < d; k++) c[k] += XV[v * d + k] / d; });
        const f = { l: e, r: -1, tag: -1, n: g.map(v => -v / len), area: vol[e] * d * len, c, vs, sr: null }; map.set(key, f); F.push(f);
      }
      for (let i = 0; i < mesh.nb; i++) { const f = map.get([...mesh.BF.subarray(i * d, i * d + d)].sort((a, b) => a - b).join()); if (f) f.tag = mesh.BT[i]; }
      // periodic pairs: join opposite faces
      for (const ax of this.model.periodic || []) { const k = AX.indexOf(ax), b = F.filter(f => f.r < 0 && Math.abs(Math.abs(f.n[k]) - 1) < 1e-9), lo = Math.min(...b.map(f => f.c[k])), hi = Math.max(...b.map(f => f.c[k])), key = f => f.c.filter((_, j) => j !== k).map(v => Math.round(v / (1e-6 * (hi - lo)))).join(), L = new Map(b.filter(f => f.c[k] < lo + 1e-9 * (hi - lo)).map(f => [key(f), f])); for (const f of b) if (f.c[k] > hi - 1e-9 * (hi - lo)) { const p = L.get(key(f)); if (!p) throw new Error(`The two ${ax} sides do not match, so they cannot be periodic. Use a regular grid.`); f.r = p.l; f.sr = p.c; f.per = f.c.map((v, j) => v - p.c[j]); p.dead = true; } }
      const fs = this.faces = F.filter(f => !f.dead); this.nf = fs.length; this.perim = new Float64Array(ne); for (const f of fs) { this.perim[f.l] += f.area; if (f.r >= 0) this.perim[f.r] += f.area; }
      // least-squares gradient weights: grad_e = sum over faces of w * (u_neighbour - u_e)
      const M = Array.from({ length: ne }, () => Array.from({ length: d }, () => Array(d).fill(0))); const dl = f => { const r = f.r >= 0 ? this.cenOf(f) : f.c.map((v, k) => v); return r.map((v, k) => v - cen[f.l * d + k]); };
      for (const f of fs) { const D = dl(f), w = 1 / D.reduce((s, v) => s + v * v, 0); f.D = D; for (const e of f.r >= 0 ? [f.l, f.r] : [f.l]) for (let a = 0; a < d; a++) for (let b = 0; b < d; b++) M[e][a][b] += w * D[a] * D[b]; f.w = w; }
      const I = M.map(inv); for (const f of fs) { const m = e => I[e].map(r => r.reduce((s, v, k) => s + v * f.D[k], 0) * f.w); f.wl = m(f.l); if (f.r >= 0) f.wr = m(f.r); f.dl = f.c.map((v, k) => v - cen[f.l * d + k]); if (f.r >= 0) f.dr = (f.sr || f.c).map((v, k) => v - cen[f.r * d + k]); f.dist = Math.hypot(...f.D); }
    }
    cenOf(f) { const { d, cen } = this, r = []; for (let k = 0; k < d; k++) r.push(cen[f.r * d + k] + (f.per ? f.per[k] : 0)); return r; }
    conditions(slot) { this.ghost = this.ghostTerms(this.mesh.tags).map(l => X.compile(l, slot)); }
    load(U, e, c, n) { const { V, N, d } = this; for (let i = 0; i < N; i++) V[10 + 9 * i] = U[e * N + i]; for (let k = 0; k < d; k++) V[k] = c[k]; if (n) for (let k = 0; k < d; k++) V[6 + k] = n[k]; }
    // gradient, limiter
    recon(U, G, phi, gh) {
      const { N, d, faces, mesh } = this, ne = mesh.ne, mn = Float64Array.from(U), mx = Float64Array.from(U); G.fill(0);
      faces.forEach((f, q) => { for (let i = 0; i < N; i++) { const a = U[f.l * N + i], b = f.r >= 0 ? U[f.r * N + i] : gh[q * N + i], D = b - a, l = f.l * N + i; if (b < mn[l]) mn[l] = b; if (b > mx[l]) mx[l] = b; for (let k = 0; k < d; k++) G[l * d + k] += f.wl[k] * D; if (f.r >= 0) { const r = f.r * N + i; if (a < mn[r]) mn[r] = a; if (a > mx[r]) mx[r] = a; for (let k = 0; k < d; k++) G[r * d + k] += f.wr[k] * D; } } });
      // allowed range: all cells that share a vertex, which keeps smooth waves second order on triangles
      if (d > 1) { const nd = d + 1, T = mesh.T, vn = this.vn.fill(Infinity), vx = this.vx.fill(-Infinity); for (let e = 0; e < ne; e++) for (let a = 0; a < nd; a++) { const v = T[e * nd + a] * N; for (let i = 0; i < N; i++) { const c = e * N + i; if (mn[c] < vn[v + i]) vn[v + i] = mn[c]; if (mx[c] > vx[v + i]) vx[v + i] = mx[c]; } } for (let e = 0; e < ne; e++) for (let a = 0; a < nd; a++) { const v = T[e * nd + a] * N; for (let i = 0; i < N; i++) { const c = e * N + i; if (vn[v + i] < mn[c]) mn[c] = vn[v + i]; if (vx[v + i] > mx[c]) mx[c] = vx[v + i]; } } }
      phi.fill(1); const low = this.low; const lim = (c, dx) => { let D = 0; for (let k = 0; k < d; k++) D += G[c * d + k] * dx[k]; if (D === 0) return; const u = U[c], m = D > 0 ? mx[c] - u : mn[c] - u, y = m / D, p = y < 1 ? y : 1; if (p < phi[c]) phi[c] = p; };
      for (const f of faces) for (let i = 0; i < N; i++) { lim(f.l * N + i, f.dl); if (f.r >= 0) lim(f.r * N + i, f.dr); }
      if (this.anyLow) for (let e = 0; e < ne; e++) if (low[e]) for (let i = 0; i < N; i++) phi[e * N + i] = 0;
    }
    ghosts(U, t, gh) { const { faces, V, N } = this; V[3] = t; const O = this.O; faces.forEach((f, q) => { if (f.r >= 0) return; this.load(U, f.l, f.c, f.n); this.ghost[f.tag](V, O); for (let i = 0; i < N; i++) gh[q * N + i] = O[i]; }); }
    ok(u) { const { V, O, N } = this; for (let i = 0; i < N; i++) V[10 + 9 * i] = u[i]; for (const f of this.valid) { f(V, O); if (!(O[0] > 0)) return false; } return true; }
    lam(f, uL, uR) { // largest wave speed across the face
      const { V, O, N, d } = this; let m = 0; for (const u of [uL, uR]) { for (let i = 0; i < N; i++) V[10 + 9 * i] = u[i]; if (this.speed) { this.speed(V, O); m = Math.max(m, Math.abs(O[0])); } else { this.jac(V, O); m = Math.max(m, radius(O, N)); } } return m;
    }
    rhs(U, t, R, keep) {
      const { N, d, faces, V, O, mesh, G, phi, gh } = this, uL = this.uL, uR = this.uR, FL = this.FL; this.ghosts(U, t, gh); this.recon(U, G, phi, gh); R.fill(0); V[3] = t;
      for (let q = 0; q < faces.length; q++) {
        const f = faces[q]; for (let k = 0; k < d; k++) { V[k] = f.c[k]; V[6 + k] = f.n[k]; } V[4] = this.sp.hE[f.l]; V[5] = mesh.dom[f.l];
        for (let i = 0; i < N; i++) { const l = f.l * N + i; let a = 0; for (let k = 0; k < d; k++) a += G[l * d + k] * f.dl[k]; uL[i] = U[l] + phi[l] * a; if (f.r >= 0) { const r = f.r * N + i; let b = 0; for (let k = 0; k < d; k++) b += G[r * d + k] * f.dr[k]; uR[i] = U[r] + phi[r] * b; } }
        if (this.valid.length) { if (!this.ok(uL)) for (let i = 0; i < N; i++) uL[i] = U[f.l * N + i]; if (f.r >= 0 && !this.ok(uR)) for (let i = 0; i < N; i++) uR[i] = U[f.r * N + i]; }
        if (f.r < 0) { for (let i = 0; i < N; i++) V[10 + 9 * i] = uL[i]; this.ghost[f.tag](V, O); for (let i = 0; i < N; i++) uR[i] = O[i]; }
        if (keep) this.ls[q] = this.lam(f, uL, uR); const s = this.ls[q];
        for (let i = 0; i < N; i++) V[10 + 9 * i] = uL[i]; this.conv(V, O); for (let i = 0; i < N; i++) FL[i] = O[i]; for (let i = 0; i < N; i++) V[10 + 9 * i] = uR[i]; this.conv(V, O); for (let i = 0; i < N; i++) FL[i] = 0.5 * (FL[i] + O[i]) - 0.5 * s * (uR[i] - uL[i]);
        if (this.visc) { // gradient at the face: average of both cells, corrected along the line of centres
          for (let i = 0; i < N; i++) { const l = f.l * N + i, r = f.r * N + i, b = f.r >= 0 ? U[r] : gh[q * N + i]; V[10 + 9 * i] = f.r >= 0 ? .5 * (U[l] + b) : b; let s = 0; for (let k = 0; k < d; k++) { const g = f.r >= 0 ? .5 * (G[l * d + k] + G[r * d + k]) : G[l * d + k]; V[11 + 9 * i + k] = g; s += g * f.D[k]; } const c = (b - U[l] - s) / (f.dist * f.dist); for (let k = 0; k < d; k++) V[11 + 9 * i + k] += c * f.D[k]; }
          this.visc(V, O); for (let i = 0; i < N; i++) FL[i] += O[i]; if (keep) { this.kap(V, this.O2); let m = 0; for (const v of this.O2) m = Math.max(m, Math.abs(v)); this.lk[q] = m; }
        }
        for (let i = 0; i < N; i++) { const F = FL[i] * f.area; R[f.l * N + i] -= F; if (f.r >= 0) R[f.r * N + i] += F; } if (keep) for (let i = 0; i < N; i++) this.out[q * N + i] = FL[i] * f.area;
      }
      const vol = this.sp.vol; for (let e = 0; e < mesh.ne; e++) { for (let i = 0; i < N; i++) R[e * N + i] /= vol[e]; if (this.src) { for (let k = 0; k < d; k++) V[k] = this.cen[e * d + k]; V[4] = this.sp.hE[e]; V[5] = mesh.dom[e]; for (let i = 0; i < N; i++) { V[10 + 9 * i] = U[e * N + i]; for (let k = 0; k < d; k++) V[11 + 9 * i + k] = G[(e * N + i) * d + k]; } this.src(V, O); for (let i = 0; i < N; i++) R[e * N + i] += O[i]; } }
    }
    flag(U) { // mark cells (and neighbours) with an impossible state
      const { N, mesh, faces, low } = this, u = this.uL, hit = new Uint8Array(mesh.ne); let any = false; for (let e = 0; e < mesh.ne; e++) { let ok = true; for (let i = 0; i < N; i++) { u[i] = U[e * N + i]; if (!(Math.abs(u[i]) < 1e200)) ok = false; } if (ok && this.valid.length) ok = this.ok(u); if (!ok) { hit[e] = 1; any = true; } }
      if (any) { this.anyLow = true; for (let e = 0; e < mesh.ne; e++) if (hit[e]) low[e] = 1; for (const f of faces) if (f.r >= 0 && (hit[f.l] || hit[f.r])) low[f.l] = low[f.r] = 1; } return any;
    }
    step(cfl) { const { faces, mesh } = this, a = new Float64Array(mesh.ne), vol = this.sp.vol; faces.forEach((f, q) => { const s = f.area * (this.ls[q] + (this.visc ? 4 * this.lk[q] / f.dist : 0)); a[f.l] += s; if (f.r >= 0) a[f.r] += s; }); let dt = Infinity; for (let e = 0, m = this.owned ?? mesh.ne; e < m; e++) if (a[e] > 0) dt = Math.min(dt, vol[e] / a[e]); return 2 * cfl * dt; }
    alloc() {
      const { N, d, mesh, faces } = this, n = mesh.ne * N; this.G = new Float64Array(n * d); this.low = new Uint8Array(mesh.ne); this.anyLow = false; this.vn = new Float64Array(mesh.nv * N); this.vx = new Float64Array(mesh.nv * N); this.phi = new Float64Array(n); this.gh = new Float64Array(faces.length * N); this.ls = new Float64Array(faces.length); this.lk = new Float64Array(faces.length); this.out = new Float64Array(faces.length * N); this.uL = new Float64Array(N); this.uR = new Float64Array(N); this.FL = new Float64Array(N);
    }
    initial() {
      const { N, d, mesh, model, an, V } = this, ne = mesh.ne;
      const a = P.assignments(model.init, an.sc, this.names, 'Initial values'), f0 = X.compile(this.names.map(q => a[q] || X.num(0)), P.fem.slotter(this.names)), O = this.O, U = new Float64Array(ne * N);
      const q = P.fem.Q[d](1); for (let e = 0; e < ne; e++) { V[5] = mesh.dom[e]; V[4] = this.sp.hE[e]; q.L.forEach((l, j) => { for (let k = 0; k < d; k++) { V[k] = 0; for (let i = 0; i <= d; i++) V[k] += l[i] * mesh.X[d * mesh.T[e * (d + 1) + i] + k]; } f0(V, O); for (let i = 0; i < N; i++) U[e * N + i] += q.w[j] * O[i]; }); } return U;
    }
    solve(cb = () => { }) {
      const { N, d, mesh, model, an, faces, V } = this, s = model.study, ne = mesh.ne, n = ne * N, T1 = s.t1, nF = Math.max(1, Math.min(s.frames || 40, 400)), cfl = s.cfl || 0.4; if (!(T1 > 0)) throw new Error('End time must be positive');
      this.alloc(); let U = this.initial();
      const frames = [], stats = { unknowns: n, elements: ne, steps: 0 }, R = new Float64Array(n); let t = 0; frames.push(this.frame(U, 0, null));
      for (let k = 1; k <= nF; k++) {
        const tn = T1 * k / nF; while (t < tn * (1 - 1e-12)) {
          this.rhs(U, t, R, true); let dt = this.step(cfl); if (!(dt > 0)) throw new Error('The solution became infinite or undefined (NaN). Lower the CFL number, or check the initial and boundary values.'); if (dt < 1e-9 * T1) throw new Error('The time step became too small at t = ' + t.toPrecision(4)); dt = t + dt >= tn ? tn - t : t + 2 * dt > tn ? (tn - t) / 2 : dt;
          const U1 = new Float64Array(n), R0 = new Float64Array(n); // two-stage step; cells that leave the physical range are redone at first order
          for (let tries = 0; ; tries++) {
            R0.set(R); for (let i = 0; i < n; i++) U1[i] = U[i] + dt * R[i]; let bad = this.flag(U1); if (!bad) { this.rhs(U1, t + dt, R, false); for (let i = 0; i < n; i++) U1[i] = U[i] + dt / 2 * (R0[i] + R[i]); bad = this.flag(U1); }
            if (!bad) break; if (tries > 12) throw new Error(`The solution left its physical range at t = ${t.toPrecision(4)}. Lower the CFL number, or check the initial and boundary values.`);
            if (tries > 1) dt /= 2; this.rhs(U, t, R, true);
          }
          if (this.anyLow) { this.anyLow = false; this.low.fill(0); }
          U = U1; t = t + dt >= tn * (1 - 1e-12) ? tn : t + dt; stats.steps++; if (stats.steps > 400000) throw new Error('Too many time steps'); if (stats.steps % 10 === 0) cb({ text: `t = ${t.toPrecision(4)} of ${T1}`, frac: t / T1 });
        }
        this.rhs(U, t, R, true); frames.push(this.frame(U, t, this.out)); cb({ text: `t = ${t.toPrecision(4)} of ${T1}`, frac: t / T1, live: { kind: 'fvm', sp: this.sp, fields: this.fields, frames } });
      }
      return { kind: 'fvm', sp: { ...this.sp }, fields: this.fields, frames, stats };
    }
    frame(U, t, out) { // cell averages, plus vertex averages for plotting. Boundary flux is counted inward, like the finite element one.
      const { N, d, mesh, sp } = this, w = new Float64Array(mesh.nv), u = this.names.map(() => new Float64Array(mesh.nv)), cell = this.names.map((_, i) => Float64Array.from({ length: mesh.ne }, (_, e) => U[e * N + i]));
      for (let e = 0; e < mesh.ne; e++) for (let a = 0; a <= d; a++) { const v = mesh.T[e * (d + 1) + a], q = 1 / sp.vol[e]; w[v] += q; for (let i = 0; i < N; i++) u[i][v] += q * U[e * N + i]; } u.forEach(x => x.forEach((v, i) => { x[i] = v / w[i]; }));
      let flux = null; if (out) { flux = {}; for (const g of mesh.tags) flux[g] = this.names.map(() => 0); this.faces.forEach((f, q) => { if (f.r < 0) for (let i = 0; i < N; i++) flux[mesh.tags[f.tag]][i] -= out[q * N + i]; }); } return { t, u, cell, flux };
    }
  };
  function inv(M) { const d = M.length; if (d === 1) return [[1 / M[0][0]]]; if (d === 2) { const [[a, b], [c, e]] = M, D = a * e - b * c; return [[e / D, -b / D], [-c / D, a / D]]; } const c = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], x = c(M[1], M[2]), D = M[0][0] * x[0] + M[0][1] * x[1] + M[0][2] * x[2], y = c(M[2], M[0]), z = c(M[0], M[1]); return [0, 1, 2].map(i => [x[i] / D, y[i] / D, z[i] / D]); }
  // upper bound of the spectral radius from the norm of A^16
  function radius(A, n) {
    if (n === 1) return Math.abs(A[0]); let B = Array.from(A.subarray(0, n * n)), lg = 0; const nm = M => { let m = 0; for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < n; j++) s += Math.abs(M[i * n + j]); m = Math.max(m, s); } return m; };
    for (let k = 0; k < 4; k++) { const s = nm(B); if (!(s > 0)) return s === 0 ? 0 : NaN; lg = 2 * (lg + Math.log(s)); const C = new Array(n * n).fill(0); for (let i = 0; i < n; i++) for (let q = 0; q < n; q++) { const v = B[i * n + q] / s; if (v) for (let j = 0; j < n; j++) C[i * n + j] += v * B[q * n + j] / s; } B = C; } const e = nm(B); return e > 0 ? Math.exp((lg + Math.log(e)) / 16) : 0;
  }
  P.radius = radius;
})(typeof self !== 'undefined' ? self : globalThis);
