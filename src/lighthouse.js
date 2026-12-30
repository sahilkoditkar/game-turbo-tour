// The lighthouses on the headlands: one shared model (a banded tower with a railed gallery, a
// glass lantern and a keeper's cottage) and a light that sweeps round over the sea.
import * as THREE from 'three';

const H = 23;                // height of the gallery
const SWEEP = 0.62;          // radians a second: a flash about every five seconds (two beams)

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

/** Two opposite shafts of light, brightest at the lamp and along their middle. */
function beams() {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending, uniforms: { uPower: { value: 0.34 } },
    vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vE;\nvoid main() { vUv = uv; vec4 e = modelViewMatrix * vec4(position, 1.0); vE = -e.xyz; vN = normalMatrix * normal; gl_Position = projectionMatrix * e; }',
    fragmentShader: 'uniform float uPower; varying vec2 vUv; varying vec3 vN; varying vec3 vE;\nvoid main() { float rim = abs(dot(normalize(vN), normalize(vE))); float a = uPower * pow(vUv.y, 2.2) * smoothstep(0.0, 0.55, rim); gl_FragColor = vec4(vec3(1.0, 0.95, 0.78) * a, a); }',
  });
  const L = 150, one = new THREE.CylinderGeometry(0.75, 9, L, 20, 1, true); one.translate(0, -L / 2, 0); one.rotateZ(Math.PI / 2);     // the narrow end at the lamp, out along +x
  const g = new THREE.Group();
  for (const r of [0, Math.PI]) { const m = new THREE.Mesh(one, mat); m.rotation.y = r; g.add(m); }
  return g;
}

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,250,225,1)'); g.addColorStop(0.2, 'rgba(255,236,170,.8)'); g.addColorStop(1, 'rgba(255,220,140,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class Lighthouses {
  /** @param places [{ x, y, z, rot }] */
  constructor(scene, places, highQ) {
    this.group = new THREE.Group(); this.lamps = [];
    const geo = model(), mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });
    const lamp = new THREE.MeshBasicMaterial({ color: 0xffefb8 }), bulb = new THREE.CylinderGeometry(1.35, 1.35, 2.1, 12), glow = glowTexture();
    const shafts = beams();
    places.forEach((p, i) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(p.x, p.y, p.z); m.rotation.y = p.rot; m.castShadow = highQ; m.receiveShadow = true;
      const light = new THREE.Mesh(bulb, lamp); light.position.y = H + 2.6; m.add(light);
      const turn = i ? shafts.clone() : shafts; turn.position.y = H + 2.7; turn.rotation.y = i * 1.3; m.add(turn);
      const flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); flare.position.y = H + 2.7; m.add(flare);
      this.group.add(m); this.lamps.push({ m, turn, flare, p });
    });
    this.shaft = shafts.children[0].material;
    scene.add(this.group);
  }

  /** Turn the light; it flashes as a beam sweeps past your eye. */
  update(dt, eye) {
    for (const { turn, flare, m, p } of this.lamps) {
      turn.rotation.y = (turn.rotation.y + dt * SWEEP) % (Math.PI * 2);
      const dx = eye.x - p.x, dz = eye.z - p.z, d = Math.hypot(dx, dz), a = Math.atan2(-dz, dx) - m.rotation.y - turn.rotation.y;
      const hit = Math.max(0, Math.cos(a) ** 2) ** 40, size = (3.5 + 10 * hit) * Math.min(4, 1 + d / 500);
      flare.scale.set(size, size, 1); flare.material.opacity = 0.35 + 0.65 * hit;
    }
  }

  dispose() { this.group.removeFromParent(); this.group.traverse((o) => { o.geometry?.dispose(); if (o.material) { o.material.map?.dispose(); o.material.dispose(); } }); }
}
