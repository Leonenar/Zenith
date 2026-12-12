// Zenith: problem IDs and the answer checker.

/* ---------- Problem IDs: (category)-(atomic mass) ---------- */
// Elements without a standard mass use one isotope's mass. Berkelium uses Bk-249, because Bk-247
// rounds to the same value as Cm-247.
const ELEMENTS = `H 1.008,He 4.003,Li 6.94,Be 9.012,B 10.81,C 12.011,N 14.007,O 15.999,F 18.998,Ne 20.18,
Na 22.99,Mg 24.305,Al 26.982,Si 28.085,P 30.974,S 32.06,Cl 35.45,Ar 39.95,K 39.098,Ca 40.078,
Sc 44.956,Ti 47.867,V 50.942,Cr 51.996,Mn 54.938,Fe 55.845,Co 58.933,Ni 58.693,Cu 63.546,Zn 65.38,
Ga 69.723,Ge 72.63,As 74.922,Se 78.971,Br 79.904,Kr 83.798,Rb 85.468,Sr 87.62,Y 88.906,Zr 91.224,
Nb 92.906,Mo 95.95,Tc 97.907,Ru 101.07,Rh 102.905,Pd 106.42,Ag 107.868,Cd 112.414,In 114.818,Sn 118.71,
Sb 121.76,Te 127.6,I 126.904,Xe 131.293,Cs 132.905,Ba 137.327,La 138.905,Ce 140.116,Pr 140.908,Nd 144.242,
Pm 144.913,Sm 150.36,Eu 151.964,Gd 157.25,Tb 158.925,Dy 162.5,Ho 164.93,Er 167.259,Tm 168.934,Yb 173.045,
Lu 174.967,Hf 178.486,Ta 180.948,W 183.84,Re 186.207,Os 190.23,Ir 192.217,Pt 195.084,Au 196.967,Hg 200.592,
Tl 204.38,Pb 207.2,Bi 208.98,Po 208.982,At 209.987,Rn 222.018,Fr 223.02,Ra 226.025,Ac 227.028,Th 232.038,
Pa 231.036,U 238.029,Np 237.048,Pu 244.064,Am 243.061,Cm 247.07,Bk 249.075,Cf 251.08,Es 252.083,Fm 257.095,
Md 258.098,No 259.101,Lr 266.12,Rf 267.122,Db 268.126,Sg 269.129,Bh 270.133,Hs 269.134,Mt 278.156,Ds 281.165,
Rg 282.169,Cn 285.177,Nh 286.182,Fl 289.19,Mc 289.194,Lv 293.204,Ts 294.211,Og 294.214`
  .split(',').map(s => { const [sym, mass] = s.trim().split(' '); return { sym, milli: Math.round(mass * 1000) }; });

function elementParts(n) {
  const parts = [];
  while (n > 118) { parts.push(ELEMENTS[117]); n -= 118; }
  parts.push(ELEMENTS[n - 1]);
  return parts;
}
export const massOf = n => String(elementParts(n).reduce((s, e) => s + e.milli, 0) / 1000);
export const elementsOf = n => elementParts(n).map(e => e.sym).join(' + ');
export const codeOf = p => p.num ? `${p.category_id}-${massOf(p.num)}` : `${p.category_id}-draft`;

/* ---------- Reading LaTeX ---------- */
export class MathError extends Error {}

const FUNCS = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  sec: x => 1 / Math.cos(x), csc: x => 1 / Math.sin(x), cot: x => 1 / Math.tan(x),
  arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  coth: x => 1 / Math.tanh(x), sech: x => 1 / Math.cosh(x), csch: x => 1 / Math.sinh(x),
  arsinh: Math.asinh, arcosh: Math.acosh, artanh: Math.atanh, arcsinh: Math.asinh, arccosh: Math.acosh, arctanh: Math.atanh,
  ln: Math.log, log: Math.log10, lg: Math.log10, exp: Math.exp,
};
const INVERSE = { sin: Math.asin, cos: Math.acos, tan: Math.atan, sinh: Math.asinh, cosh: Math.acosh, tanh: Math.atanh };
const GREEK = new Set(('alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi rho sigma tau upsilon phi chi psi omega ' +
  'Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega hbar ell').split(' '));
const ALIAS = { varepsilon: 'epsilon', varphi: 'phi', vartheta: 'theta', varrho: 'rho', varsigma: 'sigma' };
const SKIP = new Set(['left', 'right', 'mleft', 'mright', 'middle', 'big', 'Big', 'bigl', 'bigr', 'Bigl', 'Bigr', 'bigg', 'Bigg',
  'quad', 'qquad', 'displaystyle', 'textstyle', 'limits', 'nolimits']);

