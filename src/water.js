// The sea: moving ripples that mirror the scene's sky, a glitter path under the sun, clear
// shallows and lines of foam rolling onto the beach. Each vertex knows how far it is from the
// shore (metres; negative = over land), which drives the depth colour, the foam and the fade.
import * as THREE from 'three';
import { waterDetail } from './textures.js';

function waterMaterial({ deep = 0x0b3d57, shallow = 0x2f9c9c } = {}) {
  const mat = new THREE.MeshStandardMaterial({ color: deep, roughness: 0.09, metalness: 0, transparent: true });
  const uTime = { value: 0 };
  mat.userData.time = uTime;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTime, uRipple: { value: waterDetail() }, uShallow: { value: new THREE.Color(shallow) } });
    sh.vertexShader = 'attribute float aShore;\nvarying vec3 vSea;\nvarying float vShore;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vSea = (modelMatrix * vec4(transformed, 1.0)).xyz; vShore = aShore;');
    sh.fragmentShader = 'uniform float uTime;\nuniform sampler2D uRipple;\nuniform vec3 uShallow;\nvarying vec3 vSea;\nvarying float vShore;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
  vec2 sq = vSea.xz;
  float seaFar = length(vViewPosition);
  vec4 w0 = texture2D(uRipple, sq * 0.052 + vec2(0.021, 0.013) * uTime), w1 = texture2D(uRipple, sq.yx * 0.127 - vec2(0.031, -0.024) * uTime);
  vec4 w2 = texture2D(uRipple, sq * 0.0085 + vec2(-0.0021, 0.0034) * uTime), w3 = texture2D(uRipple, sq.yx * 0.00093 + 0.2);
  vec2 slope = (w0.rg - 0.5) * 0.9 + (w1.gr - 0.5) * 0.55 + (w2.rg - 0.5) * 1.1;
  slope *= mix(0.42, 0.13, smoothstep(60.0, 900.0, seaFar));     // far waves blur into a rougher mirror
  float shallows = exp(-max(vShore, 0.0) / 26.0);
  diffuseColor.rgb = mix(diffuseColor.rgb * (0.75 + 0.5 * w3.b), uShallow, shallows * 0.85);
  // swells break into foam as they reach the beach, and a wet edge runs up the sand
  float swell = vShore + (w2.b - 0.5) * 16.0 + sin(uTime * 0.55) * 1.6;
  float line = smoothstep(0.62, 1.0, sin((swell + uTime * 2.1) * 0.42) * 0.5 + 0.5) * smoothstep(30.0, 6.0, swell);
  float edge = smoothstep(4.2, 0.4, swell);
  float foam = clamp(max(line * 0.85, edge), 0.0, 1.0) * smoothstep(0.34, 0.66, w0.b * 0.55 + w1.b * 0.45 + edge * 0.18);
  foam = max(foam, smoothstep(0.86, 0.98, w0.b * 0.5 + w2.b * 0.5) * 0.35 * smoothstep(400.0, 60.0, seaFar));   // a few whitecaps
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.90, 0.90), foam);
  diffuseColor.a = smoothstep(-0.5, 2.5, swell) * mix(1.0, 0.72, exp(-max(swell, 0.0) / 7.0));`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(mix(0.07, 0.22, smoothstep(80.0, 1200.0, seaFar)), 0.9, foam);')
      .replace('#include <normal_fragment_maps>', '  normal = normalize((viewMatrix * vec4(normalize(vec3(-slope.x, 1.0, -slope.y)), 0.0)).xyz);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n  material.specularColor = vec3(0.022);')
      // a wave facing down would mirror the ground: bounce that ray back up into the sky
      .replace('#include <envmap_physical_pars_fragment>', THREE.ShaderChunk.envmap_physical_pars_fragment.replace('reflectVec = inverseTransformDirection( reflectVec, viewMatrix );', 'reflectVec = inverseTransformDirection( reflectVec, viewMatrix ); reflectVec.y = abs( reflectVec.y ) + 0.015;'));
  };
  mat.customProgramCacheKey = () => 'sea';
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
  mat.side = THREE.DoubleSide;
  m.position.y = y; m.receiveShadow = false; m.name = 'sea';
  m.userData.time = mat.userData.time;
  return m;
}

/** The sea off one side of a circuit: a shore of [x, z] points with the water beyond it towards +z. */
export function bayMesh(shore, y, colors) {
  const mat = waterMaterial(colors);
  const m = new THREE.Mesh(shoreGeometry(shore.map(([x, z]) => [x, z, 0, 1]), OFFSETS, false), mat);
  mat.side = THREE.DoubleSide;
  m.position.y = y; m.name = 'sea';
  m.userData.time = mat.userData.time;
  return m;
}
