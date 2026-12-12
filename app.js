import { codeOf, massOf, elementsOf, check, validateAnswer, variableSet, MathError } from './math.js?v=3';

const cfg = window.ZENITH || {};
const MATHLIVE = 'https://cdn.jsdelivr.net/npm/mathlive@0.111.4/';
// Supabase signs people in by email, so a username becomes an address at a domain with no mailboxes.
const LOGIN_DOMAIN = '@zenith-login.github.io';
const MIN_PASSWORD = 10;
const TIERS = ['Simple', 'Harmonic', 'Chaotic', 'Phenomenal', 'Anomaly'];

// Catch the usual set-up mistakes before they turn into confusing errors.
const site = String(cfg.url || '').trim().replace(/\/+(rest\/v1)?\/*$/, '');
const key = String(cfg.key || '').trim();
let sb = null, setupProblem = '';
function isSecret(k) {
  if (k.startsWith('sb_secret_')) return true;
  try { return JSON.parse(atob(k.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'service_role'; } catch { return false; }
}
if (!site || !key) setupProblem = 'Zenith isn’t connected to its database yet. Follow the steps in README.md, then add your two Supabase values to config.js.';
else if (isSecret(key)) setupProblem = 'config.js contains your secret key, which gives anyone full control of your database. Delete that key in Supabase now, then use the publishable key instead.';
else if (!/^https?:\/\/[^/]+(\/mock)?$/.test(site)) setupProblem = 'The Supabase URL in config.js isn’t right. It should look like https://abcdefghijkl.supabase.co';
else if (!window.supabase) setupProblem = 'Part of Zenith didn’t load. Check your connection, turn off any content blocker for this site, and reload.';
else try { sb = window.supabase.createClient(site, key); } catch (e) { setupProblem = 'The Supabase values in config.js aren’t right. ' + e.message; }
let me = null;      // my profile row, or null
let cats = [];
let leave = null;   // clean-up for the current page
let visit = 0;
let unsaved = false;                  // is there typed work that would be lost?
let shownHash = location.hash, undoing = false;

/* ---------- small helpers ---------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const show = v => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(show).join('') : v === false || v == null ? '' : esc(v);
const h = (s, ...v) => new Raw(s.reduce((out, part, i) => out + show(v[i - 1]) + part));
const go = path => { if (location.hash === '#' + path) render(); else location.hash = path; };
const day = d => new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;
const words = s => s.trim() ? s.trim().split(/\s+/).length : 0;
const imgUrl = path => `${site}/storage/v1/object/public/images/${path}`;

async function q(promise) {
  const { data, error } = await promise;
  if (error) throw error;
  return data;
}
async function qAll(make) {           // Supabase returns at most 1000 rows per request
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const page = await q(make().range(from, from + 999));
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}
async function qCount(query) {
  const { count, error } = await query;
  if (error) throw error;
  return count || 0;
}
function friendly(e) {
  const m = e?.message || String(e);
  if (/invalid login/i.test(m)) return 'That username and password don’t match.';
  if (/already registered|already exists|database error saving/i.test(m)) return 'That username is taken.';
  if (/rate limit|too many/i.test(m)) return 'Too many tries. Wait a few minutes, then try again.';
  if (/failed to fetch|networkerror|load failed/i.test(m)) return 'Zenith can’t reach its database. Check your connection and try again. If it keeps happening, the database may be paused.';
  if (/invalid api key/i.test(m)) return 'The Supabase key in config.js isn’t right.';
  if (/could not find the (table|function)|schema cache|relation .* does not exist/i.test(m)) return 'The database isn’t set up yet. The admin needs to run setup.sql in Supabase.';
  if (/jwt|refresh token|session.*missing/i.test(m)) return 'Your login has expired. Copy anything you’ve typed, then log in again.';
  if (/row-level security|permission denied/i.test(m)) return 'That isn’t allowed. Reload the page, and log in again if you need to.';
  if (/foreign key/i.test(m)) return 'That item no longer exists. Reload the page.';
  if (/exceeded the maximum allowed size|payload too large/i.test(m)) return 'That image is too large.';
  if (/maximum call stack/i.test(m)) return 'That expression is too long.';
  return m;
}
function say(el, text, good = false) { if (el) { el.textContent = text; el.className = 'msg ' + (good ? 'good' : 'bad'); } }
function onForm(sel, run) {
  const f = $(sel);
  if (!f) return;
  let busy = false;
  f.addEventListener('submit', async ev => {
    ev.preventDefault();
    if (busy) return;                        // ignore double presses
    busy = true;
    const msg = $('.msg', f), buttons = $$('button', f);
    say(msg, '');
    buttons.forEach(b => b.disabled = true);
    try { await run(new FormData(f), text => say(msg, text, true), f, ev.submitter); unsaved = false; }
    catch (e) { if (!(e instanceof MathError)) console.error(e); say(msg, friendly(e)); }
    buttons.forEach(b => b.disabled = false);
    busy = false;
  });
}
function warnIfUnsaved(sel) {
  const f = $(sel);
  for (const type of ['input', 'change']) f?.addEventListener(type, () => { unsaved = true; });
}

/* ---------- drawing ---------- */
const mark = t => {   // tiers look like star magnitudes: harder is brighter
  if (!t) return h`<svg width="18" height="18" viewBox="-9 -9 18 18" aria-hidden="true"><circle r="3" fill="none" stroke="#7d8aa3" stroke-dasharray="1.5 1.5"/></svg>`;
  const r = [1.6, 2.6, 3.8, 5.2, 6][t - 1];
  return h`<svg width="18" height="18" viewBox="-9 -9 18 18" aria-hidden="true"><circle r="${r}" fill="currentColor"/>${t === 5 && h`<circle r="8.2" fill="none" stroke="currentColor"/>`}</svg>`;
};
const tierNum = p => p.votes ? Math.min(5, Math.max(1, Math.round(p.tier))) : 0;
const tierTag = (p, full) => {
  const t = tierNum(p);
  return h`<span class="tier">${mark(t)}${t ? TIERS[t - 1] : 'Unrated'}${full && t ? h` <span class="num">${p.tier.toFixed(1)} of 5, ${plural(p.votes, 'vote')}</span>` : ''}</span>`;
};
const pic = (p, small) => p.avatar ? h`<img class="pic ${small ? 's' : ''}" src="${imgUrl(p.avatar)}" alt="">`
  : h`<span class="pic ${small ? 's' : ''}" aria-hidden="true">${[...p.nickname][0].toUpperCase()}</span>`;
const starButton = p => h`<button class="star" type="button" data-star="${p.id}" aria-pressed="${p.starred}" aria-label="Star ${p.title}"><svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2l2.3 5.2 5.7.6-4.3 3.8 1.2 5.6-4.9-2.9-4.9 2.9 1.2-5.6L2 7.800l5.700-.6z"/></svg></button>`;

function rnd(seed) {  // repeatable random numbers, so the sky never rearranges itself
  let x = (seed * 2654435761) >>> 0;
  return () => { x = (x + 0x6D2B79F5) >>> 0; let t = Math.imul(x ^ x >>> 15, 1 | x); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
// Problems made before this time keep the places they already had on the chart.
// Later ones get a random place in their category's sector, clear of the edges and of other stars.
const SPACED_FROM = Date.parse('2026-12-13T00:00:00+09:00');
const SKY = { R: 250, inner: 45, outer: 222, edge: 18, gap: 28 };
function starPlaces(list) {
  const { R, inner, outer, edge, gap } = SKY, n = Math.max(cats.length, 1), w = 2 * Math.PI / n;
  const at = new Map(), taken = [], fresh = [];
  const put = (p, r, a) => { const pt = [r * Math.sin(a), -r * Math.cos(a)]; at.set(p.id, pt); taken.push(pt); };
  for (const p of list) {
    const i = cats.findIndex(c => c.id === p.category_id);
    if (i < 0) continue;
    if (Date.parse(p.created_at) < SPACED_FROM) {
      const g = rnd(p.category_id * 1000 + p.num);
      put(p, 30 + 205 * Math.sqrt(g()), i * w + w * (.12 + .76 * g()));
    } else fresh.push([p, i]);
  }
  for (const [p, i] of fresh) {             // in order of problem number, so earlier stars never move
    const g = rnd(p.category_id * 1000 + p.num), a0 = i * w;
    let best = null, score = -Infinity;
    for (let k = 0; k < 400 && score < 1; k++) {
      const r = Math.sqrt(inner ** 2 + (outer ** 2 - inner ** 2) * g()), a = a0 + w * g();
      const x = r * Math.sin(a), y = -r * Math.cos(a);
      let s = Infinity;                       // 1 or more means the spot is far enough from everything
      if (n > 1) for (const d of [a - a0, a0 + w - a]) s = Math.min(s, (d >= Math.PI / 2 ? r : r * Math.sin(d)) / edge);
      for (const [u, v] of taken) s = Math.min(s, Math.hypot(x - u, y - v) / gap);
      if (s > score) { score = s; best = [r, a]; }
    }
    put(p, ...best);                          // in a crowded sector, the roomiest spot found
  }
  return at;
}
// list: every published problem, which fixes where each star sits.
// show: the stars to draw. starred: colour the reader's starred problems yellow. lucky: the cross opens a random problem.
function skyChart(list, { show = list, starred = false, lucky = false, label = 'Star chart of every problem' } = {}) {
  const R = SKY.R, n = Math.max(cats.length, 1), at = starPlaces(list), xy = (r, a) => [(r * Math.sin(a)).toFixed(1), (-r * Math.cos(a)).toFixed(1)];
  let grid = '', sky = '';
  for (const r of [62, 125, 188, R]) grid += `<circle r="${r}" fill="none" stroke="${r === R ? '#8c9cc4' : '#2c3b63'}" stroke-width="${r === R ? 1.4 : .8}"/>`;
  for (let d = 0; d < 360; d += 5) {
    const a = d * Math.PI / 180, [x1, y1] = xy(R, a), [x2, y2] = xy(R + (d % 30 ? 5 : 11), a);
    grid += `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="#8c9cc4" stroke-width=".8"/>`;
  }
  cats.forEach((c, i) => {
    const a0 = i / n * 2 * Math.PI, w = 2 * Math.PI / n, mid = a0 + w / 2, [x, y] = xy(R, a0);
    if (n > 1) grid += `<path d="M0 0L${x} ${y}" stroke="#2c3b63" stroke-width=".8"/>`;
    const [tx, ty] = xy(R + 22, mid), s = Math.sin(mid);
    grid += `<text x="${tx}" y="${+ty + 5}" text-anchor="${Math.abs(s) < .3 ? 'middle' : s > 0 ? 'start' : 'end'}">${esc(c.name)}</text>`;
    const pts = show.filter(p => p.category_id === c.id && at.has(p.id)).map(p => [p, ...at.get(p.id).map(v => v.toFixed(1))]);
    for (const [p, x, y] of pts) {
      const t = tierNum(p), r = [3, 1.3, 1.9, 2.6, 6, 8][t];   // unrated, then Simple to Anomaly
      const col = starred && p.starred ? '#ffc93c' : t ? '#fff' : '#c9d3ea';
      sky += `<a href="#/problem/${codeOf(p)}" aria-label="${esc(codeOf(p) + ' ' + p.title)}"><title>${esc(codeOf(p) + '  ' + p.title)}</title><circle cx="${x}" cy="${y}" r="13" style="fill:transparent;stroke:none"/><circle cx="${x}" cy="${y}" r="${r}" ${t ? `fill="${col}" filter="url(#glow)"` : `fill="#0b1430" stroke="${col}" stroke-width="1.2"`}/></a>`;
    }
  });
  return new Raw(`<svg class="chart" viewBox="-455 -300 910 600" role="group" aria-label="${esc(label)}"><defs><filter id="glow" x="-300%" y="-300%" width="700%" height="700%"><feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>${grid}${lucky && list.length ? `<g id="lucky" class="lucky" role="button" tabindex="0" aria-label="Open a random problem"><title>Random problem</title><circle r="20" style="fill:transparent;stroke:none"/><path d="M-7 0H7M0 -7V7" stroke="#e5533f" stroke-width="1.5"/></g>` : '<path d="M-7 0H7M0 -7V7" stroke="#e5533f"/>'}${sky}</svg>`);
}
function defaultBanner(handle) {
  const g = rnd([...handle].reduce((s, c) => s * 31 + c.charCodeAt(0) >>> 0, 7));
  let s = '';
  for (let i = 1; i < 9; i++) s += `<circle cx="460" cy="250" r="${i * 62}" fill="none" stroke="#41547f"/>`;
  for (let i = 0; i < 46; i++) s += `<circle cx="${(g() * 920).toFixed()}" cy="${(g() * 200).toFixed()}" r="${(.8 + g() * 2.2).toFixed(1)}" fill="#f2f3ef"/>`;
  return new Raw(`<svg viewBox="0 0 920 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${s}</svg>`);
}

/* ---------- problem text: plain text + LaTeX + [figure 1] ---------- */
// Math may be written as $...$, \(...\), $$...$$, \[...\], or a bare \begin{align}...\end{align} block.
const MATH = new RegExp(String.raw`\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|(\\begin\{((?:equation|align|alignat|gather)\*?)\}[\s\S]*?\\end\{\4\})|\$([^$\n]+?)\$|\\\(([\s\S]+?)\\\)`, 'g');
function tex(src, displayMode) {
  try { return window.katex.renderToString(src, { displayMode, throwOnError: false }); } catch { return esc(src); }
}
// Common LaTeX text commands, applied to prose that is already escaped.
function proseTex(s, lists) {
  return s
    .replace(/\\begin\{(itemize|enumerate)\}[ \t]*\n?|\\end\{(?:itemize|enumerate)\}[ \t]*\n?|\\item\b[ \t]*/g, (m, kind) => {
      if (kind) { lists.push({ kind, n: 0 }); return ''; }
      if (m.startsWith('\\end')) { lists.pop(); return ''; }
      const l = lists.at(-1);
      return l?.kind === 'enumerate' ? `${++l.n}. ` : '• ';
    })
    .replace(/\\(?:sub)*section\*?\{([^{}]*)\}/g, '<strong>$1</strong>')
    .replace(/\\textbf\{([^{}]*)\}/g, '<strong>$1</strong>')
    .replace(/\\(?:textit|emph)\{([^{}]*)\}/g, '<em>$1</em>')
    .replace(/\\underline\{([^{}]*)\}/g, '<u>$1</u>')
    .replace(/\\\\[ \t]*\n?/g, '\n')
    .replace(/\\([%&#_{}])/g, '$1');
}
function rich(text, figures = []) {
  const src = String(text || ''), used = new Set(), lists = [];
  const fig = i => `<figure><img src="${esc(imgUrl(figures[i]))}" alt="Figure ${i + 1}"></figure>`;
  const prose = part => part.split(/\[figure (\d+)\]/i).map((s, j) => {
    if (j % 2 === 0) return proseTex(esc(s), lists);
    if (!figures[s - 1]) return `[figure ${esc(s)}]`;
    used.add(s - 1);
    return fig(s - 1);
  }).join('');
  let out = '', last = 0, display = false;
  for (const m of src.matchAll(MATH)) {
    const before = src.slice(last, m.index);
    out += prose(display ? before.replace(/^\n+/, '') : before);
    const block = m[1] ?? m[2] ?? m[3];
    display = block !== undefined;
    out += display ? `<span class="disp">${tex(block, true)}</span>` : tex(m[5] ?? m[6], false);
    last = m.index + m[0].length;
  }
  out += prose(display ? src.slice(last).replace(/^\n+/, '') : src.slice(last));
  out = out.replace(/\n*(<span class="disp">|<figure>)/g, '$1').replace(/(<\/figure>)\n*/g, '$1');
  figures.forEach((_, i) => { if (!used.has(i)) out += fig(i); });
  return new Raw(`<div class="text">${out}</div>`);
}

/* ---------- answer box ---------- */
let mathlive;
async function answerBox(holder, value = '', label = 'Your answer', names = null) {
  mathlive ||= import(MATHLIVE + 'mathlive.min.mjs').then(m => {
    m.MathfieldElement.fontsDirectory = MATHLIVE + 'fonts';
    m.MathfieldElement.soundsDirectory = null;
    return m;
  });
  holder.innerHTML = h`<div class="mf"></div><details><summary>Type LaTeX instead</summary><input aria-label="${label} as LaTeX" spellcheck="false" autocomplete="off" placeholder="\\frac{1}{2}mv^2"></details>`.s;
  const raw = $('input', holder);
  let field = null;
  raw.value = value;
  try {
    const { MathfieldElement } = await mathlive;
    field = new MathfieldElement();
    field.setAttribute('aria-label', label);
    $('.mf', holder).append(field);
    const sc = { '*': '\\cdot', sqrt: '\\sqrt{#?}', pi: '\\pi', hbar: '\\hbar', ee: 'e' };
    for (const g of 'alpha beta gamma delta epsilon zeta eta theta kappa lambda mu nu xi rho sigma tau phi chi psi omega Gamma Delta Theta Lambda Sigma Phi Psi Omega sin cos tan arcsin arccos arctan sinh cosh tanh ln log exp'.split(' ')) sc[g] = '\\' + g;
    // Where "m" and "u" are variables, typing "mu" must mean m times u, not the Greek letter.
    if (names) for (const g of Object.keys(sc)) if (g.length > 1 && !names.has(g) && ![...names].some(n => n.startsWith(g + '_')) && [...g].every(c => names.has(c))) delete sc[g];
    field.inlineShortcuts = sc;
    field.value = value;
    field.addEventListener('input', () => { raw.value = field.value; });
    raw.addEventListener('input', () => { field.value = raw.value; });
    field.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); holder.closest('form')?.requestSubmit(); } });
  } catch (e) {
    console.error(e);
    mathlive = null;
    $('details', holder).open = true;
  }
  return { get value() { return raw.value; } };
}

/* ---------- pictures ---------- */
async function shrink(file, w, ht, cover) {
  if (!/^image\//.test(file.type)) throw new Error('Choose an image file.');
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { throw new Error('That image couldn’t be read. Try a PNG or JPEG.'); }
  const scale = cover ? Math.max(w / bmp.width, ht / bmp.height) : Math.min(1, w / bmp.width, ht / bmp.height);
  const c = document.createElement('canvas'), W = Math.round(bmp.width * scale), H = Math.round(bmp.height * scale);
  c.width = cover ? w : W; c.height = cover ? ht : H;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, (c.width - W) / 2, (c.height - H) / 2, W, H);
  return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('That image couldn’t be read.')), 'image/webp', .86));
}
async function upload(blob) {
  const path = `${me.id}/${crypto.randomUUID()}.${blob.type.split('/')[1]}`;
  await q(sb.storage.from('images').upload(path, blob, { contentType: blob.type, cacheControl: '31536000' }));
  return path;
}
const discard = path => path && sb.storage.from('images').remove([path]).catch(() => {});

