// The whiteboard: draws the teacher's actions as if by hand, in sync with speech.
// Board units: 1600 × 900, origin top-left. See api/teach.js for the action list.
import { compile } from './expr.js';

export const W = 1600;
export const H = 900;
const SVG_NS = 'http://www.w3.org/2000/svg';

// Marker colors are CSS variables (css/app.css), so they follow the light / dark theme.
const NAMES = ['ink', 'red', 'green', 'blue', 'purple', 'orange', 'gray', 'yellow'];
const ALIASES = { black: 'ink', grey: 'gray' };
const HIGHLIGHT = 'var(--m-highlight)';

const color = (c) => {
  const n = ALIASES[String(c || 'ink').toLowerCase()] || String(c || 'ink').toLowerCase();
  if (NAMES.includes(n)) return `var(--m-${n})`;
  return /^#[0-9a-f]{3,8}$/i.test(c || '') ? c : 'var(--m-ink)';
};
const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);

function svg(tag, attrs = {}, parent) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null) continue;
    // CSS variables only work through style, not through SVG attributes
    if ((k === 'fill' || k === 'stroke') && String(v).startsWith('var(')) el.style.setProperty(k, v);
    else el.setAttribute(k, v);
  }
  if (parent) parent.appendChild(el);
  return el;
}

// Seeded random so a saved lesson redraws identically.
function rng(seed) {
  let s = 0;
  for (const ch of String(seed)) s = (s * 31 + ch.charCodeAt(0)) | 0;
  s = s || 1;
  return () => {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

const f1 = (n) => Math.round(n * 10) / 10;

function roughSegment(a, b, rand, start = true) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const bend = (rand() - 0.5) * Math.min(len * 0.025, 7);
  const t = 0.35 + rand() * 0.3;
  const cx = a[0] + dx * t - (dy / len) * bend;
  const cy = a[1] + dy * t + (dx / len) * bend;
  return `${start ? `M${f1(a[0])} ${f1(a[1])}` : ''}Q${f1(cx)} ${f1(cy)} ${f1(b[0])} ${f1(b[1])}`;
}

function catmull(points, closed) {
  const pts = closed ? [...points, points[0]] : points;
  if (pts.length < 2) return '';
  let d = `M${f1(pts[0][0])} ${f1(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || (closed ? pts[pts.length - 2] : pts[i]);
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] || (closed ? pts[1] : p2);
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${f1(c1[0])} ${f1(c1[1])} ${f1(c2[0])} ${f1(c2[1])} ${f1(p2[0])} ${f1(p2[1])}`;
  }
  return d;
}

function roughEllipse(cx, cy, rx, ry, rand) {
  const n = 24;
  const start = rand() * Math.PI * 2;
  const pts = [];
  for (let i = 0; i <= n + 2; i++) {
    const a = start + (i / n) * Math.PI * 2;
    const k = 1 + (rand() - 0.5) * 0.014;
    pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
  }
  return catmull(pts, false);
}

function roughRect(x, y, w, h, rand) {
  const j = () => (rand() - 0.5) * 3;
  const p = [[x + j(), y + j()], [x + w + j(), y + j()], [x + w + j(), y + h + j()], [x + j(), y + h + j()]];
  let d = roughSegment(p[0], p[1], rand);
  d += roughSegment(p[1], p[2], rand, false);
  d += roughSegment(p[2], p[3], rand, false);
  d += roughSegment(p[3], [p[0][0] + 6, p[0][1] - 1], rand, false);
  return d;
}

function niceStep(range, target = 8) {
  const raw = range / target;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const r = raw / mag;
  return (r < 1.5 ? 1 : r < 3 ? 2 : r < 7 ? 5 : 10) * mag;
}

function fmtTick(v) {
  const s = Math.abs(v) < 1e-9 ? '0' : String(Math.round(v * 1000) / 1000);
  return s.replace('-', '−');
}