function tokenize(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const s = src.slice(i);
    let m;
    if ((m = /^(\s+|~|\\[,;:! ])/.exec(s))) { /* spacing */ }
    else if ((m = /^(\d+\.?\d*|\.\d+)/.exec(s))) out.push({ t: 'num', v: m[0] });
    else if ((m = /^\\(?:mathrm|text|textrm|operatorname|mathit|mathbf|mathsf)\s*\{([^{}]*)\}/.exec(s))) {
      const w = m[1].trim();
      if (FUNCS[w]) out.push({ t: 'func', v: w });
      else if (w) out.push({ t: 'id', v: w });
    }
    else if ((m = /^\\placeholder(\[[^\]]*\])?(\{[^{}]*\})?/.exec(s))) throw new MathError('There is still an empty box to fill in.');
    else if ((m = /^\\(left|right|mleft|mright)\s*(\||\\vert|\\lvert|\\rvert)/.exec(s))) out.push({ t: m[1].endsWith('left') ? 'abs(' : 'abs)' });
    // \dot{x}, \ddot\theta, \dot{x}_1: a time derivative is a variable of its own, separate from x.
    else if ((m = /^\\(dot|ddot)\s*(?:\{\s*(\\?[a-zA-Z]+)\s*\}|(\\[a-zA-Z]+|[a-zA-Z]))/.exec(s))) {
      let v = m[2] || m[3];
      if (v.startsWith('\\')) {
        v = ALIAS[v.slice(1)] || v.slice(1);
        if (!GREEK.has(v)) throw new MathError(`Put a variable after \\${m[1]}, as in \\${m[1]}{x}.`);
      } else if (v.length > 1) throw new MathError(`Put one letter after \\${m[1]}, as in \\${m[1]}{x}.`);
      out.push({ t: 'id', v: `${m[1]}{${v}}` });
    }
    else if ((m = /^\\([a-zA-Z]+)/.exec(s))) {
      const c = ALIAS[m[1]] || m[1];
      if (SKIP.has(c)) { /* layout only */ }
      else if (FUNCS[c]) out.push({ t: 'func', v: c });
      else if (c === 'pi') out.push({ t: 'const', v: Math.PI, name: 'pi' });
      else if (c === 'exponentialE') out.push({ t: 'const', v: Math.E, name: 'e' });
      else if (GREEK.has(c)) out.push({ t: 'id', v: c });
      else if (c === 'cdot' || c === 'times' || c === 'ast') out.push({ t: '*' });
      else if (c === 'div') out.push({ t: '/' });
      else if (c === 'frac' || c === 'dfrac' || c === 'tfrac' || c === 'cfrac') out.push({ t: 'frac' });
      else if (c === 'sqrt') out.push({ t: 'sqrt' });
      else if (c === 'lvert') out.push({ t: 'abs(' });
      else if (c === 'rvert') out.push({ t: 'abs)' });
      else if (c === 'vert' || c === 'mid') out.push({ t: '|' });
      else if (c === 'lbrack') out.push({ t: '[' });
      else if (c === 'rbrack') out.push({ t: ']' });
      else if (c === 'lparen') out.push({ t: '(' });
      else if (c === 'rparen') out.push({ t: ')' });
      else if (c === 'dot' || c === 'ddot') throw new MathError(`Put a variable after \\${c}, as in \\${c}{x}.`);
      else if (c === 'pm' || c === 'mp') throw new MathError('Enter one sign, not ±.');
      else throw new MathError(`Zenith can't read \\${m[1]} in an answer.`);
    }
    else if ((m = /^\\\{/.exec(s))) out.push({ t: '(' });
    else if ((m = /^\\\}/.exec(s))) out.push({ t: ')' });
    else if ((m = /^[a-zA-Z]/.exec(s))) out.push({ t: 'id', v: m[0] });
    else if ((m = /^[α-ωΑ-Ω]/.exec(s))) throw new MathError('Type Greek letters by name, such as theta.');
    else if ((m = /^[-+*/^_(){}[\]|=]/.exec(s))) out.push({ t: m[0] });
    else if ((m = /^[−–]/.exec(s))) out.push({ t: '-' });
    else throw new MathError(`Zenith can't read "${s[0]}" in an answer.`);
    i += m[0].length;
  }
  return out;
}

