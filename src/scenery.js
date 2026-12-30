import * as THREE from 'three';
import { addVegetation, hasGrass } from './nature.js';
import { mergeByMaterial } from './carkit.js';
import { facadeMaterial, facadeUV } from './facade.js';
import { addGroundAttributes, groundMaterial, loopCycle, COVER } from './ground.js';
import { bayMesh } from './water.js';

// Deterministic pseudo-random so the scenery is the same every time.
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

export function buildScenery(track, quality = 'high') {
  const g = new THREE.Group();
  const th = track.theme;
  const rand = mulberry32(track.def.id.length * 7919 + track.count);
  const highQ = quality !== 'low';
  const b = track.bounds;
  const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  const extent = Math.max(b.maxX - b.minX, b.maxZ - b.minZ);

  // Terrain: a height-mapped ground that hugs the road and rolls away from it. Its grain,
  // patches and bare rock are drawn by the ground shader (ground.js)
  const terrainSize = extent + 1100;
  const cellsN = Math.min(highQ ? 420 : 300, Math.round(terrainSize / (highQ ? 9 : 14)));
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, cellsN, cellsN);
  terrainGeo.rotateX(-Math.PI / 2);
  const hAt = (x, z) => track.terrainHeight(x, z);
  const tp = terrainGeo.attributes.position, tint = new Float32Array(tp.count * 3);
  const colA = new THREE.Color(th.ground), colB = new THREE.Color(th.groundAlt), sand = new THREE.Color(0xcdb98a), col = new THREE.Color();
  const cycle = track.open ? 48 : loopCycle(track.length), kind = COVER[th.buildings ? 'paved' : { desert: 'sand', alpine: 'snow' }[track.def.theme] || 'grass'];
  for (let i = 0; i < tp.count; i++) tp.setY(i, hAt(tp.getX(i) + cx, tp.getZ(i) + cz));
  terrainGeo.computeVertexNormals();
  const NM = terrainGeo.attributes.normal;
  addGroundAttributes(terrainGeo, (x, z) => { const n = track.nearestGlobal(x, z); return { s: n.idx * track.spacing, dist: n.dist, cycle }; }, (x, z, i, out) => {
    col.copy(colA).lerp(colB, 0.5 + 0.5 * Math.sin(x * 0.013 + Math.sin(z * 0.009) * 2) * Math.cos(z * 0.011 - 0.7));
    for (let k = 0; k < 4; k++) out[k] = kind[k];
    if (th.water !== null) {        // down to the beach
      const wet = Math.min(1, Math.max(0, (tp.getY(i) - track.seaLevel - 5) / -4)) * (z > b.maxZ + 40 ? 1 : 0);
      col.lerp(sand, wet); out[0] = 1 - wet; out[1] = wet;
      if (wet > 0) NM.setXYZ(i, NM.getX(i) * (1 - wet), 1 - (1 - NM.getY(i)) * (1 - wet), NM.getZ(i) * (1 - wet));
    }
    tint[i * 3] = col.r; tint[i * 3 + 1] = col.g; tint[i * 3 + 2] = col.b;
  }, cx, cz);
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(tint, 3));
  const groundMat = groundMaterial({ rock: { desert: 0xa86f45, alpine: 0x6c6f74, city: 0x34353c, downtown: 0x77767a }[track.def.theme] ?? 0x827c70 });
  const terrain = new THREE.Mesh(terrainGeo, groundMat);
  terrain.position.set(cx, 0, cz);
  terrain.receiveShadow = true;
  g.add(terrain);
  // Far ground so the horizon never shows the void
  const farGeo = new THREE.PlaneGeometry(9000, 9000, 8, 8);
  farGeo.rotateX(-Math.PI / 2);
  addGroundAttributes(farGeo, () => ({ s: 0, dist: 1e4 }), (x, z, i, out) => { for (let k = 0; k < 4; k++) out[k] = kind[k]; });
  farGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(farGeo.attributes.position.count * 3).map((_, i) => [colA.r, colA.g, colA.b][i % 3]), 3));
  const far = new THREE.Mesh(farGeo, groundMat);
  far.position.set(cx, Math.min(0, track.minHeight) - (th.hills || 8) - 6, cz);
  g.add(far);

  // The sea of a coastal circuit, from where the land dips under it
  if (th.water !== null) {
    const shore = [];
    for (let x = -9000; x <= 9000; x += Math.abs(x) < 1600 ? 20 : 400) {
      let lo = track.coastZ, hi = track.coastZ + 95;
      for (let k = 0; k < 9; k++) { const m = (lo + hi) / 2; if (hAt(cx + x, m) > track.seaLevel) lo = m; else hi = m; }
      shore.push([cx + x, hi]);
    }
    const sea = bayMesh(shore, track.seaLevel, { deep: th.water, shallow: 0x2c9a9b });
    g.add(sea);
    g.userData.sea = sea.userData.time;
  }

  const farFromTrack = (x, z, margin) => track.nearestGlobal(x, z).dist > margin;

  // Trees, bushes and boulders: scattered over the land, plus a band along the
  // roadside where they frame the view
  if (th.biome) {
    const area = (extent + 500) * (extent + 500) / (1500 * 1500);
    const count = Math.round(Math.min(1600, Math.max(200, (highQ ? 420 : 160) * area)));
    const ok = (x, z, margin) => farFromTrack(x, z, margin) && !(th.water !== null && z > b.maxZ + 60);
    const positions = [];
    let tries = 0;
    while (positions.length < count && tries < count * 20) {
      tries++;
      const x = cx + (rand() - 0.5) * (extent + 500);
      const z = cz + (rand() - 0.5) * (extent + 500);
      if (!ok(x, z, track.wallOffset + 7 + rand() * 12)) continue;
      positions.push([x, z, 0.8 + rand() * 0.6, rand() * Math.PI * 2, hAt(x, z)]);
    }
    // roadside: every few metres pick a side and plant just beyond the wall
    const roadside = [], under = [];
    const every = highQ ? 9 : 16;
    for (let i = 0; i < track.count; i += every) {
      const s = track.samples[i];
      for (const sd of [-1, 1]) {
        const r = rand();
        const tree = r < 0.36;
        if (!tree && r > 0.7) continue;
        // trees stand clear of the wall (crowns may lean over it); bushes and rocks can sit right behind it
        const off = s.wall + (tree ? 6.5 : 2.5) + rand() * 9;
        const x = s.p.x + s.n.x * sd * off, z = s.p.z + s.n.z * sd * off;
        const near = track.nearestGlobal(x, z);
        const wall = track.samples[near.idx]?.wall ?? track.wallOffset;
        if (near.dist < wall + (tree ? 5.5 : 1.8)) continue;   // too close to another part of the track
        if (th.water !== null && z > b.maxZ + 60) continue;
        (tree ? roadside : under).push([x, z, (tree ? 0.85 : 0.8) + rand() * (tree ? 0.55 : 0.9), rand() * Math.PI * 2, hAt(x, z)]);
      }
    }
    addVegetation(g, th.biome, positions.concat(roadside), highQ, 'trees');
    addVegetation(g, th.biome, under, highQ, 'under');
    if (highQ && hasGrass(th.biome)) {      // tufts of grass behind the barriers
      const grass = [];
      for (let i = 0; i < track.count; i += 1) {
        const s = track.samples[i];
        for (const sd of [-1, 1]) {
          if (rand() < 0.35) continue;
          const off = s.wall + 1 + rand() * rand() * 16, x = s.p.x + s.n.x * sd * off, z = s.p.z + s.n.z * sd * off;
          if (!ok(x, z, track.wallOffset + 0.9)) continue;
          grass.push([x, z, 0.8 + rand() * 0.8, rand() * 6.283, hAt(x, z)]);
        }
      }
      addVegetation(g, th.biome, grass, false, 'grass');
    }
  }

  // Buildings for city theme
  if (th.buildings) {
    const boxes = track.def.blocks ? streetFront(track, rand, hAt) : [], front = boxes.length;
    let tries = 0;
    while (boxes.length - front < Math.round(Math.min(400, (highQ ? 140 : 60) * Math.max(1, (extent + 500) * (extent + 500) / (1500 * 1500)))) && tries < 6000) {
      tries++;
      let x = cx + (rand() - 0.5) * (extent + 420), z = cz + (rand() - 0.5) * (extent + 420);
      if (track.open) {    // across town: only the blocks near the route
        const s = track.samples[Math.floor(rand() * track.count)], off = (rand() < 0.5 ? -1 : 1) * (60 + rand() * 170);
        x = s.p.x + s.n.x * off; z = s.p.z + s.n.z * off;
      }
      const w = 14 + rand() * 22, d = 14 + rand() * 22;
      if (!farFromTrack(x, z, track.wallOffset + Math.max(w, d) * 0.75 + 4)) continue;
      if (boxes.some(o => o.rot ? Math.hypot(o.x - x, o.z - z) < (Math.hypot(o.w, o.d) + Math.hypot(w, d)) / 2 : Math.abs(o.x - x) < (o.w + w) / 2 + 3 && Math.abs(o.z - z) < (o.d + d) / 2 + 3)) continue;
      boxes.push({ x, z, w, d, h: 18 + rand() * 90, hue: rand(), y: hAt(x, z) });
    }
    addBuildings(g, boxes, rand, th.night);
    addStreetLights(g, track, highQ, th.night);
  }

  // Grandstand near start line
  const s0 = track.samples[0];
  const stand = buildGrandstand(th, rand);
  const side = -1; // right side of the track
  stand.position.set(s0.p.x + s0.n.x * side * (s0.wall + 12), s0.p.y - 0.3, s0.p.z + s0.n.z * side * (s0.wall + 12));
  stand.rotation.y = s0.heading + Math.PI / 2 * side;
  g.add(stand);

  // Sponsor boards scattered along the outside
  const boardMat = new THREE.MeshStandardMaterial({ map: makeBoardTexture(rand), roughness: 0.7 });
  const boardGeo = new THREE.BoxGeometry(10, 2.2, 0.3);
  const boards = [], o = new THREE.Object3D();
  for (let i = 0; i < track.count; i += Math.floor(track.count / 14)) {
    const s = track.samples[i];
    const sd = rand() > 0.5 ? 1 : -1;
    o.position.set(s.p.x + s.n.x * sd * (s.wall + 4), s.p.y + 1.0, s.p.z + s.n.z * sd * (s.wall + 4));
    o.rotation.y = s.heading;
    o.updateMatrix();
    boards.push(o.matrix.clone());
  }
  // every board is the same box and material: one instanced draw call for all of them
  const bm = new THREE.InstancedMesh(boardGeo, boardMat, boards.length);
  boards.forEach((m, i) => bm.setMatrixAt(i, m));
  bm.computeBoundingSphere();
  bm.castShadow = highQ;
  g.add(bm);

  return g;
}