/* ---------- data ---------- */
async function loadMe() {
  const { data } = await sb.auth.getSession();
  const id = data.session?.user.id;
  me = id ? await q(sb.from('profiles').select('*').eq('id', id).maybeSingle()) : null;
  if (id && !me) {                           // the account was deleted, or was made before setup.sql ran
    await sb.auth.signOut({ scope: 'local' });
    throw new Error('This account has no profile. The admin needs to run setup.sql in Supabase again.');
  }
}
async function loadProblems() {
  const [c, list, stats, mine, stars] = await Promise.all([
    q(sb.from('categories').select('*').order('id')),
    qAll(() => sb.from('problems').select('id,category_id,num,title,published,created_at').eq('published', true).order('id')),
    qAll(() => sb.from('problem_stats').select('*').order('problem_id')),
    me ? qAll(() => sb.from('attempts').select('problem_id,solved_at').eq('user_id', me.id).order('problem_id')) : [],
    me ? qAll(() => sb.from('stars').select('problem_id').eq('user_id', me.id).order('problem_id')) : [],
  ]);
  cats = c;
  const by = (rows) => new Map(rows.map(r => [r.problem_id, r]));
  const S = by(stats), M = by(mine), T = by(stars);
  return list.map(p => ({ ...p, ...S.get(p.id), opened: S.get(p.id)?.opened || 0, seen: M.has(p.id), done: !!M.get(p.id)?.solved_at, starred: T.has(p.id) }))
    .sort((a, b) => a.category_id - b.category_id || a.num - b.num);
}
async function deleteProblem(p) {
  if (!confirm(`Delete “${p.title}” and everyone’s progress on it? This can’t be undone.\n\nTo hide it instead, edit it and choose Move to drafts.`)) return false;
  const gone = await q(sb.from('problems').delete().eq('id', p.id).select('id'));
  if (!gone.length) throw new Error('That problem wasn’t deleted. It may already be gone, so reload the page.');
  unsaved = false;
  (p.figures || []).forEach(discard);
  return true;
}
const catName = id => cats.find(c => c.id === id)?.name || '';