// How long an action takes to draw, relative to the others.
function weight(a) {
  switch (a.do) {
    case 'text': return Math.max(6, String(a.text || '').length * 0.9);
    case 'math': return Math.max(8, String(a.tex || '').length * 0.5);
    case 'line': case 'arrow': return 6;
    case 'rect': case 'circle': case 'ellipse': return 9 + (a.label ? String(a.label).length * 0.5 : 0);
    case 'path': return 10;
    case 'dot': return 3;
    case 'axes': return 14;
    case 'plot': return 18;
    case 'mark': return 6;
    case 'erase': return 3;
    default: return 4;
  }
}

class Page {
  constructor(board, index) {
    this.board = board;
    this.index = index;
    this.el = document.createElement('div');
    this.el.className = 'page';
    this.svg = svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'xMidYMid meet', 'aria-hidden': 'true' });
    this.defs = svg('defs', {}, this.svg);
    this.under = svg('g', { class: 'under' }, this.svg); // highlights sit under the drawing
    this.layer = svg('g', {}, this.svg);
    this.overlay = document.createElement('div');
    this.overlay.className = 'overlay';
    this.el.append(this.svg, this.overlay);
    this.items = new Map(); // id → { node, svg: bool }
    this.axes = new Map();
    this.text = []; // plain text of the page, for screen readers
  }
}

export class Board {
  constructor(root) {
    this.root = root;
    this.stage = document.createElement('div');
    this.stage.className = 'stage';
    this.cursor = document.createElement('div');
    this.cursor.className = 'pen';
    this.cursor.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21l3.5-1 11-11-2.5-2.5-11 11L3 21z" fill="currentColor"/><path d="M15 6.5l2.5 2.5 2-2a1.8 1.8 0 000-2.5 1.8 1.8 0 00-2.5 0l-2 2z" fill="currentColor" opacity=".55"/></svg>';
    this.live = document.createElement('div');
    this.live.className = 'sr-only';
    this.live.setAttribute('aria-live', 'polite');
    root.append(this.stage, this.cursor, this.live);
    this.pages = [];
    this.current = null;
    this.viewing = -1;
    this.anims = [];
    this.tracks = [];
    this.uid = 0;
    this.onPageChange = null;
    this.tick = this.tick.bind(this);
    this.newPage();
  }

  // ---------- pages ----------
  newPage(title, opts = {}) {
    // An untouched page is reused instead of leaving a blank page behind.
    if (!this.currentIsEmpty) {
      const page = new Page(this, this.pages.length);
      this.pages.push(page);
      this.stage.appendChild(page.el);
      this.current = page;
    }
    this.show(this.current.index);
    if (title) {
      return this.draw([{ do: 'text', x: 60, y: 36, text: title, size: 56, bold: true, color: 'ink', id: '_title' }], opts);
    }
    return this.draw([], opts);
  }

  // A page that is still empty (apart from nothing) can be reused for a new title.
  get currentIsEmpty() {
    const p = this.current;
    return !!p && !p.layer.childNodes.length && !p.under.childNodes.length && !p.overlay.childNodes.length;
  }

  show(index) {
    this.viewing = Math.max(0, Math.min(index, this.pages.length - 1));
    this.pages.forEach((p, i) => p.el.classList.toggle('hidden', i !== this.viewing));
    if (this.onPageChange) this.onPageChange(this.viewing, this.pages.length);
  }

  // ---------- coordinates ----------
  pt(page, a, x, y) {
    const ax = a.on && page.axes.get(String(a.on));
    if (!ax) return [num(x, 0), num(y, 0)];
    return [
      ax.x + ((num(x, 0) - ax.xmin) / (ax.xmax - ax.xmin)) * ax.w,
      ax.y + ax.h - ((num(y, 0) - ax.ymin) / (ax.ymax - ax.ymin)) * ax.h,
    ];
  }

