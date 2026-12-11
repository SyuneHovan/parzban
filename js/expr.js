// A small, safe math expression compiler for plots: "2*sin(x)+x^2/3" → (x) => number.
// Supports numbers, x, pi, e, + - * / ^, parentheses, implicit multiplication (2x, 3(x+1))
// and common functions. Nothing is evaluated as JavaScript.

const FUNCS = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  asin: Math.asin, acos: Math.acos, atan: Math.atan,
  arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  sqrt: Math.sqrt, abs: Math.abs, exp: Math.exp,
  ln: Math.log, log: Math.log10, log2: Math.log2, log10: Math.log10,
  floor: Math.floor, ceil: Math.ceil, round: Math.round, sign: Math.sign,
  min: Math.min, max: Math.max,
};
const CONSTS = { pi: Math.PI, e: Math.E };

function tokenize(src) {
  const tokens = [];
  const s = String(src).replace(/\*\*/g, '^').replace(/·|×/g, '*').replace(/−/g, '-').replace(/π/g, 'pi');
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(s.slice(i));
      if (!m) throw new Error('Bad number');
      tokens.push({ k: 'num', v: parseFloat(m[0]) });
      i += m[0].length;
      continue;
    }
    if (/[a-z_]/i.test(c)) {
      const m = /^[a-z_][a-z0-9_]*/i.exec(s.slice(i));
      tokens.push({ k: 'id', v: m[0].toLowerCase() });
      i += m[0].length;
      continue;
    }
    if ('+-*/^(),'.includes(c)) { tokens.push({ k: c }); i++; continue; }
    throw new Error('Unexpected "' + c + '"');
  }
  return tokens;
}

export function compile(src) {
  const t = tokenize(src);
  let p = 0;
  const peek = () => t[p];
  const take = (k) => {
    if (!t[p] || t[p].k !== k) throw new Error('Expected ' + k);
    return t[p++];
  };

  // expr := term (('+'|'-') term)*
  function expr() {
    let left = term();
    while (peek() && (peek().k === '+' || peek().k === '-')) {
      const op = t[p++].k;
      const a = left, b = term();
      left = op === '+' ? (x) => a(x) + b(x) : (x) => a(x) - b(x);
    }
    return left;
  }
  // term := unary (('*'|'/'|implicit) unary)*
  function term() {
    let left = unary();
    for (;;) {
      const n = peek();
      if (n && (n.k === '*' || n.k === '/')) {
        p++;
        const a = left, b = unary();
        left = n.k === '*' ? (x) => a(x) * b(x) : (x) => a(x) / b(x);
      } else if (n && (n.k === 'num' || n.k === 'id' || n.k === '(')) {
        const a = left, b = power();
        left = (x) => a(x) * b(x);
      } else return left;
    }
  }
  // unary := ('-'|'+') unary | power
  function unary() {
    const n = peek();
    if (n && n.k === '-') { p++; const a = unary(); return (x) => -a(x); }
    if (n && n.k === '+') { p++; return unary(); }
    return power();
  }
  // power := atom ('^' unary)?   (right-associative)
  function power() {
    const base = atom();
    if (peek() && peek().k === '^') {
      p++;
      const ex = unary();
      return (x) => Math.pow(base(x), ex(x));
    }
    return base;
  }
  function atom() {
    const n = t[p++];
    if (!n) throw new Error('Unexpected end');
    if (n.k === 'num') { const v = n.v; return () => v; }
    if (n.k === '(') { const e = expr(); take(')'); return e; }
    if (n.k === 'id') {
      if (n.v === 'x') return (x) => x;
      if (n.v in CONSTS) { const v = CONSTS[n.v]; return () => v; }
      if (n.v in FUNCS) {
        const f = FUNCS[n.v];
        if (peek() && peek().k === '(') {
          p++;
          const args = [expr()];
          while (peek() && peek().k === ',') { p++; args.push(expr()); }
          take(')');
          return (x) => f(...args.map((a) => a(x)));
        }
        // sin x  → sin(x) applied to the next power term
        const arg = power();
        return (x) => f(arg(x));
      }
      throw new Error('Unknown name ' + n.v);
    }
    throw new Error('Unexpected ' + n.k);
  }

  const fn = expr();
  if (p < t.length) throw new Error('Unexpected ' + t[p].k);
  return fn;
}
