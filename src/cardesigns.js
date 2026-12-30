// The twelve cars. Each design is a set of lines (see coachwork.js) plus its own lamps,
// grilles, vents and wings. coach() builds what every closed or open road car shares.
import * as THREE from 'three';
import { detail } from './carkit.js';
import { addWheel } from './wheels.js';
import { Shell, line, bodySkin, cabinSkin, panel, strip, band, Mesher, floorPan, blade, sidePlate, rounded, oval, grow } from './coachwork.js';

const lerp = (a, b, t) => a + (b - a) * t;
const sym = (f) => { f(1); f(-1); };

/**
 * Body, cabin, wheels and the usual fittings. s:
 *   nose, tail     z of the ends at sill, bumper, shoulder and top edge: [sill, low, shoulder, crest]
 *   turn           [front, rear]: z where the plan starts to curve in towards the nose and the tail
 *   n              [front, rear]: how square those corners are (2 round .. 6 boxy)
 *   sill, shoulder, crest, centre   heights along the car: [[z, y], ...]
 *   wSill, wLow, wShoulder, wCrest  half widths along the car
 *   front, rear    wheels: { z, r, w, flare, gap }
 *   wheel          addWheel settings
 *   cabin          { foot, head, roofEnd, back, belt, roof, wBelt, wRoof, ... }, see below
 *   door           [front, rear] z of the door's shut lines
 */
function coach(k, s) {
  const M = k.M, f = detail.f, C = (x) => line(x), sill = C(s.sill), sh = C(s.shoulder), cr = C(s.crest), ce = C(s.centre), wS = C(s.wSill), wL = C(s.wLow ?? s.wSill), wH = C(s.wShoulder), wC = C(s.wCrest);
  const F = s.front, R = s.rear, [tf, tr] = s.turn, N = s.nose, T = s.tail;
  const arches = [F, R].map((w) => ({ z: w.z, y: w.r, R: w.r + (w.gap ?? 0.045) }));
  const flare = [F, R].map((w, i) => ({ ...arches[i], amp: w.flare ?? 0.03, s: w.spread ?? 0.11 }));
  const lv = (a, b, w, y) => ({ F: a, R: b, f: tf, r: tr, w, y });
  const nz = (t) => (t < 1 ? lerp(N[0], N[1], t) : t < 2 ? lerp(N[1], N[2], t - 1) : lerp(N[2], N[3], t - 2)), tz = (t) => (t < 1 ? lerp(T[0], T[1], t) : t < 2 ? lerp(T[1], T[2], t - 1) : lerp(T[2], T[3], t - 2));
  const top = (q, w, h) => ({ F: lerp(tf, N[3], q), R: lerp(tr, T[3], q), f: tf, r: tr, w: (z) => wC(z) * w, y: (z) => lerp(cr(z), ce(z), h) });
  const levels = [
    lv(nz(0) - 0.05, tz(0) + 0.05, (z) => wS(z) * 0.9, sill),
    lv(nz(0), tz(0), wS, (z) => sill(z) + 0.004),
    lv(nz(0.6), tz(0.6), (z) => lerp(wS(z), wL(z), 0.7), (z) => lerp(sill(z), sh(z), 0.24)),
    lv(nz(1.3), tz(1.3), wL, (z) => lerp(sill(z), sh(z), 0.62)),
    ...(s.crease ? [lv(nz(1.9), tz(1.9), wH, (z) => sh(z) - 0.02 / s.crease)] : []),
    lv(nz(2), tz(2), wH, (z) => sh(z) + (s.crease ? 0.02 / s.crease : 0)),
    lv(nz(2.55), tz(2.55), (z) => lerp(wH(z), wC(z), 0.45), (z) => lerp(sh(z), cr(z), 0.72)),
    lv(nz(2.95), tz(2.95), wC, (z) => cr(z) + (s.peak ?? 0.012)),
    top(0.84, 0.74, s.valley ?? 0.75), top(0.62, 0.36, 1), top(0.5, 0, 1),
  ];
  const side = (levels.length - 4.2) / (levels.length - 3);
  const body = new Shell(levels, { nf: s.n[0], nr: s.n[1], arches, flare, dents: s.dents, side });
  k.body3d = body;
  const { skin, lips } = bodySkin(body, f);
  k.mesh(skin, M.paint); k.mesh(lips, s.lips || M.paint);
  k.mesh(floorPan(body, Math.min(sill(F.z), sill(R.z), sill(0)) + 0.012), M.trim);
  const put = (kind, pts, mat, o) => k.mesh(panel(body, kind, pts, { step: f < 1 ? 0.12 : 0.055, ...o }), mat);
  const lineOn = (kind, pts, w, mat, o) => k.mesh(strip(body, kind, pts, w, { step: f < 1 ? 0.14 : 0.05, ...o }), mat);
  const bandOn = (kind, path, w, mat, o) => k.mesh(band(body, kind, path, w, { step: f < 1 ? 0.2 : 0.05, across: f < 1 ? 2 : 5, ...o }), mat);
  const out = { body, put, line: lineOn, band: bandOn };

  // wheels, tucked just inside the wings, and dark wheel housings
  [F, R].forEach((w, i) => {
    const a = arches[i], u = body.uAtZ(w.z, 0.4), edge = body.at(u, body.vAtY(u, a.y + a.R + 0.005))[0], x = edge - w.w / 2 - (w.inset ?? 0.012);
    sym((q) => addWheel(k, { ...s.wheel, ...(w.wheel || {}), x: q * x, z: w.z, r: w.r, w: w.w, front: !i }));
    const xi = x - w.w / 2 - 0.05, g = new THREE.CylinderGeometry(a.R + 0.012, a.R + 0.012, edge - 0.02 - xi, 24, 1, true, -0.2, Math.PI + 0.4);
    g.rotateZ(Math.PI / 2); g.translate((xi + edge - 0.02) / 2, a.y, w.z);
    const cap = new THREE.CircleGeometry(a.R + 0.012, 24, -0.15, Math.PI + 0.3); cap.rotateY(Math.PI / 2); cap.translate(xi, a.y, w.z);
    for (const q of [g, cap]) { const P = q.attributes.position; for (let j = 0; j < P.count; j++) if (P.getY(j) > a.y) P.setY(j, Math.min(P.getY(j), body.on('top', P.getX(j), P.getZ(j)).p[1] - 0.02)); }
    sym((q) => {
      for (const e of [g, cap]) { const m = k.mesh(e, M.liner); m.scale.x = q; m.castShadow = false; }
    });
    k.box(xi * 2, a.R * 0.7, a.R * 1.9, 0, a.y - 0.05, w.z, M.liner).castShadow = false;
  });

  if (s.cabin) cabin(k, s, out);
  // doors, handles, bonnet and boot lines, sills
  const hi = f === 1;
  if (s.door && hi) {
    const [d0, d1] = s.door, y0 = (z) => sill(z) + (s.doorLow ?? 0.1), y1 = (z) => cr(z) - (s.doorTop ?? 0.02), rake = s.doorRake ?? 0.03;
    const p = [];
    for (let i = 0; i <= 8; i++) { const t = 1 - i / 8, y = lerp(y0(d0), y1(d0), t); p.push([d0 - rake * (1 - t), y]); }
    for (let i = 1; i < 8; i++) { const z = lerp(d0 - rake, d1 + 0.02, i / 8); p.push([z, y0(z)]); }
    for (let i = 0; i <= 8; i++) { const t = i / 8, y = lerp(y0(d1), y1(d1), t); p.push([d1 + (s.doorBack ?? 0.05) * Math.sin(t * Math.PI) * 0.6, y]); }
    lineOn('side', p, 0.0065, M.trim, { off: 0.0016 });
    if (s.handle !== false) { const z = d1 + 0.17, y = lerp(sh(z), cr(z), s.handleAt ?? 0.18); put('side', rounded([[z - 0.075, y - 0.011], [z + 0.075, y - 0.011], [z + 0.075, y + 0.011], [z - 0.075, y + 0.011]], 0.01, 3), s.chrome ? M.chrome : M.gloss, { off: 0.012, rings: 2 }); }
  }
  if (s.hood && hi) { const [z0, z1, x0, x1] = s.hood; lineOn('top', [[x0, z0], [lerp(x0, x1, 0.5) + 0.01, lerp(z0, z1, 0.5)], [x1, z1 - 0.1], [x1 * 0.93, z1 - 0.02], [x1 * 0.6, z1 + 0.02], [0, z1 + 0.035]], 0.006, M.trim, { off: 0.0016 }); }
  if (s.boot && hi) { const [z0, z1, x0, x1] = s.boot; lineOn('top', [[x0, z0], [lerp(x0, x1, 0.5), lerp(z0, z1, 0.5)], [x1, z1]], 0.006, M.trim, { off: 0.0016 }); }
  if (s.skirt !== null) {
    const a = F.z - arches[0].R - 0.03, b = R.z + arches[1].R + 0.03, h = s.skirt ?? 0.05;
    lineOn('side', [[a, sill(a) + h * 0.5], [lerp(a, b, 0.5), sill(0) + h * 0.5], [b, sill(b) + h * 0.5]], h, s.skirtMat || M.gloss, { off: 0.002, thick: s.skirtOut ?? 0.012 });
  }
  if (s.mirror !== null && s.cabin) {
    const c = s.cabin, m = s.mirror || {}, z = m.z ?? lerp(c.foot, c.head, 0.3), y = m.y ?? C(c.belt)(z) + 0.1, x = m.x ?? body.on('side', z, sh(z)).p[0] - 0.01;
    sym((q) => {
      const g = new THREE.SphereGeometry(1, f < 1 ? 8 : 18, f < 1 ? 5 : 12); g.scale(0.105, 0.062, 0.075);
      const P = g.attributes.position; for (let i = 0; i < P.count; i++) if (P.getZ(i) < -0.02) P.setZ(i, -0.02 + (P.getZ(i) + 0.02) * 0.1);
      g.computeVertexNormals();
      const p = k.mesh(g, m.mat || M.paint); p.position.set(q * x, y, z); p.rotation.y = q * -0.12;
      const gl = k.mesh(new THREE.CircleGeometry(1, 16).scale(0.09, 0.05, 1).rotateY(Math.PI), M.mirror || M.chrome); gl.position.set(q * x, y, z - 0.0275); gl.rotation.y = q * -0.12;
      k.tube([[q * (x - 0.24), y - 0.1, z + 0.03], [q * (x - 0.13), y - 0.055, z + 0.01], [q * (x - 0.05), y - 0.02, z]], 0.014, M.gloss, 8, false, 6);
    });
  }
  return out;
}

/** The cabin: glass, pillars and roof on their own Shell, with a simple interior. */
function cabin(k, s, out) {
  const M = k.M, c = s.cabin, f = detail.f, C = line, belt = C(c.belt), wB = C(c.wBelt), roof = C(c.roof), wT = C(c.wRoof);
  const cf = c.cf ?? [0.42, 0.24], cb = c.cr ?? [0.42, 0.24], bulge = c.bulge ?? 0.03;
  const lv = (t, extra = 0) => { const F = lerp(c.foot, c.head, t), R = lerp(c.back, c.roofEnd, t); const A = F + extra, B = R - extra * (c.backBow ?? 1), a = lerp(cf[0], cf[1], Math.min(1, t)), b = lerp(cb[0], cb[1], Math.min(1, t)), q = Math.min(1, (A - B) * 0.8 / (a + b)); return { F: A, R: B, f: A - a * q, r: B + b * q }; };
  const edge = (z) => roof(z) - (c.edge ?? 0.05);
  const levels = [
    { ...lv(-0.12), w: (z) => wB(z) + 0.012, y: (z) => belt(z) - 0.1 },
    { ...lv(0), w: wB, y: belt },
    { ...lv(0.5, 0.05), w: (z) => lerp(wB(z), wT(z), 0.42) + bulge, y: (z) => lerp(belt(z), edge(z), 0.54) },
    { ...lv(1, 0.02), w: (z) => wT(z) + 0.012, y: edge },
    { ...lv(1.06), w: (z) => wT(z) * 0.93, y: (z) => roof(z) - (c.edge ?? 0.05) * 0.24 },
    { ...lv(1.1, -0.1), w: (z) => wT(z) * 0.55, y: (z) => roof(z) - (c.bubble ?? 0) * -1 },
    { ...lv(1.1, -0.16), w: 0, y: roof },
  ];
  const sh = new Shell(levels, { nf: c.n?.[0] ?? 3, nr: c.n?.[1] ?? 3, side: 0.8 });
  out.cabin = k.cabin3d = sh;
  const y0 = (u) => { const p = sh.at(u, 0.2); return belt(p[2]) + (c.lift ?? 0.025); };
  const base = (u) => sh.vAtY(u, y0(u), 0.7), head = (u) => { const p = sh.at(u, 0.6); return sh.vAtY(u, edge(p[2]) - (c.drop ?? 0.012), 0.8); };
  const memo = (g) => { const m = new Map(); return (u) => { const q = Math.round(u * 1e5); if (!m.has(q)) m.set(q, g(u)); return m.get(q); }; };
  const E = (e) => (typeof e === 'function' ? e : (t) => lerp(e[0], e[1], Math.pow(t, e[2] ?? 1)));
  const g = cabinSkin(sh, { base: memo(base), head: memo(head), screen: E(c.screen ?? [0.86, 0.84]), back: c.rearGlass === null ? null : E(c.rearGlass ?? [2.2, 2.2]), win: [E(c.win?.[0] ?? [1.03, 1.06]), E(c.win?.[1] ?? [1.8, 1.86])], pillars: (c.pillars || []).map(([p, w]) => [E(p), w]) }, f);
  const glass = f < 1 || c.opaque ? M.glass : M.window;
  k.mesh(g.paint, c.mat || M.paint); k.mesh(g.seal, M.trim).castShadow = false;
  const gl = k.mesh(g.glass, glass); gl.renderOrder = 1;
  if (f < 1 || c.opaque) return;
  k.mesh(g.inside, M.interior).castShadow = false;
  // what you see through the glass: a dark floor, dashboard, seats and a wheel
  const pts = []; for (let i = 0; i <= 14; i++) { const p = sh.at(3 * i / 14, 0.1); pts.push([Math.max(0, p[0] - 0.02), p[2]]); }
  const floorPts = [...pts, ...pts.slice(1, -1).reverse().map(([x, z]) => [-x, z])];
  out.put('top', floorPts, M.interior, { off: 0.014, rings: 6, mirror: false, centre: [0, (c.foot + c.back) / 2], edge: 0 });
  const sz = c.seat ?? lerp(c.head, c.roofEnd, 0.42);
  interior(k, { z: sz, y: Math.min(belt(c.head) - 0.12, roof(sz - 0.15) - 0.7), w: wB(0) * 0.46, dash: c.dash ?? lerp(c.foot, c.head, 0.62), top: belt(lerp(c.foot, c.head, 0.62)) + 0.05, half: wB(c.head) - 0.06, seats: c.seats ?? 2, mat: c.trim, wheelSide: c.wheelSide ?? 1 });
}