  // ---------- animation plumbing ----------
  animate(el, keyframes, start, dur, track) {
    if (!this.animated) return null;
    const anim = el.animate(keyframes, { delay: start, duration: Math.max(60, dur), fill: 'both', easing: 'ease-in-out' });
    this.anims.push(anim);
    if (track) this.tracks.push({ anim, track, start, dur });
    anim.finished.then(() => {
      try { anim.commitStyles(); anim.cancel(); } catch { /* element removed */ }
    }).catch(() => {});
    return anim;
  }

  strokeIn(path, start, dur, withPen = true) {
    let len = 0;
    try { len = path.getTotalLength(); } catch { len = 0; }
    if (!this.animated || !len) return;
    path.style.strokeDasharray = `${len + 2} ${len + 2}`;
    path.style.strokeDashoffset = `${len + 2}`;
    this.animate(path, [{ strokeDashoffset: len + 2 }, { strokeDashoffset: 0 }], start, dur,
      withPen ? (p) => { const q = path.getPointAtLength(p * len); return [q.x, q.y]; } : null);
  }

  fadeIn(el, start, dur) {
    if (!this.animated) return;
    el.style.opacity = '0';
    this.animate(el, [{ opacity: 0 }, { opacity: 1 }], start, dur);
  }

  pause() {
    this.anims.forEach((a) => { try { a.pause(); } catch { /* done */ } });
  }

  resume() {
    this.anims.forEach((a) => { try { if (a.playState === 'paused') a.play(); } catch { /* done */ } });
    if (this.anims.length) requestAnimationFrame(this.tick);
  }

  finishNow() {
    this.anims.forEach((a) => { try { a.finish(); } catch { /* done */ } });
    this.anims = [];
    this.tracks = [];
    this.cursor.classList.remove('on');
  }

  tick() {
    let active = null;
    for (const t of this.tracks) {
      const ct = t.anim.currentTime;
      if (ct === null) continue;
      if (ct >= t.start && ct <= t.start + t.dur) { active = { t, p: (ct - t.start) / t.dur }; break; }
    }
    if (active) {
      const [x, y] = active.t.track(Math.min(1, Math.max(0, active.p)));
      const page = this.current;
      if (page && this.viewing === page.index) {
        this.cursor.style.left = `${(x / W) * 100}%`;
        this.cursor.style.top = `${(y / H) * 100}%`;
        this.cursor.classList.add('on');
      }
    } else {
      this.cursor.classList.remove('on');
    }
    const running = this.anims.some((a) => a.playState === 'running');
    if (running) requestAnimationFrame(this.tick);
    else if (!active) this.cursor.classList.remove('on');
  }

  // ---------- drawing ----------
  // Draws a list of actions over `duration` ms (or instantly when opts.animate === false).
  // Returns a promise that resolves when the drawing is complete.
  draw(actions, { duration = 0, animate = true } = {}) {
    this.finishNow();
    this.animated = animate && duration > 0 && typeof Element.prototype.animate === 'function';
    const page = this.current;
    if (this.viewing !== page.index) this.show(page.index);
    const list = (Array.isArray(actions) ? actions : []).filter((a) => a && typeof a === 'object');
    const total = list.reduce((s, a) => s + weight(a), 0) || 1;
    let t = 0;
    for (const a of list) {
      const dur = (duration * weight(a)) / total;
      try {
        this.render(page, a, t, dur * 0.92);
      } catch (err) {
        console.warn('Could not draw', a, err);
      }
      t += dur;
    }
    if (!this.animated) return Promise.resolve();
    requestAnimationFrame(this.tick);
    const all = this.anims.slice();
    return Promise.all(all.map((x) => x.finished.catch(() => {}))).then(() => {
      if (this.anims.every((x) => all.includes(x))) this.cursor.classList.remove('on');
    });
  }

  register(page, a, node, isSvg = true) {
    const id = a.id ? String(a.id) : `_${++this.uid}`;
    node.dataset.id = id;
    page.items.set(id, { node, svg: isSvg });
    return node;
  }

