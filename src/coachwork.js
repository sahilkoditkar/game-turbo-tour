// Car bodies as smooth surfaces.
//
// A Shell is a stack of closed outlines ("levels"), each one the plan view of the car at some
// height: a front, two rounded corners, the sides and a tail. The surface is a cubic B-spline
// up through the levels, so it is smooth in every direction and reflections run along it without
// kinks. A body has about ten levels: the sill, the door, the shoulder, the crest of the wings,
// then inwards over the bonnet to the centre line. A cabin is a second Shell on top: the belt
// line, the glass, the edge of the roof, the roof.
//
// Points are addressed as (u, v): u runs from the middle of the nose (0) round the front corner
// (1), down the side (2) and round the back corner to the middle of the tail (3); v runs from
// the sill (0) to the centre line (1). Only the car's left half (x > 0) is modelled; the other
// is its mirror image. Units are metres, y is up from the road, z points forward.
import * as THREE from 'three';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** A smooth curve through [z, value] points (natural cubic spline); flat beyond the ends. A number is a constant. */
export function line(pts) {
  if (typeof pts === 'number') return () => pts;
  if (typeof pts === 'function') return pts;
  const P = [...pts].sort((a, b) => a[0] - b[0]), n = P.length;
  if (n === 1) return () => P[0][1];
  const h = [], m = new Array(n).fill(0), c = new Array(n).fill(0), d = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) h.push(P[i + 1][0] - P[i][0]);
  for (let i = 1; i < n - 1; i++) {
    const a = h[i - 1], b = 2 * (h[i - 1] + h[i]), e = h[i], r = 6 * ((P[i + 1][1] - P[i][1]) / h[i] - (P[i][1] - P[i - 1][1]) / h[i - 1]);
    const w = b - a * c[i - 1]; c[i] = e / w; d[i] = (r - a * d[i - 1]) / w;
  }
  for (let i = n - 2; i > 0; i--) m[i] = d[i] - c[i] * m[i + 1];
  return (z) => {
    if (z <= P[0][0]) return P[0][1];
    if (z >= P[n - 1][0]) return P[n - 1][1];
    let i = 0; while (z > P[i + 1][0]) i++;
    const H = h[i], A = (P[i + 1][0] - z) / H, B = 1 - A;
    return A * P[i][1] + B * P[i + 1][1] + ((A * A * A - A) * m[i] + (B * B * B - B) * m[i + 1]) * H * H / 6;
  };
}

/** Superellipse quarter: a in 0..1 from straight ahead to straight sideways; returns [sideways, ahead]. */
function corner(a, n) {
  const t = a * Math.PI / 2, s = Math.sin(t), c = Math.cos(t);
  const r = Math.pow(Math.pow(s, n) + Math.pow(Math.max(0, c), n), -1 / n);
  return [s * r, Math.max(0, c) * r];
}

export class Shell {
  /**
   * levels: [{ F, R, f, r, w, y }]: front and rear end of the outline (z), where its corners
   * begin (z), half width and height (numbers, [z, value] points or functions of z).
   * o: { nf, nr } corner sharpness (2 round .. 6 square), arches [{ z, y, R, xIn }], flare
   * [{ z, y, R, amp, s }], dents [{ z0, z1, y0, y1, depth, s }], side: v below which the surface is body side.
   */
  constructor(levels, o = {}) {
    this.L = levels.map((l) => ({ ...l, w: line(l.w), y: line(l.y) }));
    this.K = this.L.length;
    this.nf = o.nf ?? 2.6; this.nr = o.nr ?? 3;
    this.arches = o.arches || []; this.flare = o.flare || []; this.dents = o.dents || [];
    this.side = o.side ?? 1;
    this.cols = new Map();
  }