class Parser {
  constructor(tokens, declared) { this.k = tokens; this.i = 0; this.vars = new Set(); this.declared = declared; this.abs = 0; }
  get t() { return this.k[this.i]?.t; }
  take(t) {
    if (this.t !== t) throw new MathError(this.t === undefined ? 'The expression looks unfinished.' : 'Check the brackets in the expression.');
    return this.k[this.i++];
  }
  expr() {
    let sign = 1;
    while (this.t === '+' || this.t === '-') if (this.k[this.i++].t === '-') sign = -sign;
    let a = this.term();
    if (sign < 0) { const x = a; a = e => -x(e); }
    while (this.t === '+' || this.t === '-') {
      const op = this.k[this.i++].t, x = a, y = this.term();
      a = op === '+' ? e => x(e) + y(e) : e => x(e) - y(e);
    }
    return a;
  }
  starts() {
    if (this.t === '|') return this.abs === 0;
    return ['num', 'id', 'const', 'func', 'frac', 'sqrt', '(', '[', '{', 'abs('].includes(this.t);
  }
  signed() {
    let sign = 1;
    while (this.t === '+' || this.t === '-') if (this.k[this.i++].t === '-') sign = -sign;
    const f = this.factor();
    return sign < 0 ? e => -f(e) : f;
  }
  term() {
    let a = this.signed();
    for (;;) {
      const x = a;
      if (this.t === '*') { this.i++; const y = this.signed(); a = e => x(e) * y(e); }
      else if (this.t === '/') { this.i++; const y = this.signed(); a = e => x(e) / y(e); }
      else if (this.starts()) { const y = this.factor(); a = e => x(e) * y(e); }
      else return a;
    }
  }
  factor() {
    let b = this.base();
    while (this.t === '^') {
      this.i++;
      const x = b, p = this.arg();
      b = e => Math.pow(x(e), p(e));
    }
    return b;
  }
  // One LaTeX argument: {...} or a single symbol or digit.
  arg() {
    if (this.t === '{') { this.i++; const a = this.expr(); this.take('}'); return a; }
    if (this.t === 'num') {
      const tok = this.k[this.i], d = tok.v[0];
      if (tok.v.length > 1) this.k[this.i] = { t: 'num', v: tok.v.slice(1) }; else this.i++;
      const v = Number(d);
      return () => v;
    }
    if (this.t === '-') { this.i++; const a = this.arg(); return e => -a(e); }
    return this.base();
  }
  subscript() {
    this.take('_');
    const name = tok => String(tok.name || tok.v || '');
    if (this.t !== '{') return name(this.k[this.i++] || {});
    this.i++;
    let s = '';
    while (this.t && this.t !== '}') s += name(this.k[this.i++]);
    this.take('}');
    return s;
  }
  base() {
    const tok = this.k[this.i];
    switch (tok?.t) {
      case 'num': { this.i++; const v = Number(tok.v); return () => v; }
      case 'const': this.i++; return () => tok.v;
      case 'id': {
        this.i++;
        const key = this.t === '_' ? `${tok.v}_${this.subscript()}` : tok.v;
        if (key === 'e' && !this.declared?.has('e')) return () => Math.E;
        this.vars.add(key);
        return env => env[key];
      }
      case '(': case '[': {
        this.i++;
        const depth = this.abs; this.abs = 0;
        const a = this.expr();
        this.abs = depth;
        if (this.t !== ')' && this.t !== ']') this.take(')');
        this.i++;
        return a;
      }
      case '{': { this.i++; const a = this.expr(); this.take('}'); return a; }
      case 'frac': {
        this.i++;
        const depth = this.abs; this.abs = 0;
        const n = this.arg(), d = this.arg();
        this.abs = depth;
        return e => n(e) / d(e);
      }
      case 'sqrt': {
        this.i++;
        let n = null;
        if (this.t === '[') { this.i++; n = this.expr(); this.take(']'); }
        const depth = this.abs; this.abs = 0;
        const a = this.arg();
        this.abs = depth;
        return n ? e => Math.pow(a(e), 1 / n(e)) : e => Math.sqrt(a(e));
      }
      case 'abs(': { this.i++; const a = this.expr(); this.take('abs)'); return e => Math.abs(a(e)); }
      case '|': {
        this.i++; this.abs++;
        const a = this.expr();
        this.abs--;
        this.take('|');
        return e => Math.abs(a(e));
      }
      case 'func': return this.func();
      case undefined: throw new MathError('The expression looks unfinished.');
      case '=': throw new MathError('Enter only the expression, with at most one equals sign.');
      default: throw new MathError('Something is missing or out of place in the expression.');
    }
  }
  func() {
    const name = this.take('func').v;
    let f = FUNCS[name], power = null;
    if (this.t === '_') {
      if (name !== 'log') throw new MathError(`\\${name} can't have a subscript.`);
      this.i++;
      const b = this.arg();
      f = (x, e) => Math.log(x) / Math.log(b(e));
    }
    if (this.t === '^') {
      this.i++;
      power = this.arg();
      let c; try { c = power({}); } catch { c = NaN; }
      if (c === -1 && INVERSE[name]) { f = INVERSE[name]; power = null; }
    }
    let a;
    if (this.t === '(' || this.t === '[' || this.t === '{' || this.t === 'abs(') a = this.base();
    else {
      if (this.t === '-') { this.i++; const x = this.factor(); a = e => -x(e); }
      else a = this.factor();
      while (this.t !== 'func' && this.starts()) { const x = a, y = this.factor(); a = e => x(e) * y(e); }
    }
    return power ? e => Math.pow(f(a(e), e), power(e)) : e => f(a(e), e);
  }
}