  render(page, a, start, dur) {
    const kind = String(a.do || '').toLowerCase();
    const fn = this['r_' + kind];
    if (fn) fn.call(this, page, a, start, dur);
  }

  group(page, a, parent) {
    return this.register(page, a, svg('g', {}, parent || page.layer));
  }

  stroke(g, d, a, extra = {}) {
    return svg('path', {
      d,
      fill: 'none',
      stroke: color(a.color),
      'stroke-width': num(a.width, 4.5),
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'stroke-dasharray': a.dash ? '14 12' : undefined,
      ...extra,
    }, g);
  }

  writeText(g, page, { x, y, text, size = 40, colorName, align = 'left', bold = false }, start, dur) {
    const lines = String(text ?? '').split('\n');
    const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start';
    const fs = size * 0.8;
    const chars = [];
    lines.forEach((line, i) => {
      const t = svg('text', {
        x: f1(x), y: f1(y + size * 0.78 + i * size * 1.12),
        'font-size': f1(fs),
        'font-weight': bold ? 650 : 500,
        'text-anchor': anchor,
        fill: color(colorName),
      }, g);
      for (const ch of Array.from(line)) {
        const s = svg('tspan', {}, t);
        s.textContent = ch;
        chars.push(s);
      }
    });
    page.text.push(String(text ?? ''));
    if (!this.animated || !chars.length) return;
    const per = dur / chars.length;
    const step = Math.max(1, Math.ceil(chars.length / 120)); // keep the animation count reasonable
    for (let i = 0; i < chars.length; i += step) {
      const group = chars.slice(i, i + step);
      group.forEach((c) => this.fadeIn(c, start + i * per, Math.max(80, per * step * 1.6)));
    }
    // the pen follows the text along its first line
    const first = g.querySelector('text');
    this.tracks.push({
      anim: this.anims[this.anims.length - 1],
      start: 0,
      dur: start + dur,
      track: (p) => {
        const local = Math.max(0, (p * (start + dur) - start) / dur);
        let bb;
        try { bb = first.getBBox(); } catch { bb = { x, y, width: 0, height: size }; }
        const row = Math.min(lines.length - 1, Math.floor(local * lines.length));
        const within = local * lines.length - row;
        return [bb.x + bb.width * within, y + size * (0.7 + row * 1.12)];
      },
    });
  }

  // --- actions ---
  r_text(page, a, start, dur) {
    const g = this.group(page, a);
    const [x, y] = this.pt(page, a, a.x, a.y);
    this.writeText(g, page, { x, y, text: a.text, size: num(a.size, 40), colorName: a.color, align: a.align, bold: !!a.bold }, start, dur);
  }

  r_math(page, a, start, dur) {
    const [x, y] = this.pt(page, a, a.x, a.y);
    const size = num(a.size, 44);
    const div = document.createElement('div');
    div.className = 'math';
    div.style.left = `${(x / W) * 100}%`;
    div.style.top = `${(y / H) * 100}%`;
    div.style.fontSize = `${(size * 0.62 / W) * 100}cqw`;
    div.style.color = color(a.color);
    if (a.align === 'center') div.style.transform = 'translateX(-50%)';
    else if (a.align === 'right') div.style.transform = 'translateX(-100%)';
    const tex = String(a.tex || '');
    if (window.katex) {
      try {
        window.katex.render(tex, div, { throwOnError: false, displayMode: false, output: 'html' });
      } catch {
        div.textContent = tex;
      }
    } else {
      div.textContent = tex;
    }
    page.overlay.appendChild(div);
    this.register(page, a, div, false);
    page.text.push(tex);
    if (this.animated) {
      div.style.clipPath = 'inset(-20% 100% -20% 0)';
      this.animate(div, [{ clipPath: 'inset(-20% 100% -20% 0)' }, { clipPath: 'inset(-20% -2% -20% 0)' }], start, dur, (p) => {
        const r = div.getBoundingClientRect();
        const b = this.root.getBoundingClientRect();
        return [((r.left - b.left + r.width * p) / b.width) * W, ((r.top - b.top + r.height * 0.6) / b.height) * H];
      });
    }
  }