  /** Control points of the column at u. */
  col(u) {
    const key = Math.round(u * 1e6);
    let c = this.cols.get(key);
    if (c) return c;
    c = new Float64Array(this.K * 3);
    const cf = u < 1 ? corner(Math.max(0, u), this.nf) : null, cr = u > 2 ? corner(Math.max(0, 3 - u), this.nr) : null;
    this.L.forEach((l, k) => {
      let x = 1, z;
      if (cf) { x = cf[0]; z = l.f + (l.F - l.f) * cf[1]; } else if (cr) { x = cr[0]; z = l.r + (l.R - l.r) * cr[1]; } else z = lerp(l.f, l.r, u - 1);
      c[k * 3] = x * l.w(z); c[k * 3 + 1] = l.y(z); c[k * 3 + 2] = z;
    });
    if (this.cols.size > 6000) this.cols.clear();
    this.cols.set(key, c);
    return c;
  }

  /** Surface point. */
  at(u, v) {
    const n = this.K, seg = n - 3, t = clamp(v, 0, 1) * seg, i = Math.min(seg - 1, Math.floor(t)), c = this.col(u);
    // clamped uniform cubic B-spline (de Boor on the four active control points)
    const kn = (j) => clamp(j - 3, 0, seg);
    let x = 0, y = 0, z = 0;
    const b = [1, 0, 0, 0], p = i + 3;
    for (let q = 1; q <= 3; q++) {
      let saved = 0;
      for (let r = 0; r < q; r++) {
        const hi = kn(p + r + 1) - t, lo = t - kn(p + 1 - q + r), s = b[r] / (hi + lo || 1);
        b[r] = saved + hi * s; saved = lo * s;
      }
      b[q] = saved;
    }
    for (let q = 0; q < 4; q++) { const k = (i + q) * 3; x += b[q] * c[k]; y += b[q] * c[k + 1]; z += b[q] * c[k + 2]; }
    if ((this.flare.length || this.dents.length) && v < this.side) {
      const fade = 1 - smooth(this.side * 0.72, this.side, v);
      let dx = 0;
      for (const f of this.flare) {
        const d = y > f.y ? Math.hypot(z - f.z, y - f.y) - f.R : Math.abs(z - f.z) - f.R;
        dx += f.amp * Math.exp(-((Math.max(0, d) / f.s) ** 2));
      }
      for (const d of this.dents) {
        const s = d.s ?? 0.05, y0 = typeof d.y0 === 'function' ? d.y0(z) : d.y0, y1 = typeof d.y1 === 'function' ? d.y1(z) : d.y1;
        dx -= d.depth * smooth(d.z0 - s, d.z0 + s, z) * (1 - smooth(d.z1 - s, d.z1 + s, z)) * smooth(y0 - s, y0 + s, y) * (1 - smooth(y1 - s, y1 + s, y));
      }
      x += dx * fade * Math.min(1, x / 0.3);
    }
    return [x, y, z];
  }

  /** Outward normal. */
  normal(u, v) {
    const e = 0.004, u0 = u - e < 0 ? u : u - e, u1 = u + e > 3 ? u : u + e, v0 = Math.max(0, v - e), v1 = Math.min(1, v + e);
    const a = this.at(u0, v), b = this.at(u1, v), c = this.at(u, v0), d = this.at(u, v1);
    const ax = b[0] - a[0], ay = b[1] - a[1], az = b[2] - a[2], bx = d[0] - c[0], by = d[1] - c[1], bz = d[2] - c[2];
    let x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
    // on the centre line the half meets its mirror image: no sideways lean
    if (u <= 0.0005 || u >= 2.9995 || v >= 0.9995) x = 0;
    const l = Math.hypot(x, y, z);
    if (l < 1e-9) return v > 0.9 ? [0, 1, 0] : [0, 0, u < 1.5 ? 1 : -1];
    return [x / l, y / l, z / l];
  }

  /** The u whose point at height parameter v lies at z (side and corners). */
  uAtZ(z, v) {
    let a = 0, b = 3;
    for (let i = 0; i < 26; i++) { const m = (a + b) / 2; if (this.at(m, v)[2] > z) a = m; else b = m; }
    return (a + b) / 2;
  }

