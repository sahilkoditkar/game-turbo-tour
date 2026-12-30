// Banners along the roads: each region flies the colours and emblem of the crew that runs it,
// and yours, with your name on them, once you have taken it. One draw call per region.
import * as THREE from 'three';
import { wind } from './nature.js';
import { mulberry32 } from './world.js';
import { REGION_IDS, YOU, crewOf, cssColor, drawEmblem } from './takeover.js';

const EVERY = 230;               // metres between banners along a road
const W = 1.15, H = 3.3, POLE = 5.2;

export class TurfFlags {
  constructor(scene, world, turf, name = 'You') {
    this.turf = turf; this.name = name;
    this.group = new THREE.Group();
    const at = Object.fromEntries(REGION_IDS.map((r) => [r, []])), rand = mulberry32(4711);
    const step = Math.round(EVERY / world.spacing);
    for (const road of world.roads) {
      let side = 1;
      for (let li = Math.round(step * (0.3 + rand() * 0.4)); li < road.n - 12; li += step) {
        // the nearest clear bit of road from here: not on a junction
        let s = null;
        for (let k = 0; k < 30 && !s; k++) { const q = world.samples[road.i0 + ((li + k) % road.n)]; if (!q.jz && !q.noL && !q.noR) s = q; }
        if (!s) continue;
        side = -side;
        const off = s.hw + (road.kind === 'street' ? 1.9 : 3.4), x = s.p.x + s.n.x * side * off, z = s.p.z + s.n.z * side * off;
        at[world.regionAt(x, z).id]?.push({ x, z, y: world.terrainHeight(x, z), rot: s.heading + (side > 0 ? 0 : Math.PI) });
      }
    }
    const cloth = new THREE.PlaneGeometry(W, H, 5, 6);
    cloth.translate(-W / 2 - 0.06, POLE - H / 2 - 0.1, 0);        // hangs from the pole toward the road's outside
    const all = REGION_IDS.flatMap((r) => at[r]);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    const fill = (mesh, list) => { list.forEach((f, i) => mesh.setMatrixAt(i, m.compose(p.set(f.x, f.y, f.z), q.setFromAxisAngle(up, f.rot), one))); mesh.computeBoundingSphere(); return mesh; };
    const pole = new THREE.CylinderGeometry(0.05, 0.075, POLE, 6, 1); pole.translate(0, POLE / 2, 0);
    this.group.add(fill(new THREE.InstancedMesh(pole, new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.6, roughness: 0.4 }), all.length), all));
    this.cloths = {};
    for (const r of REGION_IDS) {
      if (!at[r].length) continue;
      const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.85 });
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uWind = wind;
        sh.vertexShader = 'uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
  float loose = -position.x / ${W.toFixed(2)}, gust = uWind * 3.1 + instanceMatrix[3].x * 0.21 + instanceMatrix[3].z * 0.17;
  transformed.z += loose * (0.16 * sin(gust + position.y * 1.7 - loose * 2.4) + 0.07 * sin(gust * 2.3 + position.y * 3.0));`);
      };
      mat.customProgramCacheKey = () => 'turf-flag';
      const mesh = fill(new THREE.InstancedMesh(cloth, mat, at[r].length), at[r]);
      this.cloths[r] = mesh; this.group.add(mesh);
    }
    this.textures = new Map();
    this.refresh();
    scene.add(this.group);
  }

  /** Show who holds each region now. */
  refresh() {
    for (const [r, mesh] of Object.entries(this.cloths)) {
      const who = this.turf.owns(r) ? YOU : crewOf(r);
      if (!this.textures.has(who.id)) this.textures.set(who.id, banner(who, who === YOU ? this.name : who.name));
      mesh.material.map = this.textures.get(who.id);
      mesh.material.needsUpdate = !mesh.material.version;
    }
  }

  dispose() { for (const t of this.textures.values()) t.dispose(); }
}

/** A crew's badge to float over one of its cars. */
export function crewBadge(crew) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = cssColor(crew.color); x.beginPath(); x.arc(64, 54, 50, 0, 7); x.fill();
  x.beginPath(); x.moveTo(46, 96); x.lineTo(82, 96); x.lineTo(64, 126); x.fill();
  drawEmblem(x, crew.id, 64, 54, 30, '#12151c');
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({ map: t, depthWrite: false, fog: false, toneMapped: false });
}

/** A banner: colour, emblem on top and the name down its length. */
function banner(who, name) {
  const c = document.createElement('canvas'); c.width = 144; c.height = 416;
  const x = c.getContext('2d'), dark = '#14171e';
  x.fillStyle = cssColor(who.color); x.fillRect(0, 0, 144, 416);
  x.fillStyle = dark; x.fillRect(0, 0, 144, 12); x.fillRect(0, 404, 144, 12);
  drawEmblem(x, who.id, 72, 76, 46, dark);
  x.save(); x.translate(74, 262); x.rotate(-Math.PI / 2);
  x.fillStyle = dark; x.textAlign = 'center'; x.textBaseline = 'middle';
  let px = 62; const text = name.toUpperCase();
  do { px -= 2; x.font = `italic 900 ${px}px Arial`; } while (px > 20 && x.measureText(text).width > 250);
  x.fillText(text, 0, 0); x.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