  r_line(page, a, start, dur) {
    const g = this.group(page, a);
    const rand = rng(JSON.stringify(a));
    const p1 = this.pt(page, a, a.from?.[0], a.from?.[1]);
    const p2 = this.pt(page, a, a.to?.[0], a.to?.[1]);
    this.strokeIn(this.stroke(g, roughSegment(p1, p2, rand), a), start, dur);
  }

  r_arrow(page, a, start, dur) {
    const g = this.group(page, a);
    const p1 = this.pt(page, a, a.from?.[0], a.from?.[1]);
    const p2 = this.pt(page, a, a.to?.[0], a.to?.[1]);
    const dx = p2[0] - p1[0], dy = p2[1] - p1[1];
    const len = Math.hypot(dx, dy) || 1;
    const bend = num(a.curve, 0);
    const c = [(p1[0] + p2[0]) / 2 - (dy / len) * bend, (p1[1] + p2[1]) / 2 + (dx / len) * bend];
    const shaft = this.stroke(g, `M${f1(p1[0])} ${f1(p1[1])}Q${f1(c[0])} ${f1(c[1])} ${f1(p2[0])} ${f1(p2[1])}`, a);
    const head = (tip, from) => {
      const ang = Math.atan2(tip[1] - from[1], tip[0] - from[0]);
      const s = Math.min(26, len * 0.35) + num(a.width, 4.5);
      const l = [tip[0] - s * Math.cos(ang - 0.45), tip[1] - s * Math.sin(ang - 0.45)];
      const r = [tip[0] - s * Math.cos(ang + 0.45), tip[1] - s * Math.sin(ang + 0.45)];
      return this.stroke(g, `M${f1(l[0])} ${f1(l[1])}L${f1(tip[0])} ${f1(tip[1])}L${f1(r[0])} ${f1(r[1])}`, a);
    };
    const shaftDur = dur * 0.75;
    this.strokeIn(shaft, start, shaftDur);
    this.strokeIn(head(p2, c), start + shaftDur, dur * 0.25);
    if (a.both) this.strokeIn(head(p1, c), start + shaftDur, dur * 0.25, false);
  }

  shapeFill(g, d, a, start, dur) {
    if (!a.fill) return;
    const f = svg('path', { d, fill: color(a.fill), 'fill-opacity': 0.14, stroke: 'none' });
    g.insertBefore(f, g.firstChild);
    this.fadeIn(f, start, dur);
  }

  label(g, page, a, cx, cy, start, dur) {
    if (a.label === undefined || a.label === null || a.label === '') return;
    const size = num(a.labelSize, 36);
    const lines = String(a.label).split('\n').length;
    this.writeText(g, page, {
      x: cx, y: cy - (size * 1.12 * lines) / 2 + size * 0.06, text: a.label, size,
      colorName: a.labelColor || a.color, align: 'center',
    }, start, dur);
  }

  r_rect(page, a, start, dur) {
    const g = this.group(page, a);
    const rand = rng(JSON.stringify(a));
    const [x, y] = this.pt(page, a, a.x, a.y);
    const w = num(a.w, 200), h = num(a.h, 120);
    const d = roughRect(x, y, w, h, rand);
    const body = a.label ? dur * 0.6 : dur;
    this.shapeFill(g, `M${x} ${y}h${w}v${h}h${-w}z`, a, start + body * 0.6, body * 0.5);
    this.strokeIn(this.stroke(g, d, a), start, body);
    this.label(g, page, a, x + w / 2, y + h / 2, start + body, dur - body);
  }

