// Toolkit behind the car designs: the materials all cars share, a kit that collects the parts
// of one car, and a merge pass that keeps each car to a handful of draw calls.
import * as THREE from 'three';
import { addGloss, foldKey, surfaceMaterial, surfaceArrays, writeSurface, setSurfaceAttributes } from './surface.js';

export const PIVOT = 0.36; // body roll/pitch pivot height (the old WHEEL_R)

/** Mesh density multiplier: 1 for high quality, lower for the 'low' graphics setting. */
export const detail = { f: 1 };
const res = (n, min = 2) => Math.max(min, Math.round(n * detail.f));

/* ------------------------------------------------------------ merging */

/**
 * Merge every mesh below `parent` into one indexed mesh per material. Meshes flagged
 * userData.keep stay. With `fold`, plain-coloured materials are folded together into shared
 * surface materials (see surface.js): one mesh per fold group instead of one per material.
 */
export function mergeByMaterial(parent, { fold = false } = {}) {
  parent.updateMatrixWorld(true);
  const inv = parent.matrixWorld.clone().invert();
  const groups = new Map();
  const doomed = [];
  parent.traverse(o => {
    if (!o.isMesh || o.userData.keep) return;
    const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    const fk = fold ? foldKey(o.material) : null;
    const key = fk ? 'fold:' + fk : o.material;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ g: o.geometry, m, shadow: o.castShadow, mat: o.material, fk });
    doomed.push(o);
  });
  for (const o of doomed) o.removeFromParent();
  const v = new THREE.Vector3(), nm = new THREE.Matrix3();
  for (const list of groups.values()) {
    const fk = list[0].fk, physical = !!fk && list[0].mat.type === 'MeshPhysicalMaterial';
    const mat = fk ? surfaceMaterial(fk, list[0].mat) : list[0].mat;
    let nv = 0, ni = 0;
    for (const { g } of list) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idx = new Uint32Array(ni);
    const surf = fk ? surfaceArrays(nv, physical) : null;
    let vo = 0, io = 0, shadow = false;
    for (const { g, m, shadow: s, mat: partMat } of list) {
      shadow = shadow || s;
      if (!g.attributes.normal) g.computeVertexNormals();
      nm.getNormalMatrix(m);
      const flip = m.determinant() < 0;
      const P = g.attributes.position, N = g.attributes.normal;
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(m); pos[(vo + i) * 3] = v.x; pos[(vo + i) * 3 + 1] = v.y; pos[(vo + i) * 3 + 2] = v.z;
        v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor[(vo + i) * 3] = v.x; nor[(vo + i) * 3 + 1] = v.y; nor[(vo + i) * 3 + 2] = v.z;
      }
      const I = g.index, cnt = I ? I.count : P.count;
      for (let t = 0; t < cnt; t += 3) {
        const a = I ? I.getX(t) : t, b = I ? I.getX(t + 1) : t + 1, c = I ? I.getX(t + 2) : t + 2;
        idx[io++] = a + vo; idx[io++] = (flip ? c : b) + vo; idx[io++] = (flip ? b : c) + vo;
      }
      if (surf) writeSurface(surf, vo, P.count, partMat);
      vo += P.count;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    if (surf) setSurfaceAttributes(geo, surf);
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = shadow; mesh.receiveShadow = true;
    parent.add(mesh);
  }
}

/* ------------------------------------------------------------ materials */

const role = (m, r) => { m.userData.role = r; return m; };
let SHARED = null;