async function drawNav() {
  const here = location.hash.slice(1).split('?')[0] || '/';
  const a = (path, label, n) => h`<a href="#${path}" ${here.startsWith(path) ? new Raw('aria-current="page"') : ''}>${label}${n > 0 && h`<span class="count">${n}</span>`}</a>`;
  let n = 0;
  if (me) try {
    const base = sb.from('letters').select('id', { count: 'exact', head: true });
    n = await qCount(me.is_admin ? base.is('reply', null) : base.eq('user_id', me.id).eq('reply_read', false).not('reply', 'is', null));
  } catch (e) { console.error(e); }
  $('#nav').innerHTML = h`<a class="logo" href="#/"><svg width="20" height="20" viewBox="0 0 32 32" aria-hidden="true"><path d="M16 0l3.500 12.500L32 16l-12.500 3.500L16 32l-3.500-12.500L0 16l12.500-3.500z" fill="currentColor"/></svg>Zenith</a>
    ${a('/problems', 'Problems')}${a('/ranking', 'Ranking')}
    ${me && (me.is_admin ? a('/admin', 'Admin', n) : a('/letters', 'Letters', n))}
    <span class="push"></span>
    ${me ? [a('/u/' + me.handle, '@' + me.handle), h`<button class="link" id="out">Log out</button>`] : [a('/login', 'Log in'), h`<a href="#/join">Join</a>`]}`.s;
  $('#out')?.addEventListener('click', async () => { await sb.auth.signOut({ scope: 'local' }); me = null; go('/'); });
}