/** A row of buildings down each side of the road, turned to face it, with a gap here and there. */
function streetFront(track, rand, hAt) {
  const out = [], n = track.count;
  // corners and edge middles of a footprint, for keeping clear of every part of the track
  const clear = (x, z, w, d, rot, gap) => {
    const c = Math.cos(rot), s = Math.sin(rot);
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0], [0, 0]]) {
      const lx = a * w / 2, lz = b * d / 2, near = track.nearestGlobal(x + lx * c + lz * s, z - lx * s + lz * c);
      if (near.dist < (track.samples[near.idx]?.wall ?? track.wallOffset) + gap) return false;
    }
    return true;
  };
  for (const side of [-1, 1]) {
    let at = 20 + rand() * 20;
    while (at < track.length - 20) {
      const w = 18 + rand() * 20, d = 16 + rand() * 16, i = Math.min(n - 1, Math.round((at + w / 2) / track.spacing)), s = track.samples[i];
      at += w + 2;
      if (rand() < 0.1) { at += 14; continue; }                 // a side street
      if (side < 0 && (i < 32 || i > n - 32)) continue;          // the grandstand
      const off = s.wall + 7 + d / 2, x = s.p.x + s.n.x * side * off, z = s.p.z + s.n.z * side * off;
      if (!clear(x, z, w, d, s.heading + Math.PI / 2, 4)) continue;
      const r = Math.hypot(w, d) / 2;
      if (out.some((o) => Math.hypot(o.x - x, o.z - z) < (o.r + r) * 0.78)) continue;
      out.push({ x, z, w, d, r, rot: s.heading + Math.PI / 2, h: 14 + rand() * rand() * 95, hue: rand(), y: hAt(x, z) });
    }
  }
  return out;
}