/** Seats, dashboard and steering wheel, only their upper parts. */
function interior(k, { z, y, w, dash, top, half, seats, mat, wheelSide }) {
  const M = k.M, L = mat || M.seat || M.interior;
  const seat = (x) => {
    const back = k.mesh(cushion(0.2, 0.27, 0.06), L); back.position.set(x, y + 0.2, z - 0.1); back.rotation.x = -0.22;
    const head = k.mesh(cushion(0.105, 0.075, 0.045), L); head.position.set(x, y + 0.53, z - 0.18); head.rotation.x = -0.15;
    for (const q of [-1, 1]) { const b = k.mesh(cushion(0.045, 0.22, 0.09), L); b.position.set(x + q * 0.185, y + 0.17, z - 0.06); b.rotation.x = -0.22; }
  };
  if (seats === 1) seat(0); else sym((q) => seat(q * w));
  const d = k.mesh(cushion(half, 0.08, 0.15), M.interior); d.position.set(0, top - 0.055, dash);
  const x = seats === 1 ? 0 : w * wheelSide, g = new THREE.TorusGeometry(0.165, 0.016, 8, 26), m = k.mesh(g, M.trim); m.position.set(x, top + 0.02, dash - 0.34); m.rotation.x = -0.35;
  k.box(0.3, 0.03, 0.02, x, top + 0.02, dash - 0.34, M.gunmetal, -0.35);
}
/** A soft block. */
function cushion(a, b, c) {
  const g = new THREE.SphereGeometry(1, 16, 12), P = g.attributes.position;
  for (let i = 0; i < P.count; i++) { const e = (v) => Math.sign(v) * Math.pow(Math.abs(v), 0.55); P.setXYZ(i, e(P.getX(i)) * a, e(P.getY(i)) * b, e(P.getZ(i)) * c); }
  g.computeVertexNormals();
  return g;
}

/** Bright round lamp on the body: bezel, lens and a glowing core. */
function roundLamp(k, sh, kind, x, y, r, o = {}) {
  const M = k.M, dir = kind === 'front' ? 1 : -1, { p } = sh.on(kind, x, y), z = p[2] + dir * (o.out ?? 0.004), seg = detail.f < 1 ? 10 : 24;
  sym((q) => {
    const at = (g, mat, dz = 0) => { g.rotateX(Math.PI / 2 * dir); const m = k.mesh(g, mat); m.position.set(q * x, y, z + dir * dz); return m; };
    at(new THREE.CylinderGeometry(r, r * 1.02, 0.1, seg), o.bezel || M.chrome, -0.045);
    at(new THREE.CylinderGeometry(r * 0.86, r * 0.86, 0.004, seg), M.gloss, 0.006);
    at(new THREE.SphereGeometry(r * 0.82, seg, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.32, 1), o.mat || M.lamp, 0.006);
  });
}

/** Number plate at the back. */
function plate(k, sh, y, w = 0.42) { const { p, n } = sh.on('rear', 0, y); k.decal(w, w * 0.27, 0, y, p[2] - 0.012, k.M.plate, 'z', -1).rotation.x = Math.asin(Math.max(-0.5, Math.min(0.5, n[1]))); }

/** Exhaust pipes: polished outside, black inside. */
function pipes(k, list, z, r, len = 0.16, mat) {
  const seg = detail.f < 1 ? 8 : 18;
  for (const [x, y] of list) sym((q) => {
    if (x === 0 && q < 0) return;
    k.cyl(r, r, len, q * x, y, z + len / 2 + 0.03, mat || k.M.chrome, 'z', seg);
    const c = k.mesh(new THREE.CircleGeometry(r * 0.82, seg).rotateY(Math.PI), k.M.liner); c.position.set(q * x, y, z + 0.0285);
  });
}

/** Diffuser: a dark ramp with fins under the tail. */
function diffuser(k, z, y, w, o = {}) {
  const M = k.M, d = o.d ?? 0.4, h = o.h ?? 0.14, n = o.n ?? 6;
  k.box(w * 2, 0.02, d, 0, y + h * 0.5, z + d / 2 - 0.02, M.carbon, Math.atan2(h, d));
  k.box(w * 2, h * 0.9, 0.03, 0, y + h * 0.75, z + 0.05, M.trim);
  for (let i = 0; i <= n; i++) { const x = lerp(-w, w, i / n); k.mesh(sidePlate([[z - 0.02, y + h * 0.95], [z + d, y + 0.02], [z + d, y], [z + 0.04, y + 0.01], [z - 0.03, y + h * 0.35]], x, 0.012), M.carbon); }
}

/** Front splitter that follows the nose. */
function splitter(k, sh, y, o = {}) {
  const M = k.M, out = o.out ?? 0.06, pts = [], b = o.back ?? 0.45;
  for (let i = 0; i <= 12; i++) { const u = lerp(0, o.to ?? 0.9, i / 12), p = sh.at(u, 0.03), a = Math.min(1, u); pts.push([p[0] + out * a * 0.35, p[2] + out * (1 - a * 0.4)]); }
  const last = pts[pts.length - 1], poly = [...pts, [last[0] - 0.05, last[1] - b], [0, last[1] - b]];
  k.plate([...poly.slice(0, -1), ...poly.slice(1, -1).reverse().map(([x, z]) => [-x, z])], y, 0.018, o.mat || M.carbon, 0.003);
}

/** Rear wing on two stands with end plates. */
function wing(k, o) {
  const M = k.M, { span, chord, y, z } = o;
  k.mesh(blade({ span, chord, y, z, angle: o.angle ?? 0.14, thick: o.thick ?? 0.1, sweep: o.sweep, droop: o.droop, n: detail.f < 1 ? 4 : 14 }), o.mat || M.carbon);
  if (o.flap) k.mesh(blade({ span, chord: chord * 0.42, y: y + chord * 0.2, z: z - chord * 0.52, angle: 0.5, thick: 0.1, n: 4 }), o.mat || M.carbon);
  const e = o.end ?? [0.1, 0.12];
  if (e) sym((q) => k.mesh(sidePlate(rounded([[z + chord * 0.56, y + e[1] * 0.55], [z + chord * 0.62, y - e[0]], [z - chord * 0.62, y - e[0] * 0.8], [z - chord * 0.66, y + e[1]]], 0.03, 3), q * span / 2, 0.014), o.endMat || M.carbon));
  if (o.foot) sym((q) => k.mesh(sidePlate([[z + o.foot.z + 0.09, o.foot.y], [z + o.foot.z - 0.08, o.foot.y], [z - 0.05, y], [z + 0.07, y + 0.015]], q * o.foot.x, 0.02), o.foot.mat || M.carbon));
}

/** Curved windscreen of an open car, with its frame. */
function screen(k, sh, { z, w, h, rake = 0.5, wrap = 0.22, frame }) {
  const M = k.M, m = new Mesher(), n = detail.f < 1 ? 6 : 18, foot = [], top = [];
  const rows = Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n * 2 - 1, x = t * w, zz = z - wrap * t * t, y = sh.on('top', x, zz).p[1] - 0.012, hh = h * (1 - 0.16 * t * t), nx = 2 * wrap * t / w, l = Math.hypot(nx, rake, 1);
    foot.push([x, y + 0.012, zz]); top.push([x * 0.95, y + hh, zz - hh * rake]);
    return [0, 1].map((v) => ({ p: v ? top[i] : foot[i], n: [nx / l, rake / l, 1 / l] }));
  });
  m.grid(rows);
  k.mesh(m.geometry(), M.clear).castShadow = false;
  const mat = frame || M.chrome;
  k.tube([foot[0], top[0], ...top.slice(1, -1), top[n], foot[n]], 0.011, mat, 40, false, 6);
  k.tube(foot, 0.012, mat, 24, false, 6);
}

/** Square lamp cluster on the nose or tail: a dark box with bright segments inside. */
const poly = (x0, y0, x1, y1, r = 0.015) => rounded([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], r);
/** Glow of a tail lamp at (x, y). */
const halo = (k, sh, x, y, w = 0.5, h = 0.3) => { const z = sh.on('rear', Math.min(x, 0.6), y).p[2]; sym((q) => k.glow(q * x, y, z - 0.01, w, h, -1)); };

/** Racing number on both doors. */
function doorPlate(k, sh, z, y, w = 0.5, h = 0.3) {
  sym((q) => { const { p, n } = sh.on('side', z, y); const m = k.decal(w, h, q * (p[0] + 0.012), y, z, k.M.plate, 'x', q); m.rotation.z = q * Math.asin(n[1]) ; });
}

export const DESIGNS = {};