/* ---------- pages ---------- */
const pages = [];
const page = (pattern, run) => pages.push([pattern, run]);

page(/^\/$/, async () => {
  const [list, stats] = await Promise.all([loadProblems(), q(sb.rpc('site_stats'))]);
  const nums = s => h`<div><dt>Problems</dt><dd>${s.problems.toLocaleString()}</dd></div><div><dt>Members</dt><dd>${s.members.toLocaleString()}</dd></div><div><dt>Problems solved</dt><dd>${s.solves.toLocaleString()}</dd></div>`;
  return {
    html: h`<section class="hero"><div><h1>Physics problems worth looking up for.</h1>
      <p>Zenith is a bank of physics problems. Each one has a single expression as its answer. Work it out, type it in, and find out at once whether you’re right.</p>
      <div class="row"><a class="btn main-btn" href="#/problems">Browse problems</a>${!me && h`<a class="btn" href="#/join">Join Zenith</a>`}</div></div>
      <div>${skyChart(list, { starred: !!me, lucky: true })}</div></section>
      <dl class="stats" id="stats">${nums(stats)}</dl>
      <h2>Reading the chart</h2>
      <p>${list.length ? 'Every problem is a star, and every category is its own patch of sky. Select a star to open its problem, or the red cross in the centre for a random one.' + (me ? ' Problems you starred shine yellow.' : '') : 'Every problem will be a star here. The sky is empty until the first one is published.'} People who solve a problem rate its difficulty, and harder problems shine brighter.</p>
      <p class="row">${TIERS.map((t, i) => h`<span class="tier">${mark(i + 1)}${t}</span>`)}</p>
      <h2>What members do</h2>
      <div class="three"><div><h3>Solve</h3><p>Get the answer right to mark the problem solved and climb the ranking.</p></div>
      <div><h3>Suggest</h3><p>Send in a problem idea, or report an error. Replies come to your mailbox.</p></div>
      <div><h3>Keep a profile</h3><p>Choose a banner, picture, and description, and show what you’ve solved.</p></div></div>`,
    mount() {
      const lucky = $('#lucky');
      const pick = () => {                    // members get a problem they haven't solved, while any are left
        const pool = list.filter(p => !p.done), from = pool.length ? pool : list;
        go('/problem/' + codeOf(from[Math.floor(Math.random() * from.length)]));
      };
      lucky?.addEventListener('click', pick);
      lucky?.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
      const t = setInterval(async () => {
        if (document.hidden) return;
        try { const s = await q(sb.rpc('site_stats')); if ($('#stats')) $('#stats').innerHTML = nums(s).s; } catch { /* try again next time */ }
      }, 30000);
      leave = () => clearInterval(t);
    },
  };
});

const table = list => h`<div class="scroll"><table><thead><tr><th class="id">ID</th><th>Problem</th><th>Difficulty</th><th class="r wide">Attempted</th><th class="r wide">Solved</th>${me && h`<th class="wide">You</th><th><span hidden>Star</span></th>`}</tr></thead><tbody>
  ${list.map(p => h`<tr class="${p.done ? 'done' : ''}"><td class="id">${codeOf(p)}</td><td><a href="#/problem/${codeOf(p)}">${p.title}</a></td><td>${tierTag(p)}</td><td class="r wide">${p.opened}</td><td class="r wide">${p.solved || 0}</td>${me && h`<td class="wide">${p.done ? 'Solved' : p.seen ? 'Attempted' : ''}</td><td>${starButton(p)}</td>`}</tr>`)}
  </tbody></table></div>`;

function bindStars() {
  $$('[data-star]').forEach(b => b.addEventListener('click', async () => {
    const on = b.getAttribute('aria-pressed') !== 'true', id = +b.dataset.star;
    b.setAttribute('aria-pressed', on);
    try {
      await q(on ? sb.from('stars').insert({ user_id: me.id, problem_id: id }) : sb.from('stars').delete().eq('user_id', me.id).eq('problem_id', id));
    } catch (e) { console.error(e); b.setAttribute('aria-pressed', !on); }
  }));
}

page(/^\/problems$/, async (_, query) => {
  const list = await loadProblems();
  const cat = query.get('category'), starred = me && query.has('starred');
  const shown = list.filter(p => starred ? p.starred : !cat || p.category_id === +cat);
  const tab = (href, label, on) => h`<a href="${href}" ${on ? new Raw('aria-current="page"') : ''}>${label}</a>`;
  return {
    title: 'Problems',
    html: h`<div class="head"><h1>Problems</h1><form class="find" id="find"><input name="code" aria-label="Problem ID" placeholder="ID, such as 1-1.008" required><button>Go</button><span class="msg" hidden></span></form></div>
      <p class="msg bad" id="findmsg" role="status"></p>
      <nav class="tabs" aria-label="Categories">${tab('#/problems', 'All', !cat && !starred)}${cats.map(c => tab('#/problems?category=' + c.id, `${c.id} ${c.name}`, +cat === c.id && !starred))}${me && tab('#/problems?starred', 'Starred', starred)}</nav>
      ${shown.length ? table(shown) : h`<p class="quiet">${starred ? 'You haven’t starred any problems yet.' : 'No problems here yet.'}</p>`}`,
    mount() {
      bindStars();
      onForm('#find', async fd => {
        const code = fd.get('code').trim();
        const hit = list.find(p => codeOf(p) === code || `${p.category_id}-${(+massOf(p.num)).toFixed(3)}` === code);
        if (hit) go('/problem/' + codeOf(hit)); else say($('#findmsg'), `There’s no problem ${code}.`);
      });
    },
  };
});

page(/^\/problem\/([\d.-]+)$/, async ([, code]) => {
  const list = await loadProblems();
  const p = list.find(x => codeOf(x) === code);
  if (!p) return missing('There’s no problem with that ID.');
  const full = await q(sb.from('problems').select('*').eq('id', p.id).single());
  let vote = null;
  if (me && !me.is_admin) {
    if (!p.seen) { await q(sb.from('attempts').upsert({ user_id: me.id, problem_id: p.id }, { onConflict: 'user_id,problem_id', ignoreDuplicates: true })); p.opened++; }
    if (p.done) vote = await q(sb.from('votes').select('tier').eq('user_id', me.id).eq('problem_id', p.id).maybeSingle());
  }
  const open = p.done || me?.is_admin;
  return {
    title: `${code} ${p.title}`,
    html: h`<article class="problem"><div class="head"><h1>${p.title}</h1>${me && starButton(p)}</div>
      <div class="meta"><span class="num" title="${elementsOf(p.num)}">${code}</span><a href="#/problems?category=${p.category_id}">${catName(p.category_id)}</a>${tierTag(p, true)}<span>${p.solved || 0} of ${plural(p.opened, 'person').replace('persons', 'people')} solved it</span></div>
      ${rich(full.body, full.figures)}
      <section class="answer">${open ? h`<h2>${me.is_admin ? 'Answer (admin view)' : 'Solved'}</h2>${rich('$$' + full.answer + '$$')}
          ${!me.is_admin && h`<h2>How hard was it?</h2><div class="votes">${TIERS.map((t, i) => h`<button type="button" data-vote="${i + 1}" aria-pressed="${vote?.tier === i + 1}">${mark(i + 1)}${t}</button>`)}</div><p class="msg" id="votemsg" role="status"></p>`}`
        : me ? h`<form id="solve"><h2>Your answer</h2><div id="box"></div>
          <p class="hint">${full.variables.trim() ? h`Use these variables: ${new Raw(full.variables.split(',').map(v => tex(v.trim(), false)).join(', '))}` : ''}</p>
          <div class="row end"><button class="main-btn">Check answer</button></div><p class="msg" role="status"></p></form>`
        : h`<p>To answer, <a href="#/login">log in</a> or <a href="#/join">join Zenith</a>.</p>`}</section>
      ${me && !me.is_admin && h`<p><a class="quiet" href="#/letters?report=${code}">Report a mistake in this problem</a></p>`}
      ${me?.is_admin && h`<div class="row"><a class="btn" href="#/admin/edit/${p.id}">Edit problem</a><button type="button" class="danger" id="del">Delete problem</button></div><p class="msg" id="delmsg" role="alert"></p>`}</article>`,
    async mount() {
      bindStars();
      $$('[data-vote]').forEach(b => b.addEventListener('click', async () => {
        try { await q(sb.from('votes').upsert({ user_id: me.id, problem_id: p.id, tier: +b.dataset.vote }, { onConflict: 'user_id,problem_id' })); await render(true); say($('#votemsg'), 'Your rating is saved.', true); }
        catch (e) { say($('#votemsg'), friendly(e)); }
      }));
      $('#del')?.addEventListener('click', async () => {
        try { if (await deleteProblem(full)) go('/admin/problems'); } catch (e) { say($('#delmsg'), friendly(e)); }
      });
      if (!$('#solve')) return;
      const box = await answerBox($('#box'), '', 'Your answer', variableSet(full.variables));
      onForm('#solve', async () => {
        if (!check(box.value, full.answer, full.variables)) throw new MathError('Not quite. Try again.');
        const saved = await q(sb.from('attempts').update({ solved_at: new Date().toISOString() }).eq('user_id', me.id).eq('problem_id', p.id).select('problem_id'));
        if (!saved.length) throw new Error('Your answer is correct, but it couldn’t be saved. Reload the page and try again.');
        await render(true);
      });
    },
  };
});