const NEON = [0xff2d95, 0x00e5ff, 0xb46bff, 0xff8a00, 0x39ff88];

/**
 * Towers. At night: dark blocks with lit rooms (see facade.js), neon strips round the roof line
 * and up a corner, and neon signs. The strips and signs skip tone mapping so they stay vivid, and
 * are merged into one mesh per colour; all the towers are one mesh. By day: painted walls, and
 * the signs are plain boards.
 */
function addBuildings(g, boxes, rand, night = true) {
  const towerMat = facadeMaterial('office', { night }), roofMat = new THREE.MeshStandardMaterial({ color: night ? 0x1a1c24 : 0x6f6e70, roughness: 1 });
  const towers = [], roofs = [];
  const neonMats = NEON.map(c => night ? new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(1.7), toneMapped: false }) : new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 }));
  const glowHolder = new THREE.Group();
  let block = glowHolder;      // signs and strips are placed in their building's own frame
  const strip = (w, h, d, x, y, z, ci) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), neonMats[ci]); m.position.set(x, y, z); block.add(m); };
  for (const b of boxes) {
    const bx = { ...b, x: 0, z: 0 }, turn = b.rot || 0;
    const put = (geo) => { if (turn) geo.rotateY(turn); return geo.translate(b.x, 0, b.z); };
    block = new THREE.Group(); block.position.set(b.x, 0, b.z); block.rotation.y = turn; glowHolder.add(block);
    const y0 = bx.y || 0;
    const box = facadeUV(new THREE.BoxGeometry(bx.w, bx.h + 4, bx.d), bx.w, bx.h + 4, bx.d, 'office', Math.floor(rand() * 997));
    box.translate(bx.x, y0 + bx.h / 2 - 2, bx.z);
    towers.push(put(box));
    const hut = new THREE.BoxGeometry(bx.w * 0.4, 3, bx.d * 0.35), lid = new THREE.BoxGeometry(bx.w + 0.5, 1, bx.d + 0.5);
    hut.translate(bx.x + (bx.hue - 0.5) * bx.w * 0.4, y0 + bx.h + 1.5, bx.z); lid.translate(bx.x, y0 + bx.h - 0.2, bx.z);
    roofs.push(put(hut), put(lid));
    const ci = Math.floor(rand() * NEON.length), top = y0 + bx.h + 0.5;
    if (rand() < (night ? 0.6 : 0)) {   // neon outline round the roof
      const t = 0.5;
      strip(bx.w + 1.4, t, t, bx.x, top, bx.z + bx.d / 2 + 0.45, ci);
      strip(bx.w + 1.4, t, t, bx.x, top, bx.z - bx.d / 2 - 0.45, ci);
      strip(t, t, bx.d + 1.4, bx.x + bx.w / 2 + 0.45, top, bx.z, ci);
      strip(t, t, bx.d + 1.4, bx.x - bx.w / 2 - 0.45, top, bx.z, ci);
    }
    if (rand() < (night ? 0.3 : 0)) {   // a strip up one corner
      const sx = rand() < 0.5 ? 1 : -1, sz = rand() < 0.5 ? 1 : -1;
      strip(0.3, bx.h + 2, 0.3, bx.x + sx * bx.w / 2, y0 + bx.h / 2, bx.z + sz * bx.d / 2, ci);
    }
    if (rand() < 0.55) {  // a sign on a face
      const face = Math.floor(rand() * 4), along = face < 2 ? bx.w : bx.d;
      const sw = along * (0.35 + rand() * 0.3), sh = 1.4 + rand() * 1.6, sy = y0 + bx.h * (0.35 + rand() * 0.5);
      const off = (face < 2 ? bx.d : bx.w) / 2 + 0.3, sgn = face % 2 ? -1 : 1;
      if (face < 2) strip(sw, sh, 0.3, bx.x, sy, bx.z + sgn * off, (ci + 1) % NEON.length);
      else strip(0.3, sh, sw, bx.x + sgn * off, sy, bx.z, (ci + 1) % NEON.length);
    }
  }
  if (towers.length) g.add(new THREE.Mesh(concatGeometries(towers), towerMat), new THREE.Mesh(concatGeometries(roofs), roofMat));
  mergeByMaterial(glowHolder);
  for (const c of [...glowHolder.children]) if (c.isGroup) c.removeFromParent();   // the buildings' frames, empty now
  glowHolder.traverse(o => { if (o.isMesh) o.castShadow = false; });
  g.add(glowHolder);
}

