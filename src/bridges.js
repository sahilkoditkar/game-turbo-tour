// The three kinds of bridge over the island's rivers, built from the line of the road
// (World._addBridge): steel arches on the big roads, stone arches in the lanes and timber
// trestles on the tracks. Each returns a group of meshes that share PropKit's materials.
import * as THREE from 'three';


/** Follows a bridge's line: `at(m)` is the road m metres along it. */
function track(p) {
  const L = p.line, d = [0];
  for (let i = 1; i < L.length; i++) d.push(d[i - 1] + Math.hypot(L[i].x - L[i - 1].x, L[i].z - L[i - 1].z));
  const length = d[d.length - 1];
  const at = (m) => {
    let i = 1; while (i < L.length - 1 && d[i] < m) i++;
    const a = L[i - 1], b = L[i], u = Math.min(1, Math.max(0, (m - d[i - 1]) / (d[i] - d[i - 1] || 1))), mix = (k) => a[k] + (b[k] - a[k]) * u;
    return { x: mix('x'), y: mix('y'), z: mix('z'), nx: mix('nx'), nz: mix('nz'), bed: mix('bed') };
  };
  return { length, at };
}

/** Masonry: courses of blocks with darker joints, laid in world space so arches and piers line up. */
export function masonry(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vAt;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'varying vec3 vAt;\nfloat blockHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\n' + sh.fragmentShader.replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
  vec3 face = abs(normalize(cross(dFdx(vAt), dFdy(vAt))));
  vec2 wall = face.y > 0.8 ? vAt.xz : vec2(face.x > face.z ? vAt.z : vAt.x, vAt.y);
  float course = floor(wall.y / 0.62), along = wall.x / 1.3 + 0.5 * mod(course, 2.0) + 0.22 * blockHash(vec2(course, 3.0));
  vec2 cell = vec2(floor(along), course), f = vec2(fract(along) * 1.3, fract(wall.y / 0.62) * 0.62), px = fwidth(wall) + 1e-4;
  float sharp = 1.0 - smoothstep(0.12, 0.5, max(px.x, px.y));            // far away the joints blur into the stone
  vec2 edge = smoothstep(vec2(0.03), vec2(0.03) + px + 0.02, min(f, vec2(1.3, 0.62) - f));
  float tone = 0.84 + 0.3 * blockHash(cell);
  diffuseColor.rgb *= mix(0.93, tone * mix(0.56, 1.0, edge.x * edge.y), sharp);`);
  };
  mat.customProgramCacheKey = () => 'masonry';
  return mat;
}

export function buildBridge(kit, p) {
  const g = new THREE.Group(), T = track(p), hw = p.hw, m = kit.m, shadow = kit.highQ;
  const place = (geo, mat) => { const o = new THREE.Mesh(geo, mat); o.castShadow = shadow; o.receiveShadow = true; g.add(o); return o; };
  /** A beam from one point to another, `w` wide and `h` high. */
  const beam = (a, b, w, h, mat) => {
    const o = place(kit.g.box, mat), dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, l = Math.hypot(dx, dy, dz);
    o.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    o.rotation.order = 'YXZ'; o.rotation.y = Math.atan2(dx, dz); o.rotation.x = -Math.asin(dy / l);
    o.scale.set(w, h, l + 0.06);
    return o;
  };
  const off = (s, lat, up) => ({ x: s.x + s.nx * lat, y: s.y + up, z: s.z + s.nz * lat });
  /** Along the whole bridge in pieces of about `step` metres: fn(start, end, metres). */
  const along = (step, fn) => { const n = Math.max(1, Math.round(T.length / step)); for (let i = 0; i < n; i++) fn(T.at(T.length * i / n), T.at(T.length * (i + 1) / n), T.length * i / n); };
  /** A surface between two curves over the bridge's length, facing sideways (walls) or down (undersides). */
  const sheet = (rows, mat, flip) => {
    const n = rows.length, pos = new Float32Array(n * 6), idx = [];
    rows.forEach(([a, b], i) => pos.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6));
    for (let i = 0; i < n - 1; i++) { const k = i * 2; if (flip) idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); else idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    return place(geo, mat);
  };
  const W = hw + 0.95, water = p.water;

  if (p.type === 'steel') {
    const paint = p.river === 'copper' ? m.bridgeRed : p.river === 'silver' ? m.bridgeBlue : m.bridgeGreen;
    along(8, (a, b) => {
      beam(off(a, 0, -0.62), off(b, 0, -0.62), W * 2 + 0.5, 0.95, m.concrete);                          // the deck, just under the asphalt
      for (const s of [1, -1]) {
        beam(off(a, s * (W + 0.25), 0.1), off(b, s * (W + 0.25), 0.1), 0.5, 0.95, m.concrete);          // kerb wall
        beam(off(a, s * (W + 0.25), 1.05), off(b, s * (W + 0.25), 1.05), 0.16, 0.16, m.steel);          // hand rail on posts
        beam(off(a, s * (W + 0.25), 0.55), off(a, s * (W + 0.25), 1.05), 0.14, 0.14, m.steel);
      }
    });
    // arches over the part that spans the water, hangers down to the deck and braces across
    const inset = Math.min(8, T.length * 0.12), span = T.length - inset * 2, rise = Math.min(13, Math.max(8.4, span * 0.2)), n = Math.max(6, 2 * Math.round(span / 14));
    const rib = (s, i) => { const t = i / n, c = T.at(inset + span * t); return off(c, s * (W + 0.95), -0.7 + rise * 4 * t * (1 - t)); };
    for (const s of [1, -1]) for (let i = 0; i < n; i++) {
      beam(rib(s, i), rib(s, i + 1), 0.62, 0.8, paint);
      if (i) { const c = T.at(inset + span * i / n), top = rib(s, i); if (top.y - c.y > 1.4) beam(off(c, s * (W + 0.95), 0.1), top, 0.12, 0.12, m.steel); }
    }
    for (let i = 1; i < n; i++) if (rib(1, i).y - T.at(inset + span * i / n).y > 6.2) beam(rib(1, i), rib(-1, i), 0.36, 0.36, paint);
    for (const t of [inset, T.length - inset]) for (const s of [1, -1]) {                              // piers under the ends of the arches
      const c = T.at(t), foot = off(c, s * (W - 0.4), 0), h = Math.max(2, foot.y - c.bed + 2.5);
      kit._box(g, m.concrete, 2.6, h, 2.6, foot.x, foot.y - 1 - h, foot.z).rotation.y = Math.atan2(-c.nz, c.nx);
    }
  } else if (p.type === 'stone') {
    // round arches with the river running through them; the walls carry on up as parapets
    const count = Math.max(1, Math.round(T.length / 15)), n = count * 10, pier = 0.07;
    const under = (i) => { const u = (i / n) * count, f = u - Math.floor(Math.min(u, count - 1e-6)), t = Math.min(1, Math.max(0, (f - pier) / (1 - pier * 2))); return Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)); };
    const rows = Array.from({ length: n + 1 }, (_, i) => { const c = T.at(T.length * i / n), low = Math.max(water - 1.5, Math.min(c.y - 2, c.bed - 2)); return { c, low: low + (c.y - 1.15 - low) * under(i) }; });
    const side = (s, lat, top, bottom) => rows.map((r) => [off(r.c, s * lat, top), bottom === null ? { ...off(r.c, s * lat, 0), y: r.low } : off(r.c, s * lat, bottom)]);
    for (const s of [1, -1]) {
      sheet(side(s, W + 0.42, 0.95, null), m.stone, s > 0);
      sheet(side(s, W, 0.95, -0.2), m.stone, s < 0);
    }
    sheet(rows.map((r) => [{ ...off(r.c, W + 0.42, 0), y: r.low }, { ...off(r.c, -W - 0.42, 0), y: r.low }]), m.stoneDark, false);
    along(3.2, (a, b) => {
      for (const s of [1, -1]) beam(off(a, s * (W + 0.21), 1.03), off(b, s * (W + 0.21), 1.03), 0.66, 0.2, m.stoneDark);
      beam(off(a, 0, -0.3), off(b, 0, -0.3), W * 2, 0.4, m.stoneDark);
    });
    for (let k = 0; k <= count; k++) {                                                                 // cutwaters, and pillars at the ends
      const c = T.at(T.length * k / count), end = k === 0 || k === count;
      for (const s of [1, -1]) { const q = off(c, s * (W + (end ? 0.3 : 0.75)), 0), low = Math.min(q.y - 2, Math.max(water - 2, c.bed - 2)), top = q.y + (end ? 1.5 : -0.9); kit._box(g, end ? m.stoneDark : m.stone, end ? 1.1 : 1.5, top - low, end ? 1.1 : 1.7, q.x, low, q.z).rotation.y = Math.atan2(-c.nz, c.nx); }
    }
  } else {
    along(5, (a, b) => {
      beam(off(a, 0, -0.32), off(b, 0, -0.32), W * 2 + 0.3, 0.42, m.wood);
      for (const s of [1, -1]) {
        beam(off(a, s * W, -0.75), off(b, s * W, -0.75), 0.36, 0.5, m.darkWood);
        beam(off(a, s * (W + 0.1), 1.05), off(b, s * (W + 0.1), 1.05), 0.2, 0.2, m.wood);
        beam(off(a, s * (W + 0.1), 0.55), off(b, s * (W + 0.1), 0.55), 0.12, 0.2, m.wood);
        beam(off(a, s * (W + 0.1), -0.3), off(a, s * (W + 0.1), 1.15), 0.24, 0.24, m.darkWood);
      }
    });
    along(7.5, (a, b, d) => {                                                                          // trestles: splayed legs and crossed braces
      if (d < 3) return;
      const low = a.bed - 1.2 - a.y;
      for (const s of [1, -1]) beam(off(a, s * (W + 1.1 - low * 0.05), low), off(a, s * (W - 0.7), -0.5), 0.42, 0.42, m.darkWood);
      if (low < -3) { beam(off(a, W, low * 0.75), off(a, -W + 0.6, -1), 0.2, 0.2, m.wood); beam(off(a, -W, low * 0.75), off(a, W - 0.6, -1), 0.2, 0.2, m.wood); }
    });
  }
  return g;
}