  /** The v on column u at height y (below `top`). */
  vAtY(u, y, top = this.side) {
    let a = 0, b = top;
    for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (this.at(u, m)[1] < y) a = m; else b = m; }
    return (a + b) / 2;
  }

  /**
   * (u, v) of the surface point seen at (a, b) from one side: 'side' takes (z, y), 'front' and
   * 'rear' take (x, y), 'top' takes (x, z). Nearest sample first, then Newton steps.
   */
  find(kind, a, b) {
    const [ia, ib] = kind === 'side' ? [2, 1] : kind === 'top' ? [0, 2] : [0, 1];
    const box = kind === 'side' ? [0.35, 2.65, 0, this.side] : kind === 'front' ? [0, 1.25, 0, this.side * 1.12] : kind === 'rear' ? [1.75, 3, 0, this.side * 1.12] : [0, 3, this.side * 0.78, 1];
    this.seeds ??= {};
    let g = this.seeds[kind];
    if (!g) {
      g = this.seeds[kind] = [];
      const N = 46, M = 26;
      for (let i = 0; i <= N; i++) for (let j = 0; j <= M; j++) { const u = lerp(box[0], box[1], i / N), v = lerp(box[2], box[3], j / M), p = this.at(u, v); g.push([u, v, p[ia], p[ib]]); }
    }
    let best = g[0], bd = Infinity;
    for (const q of g) { const d = (q[2] - a) ** 2 + (q[3] - b) ** 2; if (d < bd) { bd = d; best = q; } }
    let [u, v] = best;
    for (let i = 0; i < 7; i++) {
      const p = this.at(u, v), ea = a - p[ia], eb = b - p[ib];
      if (Math.abs(ea) + Math.abs(eb) < 2e-5) break;
      const h = 1e-3, hu = u + h > 3 ? -h : h, hv = v + h > 1 ? -h : h, pu = this.at(u + hu, v), pv = this.at(u, v + hv);
      const uu = (pu[ia] - p[ia]) / hu, uv = (pu[ib] - p[ib]) / hu, vu = (pv[ia] - p[ia]) / hv, vv = (pv[ib] - p[ib]) / hv, D = uu * vv - uv * vu;
      if (Math.abs(D) < 1e-9) break;
      u = clamp(u + clamp((ea * vv - eb * vu) / D, -0.12, 0.12), box[0], box[1]);
      v = clamp(v + clamp((uu * eb - uv * ea) / D, -0.08, 0.08), box[2], box[3]);
    }
    return [u, v];
  }

  /** Point and normal seen at (a, b) from a side; x < 0 is answered from the mirror image. */
  on(kind, a, b) {
    const flip = kind !== 'side' && a < 0, [u, v] = this.find(kind, flip ? -a : a, b), p = this.at(u, v), n = this.normal(u, v);
    if (flip) { p[0] = -p[0]; n[0] = -n[0]; }
    return { p, n };
  }
}

/** Collects indexed triangles with normals. */
export class Mesher {
  constructor() { this.pos = []; this.nor = []; this.idx = []; }
  vert(p, n) { this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); return this.pos.length / 3 - 1; }
  /** rows[i][j] = { p, n }; the outside is on the side of (along i) x (along j). */
  grid(rows, flip = false) {
    const ids = rows.map((r) => r.map((q) => this.vert(q.p, q.n)));
    for (let i = 0; i + 1 < ids.length; i++) for (let j = 0; j + 1 < ids[i].length; j++) {
      const a = ids[i][j], b = ids[i + 1][j], c = ids[i + 1][j + 1], d = ids[i][j + 1];
      if (flip) this.idx.push(a, c, b, a, d, c); else this.idx.push(a, b, c, a, c, d);
    }
    return this;
  }
  /** The same grid and its mirror image. */
  both(rows) {
    this.grid(rows);
    this.grid(rows.map((r) => r.map(({ p, n }) => ({ p: [-p[0], p[1], p[2]], n: [-n[0], n[1], n[2]] }))), true);
    return this;
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setIndex(this.idx);
    return g;
  }
}