const MEDALS = [['anomaly', 5], ['phenomenal', 4], ['chaotic', 3], ['harmonic', 2], ['simple', 1], ['unrated', 0]];
page(/^\/ranking$/, async () => {
  const rows = await q(sb.from('ranking').select('*').order('place').order('handle').limit(100));
  return {
    title: 'Ranking',
    html: h`<h1>Ranking</h1><p class="quiet">Like an Olympic medal table: whoever has solved the most Anomaly problems comes first. Ties go to Phenomenal, then Chaotic, Harmonic, Simple, and unrated problems.</p>${rows.length ? h`<div class="scroll"><table><thead><tr><th>Rank</th><th>Member</th>${MEDALS.map(([, t]) => h`<th class="r"><span class="tier" title="${t ? TIERS[t - 1] : 'Unrated'}">${mark(t)}<span class="wide">${t ? TIERS[t - 1] : 'Unrated'}</span></span></th>`)}<th class="r wide">Solved</th></tr></thead><tbody>
      ${rows.map(r => h`<tr><td class="num">${r.place}</td><td><a class="person" href="#/u/${r.handle}">${pic(r, true)}<span>${r.nickname} <span class="quiet">@${r.handle}</span></span></a></td>${MEDALS.map(([col]) => h`<td class="r">${r[col]}</td>`)}<td class="r wide">${r.solved}</td></tr>`)}</tbody></table></div>` : h`<p>No members yet.</p>`}`,
  };
});

page(/^\/u\/([a-z0-9_]+)$/, async ([, handle]) => {
  const p = await q(sb.from('profiles').select('*').eq('handle', handle).maybeSingle());
  if (!p) return missing('There’s no profile here.');
  const [list, rank, tries] = await Promise.all([loadProblems(), q(sb.from('ranking').select('*').eq('id', p.id).maybeSingle()),
    qAll(() => sb.from('attempts').select('problem_id,solved_at').eq('user_id', p.id).order('problem_id'))]);
  const T = new Map(tries.map(t => [t.problem_id, t]));
  const solved = list.filter(x => T.get(x.id)?.solved_at), open = list.filter(x => T.has(x.id) && !T.get(x.id).solved_at);
  const ids = l => h`<p class="ids">${l.map(x => h`<a href="#/problem/${codeOf(x)}" title="${x.title}">${codeOf(x)}</a>`)}</p>`;
  const mine = me?.id === p.id;
  return {
    title: p.nickname,
    html: h`<div class="banner">${p.banner ? h`<img src="${imgUrl(p.banner)}" alt="">` : defaultBanner(p.handle)}</div>
      <div class="who">${pic(p)}<div class="grow"><h1>${p.nickname}</h1><p class="quiet">@${p.handle}${p.is_admin && ', admin'}</p></div>${mine && h`<a class="btn" href="#/settings">Edit profile</a>`}</div>
      ${p.hidden && h`<p class="msg bad">This profile is hidden from other members.</p>`}
      ${p.bio && h`<p class="bio">${p.bio}</p>`}
      <dl class="stats"><div><dt>Rank</dt><dd>${rank?.place ?? '–'}</dd></div><div><dt>Solved</dt><dd>${solved.length}</dd></div><div><dt>Attempted</dt><dd>${solved.length + open.length}</dd></div></dl>
      <h2>Star chart</h2><div class="sky-small">${skyChart(list, { show: solved, label: `Star chart of the problems ${p.nickname} solved` })}</div>
      <h2>By category</h2><div class="scroll"><table><tbody>${cats.map(c => h`<tr><td>${c.name}</td><td class="r">${solved.filter(x => x.category_id === c.id).length} of ${list.filter(x => x.category_id === c.id).length} solved</td></tr>`)}</tbody></table></div>
      <h2>Solved</h2>${solved.length ? ids(solved) : h`<p class="quiet">Nothing yet.</p>`}
      ${open.length > 0 && h`<h2>Attempted</h2>${ids(open)}`}
      ${mine && h`<h2>Starred</h2>${list.some(x => x.starred) ? ids(list.filter(x => x.starred)) : h`<p class="quiet">Nothing yet.</p>`}`}`,
  };
});

/* accounts */
const getHandle = fd => {
  const v = fd.get('handle').trim().toLowerCase().replace(/^@/, '');
  if (!/^[a-z0-9_]{3,20}$/.test(v)) throw new Error('Usernames have 3 to 20 letters a–z, numbers, or underscores.');
  return v;
};
const newPassword = fd => {
  const v = fd.get('new');
  if (v.length < MIN_PASSWORD) throw new Error(`Use at least ${MIN_PASSWORD} characters in your password.`);
  if (v !== fd.get('again')) throw new Error('The two passwords don’t match.');
  return v;
};
const passwordFields = h`<label for="new">New password</label><input id="new" name="new" type="password" autocomplete="new-password" required><p class="hint">At least ${MIN_PASSWORD} characters.</p>
  <label for="again">New password again</label><input id="again" name="again" type="password" autocomplete="new-password" required>`;

page(/^\/login$/, async () => me ? { to: '/' } : ({
  title: 'Log in',
  html: h`<form class="slim" id="f"><h1>Log in</h1><label for="handle">Username</label><input id="handle" name="handle" autocomplete="username" autocapitalize="none" required>
    <label for="pw">Password</label><input id="pw" name="pw" type="password" autocomplete="current-password" required>
    <div class="row end"><button class="main-btn">Log in</button><a href="#/join">Join instead</a></div><p class="msg" role="alert"></p><p class="hint">Forgot your password? Ask the person who runs Zenith to reset it.</p></form>`,
  mount() {
    onForm('#f', async fd => {
      await q(sb.auth.signInWithPassword({ email: getHandle(fd) + LOGIN_DOMAIN, password: fd.get('pw') }));
      await loadMe(); go('/problems');
    });
  },
}));

