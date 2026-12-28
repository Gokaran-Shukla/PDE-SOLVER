// Turns equations typed as text into flux + source form:   src_i + div(flux_i) = 0
// Internal names: field u -> 'u', gradient 'u.x', time derivative 'u.t', 'u.tt', mixed 'u.xt', second 'u.xx'.
(function (root) {
  const P = root.PDE, X = P.x, { num, vr, isN, add, sub, mul, div, neg } = X;
  const AX = ['x', 'y', 'z'];
  const lines = s => String(s || '').split(/\n|;/).map(l => l.replace(/#.*$/, '').trim()).filter(Boolean);
  const splitEq = l => { const m = l.match(/^(.*?[^<>=!])=(?!=)(.*)$/s); return m ? [m[1], m[2]] : null; };

  // Scope: knows the fields, the user's definitions and the coordinates.
  function scope(model) {
    const dim = model.dim, fields = model.fields.map(f => f.name), defs = new Map(), busy = new Set(), done = new Map();
    const RES = new Set(['x', 'y', 'z', 't', 'pi', 'nx', 'ny', 'nz', 'h', 'dom', 'lambda']);
    for (const f of fields) {
      if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(f)) throw new Error(`"${f}" is not a valid unknown name`);
      if (RES.has(f)) throw new Error(`"${f}" is reserved and cannot name an unknown`);
    }
    if (new Set(fields).size < fields.length) throw new Error('Two unknowns have the same name');
    for (const l of lines(model.defs)) {
      const q = splitEq(l); if (!q || !/^[A-Za-z_]\w*$/.test(q[0].trim())) throw new Error(`Write definitions as "name = value": ${l}`);
      const n = q[0].trim(); if (RES.has(n) || fields.includes(n)) throw new Error(`"${n}" is already in use and cannot be redefined`);
      defs.set(n, q[1]);
    }
    const deriv = n => { // 'ux' -> 'u.x', also with an underscore: 'u_x'
      const m = fields.filter(f => n.startsWith(f) && n.length > f.length).sort((a, b) => b.length - a.length);
      for (const f of m) {
        const r = n.slice(f.length).replace(/^_/, ''); if (!/^[xyzt]{1,2}$/.test(r)) continue;
        if ([...r].some(c => AX.indexOf(c) >= dim)) throw new Error(`"${n}" needs a ${AX.indexOf([...r].sort().pop()) + 1}D domain`);
        return f + '.' + (r.includes('t') && r !== 'tt' ? r.replace('t', '') + 't' : [...r].sort().join(''));
      }
    };
    function name(n) {
      if (n === 'pi') return num(Math.PI);
      if (RES.has(n)) return vr(n);
      if (fields.includes(n)) return vr(n);
      if (done.has(n)) return done.get(n);
      if (defs.has(n)) {
        if (busy.has(n)) throw new Error(`"${n}" is defined in terms of itself`);
        busy.add(n); let e; try { e = ev(X.parse(defs.get(n))); } finally { busy.delete(n); }
        done.set(n, e); return e;
      }
      const d = deriv(n); if (d) return vr(d);
      throw new Error(`Unknown name "${n}". Define it under Definitions, or check the spelling.`);
    }
    // total derivative along axis i ('x','y','z') or time
    function D(e, i) {
      let r = X.diff(e, i);
      for (const v of X.vars(e)) {
        const p = v.split('.'); if (!fields.includes(p[0])) continue;
        const c = X.diff(e, v); if (isN(c, 0)) continue;
        const o = p[1] || ''; let s;
        if (i === 't') s = o === '' ? 't' : o === 't' ? 'tt' : o.length === 1 ? o + 't' : null;
        else s = o === 't' ? i + 't' : [...(o + i)].sort().join('');
        if (!s || s.length > 2) throw new Error('A derivative of third order or higher appears. Add an extra unknown for the inner derivative, for example "w = laplacian(u)" as its own equation.');
        r = add(r, mul(c, vr(p[0] + '.' + s)));
      }
      return r;
    }
    // Pointwise value: returns scalar AST or array (vector)
    function ev(e) {
      if (e.k === 'n') return e;
      if (e.k === 'v') return name(e.s);
      if (e.k === 'vec') return e.a.map(q => { const r = ev(q); if (Array.isArray(r)) throw new Error('Nested vectors are not supported'); return r; });
      const f = e.f, ax = { dx: 'x', dy: 'y', dz: 'z', dt: 't' }[f];
      if (ax && e.a.length === 1) { const v = ev(e.a[0]); if (ax !== 't' && AX.indexOf(ax) >= dim) return num(0); return Array.isArray(v) ? v.map(q => D(q, ax)) : D(v, ax); }
      if (f === 'grad') { const v = scal(ev(e.a[0]), 'grad'); return AX.slice(0, dim).map(i => D(v, i)); }
      if (f === 'div') { const v = vec(ev(e.a[0]), 'div'); return v.reduce((s, q, i) => add(s, D(q, AX[i])), num(0)); }
      if (f === 'laplacian' || f === 'lap') { const v = scal(ev(e.a[0]), f); return AX.slice(0, dim).reduce((s, i) => add(s, D(D(v, i), i)), num(0)); }
      const a = e.a.map(ev);
      if (f === 'dot') { const p = vec(a[0], 'dot'), q = vec(a[1], 'dot'); return p.reduce((s, v, i) => add(s, mul(v, q[i])), num(0)); }
      if (f === 'norm') { const p = vec(a[0], 'norm'); return X.fn('sqrt', p.reduce((s, v) => add(s, mul(v, v)), num(0))); }
      if (f === 'ln') return X.fn('log', scal(a[0], f));
      const V = a.map(Array.isArray);
      if (V.some(Boolean)) {
        if (f === '+' || f === '-') { if (!V[0] || !V[1]) throw new Error('Cannot add a vector and a single value'); return a[0].map((v, i) => X.rebuild(f, [v, a[1][i]])); }
        if (f === 'neg') return a[0].map(neg);
        if (f === '*') { if (V[0] && V[1]) throw new Error('Use dot(a, b) to multiply two vectors'); return V[0] ? a[0].map(v => mul(v, a[1])) : a[1].map(v => mul(a[0], v)); }
        if (f === '/' && V[0] && !V[1]) return a[0].map(v => div(v, a[1]));
        throw new Error(`"${f}" does not work on vectors`);
      }
      if ('+-*/^'.includes(f) || f === 'neg' || X.CMP.has(f)) return X.rebuild(f, a);
      if (f === 'pow') return X.pow(a[0], a[1]);
      if (!X.FUN[f]) throw new Error(`Unknown function "${f}"`);
      if ((f === 'min' || f === 'max') && a.length > 2) return a.reduce((p, q) => X.fn(f, p, q));
      if (a.length !== X.FUN[f][0]) throw new Error(`${f}() takes ${X.FUN[f][0]} argument${X.FUN[f][0] > 1 ? 's' : ''}`);
      return X.fn(f, ...a);
    }
    const scal = (v, f) => { if (Array.isArray(v)) throw new Error(`${f}() needs a single value, not a vector`); return v; };
    const vec = (v, f) => { if (!Array.isArray(v)) throw new Error(`${f}() needs a vector, such as grad(u) or [a, b]`); if (v.length !== dim) throw new Error(`${f}() needs a vector with ${dim} component${dim > 1 ? 's' : ''} on this domain`); return v; };

    // Divergence form: returns {S, G:[..dim]} meaning S + div(G)
    const zero = () => AX.slice(0, dim).map(() => num(0));
    const second = e => { for (const v of X.vars(e)) { const o = v.split('.')[1]; if (o && o.length === 2 && !o.includes('t')) return true; } return false; };
    // a flux that holds no unknown is known data: move its divergence to the source side
    const flux = G => G.some(g => [...X.vars(g)].some(v => fields.includes(v.split('.')[0]))) ? { S: num(0), G } : { S: G.reduce((s, g, i) => add(s, D(g, AX[i])), num(0)), G: zero() };
    function form(e) {
      if (e.k === 'v' && !fields.includes(e.s)) {
        if (defs.has(e.s) && !done.has('$' + e.s)) { // a definition may itself hold a divergence
          if (busy.has('$' + e.s)) throw new Error(`"${e.s}" is defined in terms of itself`);
          busy.add('$' + e.s); try { return form(X.parse(defs.get(e.s))); } finally { busy.delete('$' + e.s); }
        }
      }
      if (e.k === 'v') {
        const v = name(e.s), o = v.k === 'v' && v.s.split('.')[1];
        if (o && o.length === 2 && !o.includes('t')) { const G = zero(); G[AX.indexOf(o[0])] = vr(v.s.split('.')[0] + '.' + o[1]); return { S: num(0), G }; }
        return { S: v, G: zero() };
      }
      if (e.k === 'c') {
        const f = e.f;
        if (f === '+' || f === '-') { const a = form(e.a[0]), b = form(e.a[1]), o = f === '+' ? add : sub; return { S: o(a.S, b.S), G: a.G.map((g, i) => o(g, b.G[i])) }; }
        if (f === 'neg') { const a = form(e.a[0]); return { S: neg(a.S), G: a.G.map(neg) }; }
        if (f === 'div') return flux(vec(ev(e.a[0]), 'div'));
        if (f === 'laplacian' || f === 'lap') { const v = scal(ev(e.a[0]), f); return flux(AX.slice(0, dim).map(i => D(v, i))); }
        const i = ['dx', 'dy', 'dz'].indexOf(f);
        if (i >= 0) { const G = zero(); if (i < dim) G[i] = scal(ev(e.a[0]), f); return flux(G); }
        if (f === '*' || f === '/') {
          const a = form(e.a[0]), b = form(e.a[1]), ha = a.G.some(g => !isN(g, 0)), hb = b.G.some(g => !isN(g, 0));
          if (ha && hb || f === '/' && hb) throw new Error('Second derivatives must enter the equation linearly. Add an extra unknown for one of them.');
          if (ha || hb) {
            const w = ha ? a : b, c = f === '/' ? div(num(1), b.S) : ha ? b.S : a.S; // c*div(G) = div(cG) - grad(c).G
            return { S: w.G.reduce((s, g, i) => sub(s, isN(g, 0) ? g : mul(D(c, AX[i]), g)), mul(c, w.S)), G: w.G.map(g => mul(c, g)) };
          }
        }
      }
      return { S: scal(ev(e), 'An equation'), G: zero() };
    }
    return {
      dim, fields, form, second, D,
      value(s) { return scal(ev(X.parse(s)), 'This'); }, any(s) { return ev(X.parse(s)); }, defs,
    };
  }

  // Full analysis of a model's equations
  function analyse(model) {
    const sc = scope(model), eq = lines(model.eqs), n = sc.fields.length, eigen = model.study.type === 'eigen';
    if (eq.length !== n) throw new Error(`There ${n === 1 ? 'is 1 unknown' : `are ${n} unknowns`} but ${eq.length} equation${eq.length === 1 ? '' : 's'}. Write one equation per line for each unknown.`);
    const sys = eq.map((l, i) => {
      const q = splitEq(l); if (!q) throw new Error(`Equation ${i + 1} has no "=" sign: ${l}`);
      const a = sc.form(X.parse(q[0])), b = sc.form(X.parse(q[1]));
      let S = sub(a.S, b.S), G = a.G.map((g, d) => sub(g, b.G[d]));
      if (sc.second(S) || G.some(sc.second)) throw new Error(`Equation ${i + 1} has a second derivative inside a nonlinear term or a flux. Add an extra unknown for it, for example "w = laplacian(u)" as its own equation.`);
      // Orient so that a positive time term, or else positive diffusion, gives a well-posed sign.
      const f = sc.fields[i], at = v => (v === 'x' || v === 'y' || v === 'z' || v === 't') ? 0.37 : v === 'h' || v === 'dom' ? 1 : v.includes('.') ? 0.21 : 0.63;
      const val = e => { const vs = [...X.vars(e)], o = [0]; X.compile([e], s => vs.indexOf(s))(vs.map(at), o); return o[0]; };
      let sg = 0;
      for (const v of ['.tt', '.t']) if (!sg) sg = Math.sign(val(X.diff(S, f + v))) || 0;
      if (!sg) for (let d = 0; d < sc.dim && !sg; d++) sg = -Math.sign(val(X.diff(G[d], f + '.' + AX[d]))) || 0;
      if (sg < 0) { S = neg(S); G = G.map(neg); }
      return { S, G: G.map(neg), text: l }; // residual: S - div(G) = 0, G is the natural flux
    });
    const all = new Set(); for (const s of sys) { X.vars(s.S, all); s.G.forEach(g => X.vars(g, all)); }
    if (all.has('lambda') && !eigen) throw new Error('"lambda" is only for eigenvalue studies');
    if (eigen && !all.has('lambda')) throw new Error('An eigenvalue study needs "lambda" in an equation, for example -laplacian(u) = lambda*u');
    for (const v of ['nx', 'ny', 'nz']) if (all.has(v)) throw new Error(`"${v}" only has a meaning on boundaries`);
    const torder = sc.fields.map(f => all.has(f + '.tt') ? 2 : all.has(f + '.t') || AX.some(a => all.has(f + '.' + a + 't')) ? 1 : 0);
    if (model.study.type !== 'time' && torder.some(o => o)) { // steady state: time derivatives vanish
      const drop = e => e.k === 'v' && /\.(tt|[xyz]?t)$/.test(e.s) ? num(0) : e.k === 'c' ? X.rebuild(e.f, e.a.map(drop)) : e;
      for (const s of sys) { s.S = drop(s.S); s.G = s.G.map(drop); }
      torder.fill(0);
    }
    if (model.study.type === 'time' && !torder.some(o => o)) throw new Error('A time study needs a time derivative, such as ut, in an equation');
    return { sc, sys, torder, dim: sc.dim, fields: sc.fields };
  }
  // "u = expr" lines -> map name -> AST. Used for initial values and exact solutions.
  function assignments(text, sc, allowed, what) {
    const out = {};
    for (const l of lines(text)) {
      const q = splitEq(l); if (!q) throw new Error(`Write ${what} as "name = value": ${l}`);
      const n = q[0].trim(); if (!allowed.includes(n)) throw new Error(`${what}: "${n}" is not one of ${allowed.join(', ')}`);
      out[n] = sc.value(q[1]);
    }
    return out;
  }
  Object.assign(P, { AX, lines, splitEq, scope, analyse, assignments });
})(typeof self !== 'undefined' ? self : globalThis);