/** Concatenate indexed geometries with the same attributes (already in place) into one; frees the parts. */
function concatGeometries(list) {
  const names = Object.keys(list[0].attributes);
  let nv = 0, ni = 0;
  for (const geo of list) { nv += geo.attributes.position.count; ni += geo.index.count; }
  const out = new THREE.BufferGeometry(), idx = new Uint32Array(ni);
  for (const n of names) out.setAttribute(n, new THREE.BufferAttribute(new Float32Array(nv * list[0].attributes[n].itemSize), list[0].attributes[n].itemSize));
  let vo = 0, io = 0;
  for (const geo of list) {
    for (const n of names) out.attributes[n].array.set(geo.attributes[n].array, vo * geo.attributes[n].itemSize);
    const I = geo.index.array;
    for (let i = 0; i < I.length; i++) idx[io++] = I[i] + vo;
    vo += geo.attributes.position.count;
    geo.dispose();
  }
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}

/** Soft round glow sprite (white core fading out) for lamp halos and light pools. */
function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.3, 'rgba(255,255,255,0.55)');
  gr.addColorStop(0.7, 'rgba(255,255,255,0.12)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Street lamps on arms over the road, each with a glowing head, a soft halo and a pool of
 * light on the tarmac (additive decals, so the road reads without dozens of real lights).
 * g.userData.lamps: where real lights belong; moveLamps keeps a few of them near each player.
 */
function addStreetLights(g, track, highQ, night = true) {
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a3f52, roughness: 0.5, metalness: 0.4 });
  const headMat = night ? new THREE.MeshBasicMaterial({ color: 0xfff1d0, toneMapped: false }) : poleMat;
  const glowTex = glowTexture();
  const haloMat = new THREE.SpriteMaterial({ map: glowTex, color: 0xffc46b, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const holder = new THREE.Group();
  const pools = [], lamps = g.userData.lamps = [];
  const step = 16;
  for (let i = 0; i < track.count; i += step) {
    const s = track.samples[i];
    const sd = (Math.floor(i / step) % 2) ? 1 : -1;
    const bx = s.p.x + s.n.x * sd * (s.wall + 1.2), bz = s.p.z + s.n.z * sd * (s.wall + 1.2), y = s.p.y;
    const reach = Math.min(5, s.wall * 0.4);   // arm reaches out over the road
    const hx = bx - s.n.x * sd * reach, hz = bz - s.n.z * sd * reach;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.18, 8, 6), poleMat); pole.position.set(bx, y + 4, bz); holder.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, reach), poleMat);
    arm.position.set((bx + hx) / 2, y + 7.9, (bz + hz) / 2); arm.lookAt(hx, y + 7.9, hz); holder.add(arm);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.18, 0.45), headMat);
    head.position.set(hx, y + 7.75, hz); head.rotation.y = s.heading + Math.PI / 2; holder.add(head);
    if (!night) continue;      // not lit yet
    const halo = new THREE.Sprite(haloMat); halo.position.set(hx, y + 7.6, hz); halo.scale.set(5, 5, 1); g.add(halo);
    pools.push([hx, hz, i]);
    if (highQ && (Math.floor(i / step) % 4 === 0)) {
      lamps.push({ i, x: hx, y: y + 7, z: hz });
    }
  }
  mergeByMaterial(holder);
  g.add(holder);
  if (!night) return;
  // light pools: one mesh, each pool laid along the road in two halves so it follows the hills
  const R = 11, pos = [], uv = [], idx = [];
  const reach = Math.round(R / track.spacing);
  pools.forEach(([x, z, i], k) => {
    const { t, n } = track.samples[i];
    for (const along of [-1, 0, 1]) {
      const y = track.samples[track.wrap(i + along * reach)].p.y + 0.17;
      for (const across of [-1, 1]) { pos.push(x + (t.x * along + n.x * across) * R, y, z + (t.z * along + n.z * across) * R); uv.push((across + 1) / 2, (along + 1) / 2); }
    }
    const o = k * 6; for (const q of [o, o + 2]) idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3);
  });
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  pg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  pg.setIndex(idx);
  const pool = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ map: glowTex, color: 0xc08a48, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
  pool.renderOrder = 1;
  g.add(pool);
}

