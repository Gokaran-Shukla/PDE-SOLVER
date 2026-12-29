// Expressions: parser, symbolic derivative, and compiler.
// AST nodes: {k:'n',v} number, {k:'v',s} variable, {k:'c',f,a:[...]} call/operator, {k:'vec',a:[...]} vector.
(function (root) {
  const P = root.PDE = root.PDE || {};
  const num = v => ({ k: 'n', v });
  const vr = s => ({ k: 'v', s });
  const isN = (e, v) => e.k === 'n' && (v === undefined || e.v === v);
  const call = (f, ...a) => ({ k: 'c', f, a });

  // ---------- simplifying constructors ----------
  const add = (a, b) => isN(a) && isN(b) ? num(a.v + b.v) : isN(a, 0) ? b : isN(b, 0) ? a : call('+', a, b);
  const neg = a => isN(a) ? num(-a.v) : a.k === 'c' && a.f === 'neg' ? a.a[0] : call('neg', a);
  const sub = (a, b) => isN(a) && isN(b) ? num(a.v - b.v) : isN(b, 0) ? a : isN(a, 0) ? neg(b) : call('-', a, b);
  const mul = (a, b) => {
    if (isN(a) && isN(b)) return num(a.v * b.v);
    if (isN(a, 0) || isN(b, 0)) return num(0);
    if (isN(a, 1)) return b; if (isN(b, 1)) return a;
    if (isN(a, -1)) return neg(b); if (isN(b, -1)) return neg(a);
    return call('*', a, b);
  };
  const div = (a, b) => isN(a) && isN(b) && b.v !== 0 ? num(a.v / b.v) : isN(a, 0) ? a : isN(b, 1) ? a : call('/', a, b);
  const pow = (a, b) => {
    if (isN(a) && isN(b)) return num(Math.pow(a.v, b.v));
    if (isN(b, 0)) return num(1); if (isN(b, 1)) return a;
    return call('^', a, b);
  };

  // ---------- functions: [arity, js code, evaluator, derivative builder] ----------
  const erf = x => { // max error about 1e-7 (Numerical-Recipes style Chebyshev fit)
    const z = Math.abs(x), t = 1 / (1 + 0.5 * z);
    const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 +
      t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    return x >= 0 ? 1 - r : r - 1;
  };
  const noise = (x, y) => { // repeatable value in [0,1) for each point
    const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return s - Math.floor(s);
  };
  const F = {
    sin: [1, Math.sin, a => fn('cos', a)], cos: [1, Math.cos, a => neg(fn('sin', a))],
    tan: [1, Math.tan, a => add(num(1), pow(fn('tan', a), num(2)))],
    asin: [1, Math.asin, a => div(num(1), fn('sqrt', sub(num(1), mul(a, a))))],
    acos: [1, Math.acos, a => div(num(-1), fn('sqrt', sub(num(1), mul(a, a))))],
    atan: [1, Math.atan, a => div(num(1), add(num(1), mul(a, a)))],
    sinh: [1, Math.sinh, a => fn('cosh', a)], cosh: [1, Math.cosh, a => fn('sinh', a)],
    tanh: [1, Math.tanh, a => sub(num(1), pow(fn('tanh', a), num(2)))],
    exp: [1, Math.exp, a => fn('exp', a)], log: [1, Math.log, a => div(num(1), a)],
    log10: [1, Math.log10, a => div(num(1 / Math.LN10), a)],
    sqrt: [1, Math.sqrt, a => div(num(0.5), fn('sqrt', a))],
    abs: [1, Math.abs, a => fn('sign', a)], sign: [1, Math.sign, () => num(0)],
    floor: [1, Math.floor, () => num(0)], erf: [1, erf, a => mul(num(2 / Math.sqrt(Math.PI)), fn('exp', neg(mul(a, a))))],
    step: [1, x => x >= 0 ? 1 : 0, () => num(0)],
    noise: [2, noise], atan2: [2, Math.atan2], min: [2, Math.min], max: [2, Math.max], mod: [2, (a, b) => a - b * Math.floor(a / b)],
    if: [3, (c, a, b) => c ? a : b],
  };
  const OPS = {
    '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b) => a / b, '^': Math.pow, neg: a => -a,
    '<': (a, b) => a < b ? 1 : 0, '>': (a, b) => a > b ? 1 : 0, '<=': (a, b) => a <= b ? 1 : 0, '>=': (a, b) => a >= b ? 1 : 0,
    '==': (a, b) => a === b ? 1 : 0, '!=': (a, b) => a !== b ? 1 : 0, '&&': (a, b) => a && b ? 1 : 0, '||': (a, b) => a || b ? 1 : 0,
  };
  const CMP = new Set(['<', '>', '<=', '>=', '==', '!=', '&&', '||']);
  function fn(f, ...a) {
    if (a.every(e => isN(e)) && F[f]) return num(F[f][1](...a.map(e => e.v)));
    if (f === 'if' && isN(a[0])) return a[0].v ? a[1] : a[2];
    return call(f, ...a);
  }
  function rebuild(f, a) {
    switch (f) {
      case '+': return add(a[0], a[1]); case '-': return sub(a[0], a[1]); case '*': return mul(a[0], a[1]);
      case '/': return div(a[0], a[1]); case '^': return pow(a[0], a[1]); case 'neg': return neg(a[0]);
    }
    if (CMP.has(f)) return a.every(e => isN(e)) ? num(OPS[f](a[0].v, a[1].v)) : call(f, ...a);
    return fn(f, ...a);
  }

  // ---------- parser ----------
  function tokenize(s) {
    const out = []; let i = 0;
    const re = /\s*(?:((?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|(\*\*|<=|>=|==|!=|&&|\|\||[-+*\/^()\[\],<>]))/y;
    while (i < s.length) {
      if (/^\s*$/.test(s.slice(i))) break;
      re.lastIndex = i; const m = re.exec(s);
      if (!m) throw new Error(`Unexpected character "${s.slice(i).trim()[0]}" in: ${s.trim()}`);
      const at = i; i = re.lastIndex;
      if (m[1] !== undefined) out.push({ t: 'num', v: +m[1], at });
      else if (m[2] !== undefined) out.push({ t: 'id', v: m[2], at });
      else out.push({ t: 'op', v: m[3] === '**' ? '^' : m[3], at });
    }
    return out;
  }
  function parse(s) {
    s = String(s); const T = tokenize(s); let p = 0;
    if (!T.length) throw new Error('Empty expression');
    const is = v => p < T.length && T[p].t === 'op' && T[p].v === v;
    const eat = v => { if (!is(v)) throw new Error(`Expected "${v}" ${p < T.length ? `before "${T[p].v}"` : 'at the end'} in: ${s.trim()}`); p++; };
    const bin = (ops, next) => () => { let a = next(); while (p < T.length && T[p].t === 'op' && ops.includes(T[p].v)) { const o = T[p++].v; a = call(o, a, next()); } return a; };
    const atom = () => {
      const t = T[p]; if (!t) throw new Error(`Expression ends too early: ${s.trim()}`);
      if (t.t === 'num') { p++; if (p < T.length && T[p].t === 'id') return call('*', num(t.v), power()); return num(t.v); }
      if (t.t === 'id') {
        p++; if (is('(')) {
          p++; const a = []; if (!is(')')) { a.push(expr()); while (is(',')) { p++; a.push(expr()); } } eat(')');
          return call(t.v, ...a);
        } return vr(t.v);
      }
      if (is('(')) { p++; const e = expr(); eat(')'); return e; }
      if (is('[')) { p++; const a = [expr()]; while (is(',')) { p++; a.push(expr()); } eat(']'); return { k: 'vec', a }; }
      throw new Error(`Unexpected "${t.v}" in: ${s.trim()}`);
    };
    const power = () => { const a = atom(); if (is('^')) { p++; return call('^', a, unary()); } return a; };
    const unary = () => { if (is('-')) { p++; return call('neg', unary()); } if (is('+')) { p++; return unary(); } return power(); };
    const term = bin(['*', '/'], unary), sum = bin(['+', '-'], term);
    const cmp = bin(['<', '>', '<=', '>=', '==', '!='], sum), and = bin(['&&'], cmp), expr = bin(['||'], and);
    const e = expr(); if (p < T.length) throw new Error(`Unexpected "${T[p].v}" in: ${s.trim()}`);
    return e;
  }

  // ---------- derivative with respect to a variable name ----------
  function diff(e, s, memo = new Map()) {
    if (e.k === 'n') return num(0);
    if (e.k === 'v') return num(e.s === s ? 1 : 0);
    let r = memo.get(e); if (r) return r;
    const a = e.a, d = a.map(x => diff(x, s, memo));
    if (d.every(x => isN(x, 0))) r = num(0);
    else switch (e.f) {
      case '+': r = add(d[0], d[1]); break; case '-': r = sub(d[0], d[1]); break; case 'neg': r = neg(d[0]); break;
      case '*': r = add(mul(d[0], a[1]), mul(a[0], d[1])); break;
      case '/': r = isN(d[1], 0) ? div(d[0], a[1]) : div(sub(mul(d[0], a[1]), mul(a[0], d[1])), mul(a[1], a[1])); break;
      case '^':
        if (isN(d[1], 0)) r = mul(mul(a[1], pow(a[0], sub(a[1], num(1)))), d[0]);
        else r = mul(e, add(mul(d[1], fn('log', a[0])), mul(a[1], div(d[0], a[0]))));
        break;
      case 'if': r = fn('if', a[0], d[1], d[2]); break;
      case 'min': r = fn('if', call('<=', a[0], a[1]), d[0], d[1]); break;
      case 'max': r = fn('if', call('>=', a[0], a[1]), d[0], d[1]); break;
      case 'atan2': r = div(sub(mul(a[1], d[0]), mul(a[0], d[1])), add(mul(a[0], a[0]), mul(a[1], a[1]))); break;
      case 'mod': r = d[0]; break; case 'noise': r = num(0); break;
      default:
        if (CMP.has(e.f)) r = num(0);
        else if (F[e.f] && F[e.f][2]) r = mul(F[e.f][2](a[0]), d[0]);
        else throw new Error('Cannot differentiate ' + e.f);
    }
    memo.set(e, r); return r;
  }
  function vars(e, set = new Set()) {
    if (e.k === 'v') set.add(e.s); else if (e.a) for (const x of e.a) vars(x, set); return set;
  }
  function str(e, lv = 0) {
    if (e.k === 'n') { const t = String(+e.v.toPrecision(8)); return e.v < 0 && lv ? `(${t})` : t; }
    if (e.k === 'v') return e.s.replace('.', '');
    if (e.k === 'vec') return '[' + e.a.map(x => str(x)).join(', ') + ']';
    const pr = { '+': 1, '-': 1, '*': 2, '/': 2, neg: 1, '^': 4 }[e.f];
    if (e.f === 'neg') { const t = '-' + str(e.a[0], 2); return lv > 1 ? `(${t})` : t; }
    if (pr) {
      const t = str(e.a[0], e.f === '^' ? 5 : pr) + (pr === 1 ? ` ${e.f} ` : e.f) + str(e.a[1], e.f === '+' || e.f === '*' ? pr : pr + 1);
      return pr < lv ? `(${t})` : t;
    }
    if (CMP.has(e.f)) return `(${str(e.a[0], 1)} ${e.f} ${str(e.a[1], 1)})`;
    return e.f + '(' + e.a.map(x => str(x)).join(', ') + ')';
  }

  // ---------- compiler: list of ASTs -> f(V, O), V = variable array, O = outputs ----------
  // Shared subexpressions are computed once. Uses generated JavaScript; if the page
  // forbids that, falls back to a small register machine with the same results.
  let canGen = true; try { new Function('return 1')(); } catch (e) { canGen = false; }
  const H = { erf, noise };
  function tape(list, slot) { // straight-line program shared by every back end
    const code = [], key = new Map(), seen = new Map();
    const put = (k, op, a) => { let r = key.get(k); if (r === undefined) { r = code.length; code.push([op, a]); key.set(k, r); } return r; };
    const go = e => {
      let r = seen.get(e); if (r !== undefined) return r;
      if (e.k === 'n') r = put('#' + e.v, 'num', [e.v]);
      else if (e.k === 'v') { const s = slot(e.s); if (s === undefined) throw new Error(`Unknown name "${e.s.replace('.', '')}"`); r = put('$' + s, 'var', [s]); }
      else if (e.k === 'vec') throw new Error('A vector was used where a single value is needed');
      else {
        let f = e.f; const a = e.a.map(go);
        if (f === '^' && isN(e.a[1])) {
          const n = e.a[1].v;
          if (n === 2) r = put(`*${a[0]},${a[0]}`, '*', [a[0], a[0]]);
          else if (n === 3) { const q = put(`*${a[0]},${a[0]}`, '*', [a[0], a[0]]); r = put(`*${q},${a[0]}`, '*', [q, a[0]]); }
          else if (n === 0.5) r = put(`sqrt${a[0]}`, 'sqrt', [a[0]]);
        }
        if (r === undefined) r = put(f + a.join(','), f, a);
      }
      seen.set(e, r); return r;
    };
    const outs = list.map(go); return { code, outs };
  }
  function compile(list, slot, forceTape) {
    const { code, outs } = tape(list, slot);
    if (canGen && !forceTape) {
      const B = { '+': '+', '-': '-', '*': '*', '/': '/' }, L = [];
      code.forEach(([op, a], i) => {
        const t = a.map(x => 't' + x); let c;
        if (op === 'num') c = Number.isFinite(a[0]) ? `(${a[0]})` : 'NaN'; else if (op === 'var') c = `V[${a[0]}]`;
        else if (op === 'neg') c = '-' + t[0]; else if (B[op]) c = t[0] + op + t[1];
        else if (op === '^') c = `Math.pow(${t})`; else if (op === 'if') c = `(${t[0]}?${t[1]}:${t[2]})`;
        else if (op === 'step') c = `(${t[0]}>=0?1:0)`; else if (op === 'mod') c = `(${t[0]}-${t[1]}*Math.floor(${t[0]}/${t[1]}))`;
        else if (op === '==' || op === '!=') c = `(${t[0]}${op}=${t[1]}?1:0)`; else if (CMP.has(op)) c = `(${t[0]}${op}${t[1]}?1:0)`;
        else if (H[op]) c = `H.${op}(${t})`; else if (F[op]) c = `Math.${op}(${t})`; else throw new Error(`Unknown function "${op}"`);
        L.push(`const t${i}=${c};`);
      });
      return new Function('H', `return function(V,O){${L.join('')}${outs.map((r, i) => `O[${i}]=t${r};`).join('')}}`)(H);
    }
    const R = new Float64Array(code.length), prog = [];
    code.forEach(([op, a], i) => {
      if (op === 'num') { R[i] = a[0]; return; }
      const f = op === 'var' ? null : OPS[op] || (F[op] && F[op][1]); if (f === undefined) throw new Error(`Unknown function "${op}"`);
      prog.push([op === 'var' ? 0 : a.length, i, f, a[0], a[1], a[2]]);
    });
    return function (V, O) {
      for (const q of prog) switch (q[0]) {
        case 0: R[q[1]] = V[q[3]]; break; case 1: R[q[1]] = q[2](R[q[3]]); break;
        case 2: R[q[1]] = q[2](R[q[3]], R[q[4]]); break; default: R[q[1]] = q[2](R[q[3]], R[q[4]], R[q[5]]);
      }
      for (let i = 0; i < outs.length; i++) O[i] = R[outs[i]];
    };
  }
  P.x = { num, vr, isN, call, add, sub, mul, div, neg, pow, fn, rebuild, parse, diff, vars, str, tape, compile, FUN: F, CMP, erf };
})(typeof self !== 'undefined' ? self : globalThis);
