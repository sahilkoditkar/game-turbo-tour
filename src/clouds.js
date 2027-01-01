// Clouds as real volumes. A small 3D block of billowing noise is made once on the graphics card;
// the sky painter (sky.js) then walks along every line of sight through a layer of cumulus built
// from it, and from each point inside a cloud looks towards the sun to see how much light still
// gets there. That gives round tops, flat bases, bright sides and grey undersides. It is only
// done while a scene loads: driving reads the finished picture.
import * as THREE from 'three';

const N = 64;       // the block is N x N x N and repeats in every direction

const HASH = /* glsl */`
  vec3 h33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }`;

const NOISE_FRAG = /* glsl */`
  precision highp float;
  uniform float uZ;
  varying vec2 vUv;
  ${HASH}
  // 1 at scattered points, falling to 0 between them: packed round billows. f = points along a side
  float billow(vec3 p, float f) {
    p *= f; vec3 i = floor(p), q = p - i; float m = 1.0;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
      vec3 o = vec3(x, y, z), d = o + h33(mod(i + o, f) + f * 7.0) - q; m = min(m, dot(d, d));
    }
    return 1.0 - sqrt(m);
  }
  float smoothN(vec3 p, float f) {
    p *= f; vec3 i = floor(p), q = p - i; q = q * q * (3.0 - 2.0 * q); float s = 0.0;
    for (int k = 0; k < 8; k++) { vec3 o = vec3(k & 1, (k >> 1) & 1, k >> 2); vec3 w = mix(1.0 - q, q, o); s += h33(mod(i + o, f) + f * 3.0).x * w.x * w.y * w.z; }
    return s;
  }
  void main() {
    vec3 p = vec3(vUv, uZ);
    float a = billow(p, 4.0), b = billow(p, 8.0), c = billow(p, 16.0), d = billow(p, 32.0);
    float n = smoothN(p, 4.0) * 0.5 + smoothN(p, 8.0) * 0.27 + smoothN(p, 16.0) * 0.15 + smoothN(p, 32.0) * 0.08;
    gl_FragColor = vec4(a * 0.6 + b * 0.28 + c * 0.12, b * 0.55 + c * 0.3 + d * 0.15, a, n);
  }`;

const SIZE = 0.66;       // how big a cloud is, all its parts together: 1 = up to 1900 m tall
const COVER = 0.12;      // how much open sky there is between them: higher = more
const SPAN = 84000, BASE = 1150, THICK = 1900 * SIZE;     // metres: width of the map of clouds, height of their undersides, and of the tallest
const glsl = (v) => v.toFixed(1), part = (v) => glsl(v * SIZE);

// The map: how much cloud stands over each place. Below 0 = clear, 1 = the middle of a tall one.
const MAP_FRAG = /* glsl */`
  precision highp float;
  precision highp sampler3D;
  uniform sampler3D uNoise;
  uniform vec3 uSunDir;
  uniform float uCover, uSeed;
  varying vec2 vUv;
  void main() {
    vec2 p = (vUv - 0.5) * ${glsl(SPAN)}, sun = p - uSunDir.xz * (${glsl(BASE * 1.35)} / uSunDir.y);
    p += uSeed * vec2(1733.0, 911.0);
    float field = texture(uNoise, vec3(p / ${part(31000)}, 0.37)).a, blob = texture(uNoise, vec3(p / ${part(9700)}, 0.11 + uSeed * 0.07)).b, small = texture(uNoise, vec3(p / ${part(4300)}, 0.63)).b;
    float m = ((field - 0.5) * 2.0 + blob * 0.95 + small * 0.2 - ${(1.03 + COVER).toFixed(3)} + uCover * 0.68) * 2.0;
    m *= m > 0.0 ? smoothstep(0.0, 0.55, m) : 1.0;      // no crumbs: a cloud is a proper one or not there
    gl_FragColor = vec4(m - 1.1 * exp(-dot(sun, sun) / 1.7e6));     // none in front of the sun: the land below is in sunlight
  }`;

const made = new WeakMap();     // one block per renderer, kept for the next scene

/** Fill a target with a shader, leaving the renderer as it was. `slices`: a 3D target, drawn layer by layer (uniform uZ). */
export function paint(renderer, fragmentShader, uniforms, rt, { slices = 0, defines = {} } = {}) {
  const mat = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader, uniforms, defines, depthTest: false, depthWrite: false });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat), cam = new THREE.Camera(); quad.frustumCulled = false;
  const prev = renderer.getRenderTarget(), scissor = renderer.getScissorTest();
  renderer.setScissorTest(false);
  for (let z = 0; z < (slices || 1); z++) { if (slices) uniforms.uZ.value = (z + 0.5) / slices; renderer.setRenderTarget(rt, z); renderer.render(quad, cam); }
  renderer.setRenderTarget(prev); renderer.setScissorTest(scissor);
  quad.geometry.dispose(); mat.dispose();
}

/** The noise block: r = big billows with smaller ones on them, g = small billows, b = single round blobs, a = soft noise. */
function noiseBlock(renderer) {
  let rt = made.get(renderer);
  if (rt) return rt.texture;
  rt = new THREE.WebGL3DRenderTarget(N, N, N, { depthBuffer: false });
  Object.assign(rt.texture, { format: THREE.RGBAFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, wrapR: THREE.RepeatWrapping, generateMipmaps: false });
  paint(renderer, NOISE_FRAG, { uZ: { value: 0 } }, rt, { slices: N });
  made.set(renderer, rt);
  return rt.texture;
}

