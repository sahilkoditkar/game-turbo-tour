// The sea: moving ripples that mirror the scene's sky, a glitter path under the sun, clear
// shallows and lines of foam rolling onto the beach. Each vertex knows how far it is from the
// shore (metres; negative = over land), which drives the depth colour, the foam and the fade.
import * as THREE from 'three';
import { waterDetail } from './textures.js';

// a river: a thin line of foam along the banks, white water where it runs steeply
const RIVER_FOAM = /* glsl */`  float swell = vShore + (w0.b - 0.5) * 2.4 + 0.6, steep = vFlow.z - 1.0;
  float foam = smoothstep(2.0, 0.3, swell) * 0.55 * smoothstep(0.36, 0.62, w0.b * 0.6 + w1.b * 0.4);
  foam = max(foam, max(steep, 0.0) * smoothstep(0.42, 0.66, w0.b * 0.55 + w1.b * 0.45) * 0.8);`;

function waterMaterial({ deep = 0x0b3d57, shallow = 0x2f9c9c } = {}, river = false, time = null) {
  const mat = new THREE.MeshStandardMaterial({ color: deep, roughness: 0.09, metalness: 0, transparent: true });
  const uTime = time || { value: 0 };
  mat.userData.time = uTime;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTime, uRipple: { value: waterDetail() }, uShallow: { value: new THREE.Color(shallow) } });
    sh.vertexShader = (river ? 'attribute vec3 aFlow;\nvarying vec3 vFlow;\n' : '') + 'attribute float aShore;\nvarying vec3 vSea;\nvarying float vShore;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vSea = (modelMatrix * vec4(transformed, 1.0)).xyz; vShore = aShore;' + (river ? ' vFlow = aFlow;' : ''));
    sh.fragmentShader = (river ? 'varying vec3 vFlow;\n' : '') + 'uniform float uTime;\nuniform sampler2D uRipple;\nuniform vec3 uShallow;\nvarying vec3 vSea;\nvarying float vShore;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
  vec2 sq = ${river ? 'vec2(vFlow.x, vFlow.y - uTime * 1.9)' : 'vSea.xz'};
  float seaFar = length(vViewPosition);
  vec4 w0 = texture2D(uRipple, sq * 0.052 + vec2(0.021, 0.013) * uTime), w1 = texture2D(uRipple, sq.yx * 0.127 - vec2(0.031, -0.024) * uTime);
  vec4 w2 = texture2D(uRipple, sq * 0.0085 + vec2(-0.0021, 0.0034) * uTime), w3 = texture2D(uRipple, sq.yx * 0.00093 + 0.2);
  vec2 slope = (w0.rg - 0.5) * 0.9 + (w1.gr - 0.5) * 0.55 + (w2.rg - 0.5) * 1.1;
  slope *= ${river ? '0.55 * ' : ''}mix(0.42, 0.13, smoothstep(60.0, 900.0, seaFar));     // far waves blur into a rougher mirror
  float shallows = exp(-max(vShore, 0.0) / ${river ? '9.0' : '26.0'});
  diffuseColor.rgb = mix(diffuseColor.rgb * (0.75 + 0.5 * w3.b), uShallow, shallows * 0.85);
