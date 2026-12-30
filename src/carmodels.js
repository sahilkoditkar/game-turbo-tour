// Car models in the game: templates of the designs in cardesigns.js, built once per shape and
// cloned per car, with paint, livery colours, brake lights and race numbers swapped per car,
// and one-draw-call versions for cars seen from a distance.
import * as THREE from 'three';
import { readSurface, paintShader } from './surface.js';
import { DESIGNS } from './cardesigns.js';
import { Kit, detail, sharedMaterials } from './carkit.js';

/* ================================================================ instances */

const TEMPLATES = new Map();
function template(shape, quality) {
  const key = shape + ':' + quality;
  if (!TEMPLATES.has(key)) {
    detail.f = { low: 0.6, far: 0.34 }[quality] ?? 1;
    const k = new Kit();
    (DESIGNS[shape] || DESIGNS.classic)(k);
    TEMPLATES.set(key, k.finish());
    detail.f = 1;
  }
  return TEMPLATES.get(key);
}

/** Build the models of these shapes ahead of time, a car per step, with `tick(share done)` awaited between them. */
export async function warmModels(shapes, quality, tick) {
  const list = [...new Set(shapes)];
  for (let i = 0; i < list.length; i++) { template(list[i], quality); liteGeometry(list[i]); await tick((i + 1) / list.length); }
}

function numberTexture(n, plate) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = plate ? 160 : 256;
  const x = c.getContext('2d');
  x.textAlign = 'center'; x.textBaseline = 'middle';
  if (plate) {
    x.fillStyle = '#ffffff';
    x.fillRect(6, 6, 244, 148);
    x.lineWidth = 8; x.strokeStyle = '#111'; x.strokeRect(6, 6, 244, 148);
    x.fillStyle = '#111'; x.font = 'bold 112px Arial, sans-serif';
    x.fillText(String(n), 128, 86);
  } else {
    x.font = 'italic bold 180px Arial, sans-serif';
    x.lineWidth = 16; x.strokeStyle = '#111'; x.strokeText(String(n), 128, 136);
    x.fillStyle = '#fff'; x.fillText(String(n), 128, 136);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function instanceMaterials(color, style) {
  const S = sharedMaterials();
  const c = new THREE.Color(color);
  const hsl = {}; c.getHSL(hsl, THREE.SRGBColorSpace);   // judge lightness as the eye sees it, not in linear space
  const light = hsl.l > 0.62 || (hsl.h > 0.1 && hsl.h < 0.2 && hsl.l > 0.45);
  const arcade = style === 'arcade';
  const paint = S.paint.clone(); paint.color.copy(c);
  // arcade: solid candy colour under the lacquer (low metalness), lamps that glow; the others are metallics
  paint.metalness = arcade ? 0.18 : 0.42; paint.roughness = arcade ? 0.4 : 0.32; paint.clearcoat = 1; paint.clearcoatRoughness = 0.03; paint.specularIntensity = 0.35;
  paintShader(paint, { flake: arcade ? 0.35 : 0.6 });
  const accent = S.accent.clone(); accent.color.set(light ? 0x15171c : 0xf3f3f1); accent.metalness = arcade ? 0.05 : 0.2; accent.clearcoatRoughness = 0.04; paintShader(accent, { flake: 0 });
  const accent2 = S.accent2.clone(); accent2.color.copy(c).offsetHSL(0, 0, light ? -0.3 : -0.18); accent2.metalness = arcade ? 0.1 : 0.4; accent2.clearcoatRoughness = 0.04; paintShader(accent2, { flake: 0.3 });
  const tail = S.tail.clone();
  tail.userData.idle = 0.8; tail.userData.brake = 3.5;
  // arcade lamps skip tone mapping so they stay a deep, saturated red instead of washing out to orange
  if (arcade) { tail.color.set(0x5a0000); tail.emissive.set(0xff1808); tail.toneMapped = false; tail.userData.idle = 0.85; tail.userData.brake = 1.6; tail.emissiveIntensity = 0.85; }
  const glow = S.glow.clone();
  glow.userData.idle = 0.55; glow.userData.brake = 1.0; glow.opacity = 0.55;
  const n = (Math.imul(color >>> 0, 2654435761) >>> 0) % 98 + 2;
  const plate = S.plate.clone(); plate.map = numberTexture(n, true);
  const num = S.num.clone(); num.map = numberTexture(n, false);
  return { paint, accent, accent2, tail, glow, plate, num };
}

/* ------------------------------------------------------------------ distant cars */

const LITE = new Map();
/**
 * One merged geometry per shape for cars seen from a distance: every part of the coarsest
 * model (wheels included, standing still) in a single mesh, each vertex carrying its part's
 * colour, and a role (1 paint, 2 accent, 3 darker paint) so the paint stays per car.
 */
function liteGeometry(shape) {
  if (LITE.has(shape)) return LITE.get(shape);
  const root = template(shape, 'far');
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const parts = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    const mat = o.material, role = mat.userData.role;
    if (role === 'glow' || role === 'num' || mat.transparent && mat.opacity < 0.5) return;
    const g = o.geometry, P = g.attributes.position;
    if (!P) return;
    const col = new THREE.Color(mat.color || 0xffffff);
    if (mat.emissive && mat.emissiveIntensity > 0.5) col.copy(mat.emissive).multiplyScalar(Math.min(1.4, mat.emissiveIntensity * 0.6));   // lamps read bright
    if (role === 'plate') col.set(0xeeeeee);
    // folded parts (surface.js) carry their colour and glow per vertex
    const surf = !!mat.userData.surface;
    parts.push({ g, m: new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld), col, surf, roleId: { paint: 1, accent: 2, accent2: 3 }[role] || 0 });
  });
  let nv = 0, ni = 0;
  for (const { g } of parts) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), colA = new Float32Array(nv * 3), roleA = new Float32Array(nv), idx = new Uint32Array(ni);
  const v = new THREE.Vector3(), nm = new THREE.Matrix3();
  let vo = 0, io = 0;
  const vc = new THREE.Color(), ve = new THREE.Color();
  for (const { g, m, col, surf, roleId } of parts) {
    if (!g.attributes.normal) g.computeVertexNormals();
    nm.getNormalMatrix(m);
    const P = g.attributes.position, N = g.attributes.normal, flip = m.determinant() < 0;
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(m); pos.set([v.x, v.y, v.z], (vo + i) * 3);
      v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor.set([v.x, v.y, v.z], (vo + i) * 3);
      if (surf) {
        // the same rule as for a whole material: a lamp (bright glow) reads as its glow colour
        readSurface(g, i, vc, ve);
        const ei = Math.max(ve.r, ve.g, ve.b);
        if (ei > 0.5) vc.copy(ve).multiplyScalar(Math.min(1.4, ei * 0.6) / ei);
        colA.set([vc.r, vc.g, vc.b], (vo + i) * 3);
      } else colA.set([col.r, col.g, col.b], (vo + i) * 3);
      roleA[vo + i] = roleId;
    }
    const I = g.index, cnt = I ? I.count : P.count;
    for (let t = 0; t < cnt; t += 3) {
      const a = I ? I.getX(t) : t, b = I ? I.getX(t + 1) : t + 1, c = I ? I.getX(t + 2) : t + 2;
      idx[io++] = a + vo; idx[io++] = (flip ? c : b) + vo; idx[io++] = (flip ? b : c) + vo;
    }
    vo += P.count;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colA, 3));
  geo.setAttribute('aRole', new THREE.BufferAttribute(roleA, 1));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
  geo.userData.shared = true;
  LITE.set(shape, geo);
  return geo;
}

