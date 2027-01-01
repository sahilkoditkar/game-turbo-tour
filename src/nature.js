// Trees, bushes, grass and boulders. Crowns are built from cards that carry a picture of
// leaves or needles (textures.js), shaded as one soft round mass and darker inside and below;
// trunks and rocks are solid. Each species is one small geometry, built once and shared.
// On circuits it is drawn as an instanced mesh per species; in the open world the plants of
// a chunk are baked into one mesh. Everything uses one material, and leaves move in the wind.
import * as THREE from 'three';
import { SRGB_TO_LINEAR_GLSL } from './surface.js';
import { leafAtlas, LEAF } from './textures.js';

const shared = (o) => { o.userData.shared = true; return o; };
/** Seconds, for the wind: set by the scene that is running. */
export const wind = { value: 0 };

let MAT = null;
function material() {
  if (MAT) return MAT;
  MAT = shared(new THREE.MeshStandardMaterial({ vertexColors: true, map: leafAtlas(), alphaTest: 0.38, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 1, metalness: 0 }));
  MAT.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = wind;
    sh.vertexShader = 'uniform float uWind;\n' + SRGB_TO_LINEAR_GLSL + sh.vertexShader
      // colours arrive as sRGB bytes
      .replace('#include <color_vertex>', `#include <color_vertex>
  vColor.rgb = srgbToLinear(color.rgb);
  #ifdef USE_INSTANCING_COLOR
    vColor.rgb *= instanceColor.rgb;
  #endif`)
      // leaves (upper part of the picture) sway, more so the higher they are above the roots
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  if (uv.y > 0.125) {
    vec2 wp = position.xz;
    #ifdef USE_INSTANCING
      wp += instanceMatrix[3].xz;
    #endif
    float gust = sin(uWind * 1.1 + wp.x * 0.05 + wp.y * 0.037) * 0.6 + sin(uWind * 2.7 + wp.x * 0.31 - wp.y * 0.23) * 0.4;
    transformed.xz += vec2(0.10, 0.07) * gust * (0.35 + fract(uv.x * 2.0) * 0.65);
  }`);
    sh.fragmentShader = sh.fragmentShader
      // both sides of a card are lit like the crown they belong to
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize(vNormal); nonPerturbedNormal = normal;')
      // small mip levels average leaves with gaps: sharpen the edge so far crowns do not thin out
      .replace('#include <alphatest_fragment>', '  diffuseColor.a = clamp((diffuseColor.a - 0.38) / max(fwidth(diffuseColor.a), 0.02) + 0.88, 0.0, 1.0);\n  if (diffuseColor.a < 0.38) discard;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n  material.specularF90 = 0.1;');
  };
  MAT.customProgramCacheKey = () => 'plants';
  return MAT;
}

/** Deterministic hash of a position to [0, 1). */
function hash(x, z, k = 0) {
  const s = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453;
  return s - Math.floor(s);
}
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const byte = (v) => Math.max(0, Math.min(255, Math.round(v)));

/** Collects a plant's vertices. Colours are sRGB numbers (0xrrggbb) times a shade. */
class Plant {
  constructor(seed) { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.idx = []; this.s = seed * 7.13; }
  rnd() { this.s += 1; return hash(this.s, this.s * 0.37, 2); }
  vert(p, n, u, v, color, shade) {
    this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.uv.push(u, v);
    this.col.push(byte((color >> 16) * shade), byte(((color >> 8) & 255) * shade), byte((color & 255) * shade));
    return this.pos.length / 3 - 1;
  }
  /**
   * A card: its bottom edge is centred on `at`, `up` points along it, `side` across (half width).
   * shade(p) darkens it, normal(p) gives the light direction it is shaded with.
   */
  card(at, up, side, cell, color, shade, normal) {
    const [u0, v0, u1, v1] = cell, k = [];
    for (const [s, t] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) {
      const p = at.clone().addScaledVector(side, s).addScaledVector(up, t);
      k.push(this.vert(p, normal(p), s < 0 ? u0 : u1, t ? v1 : v0, color, shade(p)));
    }
    this.idx.push(k[0], k[1], k[2], k[1], k[3], k[2]);
  }
  /** A tube through points [x, y, z, radius], with bark. */
  tube(pts, sides, color, { cell = LEAF.bark, repeat = 1, shade = [0.6, 1], cap = false } = {}) {
    const [u0, v0, u1, v1] = cell, base = this.pos.length / 3;
    pts.forEach(([x, y, z, r], i) => {
      const t = i / (pts.length - 1);
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * Math.PI * 2, n = V(Math.cos(a), cap && i === pts.length - 1 ? 1 : 0.05, Math.sin(a)).normalize();
        const w = Math.abs(((k / sides) * repeat * 2) % 2 - 1);
        this.vert(V(x + Math.cos(a) * r, y, z + Math.sin(a) * r), n, u0 + (u1 - u0) * w, v0 + (v1 - v0) * (i % 2 ? 0.95 : 0.05), color, shade[0] + (shade[1] - shade[0]) * t);
      }
    });
    for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < sides; k++) { const a = base + i * (sides + 1) + k, b = a + sides + 1; this.idx.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  geometry() {
    const g = new THREE.BufferGeometry(), n = this.pos.length / 3, nor = new Int8Array(n * 4), col = new Uint8Array(n * 4), uv = new Uint16Array(n * 2);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { nor[i * 4 + k] = Math.round(this.nor[i * 3 + k] * 127); col[i * 4 + k] = this.col[i * 3 + k]; }
    for (let i = 0; i < n; i++) col[i * 4 + 3] = 255;
    for (let i = 0; i < n * 2; i++) uv[i] = Math.round(this.uv[i] * 65535);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true));
    g.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return shared(g);
  }
}

/** A cloud of leaves: cards over an ellipsoid (centre c, radii r), facing outwards with a random tilt. */
function crown(P, c, r, n, size, color, top, { low = 0.42 } = {}) {
  const A = new THREE.Color(color), B = new THREE.Color(top), mid = new THREE.Color();
  const normal = (p) => V((p.x - c.x) / r.x, (p.y - c.y) / r.y + 0.35, (p.z - c.z) / r.z).normalize();
  const shade = (p) => { const h = (p.y - c.y) / r.y, d = Math.min(1, V((p.x - c.x) / r.x, h, (p.z - c.z) / r.z).length()); return Math.min(1.12, low + 0.34 * d + 0.34 * Math.max(0, h * 0.5 + 0.5)); };
  for (let i = 0; i < n; i++) {
    // evenly over the ball, a few cards further in
    const y = 1 - 2 * (i + 0.5) / n, a = i * 2.39996 + P.rnd() * 0.5, q = Math.sqrt(1 - y * y), k = 0.58 + 0.28 * P.rnd();
    const dir = V(Math.cos(a) * q, y, Math.sin(a) * q), at = V(c.x + dir.x * r.x * k, c.y + dir.y * r.y * k, c.z + dir.z * r.z * k);
    const out = V(dir.x + (P.rnd() - 0.5) * 1.1, dir.y * 0.6 + (P.rnd() - 0.5) * 0.9, dir.z + (P.rnd() - 0.5) * 1.1).normalize();
    const side = V(0, 1, 0).cross(out).normalize(), up = out.clone().cross(side), roll = P.rnd() * 6.283, s = size * (0.8 + P.rnd() * 0.45);
    const u = up.clone().multiplyScalar(Math.cos(roll)).addScaledVector(side, Math.sin(roll)), w = u.clone().cross(out);
    mid.copy(A).lerp(B, Math.min(1, Math.max(0, y * 0.4 + 0.5 + (P.rnd() - 0.5) * 0.5)));
    P.card(at.addScaledVector(u, -s), u.multiplyScalar(2 * s), w.multiplyScalar(s), LEAF.broad, mid.getHex(), shade, normal);
  }
}

function broadTree(seed, color, top, { trunk = 0x7a6248, h = 1, spread = 1, cards = 38 } = {}) {
  const P = new Plant(seed), lean = (P.rnd() - 0.5) * 0.5;
  P.tube([[0, -0.6, 0, 0.62], [0.03, 0.5, 0, 0.42], [lean * 0.5, 3 * h, 0.1, 0.3], [lean, 5.6 * h, 0.2, 0.17]], 7, trunk, { repeat: 2, shade: [0.75, 0.6] });
  for (const [a, y, l] of [[0.6, 2.7, 2.1], [2.8, 3.2, 1.9], [4.5, 2.9, 1.8]]) P.tube([[lean * 0.4, y * h, 0.05, 0.16], [Math.cos(a) * l * 0.55, (y + 1.1) * h, Math.sin(a) * l * 0.55, 0.11], [Math.cos(a) * l, (y + 2.4) * h, Math.sin(a) * l, 0.05]], 4, trunk, { shade: [0.6, 0.5] });
  const n = Math.round(cards * 0.5);
  crown(P, V(lean, 6.7 * h, 0), V(3.0 * spread, 2.7 * h, 3.0 * spread), n, 1.5, color, top);
  crown(P, V(1.9 * spread, 5.5 * h, 0.9), V(2.0, 1.7, 2.0), Math.round(cards * 0.25), 1.25, color, top, { low: 0.34 });
  crown(P, V(-1.7 * spread, 5.8 * h, -0.9), V(2.0, 1.8, 2.0), Math.round(cards * 0.25), 1.25, color, top, { low: 0.36 });
  return P.geometry();
}

function fir(seed, color, top, { h = 13, w = 3.1, tiers = 9, per = 6, bare = 1.4 } = {}) {
  const P = new Plant(seed), A = new THREE.Color(color), B = new THREE.Color(top), c = new THREE.Color();
  P.tube([[0, -0.6, 0, 0.42], [0, h * 0.4, 0, 0.26], [0, h * 0.96, 0, 0.04]], 6, 0x6b5541, { repeat: 2, shade: [0.8, 0.5] });
  const radius = (y) => w * Math.pow(Math.max(0, 1 - (y - bare) / (h - bare)), 0.82) + 0.25;
  const normal = (p) => V(p.x, 0.5 + radius(p.y) * 0.32, p.z).normalize();
  const shade = (p) => Math.min(1.1, 0.36 + 0.5 * Math.min(1, Math.hypot(p.x, p.z) / radius(p.y)) + 0.26 * (p.y / h));
  // three whole-tree cards give the outline from afar; the branches give it depth up close
  for (let k = 0; k < 3; k++) { const a = k * 1.0472 + 0.3; c.copy(A).lerp(B, 0.3); P.card(V(0, bare - 0.6, 0), V(0, h - bare + 0.6, 0), V(Math.cos(a) * w * 0.98, 0, Math.sin(a) * w * 0.98), LEAF.fir, c.getHex(), (p) => 0.5 + 0.35 * (p.y / h), normal); }
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers, y = bare + 0.7 + (h - bare - 1.2) * Math.pow(t, 0.92), n = Math.max(3, Math.round(per * (1 - t * 0.45)));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 6.283 + i * 1.7 + P.rnd() * 0.5, len = radius(y) * (0.95 + P.rnd() * 0.22), droop = 0.34 + 0.22 * (1 - t) + P.rnd() * 0.12;
      const out = V(Math.cos(a), -droop, Math.sin(a)).normalize(), side = V(-Math.sin(a), (P.rnd() - 0.5) * 0.7, Math.cos(a)).normalize();
      c.copy(A).lerp(B, 0.15 + t * 0.5 + P.rnd() * 0.3);
      P.card(V(0, y + 0.35, 0), out.multiplyScalar(len), side.multiplyScalar(len * 0.46), LEAF.fir, c.getHex(), shade, normal);
    }
  }
  return P.geometry();
}

function palmTree(seed, h = 9.4) {
  const P = new Plant(seed), pts = [], n = 6;
  let top = V();
  for (let i = 0; i <= n; i++) { const t = i / n, x = 1.5 * t * t; pts.push([x, -0.5 + (h + 0.5) * t, 0, 0.36 - 0.17 * t + (i === 0 ? 0.14 : 0)]); top = V(x, h, 0); }
  P.tube(pts, 7, 0xa88f6c, { repeat: 1, shade: [0.72, 0.95] });
  const fronds = 13, [u0, v0, u1, v1] = LEAF.palm, um = (u0 + u1) / 2;
  for (let k = 0; k < fronds; k++) {
    const a = (k / fronds) * 6.283 * 2.02 + P.rnd() * 0.3, old = k / fronds, len = 4.1 + P.rnd() * 1.1, rise = 1.25 - old * 1.35;   // young ones stand, old ones hang
    const dir = V(Math.cos(a), 0, Math.sin(a)), side = V(-Math.sin(a), 0, Math.cos(a)), base = P.pos.length / 3, S = 4;
    const color = new THREE.Color(0x7f9b3a).lerp(new THREE.Color(old > 0.86 ? 0xb39a55 : 0x5f8236), old).getHex();
    for (let i = 0; i <= S; i++) {
      const t = i / S, p = top.clone().addScaledVector(dir, len * (t - 0.12 * t * t)); p.y += len * (rise * 0.42 * t - (0.62 + old * 0.25) * t * t);
      const w = 0.98 * (1 - t * 0.25), nn = V(dir.x * 0.4, 1, dir.z * 0.4).normalize(), sh = 0.62 + 0.42 * t;
      const l = p.clone().addScaledVector(side, -w), r = p.clone().addScaledVector(side, w); l.y -= 0.34; r.y -= 0.34;
      P.vert(l, nn, u0, v0 + (v1 - v0) * t, color, sh); P.vert(p, nn, um, v0 + (v1 - v0) * t, color, sh * 1.08); P.vert(r, nn, u1, v0 + (v1 - v0) * t, color, sh);
    }
    for (let i = 0; i < S; i++) for (const o of [0, 1]) { const q = base + i * 3 + o; P.idx.push(q, q + 1, q + 3, q + 1, q + 4, q + 3); }
  }
  for (let k = 0; k < 4; k++) { const a = k * 1.7, x = top.x + Math.cos(a) * 0.32, z = Math.sin(a) * 0.32, y = top.y - 0.42; P.tube([[x, y - 0.2, z, 0.04], [x, y, z, 0.2], [x, y + 0.2, z, 0.04]], 5, 0x7d5b34, { shade: [0.7, 0.9] }); }
  return P.geometry();
}

function saguaro(seed) {
  const P = new Plant(seed), green = 0x7f9a5c, opt = { repeat: 7, shade: [0.72, 1.02], cap: true };
  const column = (x, z, y0, y1, r) => P.tube([[x, y0, z, r * 0.9], [x, y0 + (y1 - y0) * 0.35, z, r], [x, y1 - r * 0.7, z, r * 0.95], [x, y1 - r * 0.2, z, r * 0.66], [x, y1, z, 0.02]], 14, green, opt);
  column(0, 0, -0.5, 7.6, 0.56);
  for (const [a, y, out, up] of [[0.3, 3.1, 1.45, 2.9], [3.5, 4.1, 1.25, 2.1], [1.9, 2.5, 1.2, 1.7]]) {
    const c = Math.cos(a), s = Math.sin(a), pts = [];
    for (let i = 0; i <= 4; i++) { const t = i / 4 * Math.PI / 2; pts.push([c * (0.3 + (out - 0.3) * Math.sin(t)), y + (1 - Math.cos(t)) * 0.75 - 0.1, s * (0.3 + (out - 0.3) * Math.sin(t)), 0.33]); }
    P.tube(pts, 9, green, { repeat: 5, shade: [0.7, 0.85] });
    column(c * out, s * out, y + 0.5, y + 0.5 + up, 0.35);
  }
  return P.geometry();
}

function bush(seed, color, top, { n = 15, r = 1.25, flat = 0.75 } = {}) {
  const P = new Plant(seed);
  crown(P, V(0, r * 0.45, 0), V(r * 1.15, r * flat, r * 1.05), n, r * 0.62, color, top, { low: 0.36 });
  crown(P, V(r * 0.95, r * 0.3, r * 0.35), V(r * 0.7, r * flat * 0.7, r * 0.7), Math.round(n * 0.45), r * 0.48, color, top, { low: 0.34 });
  return P.geometry();
}

function boulder(seed, color, { sx = 1.25, sy = 0.78, sz = 1.05 } = {}) {
  const P = new Plant(seed), g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position, seen = new Map(), [u0, v0, u1, v1] = LEAF.stone, n = V(), pts = [];
  // chip a ball with a few flat cuts, so it has faces and edges like broken stone
  const cuts = Array.from({ length: 9 }, () => [V(P.rnd() - 0.5, P.rnd() - 0.35, P.rnd() - 0.5).normalize(), 0.62 + P.rnd() * 0.26]);
  for (let i = 0; i < p.count; i++) {
    const v = V().fromBufferAttribute(p, i), key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    let k = seen.get(key);
    if (k === undefined) { for (const [d, m] of cuts) { const o = v.dot(d) - m; if (o > 0) v.addScaledVector(d, -o); } v.multiplyScalar(1 + (P.rnd() - 0.5) * 0.05); k = pts.length; pts.push(v); seen.set(key, k); }
    P.idx.push(k);
  }
  const nn = pts.map(() => V()), e1 = V(), e2 = V();
  for (const v of pts) { v.x *= sx; v.y *= sy; v.z *= sz; }
  for (let i = 0; i < P.idx.length; i += 3) { const [a, b, c] = P.idx.slice(i, i + 3); n.crossVectors(e1.subVectors(pts[b], pts[a]), e2.subVectors(pts[c], pts[a])); nn[a].add(n); nn[b].add(n); nn[c].add(n); }
  pts.forEach((v, i) => { const m = nn[i].normalize(); P.vert(V(v.x, v.y + 0.42, v.z), m, u0 + (u1 - u0) * Math.abs((v.x * 0.55 + v.z * 0.3 + 4) % 2 - 1), v0 + (v1 - v0) * Math.abs((v.y * 1.1 + v.z * 0.4 + 4) % 2 - 1), color, 0.62 + 0.5 * Math.max(0, m.y * 0.5 + 0.5)); });
  return P.geometry();
}

/** Grass blades: three crossed cards. */
function tuft(seed, color, h = 0.62, w = 0.62) {
  const P = new Plant(seed);
  for (let k = 0; k < 3; k++) { const a = k * 1.05 + P.rnd() * 0.4, o = V((P.rnd() - 0.5) * 0.5, -0.05, (P.rnd() - 0.5) * 0.5); P.card(o, V((P.rnd() - 0.5) * 0.15, h * (0.8 + P.rnd() * 0.4), (P.rnd() - 0.5) * 0.15), V(Math.cos(a) * w, 0, Math.sin(a) * w), LEAF.grass, color, (p) => (p.y > 0.1 ? 1.05 : 0.62), () => V(0, 1, 0)); }
  return P.geometry();
}

/** Species geometries, built on first use. */
const SPECIES = {};
const BUILD = {
  spirePine: () => fir(2, 0x658947, 0xa2be5f, { h: 14.5, w: 2.7, tiers: 11, per: 5 }),
  stackPine: () => fir(3, 0x5a7e46, 0x91b258, { h: 11.5, w: 3.5, tiers: 9, per: 6, bare: 1.1 }),
  snowPine: () => fir(4, 0x6f8f7c, 0xffffff, { h: 12.5, w: 3.0, tiers: 10, per: 6, bare: 1.1 }),
  frostPine: () => fir(2, 0x47694a, 0xa9c4b0, { h: 14.5, w: 2.7, tiers: 11, per: 5 }),
  oak: () => broadTree(11, 0x6d8439, 0xa3b752, { spread: 1.12, cards: 44 }),
  birch: () => broadTree(15, 0x8a9a45, 0xc0c768, { trunk: 0xc9c4b8, h: 1.18, spread: 0.72, cards: 34 }),
  roundAutumn: () => broadTree(12, 0xa85f28, 0xdd9a3e),
  roundGold: () => broadTree(13, 0xb58f2a, 0xe6c855, { h: 1.05, spread: 0.85 }),
  roundBlossom: () => broadTree(14, 0xd895a8, 0xf6d3da, { h: 0.85, spread: 0.92 }),
  palm: () => palmTree(5),
  palmTall: () => palmTree(6, 12),
  saguaro: () => saguaro(7),
  bushLime: () => bush(21, 0x74893d, 0xaebc5c),
  bushYellow: () => bush(22, 0x948f3a, 0xd9cd60),
  bushDark: () => bush(23, 0x51703a, 0x86a052),
  bushDry: () => bush(24, 0x97895a, 0xc9b888, { n: 11, r: 0.95, flat: 0.6 }),
  bushPink: () => bush(25, 0xa8667f, 0xe5b3c2),
  bushSnow: () => bush(26, 0x71826f, 0xe6ecee),
  rockGrey: () => boulder(31, 0xaaa79f),
  rockLight: () => boulder(32, 0xb9b8b4, { sx: 1.1, sy: 0.95 }),
  rockRed: () => boulder(33, 0xc08058, { sx: 1.35, sy: 0.85 }),
  tuftGreen: () => tuft(41, 0x9fb659),
  tuftDry: () => tuft(42, 0xc7bd7a, 0.7),
  tuftDeep: () => tuft(43, 0x819a4c, 0.55),
};

function species(name) {
  if (!SPECIES[name]) SPECIES[name] = BUILD[name]();
  return SPECIES[name];
}

/** Which trees grow in each biome, with weights. */
const TREES = {
  forest: [['spirePine', 0.42], ['stackPine', 0.33], ['oak', 0.13], ['birch', 0.12]],
  alpine: [['snowPine', 0.55], ['frostPine', 0.45]],
  meadow: [['oak', 0.42], ['birch', 0.2], ['roundAutumn', 0.1], ['roundGold', 0.08], ['roundBlossom', 0.04], ['stackPine', 0.16]],
  park: [['oak', 0.5], ['roundBlossom', 0.2], ['birch', 0.3]],
  coast: [['palm', 0.5], ['palmTall', 0.3], ['oak', 0.2]],
  desert: [['saguaro', 1]],
};
/** Bushes and boulders for the undergrowth of each biome. */
const UNDER = {
  forest: [['bushDark', 0.5], ['bushLime', 0.2], ['rockGrey', 0.3]],
  alpine: [['rockLight', 0.6], ['bushSnow', 0.4]],
  meadow: [['bushLime', 0.42], ['bushYellow', 0.2], ['bushPink', 0.08], ['rockGrey', 0.3]],
  park: [['bushLime', 0.5], ['bushPink', 0.2], ['bushDark', 0.3]],
  coast: [['bushLime', 0.6], ['rockLight', 0.4]],
  desert: [['bushDry', 0.5], ['rockRed', 0.5]],
};
/** Grass along the verges. */
const GRASS = {
  forest: [['tuftDeep', 0.7], ['tuftGreen', 0.3]], meadow: [['tuftGreen', 0.6], ['tuftDry', 0.4]], park: [['tuftGreen', 1]],
  coast: [['tuftGreen', 0.5], ['tuftDry', 0.5]], desert: [['tuftDry', 1]],
};
const LAYERS = { trees: [TREES, 1], under: [UNDER, 5], grass: [GRASS, 6] };
/** Whether a biome has grass to plant along its roads. */
export const hasGrass = (biome) => !!GRASS[biome];

function pick(table, r) {
  let acc = 0;
  for (const [name, w] of table) { acc += w; if (r < acc) return name; }
  return table[table.length - 1][0];
}
/** Radius of what a car cannot drive through at a plant's foot, in metres at scale 1: trunks and boulders. Bushes and grass give way. */
const SOLID = { birch: 0.32, palm: 0.34, palmTall: 0.34, saguaro: 0.5, rockGrey: 1.05, rockLight: 1, rockRed: 1.15 };
/** The same for the plant at `p` ([x, z, scale, ...]) of a biome's layer, scaled; 0 if a car drives through it. */
export function solidRadius(biome, layer, p) {
  const [tables, salt] = LAYERS[layer], name = pick(tables[biome], hash(p[0], p[1], salt));
  return (SOLID[name] ?? (layer === 'trees' ? 0.42 : 0)) * p[2];
}
const squashOf = (x, z, layer) => (layer === 'trees' ? 0.92 + hash(x, z, 8) * 0.22 : 0.8 + hash(x, z, 9) * 0.5);

/**
 * Plant vegetation into `g`. positions: [x, z, scale, rotation, groundY].
 * `biome` is a key of TREES/UNDER/GRASS; `layer` 'trees', 'under' (bushes and boulders) or 'grass'.
 */
export function addVegetation(g, biome, positions, highQ, layer = 'trees') {
  const [tables, salt] = LAYERS[layer], table = tables[biome];
  if (!table || !positions.length) return;
  const groups = new Map();
  for (const p of positions) {
    const name = pick(table, hash(p[0], p[1], salt));
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(p);
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  for (const [name, list] of groups) {
    const mesh = new THREE.InstancedMesh(species(name), material(), list.length);
    list.forEach(([x, z, sc, rot, y = 0], i) => {
      q.setFromAxisAngle(up, rot);
      m.compose(v.set(x, y - (layer === 'grass' ? 0 : 0.2 * sc), z), q, s.set(sc, sc * squashOf(x, z, layer), sc));
      mesh.setMatrixAt(i, m);
      const l = 0.82 + hash(x, z, 3) * 0.32;
      mesh.setColorAt(i, col.setRGB(l * (0.94 + hash(z, x, 4) * 0.12), l, l * 0.98));
    });
    mesh.computeBoundingSphere();
    mesh.castShadow = highQ && layer === 'trees';
    mesh.receiveShadow = highQ;
    g.add(mesh);
  }
}

/**
 * The same plants as addVegetation, baked into one mesh: one draw call for everything in
 * `parts` ([[biome, positions, layer], ...]) instead of one per species and layer. Used for
 * the open world's terrain chunks, where instancing per species meant a few hundred calls.
 */
export function vegetationMesh(parts, highQ) {
  const it = vegetationSteps(parts, highQ);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}

/** vegetationMesh as a generator that pauses every few thousand vertices, for streaming within a time budget. */
export function* vegetationSteps(parts, highQ) {
  const items = [];
  for (const [biome, positions, layer] of parts) {
    const [tables, salt] = LAYERS[layer], table = tables[biome];
    if (!table) continue;
    for (const p of positions) items.push([species(pick(table, hash(p[0], p[1], salt))), p, layer]);
  }
  if (!items.length) return null;
  let n = 0, ni = 0;
  for (const [g] of items) { n += g.attributes.position.count; ni += g.index.count; }
  // 24 bytes a vertex: normals, colours (sRGB) and texture coordinates are packed into bytes and shorts
  const pos = new Float32Array(n * 3), nor = new Int8Array(n * 4), col = new Uint8Array(n * 4), uv = new Uint16Array(n * 2), idx = new Uint32Array(ni);
  let o = 0, io = 0, pause = 2500;
  for (const [g, [x, z, sc, rot, y = 0], layer] of items) {
    if (o > pause) { pause = o + 2500; yield; }
    // a turn about the upright axis and a scale: written out, it is several times faster than matrices
    const c = Math.cos(rot), s = Math.sin(rot), sy = sc * squashOf(x, z, layer), y0 = y - (layer === 'grass' ? 0 : 0.2 * sc);
    const l = 0.9 + hash(x, z, 3) * 0.2, lr = l * (0.96 + hash(z, x, 4) * 0.08);
    const P = g.attributes.position.array, N = g.attributes.normal.array, C = g.attributes.color.array, I = g.index.array, count = P.length / 3;
    for (let i = 0; i < I.length; i++) idx[io++] = I[i] + o;
    uv.set(g.attributes.uv.array, o * 2);
    for (let i = 0, a = 0, b = 0; i < count; i++, a += 3, b += 4, o++) {
      const px = P[a] * sc, pz = P[a + 2] * sc, nx = N[b], nz = N[b + 2], k = o * 4;
      pos[o * 3] = x + px * c + pz * s; pos[o * 3 + 1] = y0 + P[a + 1] * sy; pos[o * 3 + 2] = z - px * s + pz * c;
      nor[k] = nx * c + nz * s; nor[k + 1] = N[b + 1]; nor[k + 2] = nz * c - nx * s;
      col[k] = Math.min(255, C[b] * lr); col[k + 1] = Math.min(255, C[b + 1] * l); col[k + 2] = Math.min(255, C[b + 2] * l); col[k + 3] = 255;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, material());
  mesh.castShadow = highQ; mesh.receiveShadow = highQ;
  return mesh;
}