  r_ellipse(page, a, start, dur) {
    const g = this.group(page, a);
    const rand = rng(JSON.stringify(a));
    const [cx, cy] = this.pt(page, a, a.x ?? a.cx, a.y ?? a.cy);
    const rx = num(a.rx ?? a.r, 100), ry = num(a.ry ?? a.r, 100);
    const body = a.label ? dur * 0.6 : dur;
    if (a.fill) {
      const f = svg('ellipse', { cx, cy, rx, ry, fill: color(a.fill), 'fill-opacity': 0.14 });
      g.insertBefore(f, g.firstChild);
      this.fadeIn(f, start + body * 0.6, body * 0.5);
    }
    this.strokeIn(this.stroke(g, roughEllipse(cx, cy, rx, ry, rand), a), start, body);
    this.label(g, page, a, cx, cy, start + body, dur - body);
  }

  r_circle(page, a, start, dur) {
    this.r_ellipse(page, { ...a, rx: num(a.r, 80), ry: num(a.r, 80) }, start, dur);
  }

  r_path(page, a, start, dur) {
    const g = this.group(page, a);
    const pts = (Array.isArray(a.points) ? a.points : [])
      .filter((p) => Array.isArray(p) && p.length >= 2)
      .map((p) => this.pt(page, a, p[0], p[1]));
    if (pts.length < 2) return;
    const closed = !!a.closed;
    let d;
    if (a.smooth === false) {
      d = `M${pts.map((p) => `${f1(p[0])} ${f1(p[1])}`).join('L')}${closed ? 'Z' : ''}`;
    } else {
      d = catmull(pts, closed);
    }
    if (a.fill) {
      const f = svg('path', { d: d + (closed ? '' : 'Z'), fill: color(a.fill), 'fill-opacity': 0.14 });
      g.insertBefore(f, g.firstChild);
      this.fadeIn(f, start + dur * 0.7, dur * 0.3);
    }
    this.strokeIn(this.stroke(g, d, a), start, a.fill ? dur * 0.8 : dur);
  }

  r_dot(page, a, start, dur) {
    const g = this.group(page, a);
    const [x, y] = this.pt(page, a, a.x, a.y);
    const c = svg('circle', { cx: f1(x), cy: f1(y), r: num(a.r, 8), fill: color(a.color) }, g);
    this.fadeIn(c, start, Math.min(dur, 300));
    if (a.label) {
      this.writeText(g, page, { x: x + 16, y: y - 50, text: a.label, size: num(a.labelSize, 34), colorName: a.color }, start + dur * 0.3, dur * 0.7);
    }
  }