const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n));
const uniq = (l, e = 0.002) => l.sort((a, b) => a - b).filter((x, i, a) => !i || x - a[i - 1] > e);

/**
 * The painted body: the whole Shell with its wheel openings cut out along true arcs.
 * Returns { skin, lips }: the outside, and the turned-in edge of each wheel opening.
 */
export function bodySkin(sh, f = 1) {
  const N = (n) => Math.max(3, Math.round(n * f));
  const skin = new Mesher(), lips = new Mesher();
  const vSide = sh.side, rowsV = uniq([...range(0, 0.06, 2), ...range(0.06, vSide, N(sh.dents.length ? 26 : 16)), ...range(vSide, 1, N(15))]);
  let us = [...range(0, 1, N(18)), ...range(1, 2, N(20)), ...range(2, 3, N(16))];
  for (const d of sh.dents) { const s = (d.s ?? 0.05) * 1.6, v = vSide * 0.6; us = uniq([...us, ...range(sh.uAtZ(d.z1 + s, v), sh.uAtZ(d.z0 - s, v), N(18))].sort((a, b) => a - b)); }
  // columns that end on the wheel openings, packed where the arc is steep
  const cuts = sh.arches.map((a) => {
    const n = N(20), v = sh.vAtY(sh.uAtZ(a.z, 0.2), a.y + a.R * 0.6);
    const list = range(0, Math.PI, n).map((t) => sh.uAtZ(a.z + a.R * 0.9999 * Math.cos(t), t < 0.4 || t > Math.PI - 0.4 ? sh.vAtY(sh.uAtZ(a.z + a.R * Math.cos(t), 0.1), a.y) : v));
    return { a, u0: list[0], u1: list[n], list };
  });
  for (const c of cuts) us = us.filter((u) => u < c.u0 - 0.006 || u > c.u1 + 0.006);
  /** v on column u where the surface meets the wheel opening. */
  const edge = (u, a) => {
    let lo = 0, hi = vSide;
    const inside = (v) => { const p = sh.at(u, v); return p[1] < a.y || Math.hypot(p[2] - a.z, p[1] - a.y) < a.R; };
    for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (inside(m)) lo = m; else hi = m; }
    return (lo + hi) / 2;
  };
  const column = (u, v0) => rowsV.map((v) => { const w = v0 && v < vSide ? v0 + (vSide - v0) * (v / vSide) : v; return { p: sh.at(u, w), n: sh.normal(u, w) }; });
  const parts = [];
  let at = 0;
  for (const c of [...cuts, null].sort((x, y) => (x ? x.u0 : 9) - (y ? y.u0 : 9))) {
    const end = c ? c.u0 : 3;
    const seg = uniq([at, ...us.filter((u) => u > at + 0.004 && u < end - 0.004), end]);
    parts.push(seg.map((u) => column(u, 0)));
    if (!c) break;
    const ends = [sh.vAtY(c.u0, c.a.y), sh.vAtY(c.u1, c.a.y)];
    const v0s = c.list.map((u, i) => (i === 0 ? ends[0] : i === c.list.length - 1 ? ends[1] : edge(u, c.a)));
    parts.push(c.list.map((u, i) => column(u, v0s[i])));
    // the edge turned inwards
    const path = [...range(0, ends[0], 3).slice(0, -1).map((v) => [c.u0, v]), ...c.list.map((u, i) => [u, v0s[i]]), ...range(ends[1], 0, 3).slice(1).map((v) => [c.u1, v])];
    const rows = path.map(([u, v]) => {
      const p = sh.at(u, v), d = p[1] > c.a.y ? [0, c.a.y - p[1], c.a.z - p[2]] : [0, 0, c.a.z - p[2]], l = Math.hypot(d[1], d[2]) || 1, n = [0, d[1] / l, d[2] / l];
      return [{ p: [p[0] - 0.06, p[1], p[2]], n }, { p, n }];
    });
    lips.both(rows);
    at = c.u1;
  }
  for (const p of parts) skin.both(p);
  return { skin: skin.geometry(), lips: lips.geometry() };
}

