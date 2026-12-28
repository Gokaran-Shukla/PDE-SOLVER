// Mesh generation. 1D intervals, 2D shapes combined by union/difference, 3D extrusions of 2D shapes.
// Mesh: { dim, nv, X, ne, T, dom, nb, BF, BE, BT, tags }  (T: simplices, BF: boundary faces, BE: owner element, BT: tag index)
(function (root) {
  const P = root.PDE;

  // ---------- shapes ----------
  // {op:'+'|'-'|'region'|'refine', type:'rect'|'circle'|'ellipse'|'polygon', name, x,y,w,h | cx,cy,r | rx,ry | pts:[[x,y]..], size}
  function inShape(s, x, y) {
    if (s.type === 'rect') return x > s.x && x < s.x + s.w && y > s.y && y < s.y + s.h;
    if (s.type === 'circle') return (x - s.cx) ** 2 + (y - s.cy) ** 2 < s.r * s.r;
    if (s.type === 'ellipse') return ((x - s.cx) / s.rx) ** 2 + ((y - s.cy) / s.ry) ** 2 < 1;
    let c = false; const p = s.pts;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++)
      if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
    return c;
  }
  function curvesOf(s) {
    const seg = (name, a, b) => ({ name: s.name + '.' + name, s, len: Math.hypot(b[0] - a[0], b[1] - a[1]), at: t => [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])], a, b });
    if (s.type === 'rect') {
      const { x, y, w, h } = s; if (!(w > 0 && h > 0)) throw new Error(`${s.name}: width and height must be positive`);
      return [seg('bottom', [x, y], [x + w, y]), seg('right', [x + w, y], [x + w, y + h]), seg('top', [x + w, y + h], [x, y + h]), seg('left', [x, y + h], [x, y])];
    }
    if (s.type === 'polygon') {
      if (!s.pts || s.pts.length < 3) throw new Error(`${s.name}: a polygon needs at least 3 points`);
      return s.pts.map((p, i) => seg('e' + (i + 1), p, s.pts[(i + 1) % s.pts.length]));
    }
    const rx = s.type === 'circle' ? s.r : s.rx, ry = s.type === 'circle' ? s.r : s.ry; if (!(rx > 0 && ry > 0)) throw new Error(`${s.name}: radius must be positive`);
    return [{ name: s.name + '.edge', s, round: true, len: 2 * Math.PI * Math.sqrt((rx * rx + ry * ry) / 2), at: t => [s.cx + rx * Math.cos(2 * Math.PI * t), s.cy + ry * Math.sin(2 * Math.PI * t)] }];
  }
  function geometry(list) {
    const shapes = list.map((s, i) => ({ ...s, name: s.name || s.type + (i + 1) }));
    const solid = shapes.filter(s => s.op === '+' || s.op === '-'), regions = shapes.filter(s => s.op === 'region');
    if (!solid.some(s => s.op === '+')) throw new Error('The domain needs at least one shape that adds material');
    const inside = (x, y) => { let b = false; for (const s of solid) if (inShape(s, x, y)) b = s.op === '+'; return b; };
    const domAt = (x, y) => { let d = 1; regions.forEach((s, i) => { if (inShape(s, x, y)) d = i + 2; }); return d; };
    return { shapes, solid, regions, inside, domAt };
  }

  function mesh2d(list, H) {
    if (!(H > 0)) throw new Error('Element size must be positive');
    const G = geometry(list), curves = [...G.solid, ...G.regions].flatMap(curvesOf);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const c of curves) for (let i = 0; i <= 32; i++) { const p = c.at(i / 32); x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    const L = Math.hypot(x1 - x0, y1 - y0), eps = 1e-6 * L, tol = 1e-8 * L;
    if (L / H > 1500) throw new Error('The element size is too small for this domain');
    // kind of a curve point: 1 outer boundary, 2 interface between regions, 0 not needed
    const kind = (c, t) => {
      const p = c.at(t), d = 1e-5, q = c.at(t + d > 1 && !c.round ? t : t + d), r = c.at(t - d < 0 && !c.round ? t : t - d);
      let nx = q[1] - r[1], ny = r[0] - q[0]; const n = Math.hypot(nx, ny); nx *= eps / n; ny *= eps / n;
      const a = G.inside(p[0] + nx, p[1] + ny), b = G.inside(p[0] - nx, p[1] - ny);
      return a !== b ? 1 : a && G.domAt(p[0] + nx, p[1] + ny) !== G.domAt(p[0] - nx, p[1] - ny) ? 2 : 0;
    };
    // break curves at corners and where their kind changes
    const key = [], addKey = (p, near = tol * 10) => { if (!key.some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) < near)) key.push(p); };
    for (const c of curves) if (!c.round) { addKey(c.a); addKey(c.b); }
    for (const c of curves) {

      const N = 720; let k0 = kind(c, 1e-7);
      for (let i = 1; i <= N; i++) {
        const t1 = Math.min(i / N, 1 - 1e-7), k1 = kind(c, t1);
        if (k1 !== k0) { let a = (i - 1) / N, b = t1; for (let q = 0; q < 50; q++) { const m = (a + b) / 2; if (kind(c, m) === k0) a = m; else b = m; } addKey(c.at((a + b) / 2), 100 * eps); }
        k0 = k1;
      }
    }
    const project = (c, p) => {
      if (!c.round) { const ux = c.b[0] - c.a[0], uy = c.b[1] - c.a[1], t = ((p[0] - c.a[0]) * ux + (p[1] - c.a[1]) * uy) / (c.len * c.len); return t; }
      const s = c.s, rx = s.r || s.rx, ry = s.r || s.ry; let t = Math.atan2((p[1] - s.cy) / ry, (p[0] - s.cx) / rx) / (2 * Math.PI); return t < 0 ? t + 1 : t;
    };
    // size field
    const src = []; for (const c of curves) if (c.s.size > 0) for (let i = 0, n = Math.min(400, Math.ceil(c.len / c.s.size)); i <= n; i++) src.push([...c.at(i / n), c.s.size, 0]);
    for (const s of G.shapes) if (s.op === 'refine') src.push([s.cx, s.cy, s.size, s.r || 0]);
    const grade = 0.22, hAt = (x, y) => { let h = H; for (const s of src) { const v = s[2] + grade * Math.max(0, Math.hypot(x - s[0], y - s[1]) - s[3]); if (v < h) h = v; } return h; };
    // points and constrained segments
    const X = [], hash = new Map(), segs = [], segTag = new Map(), tags = [];
    const point = p => {
      const i = Math.round(p[0] / (tol * 20)), j = Math.round(p[1] / (tol * 20));
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const k = hash.get((i + a) + ',' + (j + b)); if (k !== undefined) return k; }
      X.push(p); hash.set(i + ',' + j, X.length - 1); return X.length - 1;
    };
    const ek = (a, b) => a < b ? a + '_' + b : b + '_' + a;
    for (const c of curves) {
      let ts = c.round ? [] : [0, 1];
      for (const p of key) { const t = project(c, p); if (t < -1e-9 || t > 1 + 1e-9) continue; const q = c.at(t); if (Math.hypot(q[0] - p[0], q[1] - p[1]) < tol * 50) ts.push(Math.min(1, Math.max(0, t))); }
      ts.sort((a, b) => a - b); ts = ts.filter((t, i) => !i || t - ts[i - 1] > 1e-7);
      if (c.round) { if (!ts.length) ts = [0]; ts.push(ts[0] + 1); }
      for (let i = 0; i + 1 < ts.length; i++) {
        const a = ts[i], b = ts[i + 1], k = kind(c, c.round ? ((a + b) / 2) % 1 : (a + b) / 2); if (!k) continue;
        const M = 200, cum = [0]; for (let q = 0; q < M; q++) { const p = c.at(a + (b - a) * (q + 0.5) / M); cum.push(cum[q] + (b - a) * c.len / M / hAt(p[0], p[1])); }
        const n = Math.max(1, Math.round(cum[M]), c.round ? Math.ceil((b - a) * 12) : 1); let prev = -1, q = 0;
        for (let s = 0; s <= n; s++) {
          const want = cum[M] * s / n; while (q < M - 1 && cum[q + 1] < want) q++;
          const t = s === n ? b : s === 0 ? a : a + (b - a) * (q + (want - cum[q]) / (cum[q + 1] - cum[q])) / M;
          const id = point(c.at(t));
          if (prev >= 0 && prev !== id && !segTag.has(ek(prev, id))) { segTag.set(ek(prev, id), { name: c.name, k, c }); segs.push([prev, id]); }
          prev = id;
        }
      }
    }
    if (X.length < 3) throw new Error('The shapes leave no domain to mesh');

    // ---------- Delaunay triangulation (incremental, Bowyer-Watson) ----------
    const T = [], N = [], alive = []; // T[i]=[a,b,c] counter-clockwise; N[i][k] = neighbour across the edge opposite vertex k
    const nb0 = X.length, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, R = 20 * L;
    const S = [X.push([cx - 1.8 * R, cy - R]) - 1, X.push([cx + 1.8 * R, cy - R]) - 1, X.push([cx, cy + 2 * R]) - 1];
    T.push([S[0], S[1], S[2]]); N.push([-1, -1, -1]); alive.push(true);
    const orient = (a, b, p) => (X[b][0] - X[a][0]) * (p[1] - X[a][1]) - (X[b][1] - X[a][1]) * (p[0] - X[a][0]);
    const inCirc = (t, p) => {
      const [a, b, c] = T[t], ax = X[a][0] - p[0], ay = X[a][1] - p[1], bx = X[b][0] - p[0], by = X[b][1] - p[1], qx = X[c][0] - p[0], qy = X[c][1] - p[1];
      const A = ax * ax + ay * ay, B = bx * bx + by * by, C = qx * qx + qy * qy;
      return ax * (by * C - B * qy) - ay * (bx * C - B * qx) + A * (bx * qy - by * qx) > 1e-12 * Math.max(A, B, C) * Math.sqrt(Math.max(A, B, C)) * Math.sqrt(Math.min(A, B, C) + 1e-300);
    };
    const locate = (p, t) => {
      for (let it = 0; it < 100000; it++) {
        let best = -1, bv = -1e-14 * L * L; for (let k = 0; k < 3; k++) { const v = orient(T[t][(k + 1) % 3], T[t][(k + 2) % 3], p); if (v < bv) { bv = v; best = k; } }
        if (best < 0) return t; if (N[t][best] < 0) return -1; t = N[t][best];
      } return -1;
    };
    let last = 0; const mark = [];
    const insert = (id, start, guard) => {
      const p = X[id], t0 = locate(p, start); if (t0 < 0) return -1;
      if (guard && !guard.inside[t0]) return -1;
      const cav = [t0], inC = new Set(cav);
      for (let i = 0; i < cav.length; i++) for (const n of N[cav[i]]) if (n >= 0 && !inC.has(n) && inCirc(n, p)) { inC.add(n); cav.push(n); }
      for (let again = true; again;) { // keep the cavity star-shaped about p
        again = false;
        for (const t of [...inC]) for (let k = 0; k < 3; k++) {
          const n = N[t][k]; if (n >= 0 && inC.has(n)) continue;
          if (orient(T[t][(k + 1) % 3], T[t][(k + 2) % 3], p) <= 1e-13 * L * L * (guard ? 1 : 0.01)) {
            if (t === t0) { if (n >= 0) { inC.add(n); again = true; } } else { inC.delete(t); again = true; } break;
          }
        }
      }
      if (guard) for (const t of inC) for (let k = 0; k < 3; k++) {
        const a = T[t][(k + 1) % 3], b = T[t][(k + 2) % 3];
        if (segTag.has(ek(a, b)) && (X[a][0] - p[0]) * (X[b][0] - p[0]) + (X[a][1] - p[1]) * (X[b][1] - p[1]) < 0) return -1;
      }
      const edge = new Map(), out = []; const ins = guard && guard.inside[t0], d = guard && guard.dom[t0];
      for (const t of inC) for (let k = 0; k < 3; k++) {
        const n = N[t][k]; if (n >= 0 && inC.has(n)) continue;
        const a = T[t][(k + 1) % 3], b = T[t][(k + 2) % 3], q = T.length; T.push([id, a, b]); N.push([n, -1, -1]); alive.push(true); out.push(q);
        if (n >= 0) N[n][N[n].indexOf(t)] = q;
        for (const [v, slot] of [[b, 1], [a, 2]]) { const o = edge.get(v); if (o) { N[q][slot] = o[0]; N[o[0]][o[1]] = q; } else edge.set(v, [q, slot]); }
      }
      for (const t of inC) alive[t] = false;
      if (guard) for (const q of out) { guard.inside[q] = ins; guard.dom[q] = d; }
      last = out[0]; return out;
    };
    // boundary points in a mixed order keeps the walk short and the triangles sane
    const order = [...Array(nb0).keys()]; for (let i = nb0 - 1, s = 12345; i > 0; i--) { s = (s * 1103515245 + 12345) % 2147483648; const j = s % (i + 1); [order[i], order[j]] = [order[j], order[i]]; }
    for (const i of order) insert(i, last);
    // recover missing constrained segments by splitting them
    for (let pass = 0; pass < 30; pass++) {
      const have = new Set(); T.forEach((t, i) => { if (alive[i]) for (let k = 0; k < 3; k++) have.add(ek(t[k], t[(k + 1) % 3])); });
      const miss = [...segTag.keys()].filter(k => !have.has(k)); if (!miss.length) break;
      if (pass === 29) throw new Error('Could not mesh this shape. Two boundaries may be almost touching: try a smaller element size.');
      for (const k of miss) {
        const [a, b] = k.split('_').map(Number), g = segTag.get(k); segTag.delete(k);
        let m = [(X[a][0] + X[b][0]) / 2, (X[a][1] + X[b][1]) / 2]; if (g.c.round) m = g.c.at(project(g.c, m));
        const id = X.push(m) - 1; segTag.set(ek(a, id), g); segTag.set(ek(id, b), g); insert(id, last);
      }
    }
    const area = (a, b, c) => (X[b][0] - X[a][0]) * (X[c][1] - X[a][1]) - (X[b][1] - X[a][1]) * (X[c][0] - X[a][0]);
    const d2 = (a, b) => (X[a][0] - X[b][0]) ** 2 + (X[a][1] - X[b][1]) ** 2, qual = (a, b, c) => 3.4641016 * area(a, b, c) / (d2(a, b) + d2(b, c) + d2(c, a));
    const flip = (t, k) => { // swap the edge opposite vertex k of t if that improves the worse triangle
      const n = N[t][k]; if (n < 0) return false; const a = T[t][k], b = T[t][(k + 1) % 3], c = T[t][(k + 2) % 3]; if (segTag.has(ek(b, c))) return false;
      const d = T[n][N[n].indexOf(t)]; if (Math.min(qual(a, b, d), qual(a, d, c)) <= Math.min(qual(a, b, c), qual(d, c, b)) + 1e-9) return false;
      const nab = N[t][(k + 2) % 3], nca = N[t][(k + 1) % 3], nbd = N[n][T[n].indexOf(c)], ndc = N[n][T[n].indexOf(b)];
      T[t] = [a, b, d]; N[t] = [nbd, n, nab]; T[n] = [a, d, c]; N[n] = [ndc, nca, t];
      if (nbd >= 0) N[nbd][N[nbd].indexOf(n)] = t; if (nca >= 0) N[nca][N[nca].indexOf(t)] = n; return true;
    };
    // boundary points on one straight line can leave zero-area triangles: flip them away
    for (let r = 0, more = true; more && r < 20; r++) { more = false; for (let t = 0; t < T.length; t++) if (alive[t] && qual(...T[t]) < 1e-6) for (let k = 0; k < 3; k++) if (flip(t, k)) { more = true; break; } }
    const cen = t => { const [a, b, c] = T[t]; return [(X[a][0] + X[b][0] + X[c][0]) / 3, (X[a][1] + X[b][1] + X[c][1]) / 3]; };
    const guard = { inside: [], dom: [] };
    T.forEach((t, i) => { if (!alive[i]) return; const c = cen(i); guard.inside[i] = !t.some(v => S.includes(v)) && G.inside(c[0], c[1]); guard.dom[i] = G.domAt(c[0], c[1]); });
    // refine: insert circumcentres of triangles that are too large or too thin
    const nFixed = X.length, skip = new Set();
    for (let pass = 0; pass < 60; pass++) {
      const bad = [];
      for (let t = 0; t < T.length; t++) if (alive[t] && guard.inside[t] && !skip.has(t)) {
        const [a, b, c] = T[t], A = X[a], ux = X[b][0] - A[0], uy = X[b][1] - A[1], vx = X[c][0] - A[0], vy = X[c][1] - A[1], D = 2 * (ux * vy - uy * vx), u2 = ux * ux + uy * uy, v2 = vx * vx + vy * vy;
        const px = (vy * u2 - uy * v2) / D, py = (ux * v2 - vx * u2) / D, r = Math.hypot(px, py), m = Math.sqrt(Math.min(u2, v2, (ux - vx) ** 2 + (uy - vy) ** 2)), c0 = cen(t), h = hAt(c0[0], c0[1]);
        const q = r / h; if (q > 0.72 || q > 0.45 && r / m > 1.25) bad.push([q, t, A[0] + px, A[1] + py]);
      }
      if (!bad.length) break; bad.sort((a, b) => b[0] - a[0]);
      for (const [, t, x, y] of bad) if (alive[t]) { const id = X.push([x, y]) - 1; if (insert(id, t, guard) === -1) { X.pop(); skip.add(t); } }
      if (X.length > 400000) throw new Error('The mesh is too large. Use a bigger element size.');
    }
    // smoothing with edge flips
    const tri = []; for (let t = 0; t < T.length; t++) if (alive[t] && guard.inside[t]) tri.push(t);
    if (!tri.length) throw new Error('The shapes leave no domain to mesh');
    for (let r = 0; r < 6; r++) {
      const vt = new Map(); for (const t of tri) for (const v of T[t]) if (v >= nFixed) { let l = vt.get(v); if (!l) vt.set(v, l = []); l.push(t); }
      for (const [v, l] of vt) {
        let sx = 0, sy = 0, w = 0; for (const t of l) { const c = cen(t), h = 1 / hAt(c[0], c[1]) ** 2, A = area(...T[t]) * h; sx += A * c[0]; sy += A * c[1]; w += A; }
        const old = X[v], q0 = Math.min(...l.map(t => qual(...T[t]))); X[v] = [sx / w, sy / w];
        if (Math.min(...l.map(t => qual(...T[t]))) < Math.min(q0, 0.6)) X[v] = old;
      }
      for (const t of tri) for (let k = 0; k < 3; k++) if (N[t][k] >= 0 && guard.inside[N[t][k]] && flip(t, k)) break;
    }
    const M = { map: new Map(), X: [], T: [], dom: [] };
    const id = v => { let i = M.map.get(v); if (i === undefined) { i = M.X.length; M.X.push(X[v]); M.map.set(v, i); } return i; };
    const bf = [], inter = [];
    tri.forEach((t, e) => {
      M.T.push(T[t].map(id)); M.dom.push(guard.dom[t]);
      for (let k = 0; k < 3; k++) { const g = segTag.get(ek(T[t][(k + 1) % 3], T[t][(k + 2) % 3])); if (!g) continue; const f = [id(T[t][(k + 1) % 3]), id(T[t][(k + 2) % 3])]; if (g.k === 1) bf.push([f, e, g.name]); else if (f[0] < f[1]) inter.push(f); }
    });
    for (const c of curves) if (bf.some(b => b[2] === c.name) && !tags.includes(c.name)) tags.push(c.name);
    return pack(2, M.X, M.T, M.dom, bf, tags, inter);
  }
  function pack(dim, X, T, dom, bf, tags, inter) {
    return {
      dim, nv: X.length, X: Float64Array.from(X.flat()), ne: T.length, T: Int32Array.from(T.flat()), dom: Int32Array.from(dom),
      nb: bf.length, BF: Int32Array.from(bf.flatMap(b => b[0])), BE: Int32Array.from(bf.map(b => b[1])), BT: Int32Array.from(bf.map(b => tags.indexOf(b[2]))), tags, inter: Int32Array.from((inter || []).flat()),
    };
  }
  function grid2d(s, H) { // regular right triangles on one rectangle
    const nx = Math.max(1, Math.round(s.w / H)), ny = Math.max(1, Math.round(s.h / H)), X = [], T = [], bf = [], n = s.name || s.type + '1', v = (i, j) => j * (nx + 1) + i;
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) X.push([s.x + s.w * i / nx, s.y + s.h * j / ny]);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = v(i, j), b = v(i + 1, j), c = v(i + 1, j + 1), d = v(i, j + 1), e = T.length;
      if ((i + j) % 2) T.push([a, b, d], [b, c, d]); else T.push([a, b, c], [a, c, d]); const odd = (i + j) % 2;
      if (!j) bf.push([[a, b], e, n + '.bottom']); if (i === nx - 1) bf.push([[b, c], e + (odd ? 1 : 0), n + '.right']);
      if (j === ny - 1) bf.push([[c, d], e + 1, n + '.top']); if (!i) bf.push([[d, a], e + (odd ? 0 : 1), n + '.left']);
    }
    return pack(2, X, T, T.map(() => 1), bf, ['bottom', 'right', 'top', 'left'].map(t => n + '.' + t));
  }
  function extrude(m, z0, height, nz) {
    if (!(height > 0)) throw new Error('Height must be positive'); nz = Math.max(1, Math.round(nz));
    const X = [], T = [], dom = [], bf = [], v = (i, k) => k * m.nv + i;
    for (let k = 0; k <= nz; k++) for (let i = 0; i < m.nv; i++) X.push([m.X[2 * i], m.X[2 * i + 1], z0 + height * k / nz]);
    const tet = t => { // positive orientation
      const [a, b, c, d] = t.map(i => X[i]), u = [0, 1, 2].map(i => b[i] - a[i]), p = [0, 1, 2].map(i => c[i] - a[i]), q = [0, 1, 2].map(i => d[i] - a[i]);
      return u[0] * (p[1] * q[2] - p[2] * q[1]) - u[1] * (p[0] * q[2] - p[2] * q[0]) + u[2] * (p[0] * q[1] - p[1] * q[0]) > 0 ? t : [t[0], t[2], t[1], t[3]];
    };
    const face = new Map();
    for (let k = 0; k < nz; k++) for (let e = 0; e < m.ne; e++) {
      const [a, b, c] = [...m.T.subarray(3 * e, 3 * e + 3)].sort((p, q) => p - q);
      for (const t of [[v(a, k), v(b, k), v(c, k), v(c, k + 1)], [v(a, k), v(b, k), v(b, k + 1), v(c, k + 1)], [v(a, k), v(a, k + 1), v(b, k + 1), v(c, k + 1)]]) {
        const q = tet(t), id = T.length; T.push(q); dom.push(m.dom[e]);
        for (let f = 0; f < 4; f++) { const w = q.filter((_, i) => i !== f), key = [...w].sort((x, y) => x - y).join(); if (face.has(key)) face.delete(key); else face.set(key, [w, id]); }
      }
    }
    const side = new Map(); for (let i = 0; i < m.nb; i++) { const a = m.BF[2 * i], b = m.BF[2 * i + 1]; side.set(Math.min(a, b) + '_' + Math.max(a, b), m.tags[m.BT[i]]); }
    for (const [w, id] of face.values()) {
      const base = [...new Set(w.map(i => i % m.nv))].sort((p, q) => p - q);
      bf.push([w, id, base.length === 3 ? (w[0] < m.nv ? 'zmin' : 'zmax') : side.get(base[0] + '_' + base[1])]);
    }
    return pack(3, X, T, dom, bf, [...m.tags, 'zmin', 'zmax']);
  }
  function mesh1d(a, b, H) {
    if (!(b > a)) throw new Error('The interval must end after it starts'); const n = Math.max(1, Math.round((b - a) / H)); if (n > 200000) throw new Error('The element size is too small for this domain');
    const X = [], T = []; for (let i = 0; i <= n; i++) X.push([a + (b - a) * i / n]); for (let i = 0; i < n; i++) T.push([i, i + 1]);
    return pack(1, X, T, T.map(() => 1), [[[0], 0, 'left'], [[n], n - 1, 'right']], ['left', 'right']);
  }
  P.makeMesh = function (model, scale = 1) {
    const h = model.h * scale; if (!(h > 0)) throw new Error('Element size must be positive');
    if (model.dim === 1) return mesh1d(model.interval[0], model.interval[1], h);
    const list = model.shapes.map(s => s.size ? { ...s, size: s.size * scale } : s);
    const m = model.grid && list.length === 1 && list[0].type === 'rect' ? grid2d(list[0], h) : mesh2d(list, h);
    return model.dim === 2 ? m : extrude(m, model.z0 || 0, model.height, model.layers ? model.layers / scale : model.height / h);
  };
  P.meshQuality = function (m) { // 2D only: smallest and mean shape quality (1 = equilateral)
    let mn = 1, s = 0; for (let e = 0; e < m.ne; e++) { const p = [0, 1, 2].map(k => [m.X[2 * m.T[3 * e + k]], m.X[2 * m.T[3 * e + k] + 1]]), A = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]); let l = 0; for (let k = 0; k < 3; k++) l += (p[k][0] - p[(k + 1) % 3][0]) ** 2 + (p[k][1] - p[(k + 1) % 3][1]) ** 2; const q = 2 * Math.sqrt(3) * A / l; mn = Math.min(mn, q); s += q; } return { min: mn, mean: s / m.ne };
  };
  P.geometry = geometry; P.curvesOf = curvesOf;
})(typeof self !== 'undefined' ? self : globalThis);