  r_axes(page, a, start, dur) {
    const g = this.group(page, a);
    const x = num(a.x, 200), y = num(a.y, 150), w = num(a.w, 800), h = num(a.h, 600);
    let xmin = num(a.xmin, -5), xmax = num(a.xmax, 5), ymin = num(a.ymin, -5), ymax = num(a.ymax, 5);
    if (xmax <= xmin) xmax = xmin + 1;
    if (ymax <= ymin) ymax = ymin + 1;
    const ax = { x, y, w, h, xmin, xmax, ymin, ymax };
    if (a.id) page.axes.set(String(a.id), ax);
    const map = (vx, vy) => [x + ((vx - xmin) / (xmax - xmin)) * w, y + h - ((vy - ymin) / (ymax - ymin)) * h];
    const y0 = ymin <= 0 && ymax >= 0 ? map(0, 0)[1] : y + h;
    const x0 = xmin <= 0 && xmax >= 0 ? map(0, 0)[0] : x;
    const rand = rng(JSON.stringify(a));
    const ink = { color: a.color || 'ink', width: 3.5 };
    const sx = niceStep(xmax - xmin), sy = niceStep(ymax - ymin, 6);

    if (a.grid) {
      const grid = svg('g', { stroke: 'var(--m-grid)', 'stroke-width': 1.5 }, g);
      for (let v = Math.ceil(xmin / sx) * sx; v <= xmax + 1e-9; v += sx) {
        const [px] = map(v, 0);
        svg('line', { x1: f1(px), y1: y, x2: f1(px), y2: y + h }, grid);
      }
      for (let v = Math.ceil(ymin / sy) * sy; v <= ymax + 1e-9; v += sy) {
        const [, py] = map(0, v);
        svg('line', { x1: x, y1: f1(py), x2: x + w, y2: f1(py) }, grid);
      }
      this.fadeIn(grid, start, dur * 0.3);
    }
    const xa = this.stroke(g, roughSegment([x - 10, y0], [x + w + 18, y0], rand), ink);
    const ya = this.stroke(g, roughSegment([x0, y + h + 10], [x0, y - 18], rand), ink);
    const heads = this.stroke(g, `M${x + w + 2} ${y0 - 11}L${x + w + 20} ${y0}L${x + w + 2} ${y0 + 11}M${x0 - 11} ${y - 2}L${x0} ${y - 20}L${x0 + 11} ${y - 2}`, ink);
    this.strokeIn(xa, start, dur * 0.3);
    this.strokeIn(ya, start + dur * 0.3, dur * 0.3);
    this.fadeIn(heads, start + dur * 0.55, dur * 0.1);

    if (a.ticks !== false) {
      const tg = svg('g', {}, g);
      const tickStyle = { stroke: color('gray'), 'stroke-width': 2.5 };
      const label = (tx, ty, s, anchor) => {
        const t = svg('text', { x: f1(tx), y: f1(ty), 'font-size': 22, fill: color('gray'), 'text-anchor': anchor }, tg);
        t.textContent = s;
      };
      for (let v = Math.ceil(xmin / sx) * sx; v <= xmax + 1e-9; v += sx) {
        if (Math.abs(v) < 1e-9 && x0 !== x) continue;
        const [px] = map(v, 0);
        svg('line', { x1: f1(px), y1: y0 - 7, x2: f1(px), y2: y0 + 7, ...tickStyle }, tg);
        label(px, y0 + 32, fmtTick(v), 'middle');
      }
      for (let v = Math.ceil(ymin / sy) * sy; v <= ymax + 1e-9; v += sy) {
        if (Math.abs(v) < 1e-9) continue;
        const [, py] = map(0, v);
        svg('line', { x1: x0 - 7, y1: f1(py), x2: x0 + 7, y2: f1(py), ...tickStyle }, tg);
        label(x0 - 14, py + 8, fmtTick(v), 'end');
      }
      this.fadeIn(tg, start + dur * 0.6, dur * 0.25);
    }
    if (a.xlabel) this.writeText(g, page, { x: x + w + 8, y: y0 + 14, text: a.xlabel, size: 34, colorName: a.color }, start + dur * 0.85, dur * 0.15);
    if (a.ylabel) this.writeText(g, page, { x: x0 + 18, y: y - 44, text: a.ylabel, size: 34, colorName: a.color }, start + dur * 0.85, dur * 0.15);
  }