/* ------------------------------------------------ Retro 62 Roadster: open, round, chrome */
DESIGNS.classic = (k) => {
  const M = k.M; k.style = 'arcade';
  const c = coach(k, {
    nose: [1.93, 2.05, 2.09, 1.96], tail: [-1.9, -2.02, -2.08, -1.94], turn: [1.2, -1.32], n: [2.15, 2.3],
    sill: [[2.1, 0.3], [1.2, 0.2], [-1.2, 0.2], [-2.1, 0.33]],
    shoulder: [[2.1, 0.5], [1.17, 0.6], [0, 0.56], [-1.17, 0.64], [-2.1, 0.58]],
    crest: [[2.1, 0.6], [1.85, 0.74], [1.5, 0.84], [1.15, 0.865], [0.6, 0.82], [0, 0.775], [-0.5, 0.81], [-1.15, 0.89], [-1.6, 0.84], [-2.1, 0.66]],
    centre: [[2.1, 0.57], [1.8, 0.68], [1.3, 0.785], [0.7, 0.835], [0.2, 0.83], [-0.7, 0.8], [-1.2, 0.81], [-1.7, 0.74], [-2.1, 0.62]],
    wSill: [[2, 0.62], [1.17, 0.74], [0, 0.73], [-1.17, 0.75], [-2, 0.62]], wLow: [[2, 0.7], [1.17, 0.8], [0, 0.765], [-1.17, 0.82], [-2, 0.7]],
    wShoulder: [[2, 0.72], [1.17, 0.83], [0, 0.79], [-1.17, 0.855], [-2, 0.72]], wCrest: [[2, 0.56], [1.17, 0.64], [0, 0.69], [-1.17, 0.66], [-2, 0.55]], valley: 0.98, peak: 0.02,
    front: { z: 1.17, r: 0.325, w: 0.185, flare: 0.012 }, rear: { z: -1.17, r: 0.325, w: 0.19, flare: 0.014 },
    wheel: { style: 'wire', mat: M.chrome, rim: 0.66 }, door: [0.36, -0.46], doorTop: 0.012, chrome: true, handleAt: 0.4, skirtMat: M.chrome, skirt: 0.028, hood: [0.42, 1.72, 0.5, 0.36], boot: [-0.98, -1.75, 0.5, 0.4],
  });
  const b = c.body;
  // cockpit: leather rim, two seats, a wood wheel
  c.put('top', rounded([[-0.58, 0.26], [0.58, 0.26], [0.6, -0.5], [0.46, -0.82], [-0.46, -0.82], [-0.6, -0.5]], 0.14, 6), M.interior, { off: 0.008, rings: 6, mirror: false, edge: 0 });
  const rim = [[0.5, 0.24], [0.605, 0.05], [0.615, -0.4], [0.5, -0.76], [0.25, -0.85], [0, -0.86]].map(([x, z]) => { const { p } = b.on('top', x, z); return [x, p[1] + 0.016, z]; });
  k.tube([...rim, ...rim.slice(0, -1).reverse().map(([x, y, z]) => [-x, y, z])], 0.024, M.leather, 60, false, 8);
  sym((q) => {
    const back = k.mesh(cushion(0.2, 0.24, 0.07), M.leather); back.position.set(q * 0.3, 0.95, -0.62); back.rotation.x = -0.24;
    const seat = k.mesh(cushion(0.2, 0.06, 0.2), M.leather); seat.position.set(q * 0.3, 0.82, -0.38);
    const hoop = []; for (let i = 0; i <= 10; i++) { const a = i / 10 * Math.PI; hoop.push([q * 0.3 + Math.cos(a) * 0.17, 0.8 + Math.sin(a) * 0.38, -0.79 - Math.sin(a) * 0.05]); }
    k.tube(hoop, 0.016, M.chrome, 20, false, 8);
  });
  const d = k.mesh(cushion(0.54, 0.06, 0.09), M.leather); d.position.set(0, 0.85, 0.2);
  const w = k.mesh(new THREE.TorusGeometry(0.165, 0.012, 8, 28), M.wood); w.position.set(0.3, 0.97, 0.03); w.rotation.x = -0.4;
  for (const a of [0, 2.09, 4.19]) { const g = new THREE.BoxGeometry(0.02, 0.16, 0.006); g.translate(0, 0.08, 0); g.rotateZ(a); const m = k.mesh(g, M.chrome); m.position.copy(w.position); m.rotation.x = -0.4; }
  screen(k, b, { z: 0.42, w: 0.58, h: 0.29, rake: 0.55, wrap: 0.2 });
  // nose: oval mouth with chrome teeth, round lamps standing on the wings, bumper bars
  c.put('front', oval(0, 0.435, 0.31, 0.105, 30), M.chrome, { mirror: false, off: 0.012, edge: 0.02 });
  c.put('front', oval(0, 0.435, 0.285, 0.085, 30), M.grille, { mirror: false, off: 0.015, edge: 0 });
  if (detail.f === 1) for (let i = -5; i <= 5; i++) { const x = i * 0.047, h = 0.082 * Math.sqrt(1 - (x / 0.29) ** 2), z = b.on('front', x, 0.435).p[2]; k.box(0.01, h * 2, 0.012, x, 0.435, z + 0.017, M.chrome); }
  roundLamp(k, b, 'front', 0.535, 0.655, 0.098, { out: 0.03 });
  roundLamp(k, b, 'front', 0.44, 0.43, 0.036, { out: 0.01, mat: M.amber });
  c.line('front', [[0, 0.32], [0.3, 0.32], [0.55, 0.335]], 0.05, M.chrome, { off: 0.03, thick: 0.02 });
  c.line('rear', [[0, 0.4], [0.3, 0.4], [0.55, 0.41]], 0.05, M.chrome, { off: 0.03, thick: 0.02 });
  // side: three gills, a chrome waist line
  if (detail.f === 1) for (const i of [0, 1, 2]) c.put('side', poly(0.66 - i * 0.05, 0.5, 0.685 - i * 0.05, 0.64, 0.01), M.grille, { off: 0.003, rings: 2 });
  c.band('top', [[0, 0.5], [0, 1.88]], 0.2, M.accent, { mirror: false });
  c.band('top', [[0, -0.92], [0, -1.9]], 0.2, M.accent, { mirror: false });
  roundLamp(k, b, 'rear', 0.5, 0.6, 0.062, { mat: M.tail, out: 0.012 }); halo(k, b, 0.5, 0.6, 0.36, 0.3);
  roundLamp(k, b, 'rear', 0.36, 0.585, 0.034, { mat: M.amber, out: 0.008 });
  plate(k, b, 0.52, 0.34);
  pipes(k, [[0.32, 0.29]], -2.02, 0.03, 0.3);
  sym((q) => { const p = k.mesh(cushion(0.07, 0.05, 0.05), M.chrome); p.position.set(q * 0.66, 1.0, 0.36); k.tube([[q * 0.66, 0.84, 0.38], [q * 0.66, 0.98, 0.37]], 0.009, M.chrome, 4, false, 6); });
};

/* ------------------------------------------------ Raiden RZ: soft 90s twin-turbo with a hoop wing */
DESIGNS.raiden = (k) => {
  const M = k.M; k.style = 'arcade';
  const c = coach(k, {
    nose: [2.14, 2.25, 2.27, 2.1], tail: [-2.1, -2.22, -2.24, -2.16], turn: [1.38, -1.6], n: [2.3, 2.9],
    sill: [[2.2, 0.17], [1.3, 0.17], [-1.3, 0.19], [-2.2, 0.27]],
    shoulder: [[2.3, 0.42], [1.8, 0.52], [1.32, 0.6], [0.4, 0.6], [-0.6, 0.66], [-1.3, 0.72], [-2.2, 0.72]],
    crest: [[2.3, 0.5], [2.0, 0.63], [1.65, 0.74], [1.3, 0.8], [0.8, 0.815], [0.2, 0.835], [-0.5, 0.875], [-1.3, 0.96], [-1.8, 0.95], [-2.2, 0.88]],
    centre: [[2.3, 0.49], [2.0, 0.585], [1.5, 0.695], [1.0, 0.79], [0.6, 0.83], [-1.4, 0.9], [-1.9, 0.92], [-2.2, 0.88]],
    wSill: [[2.2, 0.78], [1.3, 0.86], [0, 0.84], [-1.3, 0.88], [-2.2, 0.76]], wLow: [[2.2, 0.82], [1.3, 0.9], [0, 0.875], [-1.3, 0.93], [-2.2, 0.82]],
    wShoulder: [[2.2, 0.82], [1.3, 0.915], [0, 0.885], [-1.3, 0.955], [-2.2, 0.84]], wCrest: [[2.2, 0.66], [1.3, 0.76], [0.2, 0.74], [-1.3, 0.79], [-2.2, 0.7]],
    front: { z: 1.32, r: 0.335, w: 0.24, flare: 0.02 }, rear: { z: -1.28, r: 0.345, w: 0.28, flare: 0.025 },
    wheel: { style: 'star', mat: M.alu, caliper: M.caliperRed, rim: 0.76, dish: 0.03 }, door: [0.72, -0.5], hood: [0.98, 1.95, 0.6, 0.46], boot: [-1.72, -2.12, 0.62, 0.58],
    cabin: { foot: 1.02, head: 0.2, roofEnd: -0.6, back: -1.72, belt: [[1.0, 0.81], [0.2, 0.86], [-0.7, 0.92], [-1.7, 0.95]], roof: [[0.3, 1.245], [-0.2, 1.27], [-0.8, 1.235]], wBelt: [[1.0, 0.72], [0.1, 0.77], [-0.8, 0.735], [-1.7, 0.6]], wRoof: 0.545, win: [[1.035, 1.07], [1.66, 1.88, 1.4]], rearGlass: [2.24, 2.2], cf: [0.5, 0.26], cr: [0.5, 0.3], pillars: [[[1.46, 1.5], 0.018]] },
  });
  const b = c.body;
  // big swept lamps with three projectors, wide mouth, side ducts
  c.put('front', rounded([[0.4, 0.52], [0.66, 0.53], [0.8, 0.6], [0.77, 0.67], [0.5, 0.605]], 0.035), M.lens, { off: 0.004 });
  for (const [x, y, r] of [[0.49, 0.557, 0.03], [0.595, 0.577, 0.034], [0.705, 0.608, 0.032]]) roundLamp(k, b, 'front', x, y, r, { bezel: M.alu, out: 0.006 });
  c.put('front', rounded([[-0.42, 0.24], [0.42, 0.24], [0.47, 0.35], [0.3, 0.4], [-0.3, 0.4], [-0.47, 0.35]], 0.05), M.grille, { mirror: false });
  c.put('front', rounded([[0.55, 0.25], [0.78, 0.27], [0.8, 0.38], [0.6, 0.37]], 0.03), M.grille);
  c.put('front', oval(0.67, 0.32, 0.05, 0.035), M.lamp, { off: 0.012, rings: 2 });
  splitter(k, b, 0.13, { out: 0.02 });
  // four round lamps each side in a dark bezel
  c.put('rear', rounded([[0.26, 0.62], [0.78, 0.62], [0.8, 0.8], [0.28, 0.8]], 0.08), M.gloss, { off: 0.004 });
  for (const [x, r] of [[0.36, 0.055], [0.51, 0.066], [0.68, 0.072]]) roundLamp(k, b, 'rear', x, 0.71, r, { mat: M.tail, bezel: M.gunmetal, out: 0.008 });
  halo(k, b, 0.55, 0.71, 0.8, 0.4);
  plate(k, b, 0.52); c.put('rear', poly(-0.62, 0.27, 0.62, 0.37, 0.03), M.trim, { mirror: false });
  pipes(k, [[0.5, 0.29]], -2.24, 0.062);
  // hoop wing
  const y = 1.24, z = -1.98, mat = M.paint;
  k.mesh(blade({ span: 1.44, chord: 0.27, y, z, angle: 0.08, thick: 0.13, droop: 0.05, sweep: -0.03 }), mat);
  sym((q) => k.mesh(sidePlate(rounded([[z + 0.16, 0.92], [z - 0.12, 0.91], [z - 0.15, y - 0.04], [z + 0.12, y - 0.045]], 0.04, 4), q * 0.7, 0.05), mat));
};

/* ------------------------------------------------ Thunder V8: a 60s fastback */
DESIGNS.muscle = (k) => {
  const M = k.M; k.style = 'arcade';
  const c = coach(k, {
    nose: [2.16, 2.26, 2.33, 2.31], tail: [-2.2, -2.3, -2.32, -2.24], turn: [2.0, -1.96], n: [3.6, 3.4],
    sill: [[2.3, 0.28], [1.3, 0.21], [-1.3, 0.22], [-2.3, 0.33]],
    shoulder: [[2.3, 0.68], [1.4, 0.7], [0.4, 0.68], [-0.6, 0.72], [-1.3, 0.78], [-2.3, 0.76]],
    crest: [[2.3, 0.86], [1.4, 0.905], [0.6, 0.9], [0, 0.89], [-0.7, 0.93], [-1.3, 0.985], [-1.9, 0.965], [-2.3, 0.94]],
    centre: [[2.3, 0.85], [1.4, 0.91], [0.7, 0.945], [-1.5, 0.95], [-2.3, 0.93]],
    wSill: [[2.2, 0.8], [1.3, 0.85], [-1.3, 0.87], [-2.2, 0.8]], wLow: [[2.2, 0.86], [1.3, 0.905], [0, 0.875], [-1.3, 0.93], [-2.2, 0.86]],
    wShoulder: [[2.2, 0.885], [1.3, 0.93], [0, 0.9], [-1.3, 0.955], [-2.2, 0.89]], wCrest: [[2.2, 0.8], [1.3, 0.83], [0, 0.79], [-1.3, 0.83], [-2.2, 0.8]], crease: 1.2, valley: 0.9,
    front: { z: 1.36, r: 0.345, w: 0.24, flare: 0.014, spread: 0.06 }, rear: { z: -1.3, r: 0.355, w: 0.28, flare: 0.018, spread: 0.07 },
    wheel: { style: 'five', mat: M.alu, rim: 0.68, dish: 0.05, cap: M.chrome, lip: M.chrome }, door: [0.66, -0.52], chrome: true, skirtMat: M.chrome, skirt: 0.03, hood: [0.82, 2.18, 0.66, 0.66], boot: [-1.72, -2.2, 0.62, 0.62],
    dents: [{ z0: -0.86, z1: -0.66, y0: 0.5, y1: 0.72, depth: 0.06, s: 0.045 }],
    cabin: { foot: 0.86, head: 0.2, roofEnd: -0.55, back: -1.78, belt: [[0.8, 0.92], [0, 0.915], [-0.8, 0.95], [-1.8, 0.985]], roof: [[0.3, 1.31], [-0.2, 1.335], [-0.8, 1.29]], wBelt: [[0.8, 0.74], [0, 0.775], [-0.9, 0.745], [-1.8, 0.63]], wRoof: 0.565, win: [[1.03, 1.05], [1.42, 1.58]], rearGlass: [2.2, 2.14], cf: [0.36, 0.22], cr: [0.4, 0.3], n: [3.6, 3.4], trim: M.leather },
  });
  const b = c.body;
  // full-width dark mouth with round lamps in it, chrome surround and bumper
  c.put('front', poly(-0.78, 0.545, 0.78, 0.785, 0.05), M.chrome, { mirror: false, off: 0.004 });
  c.put('front', poly(-0.76, 0.56, 0.76, 0.77, 0.045), M.grille, { mirror: false, off: 0.008, edge: 0 });
  if (detail.f === 1) for (let i = 0; i < 4; i++) c.line('front', [[0, 0.595 + i * 0.047], [0.44, 0.595 + i * 0.047]], 0.006, M.gunmetal, { off: 0.013 });
  roundLamp(k, b, 'front', 0.63, 0.665, 0.095, { out: 0.016 }); roundLamp(k, b, 'front', 0.36, 0.665, 0.05, { out: 0.016 });
  c.line('front', [[0, 0.44], [0.5, 0.44], [0.84, 0.45]], 0.075, M.chrome, { off: 0.035, thick: 0.025 });
  c.line('rear', [[0, 0.46], [0.5, 0.46], [0.84, 0.47]], 0.075, M.chrome, { off: 0.03, thick: 0.025 });
  c.put('front', poly(0.5, 0.31, 0.68, 0.365, 0.02), M.amber, { off: 0.006 });
  // side scoop, quarter louvres, stripes, bonnet scoop
  c.put('side', rounded([[-0.84, 0.54], [-0.69, 0.53], [-0.7, 0.69], [-0.82, 0.68]], 0.02), M.grille, { off: 0.003 });
  sym((q) => { for (const i of [0, 1, 2]) { const z = -0.76 - i * 0.07, e = k.cabin3d.on('side', z, 1.1), m = k.box(0.012, 0.13 - i * 0.02, 0.022, q * (e.p[0] + 0.003), 1.1 - i * 0.008, z, M.gloss); m.rotation.z = q * Math.asin(e.n[1]); } });
  sym((q) => { for (const [z0, z1] of [[0.92, 2.27], [-1.86, -2.17]]) k.mesh(band(b, 'top', [[q * 0.2, z0], [q * 0.2, z1]], 0.19, { mirror: false }), M.accent); k.mesh(band(k.cabin3d, 'top', [[q * 0.2, 0.13], [q * 0.2, -0.56]], 0.19, { mirror: false }), M.accent); });
  scoop(k, b, { z0: 0.9, z1: 1.5, w: 0.25, h: 0.075 });
  // tail: three upright lamps each side
  c.put('rear', poly(-0.8, 0.6, 0.8, 0.86, 0.04), M.gloss, { mirror: false, off: 0.004 });
  for (const x of [0.36, 0.5, 0.64]) c.put('rear', poly(x, 0.63, x + 0.105, 0.83, 0.02), M.tail, { off: 0.012, dome: 0.006 });
  halo(k, b, 0.56, 0.73, 0.8, 0.45); plate(k, b, 0.72, 0.36);
  k.mesh(blade({ span: 1.62, chord: 0.17, y: 0.965, z: -2.23, angle: 0.3, thick: 0.16, sweep: -0.05, droop: 0.02 }), M.paint);
  pipes(k, [[0.5, 0.31]], -2.29, 0.045, 0.3);
};