page(/^\/join$/, async () => me ? { to: '/' } : ({
  title: 'Join',
  html: h`<form class="slim" id="f"><h1>Join Zenith</h1><label for="handle">Username</label><input id="handle" name="handle" autocomplete="username" autocapitalize="none" maxlength="20" required><p class="hint">3 to 20 letters, numbers, or underscores. This can’t be changed later.</p>
    <label for="nick">Nickname</label><input id="nick" name="nick" maxlength="30" required>${passwordFields}
    <p class="hint">Zenith doesn’t ask for an email, so only the admin can reset a lost password.</p>
    <div class="row end"><button class="main-btn">Join</button><a href="#/login">Log in instead</a></div><p class="msg" role="alert"></p></form>`,
  mount() {
    onForm('#f', async fd => {
      const d = await q(sb.auth.signUp({ email: getHandle(fd) + LOGIN_DOMAIN, password: newPassword(fd), options: { data: { nickname: fd.get('nick').trim() } } }));
      if (!d.session) throw new Error('Joining isn’t set up yet. The admin needs to turn off “Confirm email” in Supabase.');
      await loadMe(); go('/u/' + me.handle);
    });
  },
}));

page(/^\/settings$/, async () => !me ? { to: '/login' } : ({
  title: 'Edit profile',
  html: h`<h1>Edit profile</h1><form id="f"><label for="nick">Nickname</label><input id="nick" name="nick" maxlength="30" value="${me.nickname}" required>
    <label for="bio">Description</label><textarea id="bio" name="bio" maxlength="1500">${me.bio}</textarea><p class="hint" id="wc"></p>
    <label for="avatar">Profile picture</label><input id="avatar" name="avatar" type="file" accept="image/*">${me.avatar && h`<label class="inline"><input type="checkbox" name="noavatar" style="width:auto;margin-right:8px">Remove current picture</label>`}
    <label for="banner">Banner</label><input id="banner" name="banner" type="file" accept="image/*"><p class="hint">Wide images work best. Yours will be cropped to fit.</p>${me.banner && h`<label class="inline"><input type="checkbox" name="nobanner" style="width:auto;margin-right:8px">Remove current banner</label>`}
    <div class="row end"><button class="main-btn">Save profile</button><a href="#/u/${me.handle}">View profile</a></div><p class="msg" role="status"></p></form>
    <h2>Change password</h2><form class="slim" id="pwf"><label for="old">Current password</label><input id="old" name="old" type="password" autocomplete="current-password" required>${passwordFields}
    <div class="row end"><button>Change password</button></div><p class="msg" role="status"></p></form>`,
  mount() {
    const count = () => { const n = words($('#bio').value); $('#wc').textContent = `${n} of 100 words`; $('#wc').style.color = n > 100 ? 'var(--red)' : ''; };
    $('#bio').addEventListener('input', count); count();
    warnIfUnsaved('#f');
    onForm('#f', async (fd, ok) => {
      const row = { nickname: fd.get('nick').trim(), bio: fd.get('bio').trim() };
      if (!row.nickname) throw new Error('Enter a nickname.');
      if (words(row.bio) > 100) throw new Error('Keep the description to 100 words.');
      for (const [key, w, ht] of [['avatar', 320, 320], ['banner', 1600, 348]]) {
        if (fd.get(key)?.size) row[key] = await upload(await shrink(fd.get(key), w, ht, true));
        else if (fd.get('no' + key)) row[key] = null;
      }
      const old = me;
      await q(sb.from('profiles').update(row).eq('id', me.id));
      for (const key of ['avatar', 'banner']) if (key in row) discard(old[key]);
      await loadMe(); await render(true);
      say($('#f .msg'), 'Your profile is saved.', true);
    });
    onForm('#pwf', async (fd, ok, f) => {
      const pw = newPassword(fd);
      const { error } = await sb.auth.signInWithPassword({ email: me.handle + LOGIN_DOMAIN, password: fd.get('old') });
      if (error) throw new Error(/invalid login/i.test(error.message) ? 'Your current password isn’t right.' : friendly(error));
      await q(sb.auth.updateUser({ password: pw }));
      f.reset(); ok('Your password is changed.');
    });
  },
}));

/* letters */
page(/^\/letters$/, async (_, query) => {
  if (!me) return { to: '/login' };
  if (me.is_admin) return { to: '/admin' };
  const [list, mail] = await Promise.all([loadProblems(), qAll(() => sb.from('letters').select('*').eq('user_id', me.id).order('created_at', { ascending: false }))]);
  const code = query.get('report'), find = c => list.find(p => codeOf(p) === c);
  if (mail.some(m => m.reply && !m.reply_read)) await q(sb.rpc('mark_replies_read'));
  const item = m => { const p = list.find(x => x.id === m.problem_id); return h`<article class="letter"><h3>${m.subject}</h3><p class="quiet">${m.kind === 'report' ? 'Report' : 'Suggestion'}${p && h` about <a href="#/problem/${codeOf(p)}">${codeOf(p)}</a>`}, ${day(m.created_at)}</p><div class="body">${m.body}</div>
    ${m.reply ? h`<div class="reply"><strong>Reply${!m.reply_read && ' (new)'}, ${day(m.replied_at)}</strong><div class="body">${m.reply}</div></div>` : h`<p class="quiet">Waiting for a reply</p>`}</article>`; };
  return {
    title: 'Letters',
    html: h`<h1>Letters</h1><p>Suggest a problem, or report a mistake. Replies appear below.</p><form id="f">
      <div class="row" style="margin-top:18px"><label class="inline"><input type="radio" name="kind" value="suggestion" ${code ? '' : new Raw('checked')}>Suggestion</label><label class="inline"><input type="radio" name="kind" value="report" ${code ? new Raw('checked') : ''}>Report</label></div>
      <label for="pid">Problem ID <span class="hint">(if it’s about one)</span></label><input id="pid" name="pid" value="${code || ''}">
      <label for="subject">Subject</label><input id="subject" name="subject" maxlength="120" required><label for="body">Letter</label><textarea id="body" name="body" maxlength="5000" required></textarea>
      <div class="row end"><button class="main-btn">Send letter</button></div><p class="msg" role="status"></p></form>
      <h2>Your mailbox</h2>${mail.length ? mail.map(item) : h`<p class="quiet">Letters you send will appear here.</p>`}`,
    mount() {
      warnIfUnsaved('#f');
      onForm('#f', async fd => {
        const pid = fd.get('pid').trim(), p = pid ? find(pid) : null;
        if (pid && !p) throw new Error(`There’s no problem ${pid}.`);
        await q(sb.from('letters').insert({ kind: fd.get('kind'), problem_id: p?.id ?? null, subject: fd.get('subject').trim(), body: fd.get('body').trim() }));
        if (query.size) history.replaceState(null, '', '#/letters');
        await render(true); say($('#f .msg'), 'Your letter is sent.', true);
      });
    },
  };
});

/* admin */
const adminTabs = on => h`<h1>Admin</h1><nav class="tabs" aria-label="Admin">${[['/admin', 'Suggestions / Reports'], ['/admin/problems', 'Problems'], ['/admin/members', 'Members']].map(([p, l]) => h`<a href="#${p}" ${p === on ? new Raw('aria-current="page"') : ''}>${l}</a>`)}</nav>`;
const adminPage = (pattern, run) => page(pattern, async (...a) => me?.is_admin ? run(...a) : missing('This page is for the admin.'));