/**
 * A car as one draw call, for traffic further away (a full car is one call per material,
 * dozens per car). Same paint and livery colours as buildCarMesh; no moving wheels or brake lights.
 */
export function buildCarLite(shape, color) {
  const c = new THREE.Color(color);
  const hsl = {}; c.getHSL(hsl, THREE.SRGBColorSpace);
  const light = hsl.l > 0.62 || (hsl.h > 0.1 && hsl.h < 0.2 && hsl.l > 0.45);
  const u = { uPaint: { value: c }, uAccent: { value: new THREE.Color(light ? 0x15171c : 0xf3f3f1) }, uAccent2: { value: c.clone().offsetHSL(0, 0, light ? -0.3 : -0.18) } };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.26, metalness: 0.12 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = 'attribute float aRole;\nvarying float vRole;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vRole = aRole;');
    sh.fragmentShader = 'uniform vec3 uPaint;\nuniform vec3 uAccent;\nuniform vec3 uAccent2;\nvarying float vRole;\n' + sh.fragmentShader.replace('#include <color_fragment>',
      '#include <color_fragment>\n  if (vRole > 0.5) diffuseColor.rgb = vRole < 1.5 ? uPaint : vRole < 2.5 ? uAccent : uAccent2;');
  };
  mat.customProgramCacheKey = () => 'car-lite';
  const mesh = new THREE.Mesh(liteGeometry(shape), mat);
  mesh.userData = { wheels: [], frontWheels: [], brakeLights: [], body: null, lite: true };
  return mesh;
}

/**
 * Free what one car from buildCarMesh owns: its paint, livery, lamp and glow materials and
 * its number-plate textures. The geometry and the other materials belong to the shared model
 * template, which every later car of that shape reuses, so they are left alone.
 */
export function disposeCarMesh(mesh) {
  const seen = new Set();
  mesh.traverse((o) => {
    if (!o.isMesh || o.userData.contact) return;
    if (o.userData.lite) { o.material.dispose(); return; }
    for (const m of [].concat(o.material)) {
      if (!m || seen.has(m) || !m.userData.role) continue;
      seen.add(m);
      if (m.userData.role === 'plate' || m.userData.role === 'num') m.map?.dispose();   // per-car canvas textures (the glow sprite is shared)
      m.dispose();
    }
  });
}