/**
 * A cabin with real windows. o: { base, head } heights (v) of the bottom and top of the glass,
 * as numbers or functions of u; screen: u where the windscreen ends; back: u where the rear
 * window begins; win: [front edge, rear edge] of the side window as functions of t (0 bottom,
 * 1 top) giving u; pillars: [[u, half width]]. Pass back: null for a solid tail.
 */
export function cabinSkin(sh, o, f = 1) {
  const N = (n) => Math.max(2, Math.round(n * f));
  const paint = new Mesher(), glass = new Mesher(), seal = new Mesher(), inside = new Mesher();
  const fn = (x) => (typeof x === 'function' ? x : () => x);
  const B = fn(o.base), H = fn(o.head), W0 = fn(o.win[0]), W1 = fn(o.win[1]), S = fn(o.screen), R = o.back === null ? null : fn(o.back);
  const pt = (u, v, d = 0) => { const p = sh.at(u, v), n = sh.normal(u, v); return { p: [p[0] + n[0] * d, p[1] + n[1] * d, p[2] + n[2] * d], n }; };
  const v = (u, t) => lerp(B(u), H(u), t);
  /** A block of the window band between two edges u0(t) and u1(t). */
  const block = (m, u0, u1, nu, nv, d = 0) => {
    const rows = range(0, 1, nu).map((s) => range(0, 1, nv).map((t) => { const u = lerp(u0(t), u1(t), s); return pt(u, v(u, t), d); }));
    m.both(rows);
    if (m === paint) inside.both(rows.map((r) => r.map(({ p, n }) => ({ p: [p[0] - n[0] * 0.018, p[1] - n[1] * 0.018, p[2] - n[2] * 0.018], n: [-n[0], -n[1], -n[2]] }))).reverse());
  };
  /** Black rubber along a window edge. */
  const rubber = (path, w = 0.012) => {
    const pts = path.map(([a, b]) => pt(a, b, 0.0025));
    const rows = pts.map((q, i) => {
      const a = pts[Math.max(0, i - 1)].p, b = pts[Math.min(pts.length - 1, i + 1)].p, t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...t) || 1;
      const s = [(q.n[1] * t[2] - q.n[2] * t[1]) / l, (q.n[2] * t[0] - q.n[0] * t[2]) / l, (q.n[0] * t[1] - q.n[1] * t[0]) / l];
      return [{ p: q.p.map((x, k) => x - s[k] * w / 2), n: q.n }, { p: q.p.map((x, k) => x + s[k] * w / 2), n: q.n }];
    });
    seal.both(rows);
  };
  const nv = N(9), zero = () => 0, three = () => 3, G = -0.004;
  // below and above the glass
  const us = range(0, 3, N(54));
  paint.both(us.map((u) => range(0, 1, 2).map((t) => pt(u, B(u) * t))));
  const roof = us.map((u) => range(0, 1, N(12)).map((t) => pt(u, lerp(H(u), 1, t))));
  paint.both(roof);
  inside.both(roof.map((r) => r.map(({ p, n }) => ({ p: [p[0] - n[0] * 0.02, p[1] - n[1] * 0.02, p[2] - n[2] * 0.02], n: [-n[0], -n[1], -n[2]] }))).reverse());
  // round the car: windscreen, front pillar, side windows, rear pillar, rear window
  block(glass, zero, S, N(16), nv, G);
  block(paint, S, W0, N(3), nv);
  let from = W0;
  for (const [pu, pw] of o.pillars || []) {
    const a = (t) => fn(pu)(t) - pw, b = (t) => fn(pu)(t) + pw;
    block(glass, from, a, N(8), nv, G);
    block(seal, a, b, 2, nv, 0.001);
    from = b;
  }
  block(glass, from, W1, N(10), nv, G);
  if (R) { block(paint, W1, R, N(6), nv); block(glass, R, three, N(12), nv, G); } else block(paint, W1, three, N(16), nv);
  // seals
  const ts = range(0, 1, nv), edge = (E) => ts.map((t) => { const u = E(t); return [u, v(u, t)]; });
  const run = (a, b, V, n = N(16)) => range(a, b, n).map((u) => [u, V(u)]);
  rubber([...run(0, S(0), B), ...edge(S).slice(1), ...run(S(1), 0, H).slice(1)]);
  rubber([...edge(W0), ...run(W0(1), W1(1), H).slice(1), ...edge(W1).reverse().slice(1), ...run(W1(0), W0(0), B).slice(1)]);
  if (R) rubber([...run(3, R(0), B), ...edge(R).slice(1), ...run(R(1), 3, H).slice(1)]);
  return { paint: paint.geometry(), glass: glass.geometry(), seal: seal.geometry(), inside: inside.geometry() };
}