adminPage(/^\/admin$/, async () => {
  const [list, mail] = await Promise.all([loadProblems(), qAll(() => sb.from('letters').select('*').is('reply', null).order('created_at'))]);
  const ids = [...new Set(mail.map(m => m.user_id))];
  const who = new Map((ids.length ? await q(sb.from('profiles').select('id,handle,nickname').in('id', ids.slice(0, 200))) : []).map(p => [p.id, p]));
  return {
    title: 'Suggestions / Reports',
    html: h`${adminTabs('/admin')}${mail.length ? mail.map(m => { const p = list.find(x => x.id === m.problem_id), u = who.get(m.user_id); return h`<article class="letter"><h3>${m.subject}</h3><p class="quiet">${m.kind === 'report' ? 'Report' : 'Suggestion'}${p && h` about <a href="#/problem/${codeOf(p)}">${codeOf(p)}</a>`} from ${u ? h`<a href="#/u/${u.handle}">@${u.handle}</a>` : 'a member'}, ${day(m.created_at)}</p><div class="body">${m.body}</div>
      <form id="r${m.id}"><label for="t${m.id}">Reply</label><textarea id="t${m.id}" name="reply" required></textarea><div class="row end"><button class="main-btn">Send reply</button></div><p class="msg" role="status"></p></form></article>`; }) : h`<p class="quiet">No letters waiting. Letters leave this page once you reply.</p>`}`,
    mount() {
      for (const m of mail) warnIfUnsaved('#r' + m.id);
      for (const m of mail) onForm('#r' + m.id, async (fd, ok, f) => {
        await q(sb.rpc('reply_letter', { letter_id: m.id, message: fd.get('reply').trim() }));
        f.closest('.letter').remove(); drawNav();       // other half-written replies stay put
        if (!$('.letter')) render();
      });
    },
  };
});

adminPage(/^\/admin\/problems$/, async () => {
  await loadProblems();
  const rows = await qAll(() => sb.from('problems').select('id,category_id,num,title,published,figures').order('category_id').order('num').order('id'));
  return {
    title: 'Admin problems',
    html: h`${adminTabs('/admin/problems')}<p><a class="btn main-btn" href="#/admin/edit/new">New problem</a></p>
      ${rows.length ? h`<div class="scroll"><table><thead><tr><th>ID</th><th>Name</th><th>Category</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows.map(p => h`<tr><td class="id">${codeOf(p)}</td><td><a href="#/admin/edit/${p.id}">${p.title}</a></td><td>${catName(p.category_id)}</td><td>${p.published ? 'Published' : 'Draft'}</td><td><span class="row"><a href="#/admin/edit/${p.id}" aria-label="Edit ${p.title}">Edit</a><button type="button" class="link" data-del="${p.id}" aria-label="Delete ${p.title}">Delete</button></span></td></tr>`)}</tbody></table></div><p class="msg" id="pm" role="status"></p>` : h`<p class="quiet">No problems yet.</p>`}
      <h2>Categories</h2><form id="cats">${cats.map(c => h`<label for="c${c.id}">Category ${c.id}</label><input id="c${c.id}" name="c${c.id}" value="${c.name}" maxlength="60" required>`)}<label for="cnew">Add a category</label><input id="cnew" name="cnew" maxlength="60"><div class="row end"><button>Save categories</button></div><p class="msg" role="status"></p></form>`,
    mount() {
      $$('[data-del]').forEach(b => b.onclick = async () => {
        const p = rows.find(r => r.id === +b.dataset.del);
        try { if (await deleteProblem(p)) { await render(true); say($('#pm'), `“${p.title}” is deleted.`, true); } }
        catch (e) { say($('#pm'), friendly(e)); }
      });
      onForm('#cats', async fd => {
        for (const c of cats) { const name = fd.get('c' + c.id).trim(); if (name !== c.name) await q(sb.from('categories').update({ name }).eq('id', c.id)); }
        const add = fd.get('cnew').trim();
        if (add) await q(sb.from('categories').insert({ id: Math.max(0, ...cats.map(c => c.id)) + 1, name: add }));
        await render(true); say($('#cats .msg'), 'Categories are saved.', true);
      });
    },
  };
});

adminPage(/^\/admin\/edit\/(new|\d+)$/, async ([, id]) => {
  cats = await q(sb.from('categories').select('*').order('id'));
  const p = id === 'new' ? { title: '', body: '', figures: [], variables: '', answer: '', published: false, category_id: cats[0]?.id } : await q(sb.from('problems').select('*').eq('id', id).maybeSingle());
  if (!p) return missing('There’s no problem here.');
  const figs = [...p.figures];
  return {
    title: p.title || 'New problem',
    html: h`<p><a class="quiet" href="#/admin/problems">All problems</a></p><h1>${p.id ? 'Edit problem' : 'New problem'}</h1>
      <p class="quiet">${p.num ? h`ID ${codeOf(p)} (${elementsOf(p.num)}). The category is fixed because it’s part of the ID.` : 'This problem gets its ID when you first publish it.'}</p>
      <form id="f"><label for="cat">Category</label><select id="cat" name="cat" ${p.num ? new Raw('disabled') : ''}>${cats.map(c => h`<option value="${c.id}" ${c.id === p.category_id ? new Raw('selected') : ''}>${c.id} ${c.name}</option>`)}</select>
      <label for="title">Name</label><input id="title" name="title" maxlength="120" value="${p.title}" required>
      <label for="body">Problem</label><textarea id="body" name="body" style="min-height:220px">${p.body}</textarea><p class="hint">Write it like LaTeX: $…$, \\(…\\), $$…$$, \\[…\\], \\begin{align}…\\end{align}, \\textbf{…}, \\emph{…}, and itemize or enumerate lists all work.</p>
      <label for="figs">Figures</label><input id="figs" type="file" accept="image/*" multiple><p class="hint">Write [figure 1] in the problem to place a figure. Otherwise it goes at the end.</p><div class="figs" id="figlist"></div>
      <label for="vars">Variables in the answer</label><input id="vars" name="vars" value="${p.variables}" placeholder="m, g, v_0, \\theta"><p class="hint">Separate with commas. Include every letter the answer uses, even g.</p>
      <div class="label">Answer</div><div id="box"></div>
      <div class="label">Test an answer</div><div id="test"></div><div class="row" style="margin-top:10px"><button type="button" id="try">Test it</button><span id="tried" role="status"></span></div>
      <div class="row end"><button class="main-btn" value="publish">${p.published ? 'Save changes' : 'Publish'}</button><button value="draft">${p.published ? 'Move to drafts' : 'Save draft'}</button><button type="button" id="look">Preview</button>${p.id && h`<button type="button" class="danger" id="del">Delete</button>`}</div><p class="msg" role="status"></p></form>
      <section id="preview" class="problem"></section>`,
    async mount() {
      const drawFigs = () => {
        $('#figlist').innerHTML = h`${figs.map((f, i) => h`<figure><img src="${imgUrl(f)}" alt="">[figure ${i + 1}] <button type="button" class="link" data-cut="${i}">Remove</button></figure>`)}`.s;
        $$('[data-cut]').forEach(b => b.onclick = () => { figs.splice(+b.dataset.cut, 1); unsaved = true; drawFigs(); });
      };
      drawFigs();
      $('#figs').onchange = async ev => {
        const input = ev.target, msg = $('#f .msg');
        say(msg, 'Uploading…', true);
        try { for (const file of input.files) { figs.push(await upload(await shrink(file, 1400, 1400))); unsaved = true; drawFigs(); } say(msg, ''); }
        catch (e) { say(msg, friendly(e)); }
        input.value = '';
      };
      $('#look').onclick = () => { $('#preview').innerHTML = h`<h2>Preview</h2>${rich($('#body').value, figs)}`.s; $('#preview').scrollIntoView(); };
      $('#del')?.addEventListener('click', async () => {
        try { if (await deleteProblem(p)) go('/admin/problems'); } catch (e) { say($('#f .msg'), friendly(e)); }
      });
      const [answer, test] = await Promise.all([answerBox($('#box'), p.answer, 'Answer'), answerBox($('#test'), '', 'Test answer')]);
      $('#try').onclick = () => {
        const out = $('#tried');
        try { const vars = $('#vars').value; validateAnswer(answer.value, vars); const yes = check(test.value, answer.value, vars); out.textContent = yes ? 'Accepted as correct' : 'Marked wrong'; out.style.color = yes ? 'var(--ok)' : 'var(--red)'; }
        catch (e) { out.textContent = e.message; out.style.color = 'var(--red)'; }
      };
      warnIfUnsaved('#f');
      onForm('#f', async (fd, ok, f, by) => {
        // Pressing Enter in a field saves without changing whether the problem is public.
        const published = by?.value === 'publish' ? true : by?.value === 'draft' ? false : p.published;
        const row = { title: fd.get('title').trim(), body: fd.get('body').trim(), figures: figs, variables: fd.get('vars').trim(), answer: answer.value.trim(), published };
        if (!p.num) row.category_id = +fd.get('cat');
        if (published) {
          if (!row.body && !figs.length) throw new Error('Write the problem before publishing it.');
          validateAnswer(row.answer, row.variables);
          for (const [name, text] of [['problem', row.body]]) {
            if (text.replaceAll('$$', '').split('$').length % 2 === 0 || text.split('$$').length % 2 === 0) throw new Error(`A dollar sign is missing around some math in the ${name}.`);
            const n = re => (text.match(re) || []).length;
            if (n(/\\\[/g) !== n(/\\\]/g) || n(/\\\(/g) !== n(/\\\)/g)) throw new Error(`A \\[ or \\( in the ${name} isn’t closed.`);
          }
          for (const [, n] of row.body.matchAll(/\[figure (\d+)\]/gi)) if (!figs[n - 1]) throw new Error(`The problem mentions figure ${n}, but there’s no figure ${n}.`);
        }
        const saved = await q(p.id ? sb.from('problems').update(row).eq('id', p.id).select().single() : sb.from('problems').insert(row).select().single());
        p.figures.filter(x => !figs.includes(x)).forEach(discard);
        if (published) go('/problem/' + codeOf(saved));
        else if (!p.id) go('/admin/edit/' + saved.id);
        else { await render(true); say($('#f .msg'), 'The draft is saved.', true); }
      });
    },
  };
});