${river ? RIVER_FOAM : /* glsl */`  // swells break into foam as they reach the beach, and a wet edge runs up the sand
  float swell = vShore + (w2.b - 0.5) * 16.0 + sin(uTime * 0.55) * 1.6;
  float line = smoothstep(0.62, 1.0, sin((swell + uTime * 2.1) * 0.42) * 0.5 + 0.5) * smoothstep(30.0, 6.0, swell);
  float edge = smoothstep(4.2, 0.4, swell);
  float foam = clamp(max(line * 0.85, edge), 0.0, 1.0) * smoothstep(0.34, 0.66, w0.b * 0.55 + w1.b * 0.45 + edge * 0.18);
  foam = max(foam, smoothstep(0.86, 0.98, w0.b * 0.5 + w2.b * 0.5) * 0.35 * smoothstep(400.0, 60.0, seaFar));   // a few whitecaps
`}
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.90, 0.90), foam);
  diffuseColor.a = smoothstep(-0.5, 2.5, swell) * mix(1.0, 0.72, exp(-max(swell, 0.0) / 7.0))${river ? ' * min(vFlow.z, 1.0)' : ''};`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(mix(0.07, 0.22, smoothstep(80.0, 1200.0, seaFar)), 0.9, foam);')
      .replace('#include <normal_fragment_maps>', '  normal = normalize((viewMatrix * vec4(normalize(vec3(-slope.x, 1.0, -slope.y)), 0.0)).xyz);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n  material.specularColor = vec3(0.022);')
      // a wave facing down would mirror the ground: bounce that ray back up into the sky
      .replace('#include <envmap_physical_pars_fragment>', THREE.ShaderChunk.envmap_physical_pars_fragment.replace('reflectVec = inverseTransformDirection( reflectVec, viewMatrix );', 'reflectVec = inverseTransformDirection( reflectVec, viewMatrix ); reflectVec.y = abs( reflectVec.y ) + 0.015;'));
  };
  mat.customProgramCacheKey = () => river ? 'river' : 'sea';
  return mat;
}

/** Rows of points along the shore, each at a set distance out to sea, joined into one surface. */
function shoreGeometry(points, offsets, closed) {
  const n = points.length, cols = closed ? n + 1 : n, pos = new Float32Array(cols * offsets.length * 3), shore = new Float32Array(cols * offsets.length), idx = [];
  let p = 0;
  for (const o of offsets) for (let i = 0; i < cols; i++, p++) {
    const [x, z, ox, oz] = points[i % n];
    pos[p * 3] = x + ox * o; pos[p * 3 + 2] = z + oz * o; shore[p] = o;
  }
  for (let r = 0; r < offsets.length - 1; r++) for (let i = 0; i < cols - 1; i++) { const a = r * cols + i, b = a + cols; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry(), up = new Float32Array(pos.length);
  for (let i = 1; i < up.length; i += 3) up[i] = 1;
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(up, 3)); g.setAttribute('aShore', new THREE.BufferAttribute(shore, 1));
  g.setIndex(idx);
  return g;
}

const OFFSETS = [-14, 0, 10, 24, 45, 80, 160, 400, 1200, 4000, 14000];

/** The sea round an island. `coast` is the closed coastline as [x, z] points around the origin, clockwise seen from above. */
export function seaMesh(coast, y, colors) {
  const pts = coast.map(([x, z]) => { const r = Math.hypot(x, z) || 1; return [x, z, x / r, z / r]; });
  const mat = waterMaterial(colors);
  const m = new THREE.Mesh(shoreGeometry(pts, OFFSETS, true), mat);
  mat.side = THREE.DoubleSide; mat.forceSinglePass = true;
  m.position.y = y; m.receiveShadow = false; m.name = 'sea';
  m.userData.time = mat.userData.time;
  return m;
}

/** The sea off one side of a circuit: a shore of [x, z] points with the water beyond it towards +z. */
export function bayMesh(shore, y, colors) {
  const mat = waterMaterial(colors);
  const m = new THREE.Mesh(shoreGeometry(shore.map(([x, z]) => [x, z, 0, 1]), OFFSETS, false), mat);
  mat.side = THREE.DoubleSide; mat.forceSinglePass = true;
  m.position.y = y; m.name = 'sea';
  m.userData.time = mat.userData.time;
  return m;
}

const RIVER_LOOK = { meadow: { deep: 0x173f49, shallow: 0x3c7c74 }, forest: { deep: 0x142f2c, shallow: 0x3b5f4c }, desert: { deep: 0x2a5a52, shallow: 0x8d8a5c } };

/**
 * One river (rivers.js) as a ribbon that follows its course, a little wider than the water so its
 * edge lies under the banks, rounded off at the spring and fading into the sea at its mouth.
 */
export function riverMesh(river, time) {
  const S = river.samples, across = [-1, -0.82, -0.5, 0, 0.5, 0.82, 1], rows = [], SPILL = 5;
  const first = S[0], R = first.hw + SPILL;
  for (const a of [88, 66, 44, 22]) { const c = Math.cos((a * Math.PI) / 180), back = Math.sin((a * Math.PI) / 180) * R; rows.push({ x: first.x - first.tx * back, z: first.z - first.tz * back, y: first.y, tx: first.tx, tz: first.tz, half: R * c, edge: first.hw, back, along: -back, fade: 1 }); }
  S.forEach((s, i) => rows.push({ ...s, half: s.hw + SPILL, edge: s.hw, back: 0, fade: Math.min(1, (S.length - 1 - i) / 14) + (i < S.length - 14 ? s.rapid : 0) }));
  const n = rows.length, m = across.length, pos = new Float32Array(n * m * 3), up = new Float32Array(n * m * 3), shore = new Float32Array(n * m), flow = new Float32Array(n * m * 3), idx = [];
  rows.forEach((r, i) => across.forEach((u, j) => {
    const k = i * m + j, o = u * r.half;
    pos.set([r.x - r.tz * o, r.y, r.z + r.tx * o], k * 3); up[k * 3 + 1] = 1;
    shore[k] = r.edge - Math.hypot(o, r.back); flow.set([o, r.along, r.fade], k * 3);
    if (i && j) { const a = k - m - 1, b = k - m, c = k - 1; idx.push(a, c, b, b, c, k); }
  }));
  const g = new THREE.BufferGeometry();
  for (const [name, array, size] of [['position', pos, 3], ['normal', up, 3], ['aShore', shore, 1], ['aFlow', flow, 3]]) g.setAttribute(name, new THREE.BufferAttribute(array, size));
  g.setIndex(idx);
  const mat = waterMaterial(RIVER_LOOK[river.look] || {}, true, time);
  mat.side = THREE.DoubleSide; mat.forceSinglePass = true;
  const mesh = new THREE.Mesh(g, mat); mesh.name = river.id; mesh.receiveShadow = false;
  return mesh;
}