/** Points along a closed outline: corners rounded by `r` (one number, or one per corner). */
export function rounded(pts, r = 0.02, n = 5) {
  const out = [], N = pts.length;
  pts.forEach((p, i) => {
    const a = pts[(i + N - 1) % N], b = pts[(i + 1) % N], R = Array.isArray(r) ? r[i] : r;
    const da = Math.hypot(a[0] - p[0], a[1] - p[1]), db = Math.hypot(b[0] - p[0], b[1] - p[1]), k = Math.min(R, da * 0.45, db * 0.45);
    if (k < 1e-4) { out.push(p); return; }
    const A = [p[0] + (a[0] - p[0]) * k / da, p[1] + (a[1] - p[1]) * k / da], C = [p[0] + (b[0] - p[0]) * k / db, p[1] + (b[1] - p[1]) * k / db];
    for (let j = 0; j <= n; j++) { const t = j / n, u = 1 - t; out.push([u * u * A[0] + 2 * u * t * p[0] + t * t * C[0], u * u * A[1] + 2 * u * t * p[1] + t * t * C[1]]); }
  });
  return out;
}
export const oval = (cx, cy, rx, ry, n = 22, rot = 0) => Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2, x = Math.cos(a) * rx, y = Math.sin(a) * ry, c = Math.cos(rot), s = Math.sin(rot); return [cx + x * c - y * s, cy + x * s + y * c]; });

/** Outline scaled about its middle and grown by `by` metres. */
export function grow(pts, by) {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  return pts.map(([x, y]) => { const dx = x - cx, dy = y - cy, l = Math.hypot(dx, dy) || 1; return [x + dx / l * by, y + dy / l * by]; });
}

/**
 * A panel laid onto a Shell: lamps, grilles, vents, stripes. `outline` is what you would draw
 * looking from `kind` (see Shell.find) and must be star-shaped about its middle (or `centre`).
 * off: height above the surface; dome: extra height in the middle; edge: how far its rim drops.
 */