/** Bonnet scoop facing forward (or a raised bulge with no mouth). */
function scoop(k, sh, { z0, z1, w, h, mat, mouth = true, x = 0 }) {
  const M = k.M, m = new Mesher(), n = 10, rows = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, z = lerp(z0, z1, t), rise = h * Math.sin(Math.min(1, t * 1.25) * Math.PI / 2), row = [];
    for (let j = -6; j <= 6; j++) { const a = j / 6, e = sh.on('top', x + a * w, z), f = Math.pow(1 - Math.pow(Math.abs(a), 4), 0.6); row.push([x + a * w * (0.94 + 0.06 * t), e.p[1] + rise * f - 0.002, z]); }
    rows.push(row);
  }
  const N = (i, j) => { const a = rows[Math.max(0, i - 1)][j], b = rows[Math.min(n, i + 1)][j], c = rows[i][Math.max(0, j - 1)], d = rows[i][Math.min(12, j + 1)], u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - c[0], d[1] - c[1], d[2] - c[2]], r = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...r) || 1; return r.map((q) => q / l); };
  m.grid(rows.map((r, i) => r.map((p, j) => ({ p, n: N(i, j) }))));
  k.mesh(m.geometry(), mat || M.paint);
  if (mouth) { const r = rows[n], g = new Mesher(), nn = [0, 0, 1]; g.grid(r.map((p) => [{ p: [p[0], sh.on('top', p[0], p[2]).p[1] - 0.01, p[2] - 0.004], n: nn }, { p: [p[0], p[1] - 0.006, p[2] - 0.004], n: nn }])); k.mesh(g.geometry(), M.grille); }
}

/* ------------------------------------------------ Hornet SS: a modern V8 coupe with an angry face */
DESIGNS.pony = (k) => {
  const M = k.M; k.style = 'arcade';
  const c = coach(k, {
    nose: [2.24, 2.36, 2.38, 2.26], tail: [-2.22, -2.34, -2.38, -2.3], turn: [1.7, -1.8], n: [3, 3.4],
    sill: [[2.3, 0.17], [1.4, 0.18], [-1.4, 0.2], [-2.3, 0.28]],
    shoulder: [[2.4, 0.6], [1.9, 0.68], [1.4, 0.72], [0.4, 0.7], [-0.6, 0.76], [-1.4, 0.83], [-2.3, 0.82]],
    crest: [[2.4, 0.78], [1.9, 0.875], [1.4, 0.925], [0.8, 0.915], [0.1, 0.93], [-0.6, 0.975], [-1.4, 1.055], [-1.9, 1.045], [-2.35, 1.02]],
    centre: [[2.4, 0.77], [1.9, 0.86], [1.3, 0.93], [0.8, 0.965], [-1.5, 1.0], [-2.3, 1.02]],
    wSill: [[2.3, 0.84], [1.4, 0.89], [0, 0.88], [-1.4, 0.92], [-2.3, 0.84]], wLow: [[2.3, 0.89], [1.4, 0.945], [0, 0.905], [-1.4, 0.975], [-2.3, 0.9]],
    wShoulder: [[2.3, 0.89], [1.4, 0.965], [0, 0.93], [-1.4, 1.0], [-2.3, 0.91]], wCrest: [[2.3, 0.78], [1.4, 0.82], [0, 0.79], [-1.4, 0.84], [-2.3, 0.8]], crease: 1.3,
    front: { z: 1.4, r: 0.365, w: 0.27, flare: 0.024, spread: 0.08 }, rear: { z: -1.41, r: 0.37, w: 0.31, flare: 0.03, spread: 0.09 },
    wheel: { style: 'twin5', mat: M.gunmetal, caliper: M.caliperRed, rim: 0.79 }, door: [0.72, -0.56], hood: [0.98, 2.1, 0.68, 0.62], boot: [-1.7, -2.24, 0.66, 0.64],
    cabin: { foot: 1.0, head: 0.24, roofEnd: -0.62, back: -1.66, belt: [[1.0, 0.95], [0, 0.965], [-0.8, 1.01], [-1.7, 1.055]], roof: [[0.3, 1.33], [-0.2, 1.355], [-0.8, 1.32]], wBelt: [[1.0, 0.76], [0.1, 0.8], [-0.9, 0.765], [-1.7, 0.63]], wRoof: 0.59, win: [[1.035, 1.06], [1.56, 1.84, 1.3]], rearGlass: [2.24, 2.2], cf: [0.46, 0.25], cr: [0.45, 0.3], pillars: [[[1.42, 1.46], 0.02]], n: [3.4, 3.4] },
  });
  const b = c.body;
  // black band with thin lamps, deep lower mouth
  c.put('front', rounded([[-0.82, 0.6], [0.82, 0.6], [0.84, 0.72], [0.5, 0.735], [-0.5, 0.735], [-0.84, 0.72]], 0.04), M.gloss, { mirror: false, off: 0.004 });
  c.put('front', rounded([[0.46, 0.64], [0.8, 0.645], [0.8, 0.7], [0.5, 0.7]], 0.02), M.lens, { off: 0.009 });
  c.line('front', [[0.47, 0.648], [0.79, 0.652]], 0.014, M.drl, { off: 0.015 }); for (const x of [0.58, 0.7]) c.put('front', oval(x, 0.68, 0.032, 0.016, 14), M.lamp, { off: 0.016, rings: 2 });
  c.put('front', rounded([[-0.6, 0.24], [0.6, 0.24], [0.68, 0.5], [0.52, 0.55], [-0.52, 0.55], [-0.68, 0.5]], 0.05), M.grille, { mirror: false });
  if (detail.f === 1) for (let i = 0; i < 5; i++) c.line('front', [[0, 0.29 + i * 0.052], [0.6, 0.29 + i * 0.052]], 0.008, M.gunmetal, { off: 0.01 });
  c.put('front', rounded([[0.74, 0.27], [0.86, 0.29], [0.87, 0.5], [0.77, 0.48]], 0.025), M.grille);
  splitter(k, b, 0.13, { out: 0.045 });
  sym((q) => { for (const [z0, z1] of [[1.06, 2.3], [-1.76, -2.24]]) k.mesh(band(b, 'top', [[q * 0.22, z0], [q * 0.2, z1]], 0.2, { mirror: false }), M.accent); k.mesh(band(k.cabin3d, 'top', [[q * 0.215, 0.17], [q * 0.215, -0.62]], 0.2, { mirror: false }), M.accent); });
  c.put('top', rounded([[0.44, 1.35], [0.6, 1.3], [0.6, 1.6], [0.46, 1.62]], 0.03), M.grille, { off: 0.004 });
  scoop(k, b, { z0: 0.98, z1: 1.95, w: 0.4, h: 0.035, mouth: false });
  // four square lamps, diffuser, quad pipes, lip spoiler
  c.put('rear', poly(-0.84, 0.72, 0.84, 0.88, 0.05), M.gloss, { mirror: false, off: 0.004 });
  for (const x of [0.4, 0.62]) c.put('rear', poly(x, 0.745, x + 0.19, 0.855, 0.025), M.tail, { off: 0.011, dome: 0.004 });
  halo(k, b, 0.6, 0.8, 0.85, 0.4); plate(k, b, 0.58);
  c.put('rear', poly(-0.72, 0.3, 0.72, 0.42, 0.04), M.trim, { mirror: false }); pipes(k, [[0.48, 0.34], [0.62, 0.34]], -2.37, 0.045);
  k.mesh(blade({ span: 1.6, chord: 0.24, y: 1.085, z: -2.2, angle: 0.24, thick: 0.12, droop: 0.02, sweep: -0.06 }), M.gloss);
};