/** Soft round glow sprite (white core fading out) for lamp halos. */
function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.75)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.18)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** Tinted window glass: you can see the seats through it, and it turns to a mirror at a shallow angle. */
function windowGlass() {
  const m = new THREE.MeshPhysicalMaterial({ color: 0x05080a, roughness: 0.04, metalness: 0, clearcoat: 1, clearcoatRoughness: 0, transparent: true, opacity: 0.7, depthWrite: true });
  m.onBeforeCompile = (sh) => {
    addGloss(sh, 0.8, 1.4);
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `
  outgoingLight /= 1.0 + 1.4 * dot(outgoingLight, vec3(0.333));      // a light box in the glass stays a sheen, not a white sheet
  { float f = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0); diffuseColor.a = clamp(max(diffuseColor.a + 0.3 * f * f * f, dot(outgoingLight, vec3(0.5))), 0.0, 1.0); }
  #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'window';
  return m;
}
/** Materials shared by every car. Per-car roles (paint, accent, …) are placeholders swapped per instance. */
export function sharedMaterials() {
  if (SHARED) return SHARED;
  const S = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.2, ...o });
  const P = (color, o = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.1, ...o });
  const E = (color, emissive, emissiveIntensity) => new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity, roughness: 0.2, metalness: 0.1 });
  SHARED = {
    paint: role(P(0xffffff), 'paint'),
    accent: role(P(0xffffff), 'accent'),
    accent2: role(P(0xffffff), 'accent2'),
    tail: role(E(0x3a0000, 0xff1a1a, 0.8), 'tail'),
    // additive halo in front of the tail lamps; its opacity follows the brakes like the lamps
    glow: role(new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xff2412, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), 'glow'),
    plate: role(S(0xffffff, { transparent: true, roughness: 0.4 }), 'plate'),
    num: role(S(0xffffff, { transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2 }), 'num'),
    carbon: P(0x15161a, { roughness: 0.45, metalness: 0.3, clearcoatRoughness: 0.22 }),
    gloss: P(0x0b0b0d, { roughness: 0.2, metalness: 0.3 }),
    trim: S(0x131417, { roughness: 0.75, metalness: 0.1 }),
    grille: S(0x060607, { roughness: 0.95, metalness: 0.0, side: THREE.DoubleSide }),
    chrome: S(0xf2f3f5, { roughness: 0.05, metalness: 1.0 }),
    alu: S(0xc3c7ce, { roughness: 0.22, metalness: 1.0 }),
    brightChrome: S(0xf6f8fb, { roughness: 0.12, metalness: 0.92 }),
    gunmetal: S(0x3a3d44, { roughness: 0.3, metalness: 0.9 }),
    blackRim: S(0x17181b, { roughness: 0.35, metalness: 0.6 }),
    gold: S(0xc8a24a, { roughness: 0.28, metalness: 1.0 }),
    whiteRim: S(0xf0f0f0, { roughness: 0.35, metalness: 0.1 }),
    rimInner: S(0x1d1e22, { roughness: 0.5, metalness: 0.6, side: THREE.DoubleSide }),
    tyre: S(0x161618, { roughness: 0.93, metalness: 0.0 }),
    disc: S(0x6a6d72, { roughness: 0.45, metalness: 0.85 }),
    caliperRed: S(0xc8161b, { roughness: 0.35, metalness: 0.3 }),
    caliperYellow: S(0xf0c000, { roughness: 0.35, metalness: 0.3 }),
    caliperBlack: S(0x1a1a1a, { roughness: 0.35, metalness: 0.3 }),
    caliperBlue: S(0x1f4fd1, { roughness: 0.35, metalness: 0.3 }),
    pirelliRed: S(0xe0161b, { roughness: 0.6 }),
    white: S(0xf4f4f2, { roughness: 0.45 }),
    clear: new THREE.MeshStandardMaterial({ color: 0xa9bcc4, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false }),   // an open car's windscreen
    window: windowGlass(),
    glass: P(0x070a0d, { roughness: 0.03, metalness: 0, clearcoatRoughness: 0.0 }),
    lens: P(0x23282f, { roughness: 0.12, metalness: 0.75, clearcoatRoughness: 0.0 }),
    lamp: E(0xffffff, 0xeef4ff, 1.6),
    drl: E(0xffffff, 0xf4f8ff, 3.2),
    amber: E(0xffa23a, 0xff8a10, 1.2),
    liner: S(0x0a0a0b, { roughness: 1, metalness: 0, side: THREE.DoubleSide }),
    interior: S(0x16161a, { roughness: 0.85, side: THREE.DoubleSide }),
    seat: S(0x2a2b30, { roughness: 0.7 }),
    mirror: S(0x9fb0bb, { roughness: 0.05, metalness: 1 }),
    leather: S(0x5a2a1c, { roughness: 0.6 }),
    wood: S(0x6b3f1d, { roughness: 0.4 }),
    helmet: P(0xf2f2f2, { roughness: 0.2 }),
  };
  return SHARED;
}

/* ------------------------------------------------------------ kit */

/** Collects the parts of one car template. Everything is authored in absolute car space (y up from the ground). */
export class Kit {
  constructor() {
    this.M = sharedMaterials();
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.body.userData.tag = 'body';
    this.body.position.y = PIVOT;
    this.root.add(this.body);
    this.shell = new THREE.Group();
    this.shell.position.y = -PIVOT;
    this.body.add(this.shell);
    this.wheelGroups = [];
    this.style = null;   // 'arcade': bold paint, bright glowing lamps (see carmodels instanceMaterials)
  }

  mesh(geo, mat, parent = this.shell) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true; m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  box(w, h, d, x, y, z, mat, rx = 0, ry = 0, rz = 0) {
    const m = this.mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    return m;
  }
  /** Cylinder along an axis ('x' | 'y' | 'z'). */
  cyl(r0, r1, len, x, y, z, mat, axis = 'z', seg = 16, open = false) {
    const g = new THREE.CylinderGeometry(r0, r1, len, seg, 1, open);
    if (axis === 'x') g.rotateZ(Math.PI / 2); else if (axis === 'z') g.rotateX(Math.PI / 2);
    const m = this.mesh(g, mat);
    m.position.set(x, y, z);
    return m;
  }
  tube(pts, r, mat, seg = 40, closed = false, radial = 8) {
    const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), closed, 'centripetal');
    return this.mesh(new THREE.TubeGeometry(curve, res(seg, 4), r, radial, closed), mat);
  }
  /** Flat plate from a plan-view outline [[x, z], ...] at height y, `thick` upward. */
  plate(pts, y, thick, mat, bevel = 0) {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z))), { depth: thick, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1 });
    g.rotateX(-Math.PI / 2);
    const m = this.mesh(g, mat);
    m.position.y = y;
    return m;
  }
  /** Flat textured plane (numbers). Normal along +x, +z or +y by `axis`, sign by `facing`. */
  decal(w, h, x, y, z, mat, axis = 'x', facing = 1, tilt = 0) {
    const g = new THREE.PlaneGeometry(w, h);
    if (axis === 'x') g.rotateY(facing > 0 ? Math.PI / 2 : -Math.PI / 2);
    else if (axis === 'y') { g.rotateX(-Math.PI / 2); if (facing < 0) g.rotateY(Math.PI); }
    else if (facing < 0) g.rotateY(Math.PI);
    const m = this.mesh(g, mat);
    m.position.set(x, y, z);
    if (tilt) { if (axis === 'y') m.rotation.x = tilt; else m.rotation.z = tilt; }
    m.userData.keep = true; m.castShadow = false;
    return m;
  }
  /** Glow halo: a soft additive sprite on a vertical plane at z, facing rear (-1) or front (+1). */
  glow(x, y, z, w, h, facing = -1) {
    const g = new THREE.PlaneGeometry(w, h);
    if (facing < 0) g.rotateY(Math.PI);
    const m = new THREE.Mesh(g, this.M.glow);
    m.position.set(x, y, z + facing * 0.03);
    m.userData.keep = true;   // keeps its UVs (merging drops them)
    m.renderOrder = 2;
    this.shell.add(m);
    return m;
  }
  finish() {
    mergeByMaterial(this.shell, { fold: true });
    this.root.userData.style = this.style;
    return this.root;
  }
}