export function panel(sh, kind, outline, o = {}) {
  const off = o.off ?? 0.004, dome = o.dome ?? 0, step = o.step ?? 0.06, m = new Mesher();
  // resample long edges so the panel follows the curve of the body
  const P = [];
  outline.forEach((p, i) => { const q = outline[(i + 1) % outline.length], n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / step)); for (let j = 0; j < n; j++) P.push([lerp(p[0], q[0], j / n), lerp(p[1], q[1], j / n)]); });
  const c = o.centre || [P.reduce((s, p) => s + p[0], 0) / P.length, P.reduce((s, p) => s + p[1], 0) / P.length];
  const size = P.reduce((s, p) => Math.max(s, Math.hypot(p[0] - c[0], p[1] - c[1])), 0), rings = o.rings ?? Math.max(3, Math.ceil(size / step));
  const area = P.reduce((s, p, i) => { const q = P[(i + 1) % P.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0);
  // handedness of (a, b) as seen from outside, per view
  const seen = { side: -1, front: 1, rear: -1, top: -1 }[kind] * Math.sign(area);
  const q = (a, b, h) => { const { p, n } = sh.on(kind, a, b); return { p: [p[0] + n[0] * h, p[1] + n[1] * h, p[2] + n[2] * h], n }; };
  const mid = q(c[0], c[1], off + dome), ids = [], all = [];
  for (let r = 1; r <= rings; r++) {
    const k = r / rings, h = off + dome * (1 - k * k);
    all.push(P.map(([a, b]) => q(lerp(c[0], a, k), lerp(c[1], b, k), h)));
  }
  if (dome) { // shade the bulge
    all.forEach((ring, r) => ring.forEach((e) => { const d = [e.p[0] - mid.p[0], e.p[1] - mid.p[1], e.p[2] - mid.p[2]], l = Math.hypot(...d) || 1, k = 2.2 * dome * ((r + 1) / rings) / (l || 1); e.n = norm([e.n[0] + d[0] / l * k, e.n[1] + d[1] / l * k, e.n[2] + d[2] / l * k]); }));
  }
  const lip = o.edge ?? off + 0.004;
  if (lip) all.push(all[rings - 1].map((e) => ({ p: [e.p[0] - e.n[0] * lip, e.p[1] - e.n[1] * lip, e.p[2] - e.n[2] * lip], n: e.n })));
  const put = (sgn) => {
    const M = (e) => m.vert([sgn * e.p[0], e.p[1], e.p[2]], [sgn * e.n[0], e.n[1], e.n[2]]);
    ids.length = 0;
    const o0 = M(mid); all.forEach((ring) => ids.push(ring.map(M)));
    const fl = seen * sgn > 0, T = (a, b, d) => (fl ? m.idx.push(a, b, d) : m.idx.push(a, d, b));
    for (let i = 0; i < P.length; i++) { const j = (i + 1) % P.length; T(o0, ids[0][i], ids[0][j]); for (let r = 0; r + 1 < ids.length; r++) { T(ids[r][i], ids[r + 1][i], ids[r + 1][j]); T(ids[r][i], ids[r + 1][j], ids[r][j]); } }
  };
  put(1);
  if (o.mirror !== false) put(-1);
  return m.geometry();
}
const norm = (v) => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/** A narrow strip along a path on a Shell: shut lines, trim strips, light bars. */
export function strip(sh, kind, path, width, o = {}) {
  const off = o.off ?? 0.0025, step = o.step ?? 0.05, m = new Mesher();
  const P = [];
  path.forEach((p, i) => { if (i === path.length - 1) { P.push(p); return; } const q = path[i + 1], n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / step)); for (let j = 0; j < n; j++) P.push([lerp(p[0], q[0], j / n), lerp(p[1], q[1], j / n)]); });
  const S = P.map(([a, b]) => sh.on(kind, a, b));
  const rows = S.map((e, i) => {
    const a = S[Math.max(0, i - 1)].p, b = S[Math.min(S.length - 1, i + 1)].p, t = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), n = e.n;
    const s = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]], w = (typeof width === 'function' ? width(i / (S.length - 1)) : width) / 2;
    const at = (k, h) => ({ p: [0, 1, 2].map((c) => e.p[c] + s[c] * k * w + n[c] * h), n: norm([0, 1, 2].map((c) => n[c] + s[c] * k * (o.round ?? 0))) });
    return o.thick ? [at(-1, 0), at(-1, off + o.thick * 0.7), at(0, off + o.thick), at(1, off + o.thick * 0.7), at(1, 0)] : [at(-1, off), at(1, off)];
  });
  if (o.mirror === false) m.grid(rows); else m.both(rows);
  return m.geometry();
}

