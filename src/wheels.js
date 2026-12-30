// Wheels: tyre, alloy, brake disc and caliper, with the tags the game uses to steer and spin them.
import * as THREE from 'three';
import { detail, mergeByMaterial } from './carkit.js';

const res = (n, min) => Math.max(min, Math.round(n * detail.f));
const X = (g) => g.rotateZ(-Math.PI / 2);   // lathe axis (y) to the axle (x): +y becomes +x
const lathe = (pts, seg) => X(new THREE.LatheGeometry(pts.map(([r, x]) => new THREE.Vector2(r, x)), seg));

/** Flat-shaded triangles from quads given counter-clockwise from outside. */
function facets(quads) {
  const pos = [];
  for (const [a, b, c, d] of quads) pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * One spoke: a tapering bar from the hub to the rim with a bevelled face, curving outwards as
 * it goes. a: angle, lean: how far (radians) the rim end is turned, w0/w1: width at each end,
 * x0/x1: how far out its face stands at each end, d: depth.
 */
function spoke({ a, lean = 0, r0, r1, w0, w1, x0, x1, d = 0.035, bow = 1.6, n = 4 }) {
  const row = (t) => {
    const r = r0 + (r1 - r0) * t, an = a + lean * t, w = (w0 + (w1 - w0) * t) / 2, x = x0 + (x1 - x0) * Math.pow(t, bow), c = Math.cos(an), s = Math.sin(an);
    const p = (o, dx) => [x + dx, c * r - s * o, s * r + c * o];
    return [p(-w, -d), p(-w, -d * 0.22), p(-w * 0.72, 0), p(w * 0.72, 0), p(w, -d * 0.22), p(w, -d)];
  };
  const q = [], R = Array.from({ length: n + 1 }, (_, i) => row(i / n));
  for (let i = 0; i < n; i++) for (let j = 0; j < 5; j++) q.push([R[i][j], R[i + 1][j], R[i + 1][j + 1], R[i][j + 1]]);
  return facets(q);
}

/** Spoke patterns: each returns a list of spoke() settings for a rim of radius R. */
const PATTERNS = {
  five: (R) => ring(5, (a) => [{ a, w0: R * 0.3, w1: R * 0.26 }]),
  twin5: (R) => ring(5, (a) => [-1, 1].map((s) => ({ a: a + s * 0.1, lean: s * 0.12, w0: R * 0.13, w1: R * 0.1 }))),
  y5: (R) => ring(5, (a) => [{ a, w0: R * 0.2, w1: R * 0.15, r1: 0.6 }, { a: a + 0.05, lean: 0.24, w0: R * 0.1, w1: R * 0.09, r0: 0.52 }, { a: a - 0.05, lean: -0.24, w0: R * 0.1, w1: R * 0.09, r0: 0.52 }]),
  blade: (R) => ring(10, (a, i) => [{ a, lean: 0.2, w0: R * 0.1, w1: R * (i % 2 ? 0.17 : 0.08) }]),
  mesh: (R) => ring(10, (a) => [{ a, lean: 0.3, w0: R * 0.07, w1: R * 0.06 }, { a, lean: -0.3, w0: R * 0.07, w1: R * 0.06 }]),
  six: (R) => ring(6, (a) => [{ a, w0: R * 0.26, w1: R * 0.22, d: 0.05 }]),
  eight: (R) => ring(8, (a) => [{ a, w0: R * 0.15, w1: R * 0.17, d: 0.05 }]),
  star: (R) => ring(5, (a) => [{ a, w0: R * 0.42, w1: R * 0.2 }]),
};
const ring = (n, f) => Array.from({ length: n }, (_, i) => f(i / n * Math.PI * 2, i)).flat();

/**
 * o: { x, z, r, w, rim (rim radius / tyre radius), style, mat, caliper (material or null),
 * front, dish (how deep the hub sits), band, cap }
 */
export function addWheel(k, o) {
  const M = k.M, { x, z, r, w } = o, R = r * (o.rim ?? 0.74), hw = w / 2, sx = Math.sign(x) || 1, seg = res(44, 18);
  const pivot = new THREE.Group(); pivot.position.set(x, r, z);
  if (o.front) pivot.userData.tag = 'steer';
  const spin = new THREE.Group(); spin.userData.tag = 'spin'; pivot.add(spin);
  const inner = new THREE.Group(); inner.rotation.y = sx < 0 ? Math.PI : 0; spin.add(inner);   // outer face toward +x in `inner`
  const add = (g, mat, px = 0) => { const m = new THREE.Mesh(g, mat); m.position.x = px; m.castShadow = m.receiveShadow = true; inner.add(m); return m; };
  const sw = r - R, mat = o.mat || M.alu;
  // tyre: a bulging sidewall, a square shoulder and a flat tread
  const half = [[R - 0.004, hw - 0.016], [R + sw * 0.1, hw - 0.004], [R + sw * 0.45, hw + 0.006], [r - sw * 0.24, hw + 0.002], [r - 0.014, hw - 0.014], [r - 0.003, hw - 0.032], [r, hw - 0.055]];
  add(lathe([...half.map(([a, b]) => [a, -b]), ...[...half].reverse()], seg), M.tyre);
  if (!o.plain) for (const g of [-0.3, 0, 0.3]) add(lathe([[r + 0.0006, g * hw - 0.006], [r + 0.0006, g * hw + 0.006]], seg), M.trim);   // tread grooves
  if (o.band) for (const s of [1]) add(lathe([[R + sw * 0.62, s * (hw + 0.0065)], [R + sw * 0.42, s * (hw + 0.0085)]], seg), o.band);
  const face = hw - 0.012, discX = -hw * 0.05;
  if (o.style === 'cover') {   // racing wheel covers
    add(lathe([[R, face], [R * 0.96, face + 0.004], [R * 0.6, face - 0.012], [R * 0.2, face - 0.02], [0.001, face - 0.02]], seg), M.blackRim);
    add(lathe([[R * 0.84, face + 0.003], [R * 0.8, face + 0.002]], seg), o.accent || M.paint);
    add(lathe([[0.03, face], [0.001, face]], 10), M.alu);
  } else {
    // rim: a bright lip, a step, and a dark barrel behind the spokes
    add(lathe([[R + 0.006, face - 0.006], [R + 0.004, face + 0.004], [R * 0.985, face - 0.004], [R * 0.955, face - 0.018], [R * 0.93, face - 0.035]], seg), o.lip || mat);
    add(lathe([[R * 0.9, -hw + 0.02], [R * 0.9, face - 0.05], [R * 0.935, face - 0.03]], seg), M.rimInner);
    add(lathe([[0.001, -hw * 0.5], [R * 0.9, -hw * 0.5]], seg), M.liner);
    if (o.style === 'wire') {
      const hub = R * 0.17;
      for (let i = 0, n = res(44, 20); i < n; i++) {
        const a0 = i / n * Math.PI * 2, a1 = a0 + (i % 2 ? 0.42 : -0.42), x0 = face - (i % 3 ? 0.03 : 0.11), x1 = face - (i % 3 ? 0.06 : 0.035);
        const p = new THREE.Vector3(x0, Math.cos(a0) * hub, Math.sin(a0) * hub), q = new THREE.Vector3(x1, Math.cos(a1) * R * 0.94, Math.sin(a1) * R * 0.94), d = q.clone().sub(p), l = d.length();
        const g = new THREE.CylinderGeometry(0.0036, 0.0036, l, 4); g.translate(0, l / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate(p.x, p.y, p.z);
        add(g, M.chrome);
      }
      add(lathe([[hub * 1.05, face - 0.12], [hub * 1.05, face - 0.02], [hub * 0.7, face + 0.012], [0.001, face + 0.018]], 14), M.chrome);
      const ear = new THREE.BoxGeometry(0.02, 0.17, 0.03); add(ear, M.chrome, face + 0.02);
    } else if (o.style === 'dish') {   // steel wheel with a chrome cap
      add(lathe([[R * 0.93, face - 0.04], [R * 0.75, face - 0.02], [R * 0.45, face - 0.045], [R * 0.36, face - 0.03]], seg), mat);
      for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2, g = new THREE.CylinderGeometry(R * 0.07, R * 0.07, 0.02, 10); g.rotateZ(Math.PI / 2); g.translate(face - 0.03, Math.cos(a) * R * 0.66, Math.sin(a) * R * 0.66); add(g, M.liner); }
      add(lathe([[R * 0.36, face - 0.04], [R * 0.32, face - 0.005], [R * 0.16, face + 0.012], [0.001, face + 0.014]], 20), M.chrome);
    } else {
      const dish = o.dish ?? 0.035, hub = R * 0.19;
      for (const s of (PATTERNS[o.style] || PATTERNS.five)(R)) {
        const a0 = s.r0 ? R * s.r0 : hub * 0.8, a1 = s.r1 ? R * s.r1 : R * 0.955;
        const at = (rr) => face - 0.012 - dish * Math.pow(1 - (rr - hub) / (R - hub), 1.6);
        add(spoke({ ...s, r0: a0, r1: a1, x0: at(a0), x1: at(a1), n: detail.f < 1 ? 1 : 4, bow: 0.8 }), mat);
      }
      add(lathe([[hub * 1.25, face - dish - 0.045], [hub * 1.2, face - dish - 0.012], [hub * 0.95, face - dish - 0.002], [0.001, face - dish + 0.002]], 18), mat);
      add(lathe([[hub * 0.55, face - dish], [hub * 0.5, face - dish + 0.014], [0.001, face - dish + 0.017]], o.nut ? 6 : 16), o.cap || M.gunmetal);
    }
    // brake disc and its bell
    const D = R * 0.8;
    add(lathe([[D, discX - 0.014], [D, discX + 0.014], [D * 0.62, discX + 0.014], [D * 0.55, discX + 0.012]], seg), M.disc);
    add(lathe([[D * 0.55, discX + 0.01], [D * 0.5, discX + 0.04], [0.001, discX + 0.04]], 20), M.gunmetal);
  }
  mergeByMaterial(inner, { fold: true });
  if (o.caliper && o.style !== 'cover') {   // rides on the upright, not on the spinning wheel
    const D = R * 0.8, pts = [], n = 6;
    for (let i = 0; i <= n; i++) { const a = -0.55 + i / n * 1.1; pts.push([Math.cos(a) * (D + 0.012), Math.sin(a) * (D + 0.012)]); }
    for (let i = n; i >= 0; i--) { const a = -0.5 + i / n * 1.0; pts.push([Math.cos(a) * D * 0.64, Math.sin(a) * D * 0.64]); }
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map((p) => new THREE.Vector2(...p))), { depth: 0.05, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.005, bevelSegments: 1 });
    g.rotateY(-Math.PI / 2);   // shape x to z, depth to -x
    const c = new THREE.Mesh(g, o.caliper);
    c.position.x = sx * (discX + 0.035) + (sx > 0 ? 0.012 : 0.04);
    if (!o.front) c.rotation.x = 0; else c.rotation.x = Math.PI;
    c.castShadow = true; pivot.add(c);
  }
  k.root.add(pivot); k.wheelGroups.push(pivot);
  return pivot;
}