adminPage(/^\/admin\/members$/, async () => {
  const rows = await qAll(() => sb.from('profiles').select('id,handle,nickname,avatar,is_admin,hidden,created_at').order('created_at').order('id'));
  return {
    title: 'Members',
    html: h`${adminTabs('/admin/members')}<div class="scroll"><table><thead><tr><th>Member</th><th class="wide">Joined</th><th>Actions</th></tr></thead><tbody>${rows.map(r => h`<tr><td><a class="person" href="#/u/${r.handle}">${pic(r, true)}<span>${r.nickname} <span class="quiet">@${r.handle}</span></span></a></td><td class="wide">${day(r.created_at)}</td><td>${r.is_admin ? 'Admin' : h`<span class="row"><button class="link" data-hide="${r.id}" data-to="${!r.hidden}">${r.hidden ? 'Show profile' : 'Hide profile'}</button><button class="link" data-pw="${r.id}" data-h="${r.handle}">Reset password</button></span>`}</td></tr>`)}</tbody></table></div>
      <form class="slim" id="pwf" hidden><h2>Reset password for <span id="pwh"></span></h2><label for="pw">Temporary password</label><input id="pw" name="pw" autocomplete="off" required><p class="hint">At least ${MIN_PASSWORD} characters. Give it to them privately and ask them to change it.</p><div class="row end"><button class="main-btn">Reset password</button></div></form><p class="msg" id="mm" role="status"></p>`,
    mount() {
      let target;
      $$('[data-hide]').forEach(b => b.onclick = async () => { try { await q(sb.rpc('set_hidden', { member: b.dataset.hide, hide: b.dataset.to === 'true' })); render(true); } catch (e) { say($('#mm'), friendly(e)); } });
      $$('[data-pw]').forEach(b => b.onclick = () => { target = b.dataset.pw; $('#pwh').textContent = '@' + b.dataset.h; $('#pwf').hidden = false; $('#pw').focus(); });
      $('#pwf').addEventListener('submit', async ev => {
        ev.preventDefault();
        try { await q(sb.rpc('reset_password', { member: target, new_password: $('#pw').value })); $('#pwf').reset(); $('#pwf').hidden = true; say($('#mm'), 'The password is reset.', true); }
        catch (e) { say($('#mm'), friendly(e)); }
      });
    },
  };
});

const missing = text => ({ title: 'Not found', html: h`<h1>Nothing here</h1><p>${text}</p><p><a class="btn" href="#/problems">Browse problems</a></p>` });

/* ---------- router ---------- */
async function render(stay = false) {
  const turn = ++visit;
  shownHash = location.hash;
  const [path, search = ''] = (location.hash.slice(1) || '/').split('?');
  let view;
  try {
    const hit = pages.map(([re, run]) => [re.exec(path), run]).find(([m]) => m);
    view = hit ? await hit[1](hit[0], new URLSearchParams(search)) : missing('That page doesn’t exist.');
  } catch (e) {
    console.error(e);
    view = { title: 'Error', html: h`<h1>Something went wrong</h1><p>${friendly(e)}</p><p><button id="again">Try again</button></p>`, mount() { $('#again').onclick = () => render(); } };
  }
  if (turn !== visit) return;                 // the reader has already moved on
  if (view.to) return location.replace('#' + view.to);
  leave?.(); leave = null; unsaved = false;
  document.title = view.title ? `${view.title} | Zenith` : 'Zenith';
  $('#main').innerHTML = view.html.s;
  drawNav();
  if (stay !== true) { scrollTo(0, 0); $('#main').focus({ preventScroll: true }); }
  try { await view.mount?.(); }
  catch (e) { console.error(e); if (turn === visit) $('#main').insertAdjacentHTML('beforeend', h`<p class="msg bad" role="alert">Part of this page didn’t load. ${friendly(e)}</p>`.s); }
}

if (setupProblem) {
  $('#nav').innerHTML = '<a class="logo" href="#/">Zenith</a>';
  $('#main').innerHTML = h`<h1>Zenith isn’t ready</h1><p>${setupProblem}</p>`.s;
} else {
  let bootError = null;
  try { await loadMe(); } catch (e) { console.error(e); bootError = e; }
  addEventListener('hashchange', () => {
    if (undoing) { undoing = false; return; }
    if (unsaved && !confirm('Leave this page? What you’ve typed will be lost.')) { undoing = true; location.hash = shownHash; return; }
    unsaved = false;
    render();
  });
  addEventListener('beforeunload', ev => { if (unsaved) ev.preventDefault(); });
  sb.auth.onAuthStateChange((ev, session) => {
     if (ev === 'SIGNED_OUT' && me) { me = null; unsaved = false; setTimeout(() => go('/')); }
    // Another tab logged in as someone else.
    if (ev === 'SIGNED_IN' && me && session && session.user.id !== me.id) { unsaved = false; location.reload(); }
  });
  await render();
  if (bootError) $('#main').insertAdjacentHTML('afterbegin', h`<p class="msg bad" role="alert">You couldn’t be logged in. ${friendly(bootError)}</p>`.s);
}