/** Switch a car's brake lights (lamps and their glow halos) on or off. */
export function setBrakeLights(list, on) {
  for (const l of list) {
    const m = l.material, v = on ? m.userData.brake : m.userData.idle;
    if (m.isMeshBasicMaterial) m.opacity = v; else m.emissiveIntensity = v;
  }
}

let SHADOW_ONLY = null;
/** Draws nothing on screen: the material of a car's shadow stand-in (see buildCarMesh). */
function shadowOnlyMaterial() {
  if (!SHADOW_ONLY) SHADOW_ONLY = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  return SHADOW_ONLY;
}

/**
 * Build a car mesh. quality: 'high' | 'low'. userData: { wheels, frontWheels, body, brakeLights }.
 * With `shadowProxy` the car's ~35 parts stop casting shadows and one stand-in made from the
 * one-piece car (liteGeometry) casts them instead: one shadow draw call instead of ~35. The
 * stand-in rides on the body, so its shadow rolls and pitches with it; it draws nothing on screen.
 */
export function buildCarMesh(shape, color, quality = 'high', { shadowProxy = false, contact = true } = {}) {
  const g = template(shape, quality).clone(true);
  const mats = instanceMaterials(color, g.userData.style);
  const wheels = [], frontWheels = [], brakeLights = [];
  let body = null;
  g.traverse((o) => {
    const tag = o.userData.tag;
    if (tag === 'body') body = o;
    else if (tag === 'spin') wheels.push(o);
    if (tag === 'steer') frontWheels.push(o);
    if (o.isMesh) {
      const r = o.material.userData.role;
      if (r && mats[r]) o.material = mats[r];
      if (r === 'tail' || r === 'glow') brakeLights.push(o);
    }
  });
  if (shadowProxy && body) {
    let casts = false;
    g.traverse((o) => { if (o.isMesh && o.castShadow) { casts = true; o.castShadow = false; } });
    if (casts) {
      const proxy = new THREE.Mesh(liteGeometry(shape), shadowOnlyMaterial());
      proxy.position.y = -body.position.y;   // the one-piece geometry is in the car's root space
      proxy.castShadow = true;
      body.add(proxy);
    }
  }
  if (contact) g.add(contactShadow(shape));
  g.userData = { wheels, frontWheels, body, brakeLights };
  return g;
}

let CONTACT = null;
const CONTACT_GEO = new Map();
/** The soft dark patch where a car meets the ground: a rounded blot the size of its footprint. */
function contactShadow(shape) {
  if (!CONTACT) {
    const N = 64, d = new Uint8Array(N * N * 4);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = Math.abs((x + 0.5) / N * 2 - 1), v = Math.abs((y + 0.5) / N * 2 - 1);
      const e = (t) => { const k = Math.min(1, Math.max(0, (1 - t) / 0.42)); return k * k * (3 - 2 * k); };
      d[(y * N + x) * 4 + 3] = 255 * e(u) * e(v) * 0.9;
    }
    const map = new THREE.DataTexture(d, N, N); map.magFilter = map.minFilter = THREE.LinearFilter; map.userData.keep = true; map.needsUpdate = true;
    CONTACT = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  }
  if (!CONTACT_GEO.has(shape)) {
    const geo = liteGeometry(shape); if (!geo.boundingBox) geo.computeBoundingBox();
    const b = geo.boundingBox, w = b.max.x - b.min.x, l = b.max.z - b.min.z;
    const p = new THREE.PlaneGeometry(w * 1.22, l * 1.12); p.rotateX(-Math.PI / 2); p.translate((b.max.x + b.min.x) / 2, 0.03, (b.max.z + b.min.z) / 2); p.userData.shared = true;
    CONTACT_GEO.set(shape, p);
  }
  const m = new THREE.Mesh(CONTACT_GEO.get(shape), CONTACT);
  m.userData.contact = true; m.castShadow = m.receiveShadow = false; m.renderOrder = 2;
  return m;
}

/** Beyond this distance (metres) a car from buildCarLOD is drawn as its one-piece version. */
export const CAR_LITE_FROM = 45;

/**
 * A car that switches (THREE.LOD, chosen per camera each frame) between full detail up close,
 * with a one-draw shadow stand-in, and the one-draw buildCarLite beyond CAR_LITE_FROM metres.
 * `liteShadow`: whether the far version casts a shadow too. userData is the full car's.
 */
export function buildCarLOD(shape, color, quality = 'high', { liteShadow = false } = {}) {
  const full = buildCarMesh(shape, color, quality, { shadowProxy: true });
  const lite = buildCarLite(shape, color);
  lite.castShadow = liteShadow;
  lite.add(contactShadow(shape));
  const lod = new THREE.LOD();
  lod.addLevel(full, 0);
  lod.addLevel(lite, CAR_LITE_FROM);
  lod.userData = full.userData;
  return lod;
}

export const MODEL_IDS = Object.keys(DESIGNS);