/* ------------------------------------------------ Gravel King: a hot hatch in rally trim */
DESIGNS.rally = (k) => {
  const M = k.M; k.style = 'arcade';
  const c = coach(k, {
    nose: [1.94, 2.06, 2.08, 1.96], tail: [-1.92, -1.98, -2.0, -1.96], turn: [1.4, -1.6], n: [3, 4],
    sill: [[2.1, 0.3], [1.3, 0.28], [-1.3, 0.28], [-2, 0.36]],
    shoulder: [[2.1, 0.62], [1.6, 0.72], [1.3, 0.76], [0, 0.78], [-1.3, 0.84], [-2, 0.86]],
    crest: [[2.1, 0.82], [1.7, 0.93], [1.3, 0.985], [0.7, 0.99], [0, 1.0], [-1.3, 1.06], [-2, 1.05]],
    centre: [[2.1, 0.81], [1.7, 0.9], [1.2, 0.98], [0.8, 1.02], [-2, 1.05]],
    wSill: [[2, 0.78], [1.3, 0.84], [0, 0.82], [-1.3, 0.86], [-2, 0.8]], wLow: [[2, 0.84], [1.3, 0.89], [0, 0.855], [-1.3, 0.91], [-2, 0.86]],
    wShoulder: [[2, 0.84], [1.3, 0.9], [0, 0.87], [-1.3, 0.92], [-2, 0.87]], wCrest: [[2, 0.72], [1.3, 0.79], [0, 0.78], [-1.3, 0.8], [-2, 0.79]], crease: 1.1,
    front: { z: 1.29, r: 0.35, w: 0.22, flare: 0.075, spread: 0.075, gap: 0.075 }, rear: { z: -1.29, r: 0.35, w: 0.22, flare: 0.08, spread: 0.08, gap: 0.075 },
    wheel: { style: 'eight', mat: M.whiteRim, caliper: M.caliperRed, rim: 0.66, dish: 0.015 }, door: [0.68, -0.42], hood: [1.0, 1.85, 0.62, 0.55], skirt: 0.06,
    cabin: { foot: 1.06, head: 0.32, roofEnd: -1.5, back: -1.92, belt: [[1.0, 1.0], [0, 1.02], [-1.0, 1.06], [-1.9, 1.1]], roof: [[0.4, 1.425], [-0.2, 1.46], [-1.0, 1.44], [-1.6, 1.4]], wBelt: [[1, 0.76], [0, 0.785], [-1, 0.775], [-1.9, 0.68]], wRoof: [[0.3, 0.6], [-0.8, 0.61], [-1.6, 0.56]], win: [[1.035, 1.06], [1.86, 1.86]], rearGlass: [2.28, 2.24], cf: [0.42, 0.24], cr: [0.3, 0.24], pillars: [[[1.44, 1.46], 0.024], [[1.74, 1.76], 0.02]], n: [3.4, 4] },
  });
  const b = c.body, cab = k.cabin3d;
  // livery: a sweep over the rear flank, contrast roof, start numbers
  c.put('side', rounded([[-0.52, 0.36], [-0.76, 0.36], [-0.42, 0.98], [0.06, 0.98]], 0.01), M.accent, { off: 0.005 });
  c.put('side', rounded([[-0.38, 0.36], [-0.48, 0.36], [0.12, 0.98], [0.22, 0.98]], 0.004), M.accent2, { off: 0.005 });
  k.mesh(panel(cab, 'top', rounded([[-0.52, 0.24], [0.52, 0.24], [0.54, -1.5], [-0.54, -1.5]], 0.1), { off: 0.004, mirror: false, rings: 6 }), M.accent);
  doorPlate(k, b, 0.35, 0.68, 0.42, 0.26);
  sym((q) => k.mesh(band(b, 'top', [[q * 0.18, 1.1], [q * 0.18, 1.98]], 0.16, { mirror: false }), M.accent));
  // face: angular lamps, stacked grilles, a pod of four spots
  c.put('front', rounded([[0.46, 0.66], [0.8, 0.7], [0.8, 0.79], [0.54, 0.76]], 0.025), M.lens, { off: 0.004 });
  c.line('front', [[0.48, 0.675], [0.78, 0.712]], 0.014, M.drl, { off: 0.01 }); for (const x of [0.6, 0.71]) c.put('front', oval(x, 0.735 + (x - 0.6) * 0.1, 0.034, 0.022, 14), M.lamp, { off: 0.011, rings: 2 });
  c.put('front', rounded([[-0.4, 0.64], [0.4, 0.64], [0.44, 0.74], [-0.44, 0.74]], 0.03), M.grille, { mirror: false });
  c.put('front', rounded([[-0.56, 0.34], [0.56, 0.34], [0.64, 0.56], [-0.64, 0.56]], 0.05), M.grille, { mirror: false });
  splitter(k, b, 0.25, { out: 0.05 });
  const lz = 1.93; k.tube([[-0.6, 0.86, lz - 0.02], [0.6, 0.86, lz - 0.02]], 0.016, M.gloss, 4);
  for (const x of [0.17, 0.48]) sym((q) => { const m = k.cyl(0.115, 0.09, 0.12, q * x, 0.95, lz, M.gloss, 'z', 20); m.rotation.x = 0; k.cyl(0.105, 0.105, 0.01, q * x, 0.95, lz + 0.062, M.chrome, 'z', 20); k.mesh(new THREE.SphereGeometry(0.095, 18, 6, 0, 6.2832, 0, 1.5708).scale(1, 0.25, 1).rotateX(Math.PI / 2), M.lamp).position.set(q * x, 0.95, lz + 0.066); });
  // roof scoop, wing, flaps, tail
  scoop(k, cab, { z0: -0.42, z1: 0.0, w: 0.2, h: 0.085, mat: M.paint });
  wing(k, { span: 1.66, chord: 0.36, y: 1.53, z: -1.98, mat: M.paint, end: [0.18, 0.08], foot: { x: 0.45, y: 1.36, z: 0.32 }, flap: true });
  sym((q) => { for (const z of [1.29, -1.29]) { const m = k.box(0.24, 0.34, 0.012, q * 0.83, 0.25, z - 0.46, M.caliperRed, 0.08); m.castShadow = true; } });
  c.put('rear', rounded([[0.56, 0.86], [0.84, 0.85], [0.84, 1.0], [0.62, 1.0]], 0.03), M.tail, { off: 0.008, dome: 0.006 }); halo(k, b, 0.7, 0.93, 0.6, 0.36);
  c.put('rear', poly(-0.74, 0.42, 0.74, 0.58, 0.05), M.trim, { mirror: false }); plate(k, b, 0.76); pipes(k, [[0.42, 0.44]], -2.03, 0.055);
};

/* ------------------------------------------------ Group B Legend: all right angles and wings */
DESIGNS.groupb = (k) => {
  const M = k.M; k.style = 'arcade';
  const c = coach(k, {
    nose: [2.0, 2.06, 2.08, 2.02], tail: [-1.98, -2.04, -2.06, -2.02], turn: [1.86, -1.84], n: [4.5, 5],
    sill: [[2.1, 0.24], [0, 0.24], [-2, 0.32]],
    shoulder: [[2.1, 0.7], [1.2, 0.74], [0, 0.76], [-1.2, 0.78], [-2, 0.78]],
    crest: [[2.1, 0.86], [1.2, 0.94], [0.6, 0.965], [0, 0.975], [-1.2, 1.0], [-2, 1.0]],
    centre: [[2.1, 0.86], [1.2, 0.95], [0.7, 0.99], [-2, 1.0]],
    wSill: 0.8, wLow: [[2, 0.82], [0, 0.82], [-2, 0.83]], wShoulder: [[2, 0.835], [0, 0.84], [-2, 0.84]], wCrest: [[2, 0.76], [0, 0.785], [-2, 0.78]], crease: 2, valley: 0.6, peak: 0.02,
    front: { z: 1.2, r: 0.345, w: 0.26, flare: 0.12, spread: 0.085, gap: 0.055 }, rear: { z: -1.1, r: 0.345, w: 0.27, flare: 0.125, spread: 0.09, gap: 0.055 },
    wheel: { style: 'six', mat: M.whiteRim, caliper: M.caliperRed, rim: 0.7, dish: 0.03 }, door: [0.6, -0.5], hood: [0.9, 1.94, 0.68, 0.68], skirt: 0.07,
    cabin: { foot: 0.84, head: 0.18, roofEnd: -0.98, back: -1.6, belt: [[0.8, 0.98], [-0.8, 1.0], [-1.6, 1.02]], roof: [[0.3, 1.34], [-0.3, 1.36], [-1.1, 1.34]], wBelt: [[0.8, 0.76], [-0.8, 0.765], [-1.6, 0.72]], wRoof: 0.62, win: [[1.03, 1.04], [1.8, 1.82]], rearGlass: [2.2, 2.2], cf: [0.24, 0.16], cr: [0.26, 0.18], pillars: [[[1.5, 1.52], 0.025]], n: [5, 5], bulge: 0.012 },
  });
  const b = c.body, cab = k.cabin3d;
  // stripes along the flanks, bold numbers, bonnet vents
  for (const [y, h, m] of [[0.5, 0.05, M.accent], [0.555, 0.035, M.gloss], [0.6, 0.03, M.accent2]]) for (const [z0, z1] of [[0.72, -0.63]]) c.band('side', [[z0, y], [z1, y]], h, m, { across: 2 });
  doorPlate(k, b, 0.06, 0.78, 0.46, 0.26);
  c.put('top', rounded([[0.14, 1.2], [0.46, 1.2], [0.46, 1.52], [0.14, 1.52]], 0.02), M.grille); if (detail.f === 1) for (let i = 0; i < 5; i++) c.line('top', [[0.15, 1.24 + i * 0.06], [0.45, 1.24 + i * 0.06]], 0.024, M.paint, { off: 0.012 });
  c.band('top', [[0, 0.9], [0, 1.95]], 0.2, M.accent, { mirror: false });
  k.mesh(band(cab, 'top', [[0, 0.1], [0, -0.98]], 0.2, { mirror: false }), M.accent);
  // face: four square lamps, slatted grille, a deep bib
  c.put('front', poly(-0.78, 0.6, 0.78, 0.79, 0.03), M.gloss, { mirror: false });
  for (const x of [0.37, 0.57]) c.put('front', poly(x, 0.625, x + 0.18, 0.765, 0.02), M.lamp, { off: 0.012, dome: 0.004 });
  if (detail.f === 1) for (let i = 0; i < 4; i++) c.line('front', [[0, 0.635 + i * 0.04], [0.33, 0.635 + i * 0.04]], 0.008, M.gunmetal, { off: 0.01 });
  c.put('front', poly(-0.66, 0.3, 0.66, 0.5, 0.04), M.grille, { mirror: false }); c.put('front', poly(0.3, 0.33, 0.56, 0.47, 0.03), M.amber, { off: 0.01 });
  splitter(k, b, 0.17, { out: 0.12 });
  sym((q) => { k.mesh(sidePlate(rounded([[1.72, 0.17], [2.2, 0.17], [2.14, 0.34], [1.8, 0.4]], 0.02), q * 0.86, 0.02), M.paint); for (const z of [1.2, -1.1]) k.box(0.27, 0.3, 0.012, q * 0.82, 0.24, z - 0.45, M.trim, 0.06); });
  // the wing that made the class famous
  k.mesh(blade({ span: 1.78, chord: 0.46, y: 1.3, z: -2.0, angle: 0.2, thick: 0.1 }), M.paint);
  sym((q) => { k.mesh(sidePlate(rounded([[-1.62, 1.02], [-2.2, 1.06], [-2.32, 1.42], [-1.72, 1.34]], 0.04), q * 0.89, 0.022), M.paint); k.mesh(sidePlate([[-1.7, 0.98], [-1.9, 0.98], [-2.04, 1.28], [-1.86, 1.28]], q * 0.4, 0.022), M.gloss); });
  c.put('rear', poly(-0.8, 0.7, 0.8, 0.87, 0.03), M.gloss, { mirror: false }); c.put('rear', poly(0.34, 0.72, 0.78, 0.85, 0.02), M.tail, { off: 0.012, dome: 0.003 }); halo(k, b, 0.58, 0.785, 0.85, 0.4);
  plate(k, b, 0.6); c.put('rear', poly(-0.72, 0.36, 0.72, 0.5, 0.04), M.trim, { mirror: false }); pipes(k, [[0.46, 0.4]], -2.1, 0.06);
};

/* ------------------------------------------------ Mamba GTS: endless bonnet, side pipes */
DESIGNS.mamba = (k) => {
  const M = k.M; k.style = 'arcade';
  const c = coach(k, {
    nose: [2.12, 2.24, 2.25, 2.06], tail: [-2.06, -2.18, -2.22, -2.12], turn: [1.3, -1.6], n: [2.3, 2.7],
    sill: [[2.2, 0.17], [1.3, 0.17], [-1.2, 0.19], [-2.2, 0.27]],
    shoulder: [[2.25, 0.42], [1.8, 0.54], [1.3, 0.62], [0.3, 0.6], [-0.5, 0.65], [-1.2, 0.74], [-2.2, 0.74]],
    crest: [[2.25, 0.5], [1.95, 0.65], [1.6, 0.78], [1.25, 0.83], [0.7, 0.8], [0, 0.79], [-0.5, 0.84], [-1.2, 0.955], [-1.7, 0.94], [-2.2, 0.87]],
    centre: [[2.25, 0.49], [1.9, 0.62], [1.4, 0.755], [0.8, 0.83], [0.4, 0.85], [-1.4, 0.88], [-2.2, 0.87]],
    wSill: [[2.2, 0.8], [1.25, 0.88], [0, 0.86], [-1.2, 0.9], [-2.2, 0.78]], wLow: [[2.2, 0.84], [1.25, 0.94], [0, 0.86], [-1.2, 0.97], [-2.2, 0.84]],
    wShoulder: [[2.2, 0.83], [1.25, 0.955], [0, 0.875], [-1.2, 1.0], [-2.2, 0.85]], wCrest: [[2.2, 0.64], [1.25, 0.74], [0, 0.74], [-1.2, 0.8], [-2.2, 0.7]], valley: 0.95,
    front: { z: 1.24, r: 0.345, w: 0.27, flare: 0.02 }, rear: { z: -1.2, r: 0.355, w: 0.33, flare: 0.025 },
    wheel: { style: 'five', mat: M.alu, caliper: M.caliperBlack, rim: 0.77, dish: 0.05 }, door: [0.32, -0.62], hood: [0.62, 1.85, 0.6, 0.42], boot: [-1.62, -2.08, 0.6, 0.56], skirt: null,
    dents: [{ z0: 0.4, z1: 0.76, y0: 0.42, y1: 0.68, depth: 0.05, s: 0.06 }],
    cabin: { foot: 0.6, head: -0.14, roofEnd: -0.72, back: -1.7, belt: [[0.6, 0.835], [-0.2, 0.86], [-0.9, 0.91], [-1.7, 0.94]], roof: [[0, 1.185], [-0.4, 1.205], [-0.9, 1.175]], wBelt: [[0.6, 0.7], [-0.2, 0.745], [-1, 0.7], [-1.7, 0.56]], wRoof: 0.52, win: [[1.04, 1.07], [1.5, 1.76, 1.3]], rearGlass: [2.24, 2.2], cf: [0.46, 0.25], cr: [0.5, 0.3], bubble: 0.022 },
  });
  const b = c.body;
  c.put('front', rounded([[0.46, 0.56], [0.7, 0.6], [0.79, 0.7], [0.7, 0.71], [0.52, 0.645]], 0.035), M.lens, { off: 0.004 });
  for (const [x, y] of [[0.57, 0.612], [0.68, 0.655]]) roundLamp(k, b, 'front', x, y, 0.036, { bezel: M.alu, out: 0.008 });
  c.put('front', rounded([[-0.4, 0.25], [0.4, 0.25], [0.46, 0.36], [0.24, 0.42], [-0.24, 0.42], [-0.46, 0.36]], 0.05), M.grille, { mirror: false });
  c.line('front', [[0, 0.265], [0, 0.41]], 0.02, M.paint, { off: 0.02, mirror: false }); c.line('front', [[0, 0.33], [0.42, 0.33]], 0.02, M.paint, { off: 0.02 });
  c.put('front', oval(0.67, 0.34, 0.06, 0.045), M.gloss, { off: 0.004 }); c.put('front', oval(0.67, 0.34, 0.044, 0.032), M.lamp, { off: 0.012, rings: 2 });
  splitter(k, b, 0.125, { out: 0.025 });
  // stripes over everything, bonnet louvres, gills, pipes along the sills
  sym((q) => { for (const [z0, z1] of [[0.66, 2.12], [-1.78, -2.14]]) k.mesh(band(b, 'top', [[q * 0.18, z0], [q * 0.18, z1]], 0.2, { mirror: false }), M.accent); k.mesh(band(k.cabin3d, 'top', [[q * 0.18, -0.2], [q * 0.18, -0.74]], 0.2, { mirror: false }), M.accent); });
  c.put('top', rounded([[0.36, 1.0], [0.58, 0.98], [0.56, 1.3], [0.36, 1.32]], 0.03), M.grille); if (detail.f === 1) for (let i = 0; i < 5; i++) c.line('top', [[0.37, 1.04 + i * 0.058], [0.56, 1.03 + i * 0.058]], 0.022, M.paint, { off: 0.011 });
  c.put('side', rounded([[0.44, 0.46], [0.72, 0.44], [0.7, 0.64], [0.5, 0.66]], 0.04), M.grille, { off: 0.003 });
  sym((q) => { const x = b.on('side', 0, 0.26).p[0] + 0.03; k.tube([[q * (x - 0.12), 0.24, 0.84], [q * x, 0.215, 0.72], [q * (x + 0.01), 0.21, 0], [q * x, 0.215, -0.66], [q * (x + 0.05), 0.22, -0.8]], 0.05, M.chrome, 30, false, 12); k.tube([[q * x, 0.215, 0.5], [q * (x + 0.012), 0.21, 0], [q * x, 0.215, -0.5]], 0.057, M.gunmetal, 16, false, 12); });
  c.put('rear', rounded([[0.36, 0.64], [0.8, 0.66], [0.8, 0.8], [0.38, 0.79]], 0.065), M.gloss); for (const [x, r] of [[0.45, 0.056], [0.6, 0.06], [0.73, 0.05]]) roundLamp(k, b, 'rear', x, 0.722, r, { mat: M.tail, bezel: M.gunmetal, out: 0.008 }); halo(k, b, 0.6, 0.72, 0.8, 0.4);
  plate(k, b, 0.5); diffuser(k, -2.0, 0.17, 0.58, { n: 4, h: 0.12 });
  k.mesh(blade({ span: 1.4, chord: 0.2, y: 0.93, z: -2.1, angle: 0.34, thick: 0.14, sweep: -0.1, droop: 0.02 }), M.paint);
};