/** What the painter needs to draw clouds: its uniforms uNoise and uMap. Call free() when the sky is painted. */
export function cloudMaps(renderer, { uSunDir, uCover, uSeed }) {
  const uNoise = { value: noiseBlock(renderer) };
  const rt = new THREE.WebGLRenderTarget(1024, 1024, { type: THREE.HalfFloatType, format: THREE.RedFormat, depthBuffer: false });
  paint(renderer, MAP_FRAG, { uNoise, uSunDir, uCover, uSeed }, rt);
  return { uniforms: { uNoise, uMap: { value: rt.texture } }, free: () => rt.dispose() };
}

/**
 * GLSL for the painter. Needs uniforms uSunDir, uHorizon, uCloud (sunlit), uCloudShade (in
 * shadow), uCover, those of cloudMaps() and a STEPS define. `clouds(d, sky)` returns what is seen
 * in direction d (colour, and how much of the sky behind still shows).
 */
export const CLOUDS = /* glsl */`
  precision highp sampler3D;
  uniform sampler3D uNoise;
  uniform sampler2D uMap;
  const float BASE = ${glsl(BASE)}, THICK = ${glsl(THICK)};
  // (textureLod, not texture: some drivers unroll every loop around a read that picks its own level)
  // > 0 inside a cloud. fine = 0 leaves out the small billows (for shadows)
  float body(vec3 p, float fine) {
    float h = max((p.y - BASE) / THICK, 0.0);
    float m = min(textureLod(uMap, p.xz / ${glsl(SPAN)} + 0.5, 0.0).r, 1.0);
    float d = m - h * (0.55 + 0.75 * h) - 0.12;
    if (d < -0.25) return d;
    float r = 1.0 - textureLod(uNoise, p / ${part(3700)} + 0.21, 0.0).r;
    d -= r * 0.8 - 0.2;
    if (fine > 0.0 && abs(d) < 0.3) {
      // small billows on the surface. They swell it rather than cut into it, and fade out where the cloud is thin: cutting leaves crumbs behind
      vec3 q = p + (textureLod(uNoise, p / ${part(1900)}, 0.0).rgb - vec3(0.42)) * ${part(160)};
      d += ((textureLod(uNoise, q / ${part(1500)}, 0.0).g - 0.5) * 0.34 + (textureLod(uNoise, q / ${part(520)}, 0.0).g - 0.5) * 0.12) * smoothstep(-0.14, 0.1, d);
    }
    return min(d, (h - r * 0.07) * 9.0 + 0.1);      // flat underneath
  }
  float hg(float c, float g) { float k = 1.0 + g * g - 2.0 * g * c; return (1.0 - g * g) / (k * sqrt(k)); }
  vec4 clouds(vec3 d, vec3 sky) {
    if (uCover <= 0.0 || d.y < 0.016) return vec4(0.0, 0.0, 0.0, 1.0);
    float t = BASE / d.y, end = min((BASE + THICK) / d.y, t + 16000.0), cs = dot(d, uSunDir);
    float trans = 1.0, where = 0.0, got = 0.0; vec3 sum = vec3(0.0);
    float ph[3]; ph[0] = mix(hg(cs, 0.72), hg(cs, -0.25), 0.55); ph[1] = mix(hg(cs, 0.36), hg(cs, -0.12), 0.5); ph[2] = 1.0;
    for (int i = 0; i < STEPS; i++) {
      if (t > end || trans < 0.015) break;
      vec3 p = d * t; float fineStep = max(${part(24)}, t * 0.0042), n = body(p, 1.0);
      if (n <= 0.0) { t += max(fineStep, -n * ${part(480)}); continue; }
      float h = (p.y - BASE) / THICK, dens = min(n * 7.0, 1.0) * ${(0.034 / SIZE).toFixed(4)};
      // towards the sun
      float tau = 0.0, s = ${part(28)}, at = 0.0;
      for (int j = 0; j < 5; j++) { vec3 q = p + uSunDir * (at + s * 0.5); tau += min(max(body(q, j < 1 ? 1.0 : 0.0), 0.0) * 7.0, 1.0) * s; at += s; s *= 2.05; }
      tau *= ${(0.034 / SIZE).toFixed(4)};
      float sun = ph[0] * exp(-tau) * 1.1 + ph[1] * 0.5 * exp(-tau * 0.34) + ph[2] * 0.3 * exp(-tau * 0.1);
      float up = clamp(h * 1.5 + 0.12, 0.0, 1.0), open = mix(0.55, 1.0, exp(-n * 2.2));
      vec3 c = uCloud * sun * 1.02 + mix(uCloudShade, uHorizon, 0.35) * (0.62 + 0.55 * up) * open;
      float seg = exp(-dens * fineStep), w = trans * (1.0 - seg);
      sum += c * w; where += t * w; got += w; trans *= seg;
      t += fineStep;
    }
    if (got < 0.001) return vec4(0.0, 0.0, 0.0, 1.0);
    // far clouds fade into the air in front of them
    float clear = exp(-max(where / got - 2500.0, 0.0) / 21000.0) * smoothstep(0.016, 0.05, d.y);
    vec3 c = mix(sky, sum / got, clear);
    return vec4(c * got, 1.0 - got);
  }`;
