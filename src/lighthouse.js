// The lighthouses on the headlands: one shared model, a banded tower with a railed gallery, a
// glass lantern and a keeper's cottage. The lamp is off: it is always day on the island.
import * as THREE from 'three';

const H = 23;                // height of the gallery

function model() {
  const pos = [], nor = [], col = [], idx = [], c = new THREE.Color(), v = new THREE.Vector3(), n = new THREE.Vector3();
  const add = (geo, color, m = new THREE.Matrix4()) => {
    const o = pos.length / 3, P = geo.attributes.position, N = geo.attributes.normal, nm = new THREE.Matrix3().getNormalMatrix(m);
    c.set(color);
    for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(m); n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); pos.push(v.x, v.y, v.z); nor.push(n.x, n.y, n.z); col.push(c.r, c.g, c.b); }
    for (let i = 0; i < geo.index.count; i++) idx.push(geo.index.getX(i) + o);
  };
  const at = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z), cyl = (r1, r0, h, y, color, seg = 28) => add(new THREE.CylinderGeometry(r1, r0, h, seg), color, at(0, y + h / 2, 0));
  const box = (w, h, d, x, y, z, color) => add(new THREE.BoxGeometry(w, h, d), color, at(x, y + h / 2, z));
  const radius = (y) => 3.5 - 1.35 * (y / H) ** 0.8;
  cyl(4.7, 5.4, 6, -5, 0x9a968c);                                                          // stone base, deep enough for a slope
  const bands = 7;
  for (let i = 0; i < bands; i++) { const a = 1 + (H - 1) * i / bands, b = 1 + (H - 1) * (i + 1) / bands; cyl(radius(b), radius(a), b - a, a, i % 2 ? 0xc02a22 : 0xf3f1ea); }
  for (let i = 0; i < 4; i++) { const y = 5 + i * 4.4; box(0.9, 1.5, 0.5, 0, y, radius(y) - 0.18, 0x1c2430); }          // windows up the stair
  box(1.5, 2.7, 0.5, 0, 1, radius(1) - 0.1, 0x2a4a6a);
  cyl(3.5, 2.3, 0.7, H - 0.1, 0xe7e4da); cyl(3.6, 3.6, 0.18, H + 0.6, 0x3a3f48);
  for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; add(new THREE.CylinderGeometry(0.05, 0.05, 1.1, 5), 0xd8dbe0, at(Math.cos(a) * 3.4, H + 1.3, Math.sin(a) * 3.4)); }
  for (const y of [1.25, 1.85]) add(new THREE.TorusGeometry(3.4, 0.055, 5, 36), 0xd8dbe0, at(0, H + y, 0).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)));
  cyl(1.75, 1.75, 0.8, H + 0.7, 0xf3f1ea);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; box(0.12, 2.3, 0.12, Math.cos(a) * 1.62, H + 1.5, Math.sin(a) * 1.62, 0x2b3038); }
  cyl(0.05, 2.15, 1.7, H + 3.8, 0xc02a22); cyl(0.07, 0.07, 1.1, H + 5.4, 0x2b3038, 6);
  // the keeper's cottage beside it
  box(6.4, 7, 5, 8.2, -4, 0.5, 0xf0ece0); box(1.1, 2, 0.2, 8.2, 0, 3.05, 0x2a4a6a); for (const x of [6.2, 10.2]) box(1.1, 1.1, 0.2, x, 1.1, 3.05, 0x26313d);
  const roof = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1); roof.rotateY(Math.PI / 4); add(roof, 0xa3382c, at(8.2, 4.2, 0.5).multiply(new THREE.Matrix4().makeScale(7.6, 2.4, 6.2)));
  box(0.8, 2.2, 0.8, 10.2, 4, -0.6, 0x9a968c);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

/** All of them: `places` is [{ x, y, z, rot }]. They go with the scene (disposeScene). */
export function lighthouses(places, highQ) {
  const group = new THREE.Group(), geo = model(), mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });
  const glass = new THREE.MeshStandardMaterial({ color: 0xbfd4dc, roughness: 0.15, metalness: 0.1 }), lantern = new THREE.CylinderGeometry(1.5, 1.5, 2.3, 16);
  for (const p of places) {
    const m = new THREE.Mesh(geo, mat); m.position.set(p.x, p.y, p.z); m.rotation.y = p.rot; m.castShadow = highQ; m.receiveShadow = true;
    const g = new THREE.Mesh(lantern, glass); g.position.y = H + 2.65; m.add(g);
    group.add(m);
  }
  return group;
}