/* ------------------------------------------------ Vortex S9: a mid-engined V10 wedge */
DESIGNS.super = (k) => {
  const M = k.M; k.style = 'arcade';
  const c = coach(k, {
    nose: [2.16, 2.27, 2.26, 2.08], tail: [-2.02, -2.16, -2.24, -2.2], turn: [1.42, -1.76], n: [2.5, 4],
    sill: [[2.2, 0.14], [1.3, 0.15], [0, 0.16], [-1.3, 0.18], [-2.2, 0.34]],
    shoulder: [[2.3, 0.36], [1.9, 0.44], [1.33, 0.56], [0.6, 0.55], [-0.4, 0.62], [-1.3, 0.72], [-2.2, 0.76]],
    crest: [[2.3, 0.43], [2.0, 0.55], [1.7, 0.67], [1.33, 0.765], [0.95, 0.76], [0.5, 0.755], [0, 0.79], [-0.6, 0.88], [-1.3, 0.945], [-1.8, 0.94], [-2.2, 0.93]],
    centre: [[2.3, 0.42], [2.0, 0.49], [1.6, 0.575], [1.2, 0.65], [0.95, 0.7], [0, 0.74], [-0.6, 0.86], [-1.3, 0.88], [-2.2, 0.92]],
    wSill: [[2.2, 0.8], [1.33, 0.9], [0.4, 0.9], [-0.4, 0.9], [-1.3, 0.95], [-2.2, 0.86]], wLow: [[2.2, 0.86], [1.33, 0.94], [0.4, 0.89], [-0.3, 0.88], [-1.3, 0.98], [-2.2, 0.92]],
    wShoulder: [[2.2, 0.86], [1.33, 0.965], [0.5, 0.945], [-0.3, 0.965], [-1.3, 1.01], [-2.2, 0.95]], wCrest: [[2.2, 0.72], [1.33, 0.83], [0.6, 0.77], [-0.2, 0.8], [-1.3, 0.9], [-2.2, 0.86]], crease: 1,
    front: { z: 1.33, r: 0.335, w: 0.25, flare: 0.02 }, rear: { z: -1.3, r: 0.355, w: 0.32, flare: 0.025 },
    wheel: { style: 'y5', mat: M.gunmetal, caliper: M.caliperYellow, rim: 0.78 },
    dents: [{ z0: -0.9, z1: -0.46, y0: 0.36, y1: 0.7, depth: 0.09, s: 0.07 }],
    door: [0.78, -0.32], doorTop: 0.03, hood: [1.02, 1.98, 0.62, 0.5],
    cabin: { foot: 1.12, head: 0.16, roofEnd: -0.42, back: -1.5, belt: [[1.1, 0.72], [0.2, 0.8], [-0.6, 0.9], [-1.5, 0.93]], roof: [[0.3, 1.125], [-0.1, 1.15], [-0.6, 1.13]], wBelt: [[1.1, 0.7], [0.2, 0.755], [-0.7, 0.7], [-1.5, 0.56]], wRoof: 0.5, win: [[1.04, 1.08], [1.6, 1.86, 1.3]], rearGlass: [2.35, 2.3], cf: [0.5, 0.25] },
  });
  const b = c.body, cab = k.cabin3d;
  // Y-shaped lamps in slim dark housings
  c.put('front', rounded([[0.42, 0.435], [0.78, 0.53], [0.83, 0.63], [0.6, 0.545]], 0.03), M.lens, { off: 0.004 });
  c.line('front', [[0.45, 0.447], [0.62, 0.495], [0.78, 0.545]], 0.016, M.drl, { off: 0.009 });
  c.line('front', [[0.62, 0.497], [0.7, 0.55], [0.79, 0.595]], 0.013, M.drl, { off: 0.009 });
  c.put('front', rounded([[0.4, 0.17], [0.8, 0.18], [0.86, 0.37], [0.52, 0.31]], 0.035), M.grille, { off: 0.004 });
  c.line('front', [[0.42, 0.24], [0.62, 0.265], [0.84, 0.3]], 0.022, M.paint, { off: 0.02, thick: 0.012 });
  c.put('front', rounded([[-0.3, 0.17], [0.3, 0.17], [0.24, 0.27], [-0.24, 0.27]], 0.03), M.grille, { mirror: false });
  splitter(k, b, 0.105, { out: 0.05 });
  c.put('side', rounded([[-0.86, 0.4], [-0.56, 0.38], [-0.44, 0.52], [-0.58, 0.67], [-0.86, 0.7]], 0.03), M.grille, { off: 0.004 });
  // engine cover slats over the rear window
  for (let i = 0; i < 5; i++) { const z = -0.8 - i * 0.145, e = cab.on('top', 0, z), w = 0.36 - i * 0.012; k.box(w * 2, 0.014, 0.12, 0, e.p[1] + 0.012, z, M.gloss, 0.2); }
  // tail: black panel, Y lamps, high pipes, diffuser and a floating blade
  c.put('rear', rounded([[-0.82, 0.5], [0.82, 0.5], [0.9, 0.72], [0.84, 0.83], [-0.84, 0.83], [-0.9, 0.72]], 0.04), M.grille, { mirror: false, off: 0.004 });
  c.line('rear', [[0.2, 0.775], [0.55, 0.78], [0.87, 0.765]], 0.03, M.tail, { off: 0.02, thick: 0.01 }); c.line('rear', [[0.56, 0.77], [0.68, 0.7], [0.84, 0.66]], 0.024, M.tail, { off: 0.02, thick: 0.01 }); halo(k, b, 0.6, 0.76, 0.9, 0.4);
  pipes(k, [[0.13, 0.6], [0.26, 0.6]], -2.27, 0.05); plate(k, b, 0.42, 0.36); diffuser(k, -1.97, 0.18, 0.72, { h: 0.17, n: 7 });
  wing(k, { span: 1.74, chord: 0.3, y: 1.13, z: -2.02, mat: M.carbon, foot: { x: 0.56, y: 0.92, z: 0.08 }, end: [0.1, 0.05] });
};

/* ------------------------------------------------ Kaze R1: a light mid-engined coupe with a black canopy */
DESIGNS.kaze = (k) => {
  const M = k.M; k.style = 'arcade';
  const c = coach(k, {
    nose: [2.08, 2.19, 2.2, 2.04], tail: [-2.06, -2.18, -2.2, -2.12], turn: [1.36, -1.7], n: [2.5, 3.4],
    sill: [[2.2, 0.17], [1.3, 0.17], [-1.2, 0.19], [-2.2, 0.27]],
    shoulder: [[2.2, 0.4], [1.8, 0.48], [1.26, 0.57], [0.3, 0.58], [-0.5, 0.64], [-1.24, 0.7], [-2.2, 0.72]],
    crest: [[2.2, 0.48], [1.9, 0.585], [1.6, 0.68], [1.26, 0.745], [0.7, 0.745], [0, 0.785], [-0.6, 0.845], [-1.24, 0.9], [-1.8, 0.9], [-2.2, 0.87]],
    centre: [[2.2, 0.475], [1.9, 0.56], [1.4, 0.66], [1.1, 0.715], [0, 0.78], [-1.3, 0.88], [-2.2, 0.87]],
    wSill: [[2.2, 0.76], [1.26, 0.85], [0, 0.85], [-1.24, 0.88], [-2.2, 0.8]], wLow: [[2.2, 0.8], [1.26, 0.885], [0, 0.86], [-1.24, 0.91], [-2.2, 0.84]],
    wShoulder: [[2.2, 0.8], [1.26, 0.9], [0, 0.88], [-1.24, 0.93], [-2.2, 0.85]], wCrest: [[2.2, 0.68], [1.26, 0.78], [0, 0.755], [-1.24, 0.82], [-2.2, 0.77]], crease: 1.1,
    front: { z: 1.27, r: 0.325, w: 0.22, flare: 0.016 }, rear: { z: -1.24, r: 0.34, w: 0.27, flare: 0.02 },
    wheel: { style: 'blade', mat: M.alu, caliper: M.caliperRed, rim: 0.76, dish: 0.025 }, door: [0.7, -0.44], hood: [1.12, 1.94, 0.6, 0.5], boot: [-1.62, -2.08, 0.64, 0.62],
    dents: [{ z0: -0.82, z1: -0.54, y0: 0.42, y1: 0.7, depth: 0.05, s: 0.05 }],
    cabin: { foot: 1.16, head: 0.32, roofEnd: -0.42, back: -1.42, belt: [[1.1, 0.735], [0.2, 0.8], [-0.6, 0.86], [-1.4, 0.9]], roof: [[0.4, 1.135], [0, 1.165], [-0.5, 1.145]], wBelt: [[1.1, 0.7], [0.2, 0.75], [-0.6, 0.72], [-1.4, 0.58]], wRoof: 0.53, win: [[1.035, 1.07], [1.66, 1.86, 1.2]], rearGlass: [2.2, 2.16], cf: [0.5, 0.26], cr: [0.45, 0.28], mat: M.gloss },
  });
  const b = c.body;
  c.put('front', rounded([[0.4, 0.47], [0.76, 0.545], [0.78, 0.6], [0.46, 0.53]], 0.022), M.lens); c.line('front', [[0.42, 0.485], [0.76, 0.555]], 0.014, M.drl, { off: 0.01 }); for (const x of [0.53, 0.65]) c.put('front', oval(x, 0.532 + (x - 0.53) * 0.2, 0.034, 0.014, 14, 0.2), M.lamp, { off: 0.01, rings: 2 });
  c.put('front', rounded([[-0.62, 0.22], [0.62, 0.22], [0.7, 0.34], [0.5, 0.37], [-0.5, 0.37], [-0.7, 0.34]], 0.035), M.grille, { mirror: false }); c.line('front', [[0, 0.295], [0.62, 0.3]], 0.014, M.paint, { off: 0.016, thick: 0.01 });
  c.put('front', rounded([[0.58, 0.245], [0.68, 0.255], [0.7, 0.315], [0.6, 0.31]], 0.015), M.amber, { off: 0.012 });
  splitter(k, b, 0.13, { out: 0.02 });
  c.put('side', rounded([[-0.79, 0.45], [-0.6, 0.45], [-0.56, 0.6], [-0.62, 0.68], [-0.79, 0.68]], 0.025), M.grille, { off: 0.004 });
  c.put('top', rounded([[0.2, 1.62], [0.46, 1.6], [0.42, 1.8], [0.2, 1.82]], 0.03), M.grille);
  // one lamp from side to side, and the wing bar that joins the rear wings
  c.put('rear', poly(-0.83, 0.64, 0.83, 0.79, 0.045), M.gloss, { mirror: false }); c.line('rear', [[0, 0.745], [0.5, 0.745], [0.82, 0.74]], 0.034, M.tail, { off: 0.016, thick: 0.008 }); c.put('rear', poly(0.52, 0.665, 0.8, 0.715, 0.015), M.tail, { off: 0.012 }); halo(k, b, 0.56, 0.73, 0.95, 0.36);
  plate(k, b, 0.53); c.put('rear', poly(-0.66, 0.28, 0.66, 0.4, 0.04), M.trim, { mirror: false }); pipes(k, [[0.4, 0.31], [0.51, 0.31]], -2.2, 0.042);
  k.mesh(blade({ span: 1.52, chord: 0.22, y: 1.035, z: -2.03, angle: 0.1, thick: 0.13, sweep: -0.1, droop: 0.06 }), M.paint);
  sym((q) => k.mesh(sidePlate(rounded([[-1.7, 0.87], [-2.1, 0.86], [-2.06, 0.99], [-1.86, 0.985]], 0.04), q * 0.735, 0.045), M.paint));
};