  r_plot(page, a, start, dur) {
    const ax = page.axes.get(String(a.on || '')) || [...page.axes.values()].pop();
    if (!ax) return;
    let f;
    try { f = compile(a.fn || 'x'); } catch (err) { console.warn('Bad function', a.fn, err); return; }
    const g = this.group(page, a);
    const clipId = `clip${++this.uid}`;
    const cp = svg('clipPath', { id: clipId }, page.defs);
    svg('rect', { x: ax.x, y: ax.y - 4, width: ax.w, height: ax.h + 8 }, cp);
    const curves = svg('g', { 'clip-path': `url(#${clipId})` }, g);
    const from = num(a.from, ax.xmin), to = num(a.to, ax.xmax);
    const n = 260;
    const span = ax.ymax - ax.ymin;
    const segs = [];
    let cur = [];
    for (let i = 0; i <= n; i++) {
      const vx = from + ((to - from) * i) / n;
      let vy;
      try { vy = f(vx); } catch { vy = NaN; }
      if (!Number.isFinite(vy) || vy > ax.ymax + span * 2 || vy < ax.ymin - span * 2) {
        if (cur.length > 1) segs.push(cur);
        cur = [];
        continue;
      }
      cur.push([ax.x + ((vx - ax.xmin) / (ax.xmax - ax.xmin)) * ax.w, ax.y + ax.h - ((vy - ax.ymin) / span) * ax.h]);
    }
    if (cur.length > 1) segs.push(cur);
    const totalPts = segs.reduce((s, c) => s + c.length, 0) || 1;
    const body = a.label ? dur * 0.8 : dur;
    let t = start;
    for (const s of segs) {
      const d = `M${s.map((p) => `${f1(p[0])} ${f1(p[1])}`).join('L')}`;
      const part = (body * s.length) / totalPts;
      this.strokeIn(this.stroke(curves, d, { color: a.color || 'blue', width: a.width || 5 }), t, part);
      t += part;
    }
    if (a.label && segs.length) {
      const last = segs[segs.length - 1];
      const p = last[Math.max(0, last.length - 1)];
      const lx = Math.min(p[0] + 10, ax.x + ax.w - 10);
      const ly = Math.max(ax.y, Math.min(p[1] - 50, ax.y + ax.h - 40));
      this.writeText(g, page, { x: lx, y: ly, text: a.label, size: 32, colorName: a.color || 'blue', align: 'right' }, start + body, dur - body);
    }
  }

  bbox(page, id) {
    const item = page.items.get(String(id));
    if (!item) return null;
    if (item.svg) {
      try {
        const b = item.node.getBBox();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      } catch { return null; }
    }
    const r = item.node.getBoundingClientRect();
    const b = page.el.getBoundingClientRect();
    if (!b.width) return null;
    return {
      x: ((r.left - b.left) / b.width) * W,
      y: ((r.top - b.top) / b.height) * H,
      w: (r.width / b.width) * W,
      h: (r.height / b.height) * H,
    };
  }

  r_mark(page, a, start, dur) {
    const b = this.bbox(page, a.target);
    if (!b) return;
    const style = String(a.style || 'underline');
    const rand = rng(JSON.stringify(a));
    const opts = { color: a.color || 'red', width: num(a.width, 5) };
    if (style === 'highlight') {
      const g = this.register(page, a, svg('g', {}, page.under));
      const r = svg('path', { d: roughRect(b.x - 10, b.y - 4, b.w + 20, b.h + 8, rand), fill: HIGHLIGHT, 'fill-opacity': 0.5, stroke: 'none' }, g);
      this.fadeIn(r, start, dur);
      return;
    }
    const g = this.group(page, a);
    let d;
    if (style === 'circle') d = roughEllipse(b.x + b.w / 2, b.y + b.h / 2, b.w / 2 + 26, b.h / 2 + 22, rand);
    else if (style === 'box') d = roughRect(b.x - 16, b.y - 12, b.w + 32, b.h + 24, rand);
    else d = roughSegment([b.x - 6, b.y + b.h + 10], [b.x + b.w + 6, b.y + b.h + 8], rand);
    this.strokeIn(this.stroke(g, d, opts), start, dur);
  }

  r_erase(page, a, start, dur) {
    const item = page.items.get(String(a.target));
    if (!item) return;
    page.items.delete(String(a.target));
    const node = item.node;
    if (!this.animated) { node.remove(); return; }
    const anim = this.animate(node, [{ opacity: 1 }, { opacity: 0 }], start, dur);
    if (anim) anim.finished.then(() => node.remove()).catch(() => node.remove());
  }

  // Text of the page currently shown, for the accessible description.
  describe() {
    const page = this.pages[this.viewing];
    return page ? page.text.join(' · ') : '';
  }

  clearAll() {
    this.finishNow();
    this.pages.forEach((p) => p.el.remove());
    this.pages = [];
    this.newPage(undefined, { animate: false });
  }
}