/** A wide painted band (racing stripes): like strip, but it also follows the body across its width. */
export function band(sh, kind, path, width, o = {}) {
  const off = o.off ?? 0.004, step = o.step ?? 0.05, n = o.across ?? 5, m = new Mesher(), P = [];
  path.forEach((p, i) => { if (i === path.length - 1) { P.push(p); return; } const q = path[i + 1], c = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / step)); for (let j = 0; j < c; j++) P.push([lerp(p[0], q[0], j / c), lerp(p[1], q[1], j / c)]); });
  const rows = P.map((p, i) => {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, w = typeof width === 'function' ? width(i / (P.length - 1)) : width;
    return range(-0.5, 0.5, n).map((k) => { const e = sh.on(kind, p[0] - (b[1] - a[1]) / l * k * w, p[1] + (b[0] - a[0]) / l * k * w); return { p: e.p.map((x, c) => x + e.n[c] * off), n: e.n }; });
  });
  // turn the band the right way up
  const [A, B, C] = [rows[0][0].p, rows[1][0].p, rows[0][n].p], u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]], N = rows[0][0].n;
  const d = (u[1] * v[2] - u[2] * v[1]) * N[0] + (u[2] * v[0] - u[0] * v[2]) * N[1] + (u[0] * v[1] - u[1] * v[0]) * N[2];
  if (d < 0) rows.forEach((r) => r.reverse());
  if (o.mirror === false) m.grid(rows); else m.both(rows);
  return m.geometry();
}

/** Flat bottom under a Shell, inside its lowest outline. */
export function floorPan(sh, y, inset = 0.04) {
  const m = new Mesher(), n = [0, -1, 0];
  m.both(range(0, 3, 40).map((u) => { const p = sh.at(u, 0); return [{ p: [0, y, p[2]], n }, { p: [Math.max(0, p[0] - inset), y, p[2]], n }]; }));
  return m.geometry();
}

/** A wing blade: an aerofoil section swept across the car. o: { span, chord, x, y, z, angle, thick, sweep, droop, twist } */
export function blade(o) {
  const { span, chord, y, z, angle = 0.12, thick = 0.1, sweep = 0, droop = 0, tip = 1, n = 14 } = o, m = new Mesher();
  const sec = [];
  for (let i = 0; i <= 10; i++) { const t = i / 10, x = 0.5 - t, h = thick * 2.2 * Math.sqrt(t) * (1 - t) * 0.9; sec.push([x, h * 0.55 + 0.05 * Math.sin(t * Math.PI)]); }
  for (let i = 9; i > 0; i--) { const t = i / 10, x = 0.5 - t, h = thick * 2.2 * Math.sqrt(t) * (1 - t) * 0.9; sec.push([x, -h * 0.9 + 0.05 * Math.sin(t * Math.PI) - 0.012]); }
  sec.push(sec[0]);
  const c = Math.cos(angle), s = Math.sin(angle);
  const rows = range(-1, 1, n).map((k) => {
    const a = Math.abs(k), ch = chord * lerp(1, tip, a * a), zz = z - sweep * a * a, yy = y - droop * a * a;
    const pts = sec.map(([x, h]) => [k * span / 2, yy + (h * c - x * s) * ch, zz + (x * c + h * s) * ch]);
    return pts.map((p, i) => { const q = pts[Math.max(0, i - 1)], r = pts[Math.min(pts.length - 1, i + 1)], ny = r[2] - q[2], nz = -(r[1] - q[1]), l = Math.hypot(ny, nz) || 1; return { p, n: [0, -ny / l, -nz / l] }; });
  });
  m.grid(rows);
  for (const [r, sg] of [[rows[0], -1], [rows[rows.length - 1], 1]]) { const v = r.map((q) => m.vert(q.p, [sg, 0, 0])); for (let i = 1; i + 1 < v.length; i++) sg > 0 ? m.idx.push(v[0], v[i + 1], v[i]) : m.idx.push(v[0], v[i], v[i + 1]); }
  return m.geometry();
}

/** Flat plate with rounded edges from an outline in the (z, y) plane, `t` thick, centred on x. */
export function sidePlate(pts, x, t) {
  const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(-z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 1, curveSegments: 6 });
  g.translate(0, 0, -t / 2); g.rotateY(Math.PI / 2); g.translate(x, 0, 0);
  return g;
}