/* ------------------------------------------------ Fiamma V12: curves, intakes and a wing grown from the tail */
DESIGNS.v12 = (k) => {
  const M = k.M; k.style = 'arcade';
  const c = coach(k, {
    nose: [2.12, 2.26, 2.24, 2.0], tail: [-2.04, -2.2, -2.24, -2.18], turn: [1.3, -1.72], n: [2.15, 3.2],
    sill: [[2.2, 0.13], [1.3, 0.14], [-1.2, 0.17], [-2.2, 0.32]],
    shoulder: [[2.25, 0.34], [1.8, 0.45], [1.32, 0.58], [0.4, 0.52], [-0.5, 0.6], [-1.3, 0.74], [-2.2, 0.76]],
    crest: [[2.25, 0.4], [1.95, 0.56], [1.65, 0.71], [1.3, 0.8], [0.85, 0.755], [0.3, 0.72], [-0.3, 0.77], [-0.8, 0.87], [-1.3, 0.96], [-1.8, 0.95], [-2.2, 0.92]],
    centre: [[2.25, 0.39], [1.9, 0.47], [1.5, 0.56], [1.1, 0.65], [0.8, 0.71], [-0.6, 0.84], [-1.3, 0.86], [-2.2, 0.9]],
    wSill: [[2.2, 0.8], [1.3, 0.9], [0.3, 0.88], [-0.4, 0.9], [-1.3, 0.95], [-2.2, 0.84]], wLow: [[2.2, 0.84], [1.3, 0.95], [0.3, 0.85], [-0.4, 0.88], [-1.3, 0.99], [-2.2, 0.9]],
    wShoulder: [[2.2, 0.84], [1.3, 0.975], [0.3, 0.89], [-0.4, 0.94], [-1.3, 1.02], [-2.2, 0.93]], wCrest: [[2.2, 0.62], [1.3, 0.76], [0.4, 0.71], [-0.4, 0.76], [-1.3, 0.86], [-2.2, 0.82]], valley: 1.02, peak: 0.022,
    front: { z: 1.32, r: 0.34, w: 0.26, flare: 0.012 }, rear: { z: -1.31, r: 0.36, w: 0.34, flare: 0.016 },
    wheel: { style: 'star', mat: M.gold, caliper: M.caliperRed, rim: 0.77, nut: true, dish: 0.045 },
    dents: [{ z0: -0.86, z1: -0.3, y0: 0.32, y1: (z) => 0.62 - (z + 0.86) * 0.12, depth: 0.1, s: 0.07 }],
    door: [0.72, -0.24], doorTop: 0.03, hood: [1.0, 1.75, 0.5, 0.36],
    cabin: { foot: 1.1, head: 0.24, roofEnd: -0.34, back: -1.4, belt: [[1.1, 0.72], [0.3, 0.76], [-0.5, 0.85], [-1.4, 0.92]], roof: [[0.3, 1.095], [0, 1.12], [-0.5, 1.1]], wBelt: [[1.1, 0.66], [0.3, 0.72], [-0.5, 0.68], [-1.4, 0.5]], wRoof: 0.47, win: [[1.04, 1.09], [1.58, 1.84, 1.3]], rearGlass: [2.3, 2.26], cf: [0.52, 0.28], cr: [0.5, 0.28], n: [2.6, 2.8] },
  });
  const b = c.body, cab = k.cabin3d;
  // teardrop lamps on the wings, twin oval mouths, bonnet outlets
  c.put('top', rounded([[0.56, 1.86], [0.69, 1.78], [0.76, 1.5], [0.68, 1.46], [0.58, 1.62]], 0.05), M.lens, { off: 0.004 });
  for (const [x, z, r] of [[0.645, 1.76, 0.038], [0.675, 1.63, 0.034]]) { const e = b.on('top', x, z); sym((q) => { const m = k.mesh(new THREE.SphereGeometry(r, 16, 8, 0, 6.2832, 0, 1.5708).scale(1, 0.4, 1), M.lamp); m.position.set(q * e.p[0], e.p[1] + 0.004, e.p[2]); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(q * e.n[0], e.n[1], e.n[2])); }); }
  c.line('top', [[0.57, 1.83], [0.6, 1.62], [0.69, 1.48]], 0.012, M.drl, { off: 0.008 });
  c.put('front', rounded([[0.09, 0.19], [0.56, 0.19], [0.66, 0.31], [0.46, 0.35], [0.12, 0.31]], 0.05), M.grille); c.line('front', [[0.12, 0.25], [0.58, 0.262]], 0.012, M.gunmetal, { off: 0.01 });
  splitter(k, b, 0.095, { out: 0.05 });
  c.put('top', rounded([[0.1, 1.28], [0.36, 1.22], [0.36, 1.5], [0.12, 1.6]], 0.05), M.grille); if (detail.f === 1) for (let i = 0; i < 3; i++) c.line('top', [[0.11, 1.34 + i * 0.075], [0.36, 1.29 + i * 0.075]], 0.016, M.paint, { off: 0.014 });
  c.put('side', rounded([[-0.82, 0.36], [-0.44, 0.36], [-0.3, 0.46], [-0.46, 0.6], [-0.82, 0.62]], 0.035), M.grille, { off: 0.004 });
  if (detail.f === 1) for (let i = 0; i < 6; i++) { const z = -0.76 - i * 0.105, e = cab.on('top', 0, z); k.box(0.56 - i * 0.03, 0.012, 0.075, 0, e.p[1] + 0.01, z, M.gloss, 0.2); }
  // black tail with four round lamps, centre pipes, the wing on its two fins
  c.put('rear', rounded([[-0.84, 0.52], [0.84, 0.52], [0.88, 0.74], [0.8, 0.83], [-0.8, 0.83], [-0.88, 0.74]], 0.05), M.grille, { mirror: false }); for (const [x, r] of [[0.7, 0.085], [0.49, 0.075]]) roundLamp(k, b, 'rear', x, 0.68, r, { mat: M.tail, bezel: M.gunmetal, out: 0.012 }); halo(k, b, 0.6, 0.68, 0.85, 0.45);
  pipes(k, [[0.08, 0.66], [0.2, 0.66]], -2.28, 0.048); plate(k, b, 0.42, 0.36); diffuser(k, -1.99, 0.17, 0.7, { h: 0.17, n: 6 });
  k.mesh(blade({ span: 1.72, chord: 0.34, y: 1.19, z: -2.02, angle: 0.14, thick: 0.13, sweep: -0.06, droop: 0.05 }), M.paint);
  sym((q) => k.mesh(sidePlate(rounded([[-1.36, 0.9], [-2.16, 0.88], [-2.2, 1.14], [-1.86, 1.16]], 0.05), q * 0.83, 0.05), M.paint));
};

/* ------------------------------------------------ Centro GT: a teardrop with the driver in the middle */
DESIGNS.centro = (k) => {
  const M = k.M; k.style = 'arcade';
  const c = coach(k, {
    nose: [2.02, 2.15, 2.14, 1.9], tail: [-1.98, -2.12, -2.16, -2.08], turn: [1.2, -1.6], n: [2.1, 2.6],
    sill: [[2.1, 0.13], [1.3, 0.14], [-1.2, 0.17], [-2.1, 0.34]],
    shoulder: [[2.1, 0.36], [1.7, 0.47], [1.3, 0.57], [0.3, 0.54], [-0.5, 0.62], [-1.28, 0.72], [-2.1, 0.74]],
    crest: [[2.1, 0.43], [1.8, 0.6], [1.5, 0.735], [1.25, 0.785], [0.8, 0.75], [0.2, 0.74], [-0.5, 0.82], [-1.28, 0.93], [-1.7, 0.92], [-2.1, 0.86]],
    centre: [[2.1, 0.42], [1.8, 0.51], [1.4, 0.61], [1.0, 0.7], [-0.7, 0.84], [-1.3, 0.87], [-2.1, 0.85]],
    wSill: [[2, 0.76], [1.3, 0.88], [0.3, 0.88], [-1.28, 0.93], [-2.1, 0.78]], wLow: [[2, 0.8], [1.3, 0.93], [0.3, 0.86], [-1.28, 0.96], [-2.1, 0.84]],
    wShoulder: [[2, 0.79], [1.3, 0.95], [0.3, 0.9], [-1.28, 0.99], [-2.1, 0.86]], wCrest: [[2, 0.58], [1.3, 0.76], [0.3, 0.72], [-1.28, 0.8], [-2.1, 0.7]], valley: 0.98, peak: 0.018,
    front: { z: 1.3, r: 0.335, w: 0.25, flare: 0.014 }, rear: { z: -1.28, r: 0.355, w: 0.33, flare: 0.016 },
    wheel: { style: 'twin5', mat: M.gunmetal, caliper: M.caliperBlue, rim: 0.79, dish: 0.04 },
    dents: [{ z0: -0.86, z1: -0.3, y0: 0.3, y1: (z) => 0.66 - (z + 0.86) * 0.18, depth: 0.12, s: 0.075 }],
    door: [0.8, -0.24], doorTop: 0.03, hood: [1.1, 1.72, 0.52, 0.4], skirtMat: M.accent,
    cabin: { foot: 1.24, head: 0.34, roofEnd: -0.5, back: -1.66, belt: [[1.2, 0.71], [0.3, 0.77], [-0.6, 0.86], [-1.7, 0.91]], roof: [[0.4, 1.1], [0, 1.14], [-0.6, 1.11]], wBelt: [[1.2, 0.64], [0.3, 0.71], [-0.6, 0.64], [-1.6, 0.4]], wRoof: 0.45, win: [[1.035, 1.08], [1.6, 1.82, 1.2]], rearGlass: [2.3, 2.26], cf: [0.56, 0.3], cr: [0.6, 0.32], n: [2.5, 2.4], mat: M.gloss, seats: 1 },
  });
  const b = c.body, cab = k.cabin3d;
  // hooked light blades round deep nostrils
  c.put('front', rounded([[0.42, 0.42], [0.62, 0.47], [0.77, 0.6], [0.72, 0.66], [0.52, 0.56]], 0.045), M.gloss, { off: 0.004 });
  c.line('front', [[0.45, 0.435], [0.62, 0.485], [0.735, 0.585], [0.71, 0.64]], 0.018, M.drl, { off: 0.01 }); for (const [x, y] of [[0.57, 0.515], [0.655, 0.575]]) c.put('front', oval(x, y, 0.032, 0.022, 14, 0.6), M.lamp, { off: 0.011, rings: 2 });
  c.put('front', rounded([[0.34, 0.17], [0.72, 0.19], [0.78, 0.34], [0.5, 0.33]], 0.04), M.grille); c.put('front', rounded([[-0.26, 0.16], [0.26, 0.16], [0.18, 0.25], [-0.18, 0.25]], 0.03), M.grille, { mirror: false });
  splitter(k, b, 0.09, { out: 0.055, mat: M.carbon });
  c.put('top', rounded([[0.08, 1.4], [0.34, 1.34], [0.34, 1.52], [0.1, 1.62]], 0.05), M.grille);
  c.put('side', rounded([[-0.82, 0.34], [-0.46, 0.34], [-0.28, 0.46], [-0.44, 0.64], [-0.82, 0.68]], 0.04), M.grille, { off: 0.004 });
  // roof snorkel and spine
  scoop(k, cab, { z0: -0.7, z1: 0.06, w: 0.15, h: 0.12, mat: M.gloss });
  k.mesh(sidePlate(rounded([[-0.62, 1.1], [-2.02, 0.84], [-2.06, 0.98], [-1.7, 1.03]], 0.05, 4), 0, 0.016), M.gloss);
  // tail: open black mesh, a thin hoop of light each side, twin high pipes
  c.put('rear', rounded([[-0.78, 0.48], [0.78, 0.48], [0.82, 0.7], [0.7, 0.79], [-0.7, 0.79], [-0.82, 0.7]], 0.06), M.grille, { mirror: false });
  const ringPts = oval(0.6, 0.64, 0.16, 0.095, 26); c.line('rear', [...ringPts, ringPts[0]], 0.024, M.tail, { off: 0.016, thick: 0.01, step: 0.02 }); halo(k, b, 0.6, 0.64, 0.8, 0.45);
  pipes(k, [[0.1, 0.66], [0.24, 0.66]], -2.2, 0.055); plate(k, b, 0.4, 0.34); diffuser(k, -1.93, 0.18, 0.66, { h: 0.18, n: 6 });
  k.mesh(blade({ span: 1.42, chord: 0.24, y: 0.955, z: -2.04, angle: 0.22, thick: 0.1, sweep: -0.12, droop: 0.02 }), M.carbon);
};