/** "m, g, v_0, \theta" -> Set of variable names */
export function variableSet(list) {
  const set = new Set();
  for (const part of String(list || '').split(',')) {
    if (!part.trim()) continue;
    const bare = part.trim().replace(/^\$|\$$/g, '');
    const word = /^[a-zA-Z]+(?=$|_)/.exec(bare)?.[0];
    const named = word && word.length > 1 && (GREEK.has(word) || ALIAS[word]) ? '\\' + bare : bare;
    const p = new Parser(tokenize(named), new Set(['e']));
    p.base();
    if (p.i !== p.k.length || p.vars.size !== 1) throw new MathError(`"${part.trim()}" isn't a single variable. Separate variables with commas.`);
    set.add([...p.vars][0]);
  }
  return set;
}

export function parse(latex, declared) {
  const src = String(latex || '').trim().replace(/^\$+|\$+$/g, '');   // pasted $...$ is fine
  if (src.length > 2000) throw new MathError('That expression is too long.');
  let k = tokenize(src);
  const eq = k.findIndex(x => x.t === '=');
  if (eq >= 0) k = k.slice(eq + 1);          // "T = mg" is read as "mg"
  if (!k.length) throw new MathError('Enter an answer first.');
  const p = new Parser(k, declared);
  const run = p.expr();
  if (p.i !== k.length) throw new MathError(p.t === '_' ? 'Write the subscript before the power.' : 'Something is missing or out of place in the expression.');
  return { run, vars: p.vars };
}

function build(latex, variables) {
  const declared = variables instanceof Set ? variables : variableSet(variables);
  const f = parse(latex, declared);
  const extra = [...f.vars].filter(v => !declared.has(v)).map(v => v.replace(/^(d?dot)\{/, '\\$1{'));
  if (extra.length) throw new MathError(`${extra.join(', ')} ${extra.length > 1 ? "aren't variables" : "isn't a variable"} in this problem.`);
  return f;
}

const RANGES = [[0.1, 1], [0.4, 3], [0.1, 10]];
function* samples(names) {
  for (let i = 0; i < 1500; i++) {
    const [lo, hi] = RANGES[i % 3], env = {};
    for (const n of names) env[n] = lo + Math.random() * (hi - lo);
    yield env;
  }
}

/** Throws a MathError if the admin's answer can't be used. */
export function validateAnswer(answer, variables) {
  const declared = variableSet(variables), f = build(answer, declared);
  if (!f.vars.size) throw new MathError('The answer needs at least one variable.');
  let ok = 0;
  for (const env of samples(declared)) if (Number.isFinite(f.run(env)) && ++ok >= 8) return;
  throw new MathError('This answer has no real value for any positive values that were tried.');
}

/** true / false, or throws a MathError describing a problem with how it was typed. */
export function check(submitted, answer, variables) {
  const declared = variableSet(variables);
  const s = build(submitted, declared), r = build(answer, declared);
  const tol = 1e-6;
  let same = 0;
  for (const env of samples(declared)) {
    const a = s.run(env), b = r.run(env);
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    // Relative comparison, so very small and very large values are checked equally well.
    if (b === 0 ? Math.abs(a) > 1e-9 : Math.abs(a - b) > tol * Math.abs(b)) return false;
    if (++same >= 30) return true;
  }
  return same >= 8;
}