const NEAR = 6;      // real lamp lights per player

/** The real lights behind the street lamps: NEAR for each player. Call moveLamps every frame. */
export function lampLights(scenery, players) {
  return scenery.userData.lamps?.length ? Array.from({ length: players * Math.min(NEAR, scenery.userData.lamps.length) }, () => new THREE.PointLight(0xffc46b, 70, 40, 2)) : [];
}

/** Put the lights on the lamps round each player: the one just passed, and the next ones ahead. They are all alike, so a swap far away does not show. */
export function moveLamps(lights, scenery, track, cars) {
  const L = scenery.userData.lamps, per = lights.length / cars.length;
  cars.forEach((car, p) => {
    let at = 0;
    while (at < L.length - 1 && L[at + 1].i <= car.trackIdx) at++;
    for (let k = 0; k < per; k++) {
      const lamp = L[track.open ? Math.min(L.length - per, at) + k : (at + k) % L.length];
      lights[p * per + k].position.set(lamp.x, lamp.y, lamp.z);
    }
  });
}

function buildGrandstand(th, rand) {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(60, 1, 14), new THREE.MeshStandardMaterial({ color: 0x777c88 }));
  base.position.y = 0.5; g.add(base);
  const seatColors = [0xff5a1f, 0x2f7bff, 0xffd23f, 0x3ddc84];
  for (let r = 0; r < 6; r++) {
    const row = new THREE.Mesh(new THREE.BoxGeometry(60, 1.2, 2.2), new THREE.MeshStandardMaterial({ color: seatColors[r % seatColors.length] }));
    row.position.set(0, 1.6 + r * 1.1, -2 + r * 2.1);
    g.add(row);
    // crowd dots
    const crowd = new THREE.InstancedMesh(new THREE.SphereGeometry(0.35, 5, 5), new THREE.MeshStandardMaterial({ color: 0xffffff }), 40);
    const m = new THREE.Matrix4(); const c = new THREE.Color();
    for (let i = 0; i < 40; i++) {
      m.makeTranslation(-29 + i * 1.5 + rand() * 0.5, 2.6 + r * 1.1, -2 + r * 2.1);
      crowd.setMatrixAt(i, m);
      c.setHSL(rand(), 0.7, 0.55); crowd.setColorAt(i, c);
    }
    g.add(crowd);
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(62, 0.6, 18), new THREE.MeshStandardMaterial({ color: 0xdddddd, side: THREE.DoubleSide }));
  roof.position.set(0, 10, 4); roof.rotation.x = 0.15; g.add(roof);
  for (const x of [-28, 0, 28]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 10, 6), new THREE.MeshStandardMaterial({ color: 0x8a8f99 }));
    post.position.set(x, 5, 12); g.add(post);
  }
  return g;
}

function makeBoardTexture(rand) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 112;
  const ctx = c.getContext('2d');
  const names = ['TURBO TOUR', 'OCTANE OIL', 'NITRO TYRES', 'VELOCITA', 'GRIP&GO', 'PIT STOP CAFE'];
  const colors = ['#ff5a1f', '#2f7bff', '#3ddc84', '#ffd23f', '#b04cff', '#ffffff'];
  const i = Math.floor(rand() * names.length);
  ctx.fillStyle = '#14161c'; ctx.fillRect(0, 0, 512, 112);
  ctx.fillStyle = colors[i]; ctx.fillRect(0, 0, 512, 12); ctx.fillRect(0, 100, 512, 12);
  ctx.font = 'italic 900 56px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = colors[i]; ctx.fillText(names[i], 256, 56);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