/* ------------------------------------------------ Turbo F1: ground effect, halo, covered wheels */
DESIGNS.formula = (k) => {
  const M = k.M, f = detail.f; k.style = 'arcade';
  const shell = (levels, o, mat = M.paint, xs = [0]) => { const sh = new Shell(levels, o), g = bodySkin(sh, f * 0.8).skin; for (const x of xs) k.mesh(g, mat).position.x = x; return sh; };
  const lv = (F, R, a, b, w, y) => ({ F, R, f: a, r: b, w, y });
  // survival cell and nose in one line, a slim engine cover, two undercut pods
  const wn = (m) => (z) => m * line([[2.8, 0.1], [2.2, 0.135], [1.5, 0.2], [0.9, 0.3], [0.3, 0.36], [-1, 0.36]])(z), yn = line([[2.8, 0.32], [2.2, 0.43], [1.5, 0.56], [0.9, 0.655], [0.4, 0.69], [-1, 0.72]]), yb = line([[2.8, 0.2], [2.2, 0.21], [1.5, 0.22], [0.9, 0.16], [-1, 0.1]]);
  const tub = shell([lv(2.66, -0.9, 2.5, -0.7, wn(0.7), yb), lv(2.72, -0.9, 2.5, -0.7, wn(0.98), (z) => yb(z) + 0.01), lv(2.76, -0.9, 2.5, -0.7, wn(1.03), (z) => lerp(yb(z), yn(z), 0.45)), lv(2.74, -0.9, 2.5, -0.7, wn(0.98), (z) => lerp(yb(z), yn(z), 0.82)), lv(2.7, -0.9, 2.5, -0.7, wn(0.8), (z) => yn(z) + 0.005), lv(2.66, -0.9, 2.5, -0.7, wn(0.4), (z) => yn(z) + 0.02), lv(2.64, -0.9, 2.5, -0.7, 0, (z) => yn(z) + 0.022)], { nf: 2.4, nr: 4, side: 0.7 });
  const cw = (m) => (z) => m * line([[0, 0.16], [-0.5, 0.25], [-1.1, 0.24], [-1.7, 0.15], [-2.35, 0.07]])(z), ct = line([[0, 0.99], [-0.4, 0.99], [-1, 0.86], [-1.7, 0.62], [-2.35, 0.42]]), cb = line([[0, 0.62], [-0.7, 0.3], [-2.35, 0.22]]);
  shell([lv(-0.2, -2.3, -0.3, -2.1, cw(0.9), cb), lv(-0.18, -2.35, -0.3, -2.1, cw(1.1), (z) => lerp(cb(z), ct(z), 0.25)), lv(-0.16, -2.35, -0.3, -2.1, cw(1), (z) => lerp(cb(z), ct(z), 0.55)), lv(-0.14, -2.35, -0.3, -2.1, cw(0.78), (z) => lerp(cb(z), ct(z), 0.86)), lv(-0.12, -2.35, -0.3, -2.1, cw(0.42), (z) => ct(z) + 0.004), lv(-0.12, -2.35, -0.3, -2.1, 0, (z) => ct(z) + 0.02)], { nf: 5, nr: 2.4, side: 0.75 });
  k.mesh(sidePlate(rounded([[-0.75, 0.93], [-2.2, 0.46], [-2.32, 0.66], [-1.5, 0.86]], 0.04), 0, 0.012), M.paint);
  const pw = (m) => (z) => m * line([[0.5, 0.21], [0, 0.265], [-0.6, 0.24], [-1.2, 0.13], [-1.6, 0.05]])(z), pt = line([[0.5, 0.62], [0, 0.65], [-0.6, 0.56], [-1.2, 0.33], [-1.6, 0.18]]), pb = line([[0.5, 0.26], [0.1, 0.13], [-1.6, 0.1]]);
  const xs = [-0.5, 0.5], pod = shell([lv(0.46, -1.6, 0.42, -1.4, pw(0.55), pb), lv(0.5, -1.6, 0.42, -1.4, pw(0.8), (z) => lerp(pb(z), pt(z), 0.2)), lv(0.53, -1.6, 0.42, -1.4, pw(1.04), (z) => lerp(pb(z), pt(z), 0.55)), lv(0.55, -1.6, 0.42, -1.4, pw(1.06), (z) => lerp(pb(z), pt(z), 0.84)), lv(0.55, -1.6, 0.42, -1.4, pw(0.86), (z) => pt(z) + 0.01), lv(0.55, -1.6, 0.42, -1.4, pw(0.4), (z) => pt(z) + 0.012), lv(0.55, -1.6, 0.42, -1.4, 0, (z) => pt(z) + 0.01)], { nf: 6, nr: 2.4, side: 0.72 }, M.paint, xs);
  for (const x of xs) {
    const inlet = k.mesh(panel(pod, 'front', rounded([[-0.17, 0.36], [0.17, 0.36], [0.19, 0.58], [-0.19, 0.58]], 0.06), { mirror: false, off: 0.004 }), M.grille); inlet.position.x = x;
    k.mesh(band(pod, 'top', [[0, 0.4], [0, -1.35]], (t) => 0.17 * (1 - t * 0.6), { mirror: false }), M.accent).position.x = x;
  }
  k.mesh(band(tub, 'top', [[0, 0.62], [0, 2.6]], (t) => 0.13 * (1 - t * 0.35), { mirror: false }), M.accent);
  // floor, side fences and diffuser
  k.plate([[-0.45, 1.1], [0.45, 1.1], [0.8, 0.55], [0.86, -1.1], [0.6, -1.42], [0.56, -2.2], [-0.56, -2.2], [-0.6, -1.42], [-0.86, -1.1], [-0.8, 0.55]], 0.045, 0.025, M.carbon);
  sym((q) => { k.mesh(sidePlate(rounded([[0.6, 0.06], [-0.9, 0.06], [-1.0, 0.11], [0.5, 0.13]], 0.02), q * 0.83, 0.012), M.carbon); });
  diffuser(k, -2.28, 0.05, 0.5, { h: 0.2, d: 0.45, n: 6 });
  // air intake above the driver, cockpit, driver, halo, mirrors
  k.box(0.2, 0.13, 0.02, 0, 0.91, -0.125, M.grille);
  k.mesh(panel(tub, 'top', rounded([[-0.23, 0.52], [0.23, 0.52], [0.27, 0.1], [0.24, -0.42], [-0.24, -0.42], [-0.27, 0.1]], 0.1), { mirror: false, off: 0.004, edge: 0 }), M.interior);
  sym((q) => { const e = k.mesh(cushion(0.05, 0.075, 0.34), M.paint); e.position.set(q * 0.29, 0.74, -0.06); });
  const h = k.mesh(new THREE.SphereGeometry(0.135, f < 1 ? 12 : 24, f < 1 ? 8 : 16).scale(1, 1.03, 1.1), M.helmet); h.position.set(0, 0.86, -0.12);
  const v = k.mesh(new THREE.SphereGeometry(0.138, f < 1 ? 10 : 22, 8, Math.PI * 0.18, Math.PI * 0.64, Math.PI * 0.36, Math.PI * 0.2).scale(1, 1.03, 1.1), M.gloss); v.position.copy(h.position);
  const w = k.mesh(cushion(0.14, 0.05, 0.02), M.trim); w.position.set(0, 0.76, 0.24); w.rotation.x = -0.3;
  k.tube([[-0.3, 0.76, -0.42], [-0.37, 0.92, -0.2], [-0.31, 0.99, 0.14], [-0.14, 1.0, 0.33], [0, 1.0, 0.36], [0.14, 1.0, 0.33], [0.31, 0.99, 0.14], [0.37, 0.92, -0.2], [0.3, 0.76, -0.42]], 0.032, M.carbon, 56, false, 10);
  k.tube([[0, 0.995, 0.35], [0, 0.9, 0.5], [0, 0.7, 0.6]], 0.026, M.carbon, 14, false, 8);
  k.box(0.1, 0.045, 0.12, 0, 1.035, -0.3, M.caliperYellow);
  sym((q) => { const m = k.mesh(cushion(0.095, 0.035, 0.045), M.paint); m.position.set(q * 0.56, 0.78, 0.36); k.box(0.17, 0.05, 0.006, q * 0.56, 0.78, 0.314, M.mirror); k.tube([[q * 0.3, 0.7, 0.34], [q * 0.46, 0.76, 0.36]], 0.009, M.carbon, 4, false, 6); });
  // front wing: four sweeping elements under the nose
  [[0.3, 2.66, 0.12, 0.02, M.carbon], [0.17, 2.47, 0.165, 0.22, M.paint], [0.14, 2.35, 0.215, 0.4, M.paint], [0.11, 2.25, 0.27, 0.58, M.accent]].forEach(([c, z, y, a, m], i) => {
    if (i === 0) k.mesh(blade({ span: 1.88, chord: c, y, z, angle: a, thick: 0.08, sweep: 0.12 }), m);
    else sym((q) => { const b = k.mesh(blade({ span: 0.76, chord: c, y, z: z - 0.05, angle: a, thick: 0.09, n: 5 }), m); b.position.x = q * 0.56; b.rotation.y = q * 0.1; });
  });
  sym((q) => k.mesh(sidePlate(rounded([[2.72, 0.07], [2.12, 0.07], [2.1, 0.32], [2.4, 0.31], [2.7, 0.17]], 0.04), q * 0.945, 0.014), M.carbon));
  // rear wing curling into its end plates, beam wing, rain light
  k.mesh(blade({ span: 0.98, chord: 0.36, y: 0.86, z: -2.38, angle: 0.16, thick: 0.1, droop: 0.05 }), M.carbon); k.mesh(blade({ span: 0.98, chord: 0.17, y: 0.965, z: -2.57, angle: 0.55, thick: 0.1 }), M.paint); k.mesh(blade({ span: 0.92, chord: 0.2, y: 0.42, z: -2.36, angle: 0.3, thick: 0.1 }), M.carbon);
  sym((q) => k.mesh(sidePlate(rounded([[-2.16, 0.32], [-2.42, 0.3], [-2.68, 0.62], [-2.7, 1.0], [-2.24, 1.0], [-2.14, 0.8]], 0.06), q * 0.495, 0.014), M.paint));
  k.mesh(sidePlate([[-2.1, 0.36], [-2.3, 0.34], [-2.44, 0.84], [-2.3, 0.85]], 0, 0.022), M.carbon);
  k.box(0.13, 0.13, 0.02, 0, 0.29, -2.42, M.tail); k.glow(0, 0.29, -2.44, 0.5, 0.36, -1);
  // suspension arms and wheels
  sym((q) => {
    for (const [z, y0, zw] of [[1.94, 0.3, 1.8], [-1.6, 0.26, -1.8]]) for (const [dz, a, b, r] of [[0.24, 0, 0.26, 0.016], [-0.22, 0, 0.26, 0.016], [0.2, 0.18, 0.48, 0.015], [-0.2, 0.18, 0.48, 0.015], [0.02, 0.24, 0.27, 0.013]]) k.tube([[q * 0.14, y0 + a, z + dz], [q * 0.66, b, zw]], r, M.carbon, 1, false, 6);
    addWheel(k, { x: q * 0.815, z: 1.8, r: 0.36, w: 0.305, rim: 0.64, style: 'cover', band: M.pirelliRed, accent: M.accent, front: true, plain: true });
    addWheel(k, { x: q * 0.79, z: -1.8, r: 0.36, w: 0.405, rim: 0.64, style: 'cover', band: M.pirelliRed, accent: M.accent, plain: true });
    const d = new THREE.TorusGeometry(0.41, 0.01, 4, 20, Math.PI * 0.5); d.rotateY(Math.PI / 2); const m = k.mesh(d, M.carbon); m.scale.x = 6; m.position.set(q * 0.79, 0.36, 1.8);
  });
};
