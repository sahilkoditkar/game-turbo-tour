// Sky and horizon. The sky (colours, clouds, stars) is painted once per scene into a texture
// that wraps round the camera, so many-layered clouds cost one texture read a pixel while you
// drive. Mountains on the horizon are a real, lit landscape in a ring around the camera, also
// drawn once a frame behind everything. The horizon colour is the fog colour, so distant
// ground melts into the sky. Both follow the camera and work with split-screen views.
import * as THREE from 'three';
import { groundDetail } from './textures.js';

const SUN_AZ = Math.atan2(80, 120);
/** Direction to the sun (or moon) of a theme: the sky, the light and the shadows all use it. */
export function sunDirection(th) {
  const e = THREE.MathUtils.degToRad(th.sunElev ?? 30);
  return new THREE.Vector3(Math.cos(SUN_AZ) * Math.cos(e), Math.sin(e), Math.sin(SUN_AZ) * Math.cos(e));
}

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/** Texture row for an elevation: more rows near the horizon, where most of the sky on screen is. */
const MAP = /* glsl */`
  const float E0 = -0.07, E1 = 1.5708;
  vec2 dirToUv(vec3 d) { return vec2(atan(d.z, d.x) / 6.2831853 + 0.5, pow(max(asin(clamp(d.y, -1.0, 1.0)) - E0, 0.0) / (E1 - E0), 0.6)); }
  vec3 uvToDir(vec2 uv) { float a = (uv.x - 0.5) * 6.2831853, e = E0 + (E1 - E0) * pow(uv.y, 1.0 / 0.6); return vec3(cos(e) * cos(a), sin(e), cos(e) * sin(a)); }
`;

const PAINT_FRAG = /* glsl */`
  precision highp float;
  uniform vec3 uTop, uHorizon, uGlow, uSunColor, uSunDir, uCloud, uCloudShade;
  uniform float uGlowAmt, uStars, uCover, uSeed;
  varying vec2 vUv;
  ${MAP}
  float h31(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
  float vn(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * vn(p); p = p * 2.03 + 11.7; a *= 0.5; } return s; }
  // round, cauliflower-like lumps
  float puffy(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * (1.0 - abs(vn(p) * 2.0 - 1.0)); p = p * 2.13 + 5.3; a *= 0.5; } return s; }
  // heaps of cloud standing on flat bases, one row per layer k: x = thickness, 0 = clear sky
  float heap(vec3 d, float e, float k) {
    float base = 0.05 + k * 0.075, size = 0.6 + k * 0.45;
    vec3 q = vec3(d.x, 0.0, d.z) * (5.4 / size) + k * 19.1 + uSeed;
    float mass = smoothstep(0.62 - uCover * 0.36, 0.86 - uCover * 0.3, fbm(q * 0.62));
    float top = base + mass * (0.075 + k * 0.05) * (0.55 + 0.9 * vn(q * 2.3 + 7.0));
    float t = (e - base) / max(top - base, 0.004);
    vec3 r = vec3(d.x, e * 1.5, d.z) * (13.0 / size) + k * 7.7 + uSeed;
    float body = puffy(r) - 0.36 - max(t - 0.25, 0.0) * 0.5;
    return mass * smoothstep(0.0, 0.16, body) * smoothstep(-0.004, 0.006 + k * 0.004, e - base - (vn(q * 9.0) - 0.5) * 0.006) * (1.0 - smoothstep(0.75, 1.15, t));
  }
  void main() {
    vec3 d = uvToDir(vUv);
    float h = max(d.y, 0.0), e = asin(clamp(d.y, -1.0, 1.0));
    float sd = max(dot(d, uSunDir), 0.0);
    // the blue deepens upwards; haze gathers at the horizon, warmer towards the sun
    float air = 1.0 - exp(-h * 5.2);
    vec3 c = mix(uHorizon, uTop, pow(air, 0.85));
    c *= 1.0 - 0.16 * smoothstep(0.35, 1.0, h);
    float low = exp(-h * 7.0) * smoothstep(0.0, 0.05, h);
    c = mix(c, uGlow, low * uGlowAmt * (0.35 + 0.65 * pow(sd, 3.0)));
    c += uSunColor * (0.10 * pow(sd, 6.0) + 0.16 * pow(sd, 40.0) + 0.5 * pow(sd, 400.0)) * smoothstep(-0.02, 0.08, d.y);
    if (uStars > 0.0 && h > 0.03) {
      vec3 g = floor(d * 190.0); float r = h31(g + 3.0);
      c += vec3(0.8, 0.88, 1.0) * step(0.9965, r) * smoothstep(0.62, 0.1, length(fract(d * 190.0) - 0.5)) * uStars * smoothstep(0.04, 0.3, h) * (0.5 + 2.0 * h31(g + 9.0));
    }
    if (uCover > 0.0 && d.y > 0.0) {
      // high, thin streaks
      float t = 1.0 / (h + 0.16);
      vec3 p = vec3(d.x * t, 0.0, d.z * t);
      float ci = fbm(vec3(p.x * 0.55 + p.z * 0.2, 0.0, p.z * 2.1 - p.x * 0.6) + uSeed + fbm(p * 1.1) * 1.4);
      ci = smoothstep(0.5, 0.86, ci) * 0.55 * smoothstep(0.05, 0.3, h);
      c = mix(c, mix(uCloud, uSunColor * 1.15, 0.3 * pow(sd, 4.0)), ci);
      // heaped clouds, far rows first: lit from the sun's side, grey below, bright rims near the sun
      vec3 sunUp = normalize(vec3(uSunDir.x, 0.0, uSunDir.z));
      for (int i = 0; i < 4; i++) {
        float k = float(i);
        if (e < 0.03 + k * 0.07 || e > 0.42 + k * 0.17) continue;
        float n = heap(d, e, k);
        if (n < 0.004) continue;
        vec3 toSun = normalize(uSunDir - d * dot(uSunDir, d));
        float s = 0.0;
        for (int j = 1; j <= 3; j++) { vec3 dd = normalize(d + toSun * (0.011 * float(j) * (1.0 + k * 0.4))); s += heap(dd, asin(dd.y), k); }
        float up = clamp((e - (0.05 + k * 0.075)) / (0.055 + k * 0.03), 0.0, 1.0);
        float lit = exp(-s * 0.95) * 0.62 + up * 0.5;
        vec3 cc = mix(uCloudShade, uCloud, clamp(lit, 0.0, 1.0));
        cc += uSunColor * pow(sd, 14.0) * (1.0 - n) * 0.9;                          // light through thin edges
        cc = mix(cc, uHorizon, (0.62 - k * 0.15) * exp(-max(e - 0.03, 0.0) * 5.0));    // far rows sit in the haze
        c = mix(c, cc, clamp(n * 1.5, 0.0, 1.0) * 0.97);
      }
    }
    c = mix(c, uHorizon, 1.0 - smoothstep(-0.004, 0.034, d.y));
    gl_FragColor = vec4(c, 1.0);
  }`;

const SKY_VERT = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    gl_Position = vec4(p.xy, p.w * 0.99999, p.w);   // on the far plane, behind everything
  }`;
const SKY_FRAG = /* glsl */`
  uniform sampler2D uSky;
  uniform vec3 uSunDir, uSunColor;
  uniform float uSunSize, uSunGlare;
  varying vec3 vDir;
  ${MAP}
  void main() {
    vec3 d = normalize(vDir);
    vec3 c = texture2D(uSky, dirToUv(d)).rgb;
    float sd = dot(d, uSunDir);
    if (uSunSize > 0.0) c += uSunColor * smoothstep(uSunSize - 0.00012, uSunSize + 0.00016, sd) * uSunGlare;
    c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;   // no banding
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const SIZE = { high: [4096, 1024], medium: [2048, 640], low: [1024, 384] };

/** Paint the sky for a theme. Returns a render target. */
function paintSky(renderer, th, seed, quality) {
  const [w, h] = SIZE[quality] || SIZE.high;
  const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, generateMipmaps: false });
  const C = (v) => ({ value: new THREE.Color(v) });
  const mat = new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: PAINT_FRAG, depthTest: false, depthWrite: false,
    uniforms: {
      uTop: C(th.skyTop ?? th.sky), uHorizon: C(th.fog), uGlow: C(th.skyGlow ?? th.fog), uGlowAmt: { value: th.skyGlowAmt ?? 0 },
      uSunColor: C(th.sunColor ?? 0xffedc8), uSunDir: { value: sunDirection(th) }, uCover: { value: th.clouds ?? 0 }, uSeed: { value: (seed % 97) * 1.37 },
      uCloud: C(th.cloudColor ?? 0xffffff), uCloudShade: C(th.cloudShade ?? 0x8fa3bd), uStars: { value: th.night ? 1 : 0 },
    },
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false;
  const prev = renderer.getRenderTarget(), scissor = renderer.getScissorTest();
  renderer.setScissorTest(false);
  renderer.setRenderTarget(rt); renderer.render(quad, new THREE.Camera()); renderer.setRenderTarget(prev);
  renderer.setScissorTest(scissor);
  quad.geometry.dispose(); mat.dispose();
  rt.texture.userData.renderTarget = rt;   // disposeScene() frees the target with the texture
  return rt.texture;
}

/** Sky dome for a theme, painted now. */
export function buildSky(scene, th, renderer, { seed = 99, quality = 'high' } = {}) {
  const mat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, depthWrite: false, fog: false, side: THREE.BackSide,
    uniforms: {
      uSky: { value: paintSky(renderer, th, seed, quality) }, uSunDir: { value: sunDirection(th) },
      uSunColor: { value: new THREE.Color(th.sunColor ?? 0xfff0cf) },
      uSunSize: { value: th.night && !th.moon ? 0 : Math.cos(THREE.MathUtils.degToRad(th.sunSize ?? 1.1)) },   // at night, a moon
      uSunGlare: { value: th.night ? 1.1 : 14 },
    },
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
  dome.frustumCulled = false;
  dome.renderOrder = -1000;
  dome.name = 'sky';
  scene.add(dome);
  scene.background = null;
  return dome;
}

// ---------------------------------------------------------------- Mountains on the horizon

const lerp = (a, b, t) => a + (b - a) * t, sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function noise2(seed) {
  const h = (x, y) => { let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177); n = Math.imul(n ^ n >>> 13, 1274126177); return ((n ^ n >>> 16) >>> 0) / 4294967296; };
  return (x, y) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g); return lerp(lerp(h(i, j), h(i + 1, j), u), lerp(h(i, j + 1), h(i + 1, j + 1), u), v) * 2 - 1; };
}
/** height: metres of the far peaks, near: of the foothills; low/mid/high: what covers valleys, slopes and tops; line: where the tops start (0..1). */
const RANGES = {
  meadow: { height: 620, near: 170, sharp: 1, low: 0x4c6b2c, mid: 0x5a6a45, high: 0xf3f6fa, rock: 0x7b7a75, line: 0.62 },
  coast: { height: 420, near: 130, sharp: 0.8, low: 0x5b7a38, mid: 0x66774a, high: 0x9a978c, rock: 0x8d877b, line: 0.75 },
  desert: { height: 430, near: 120, sharp: 0.5, low: 0xc79b62, mid: 0xb0683c, high: 0xb97646, rock: 0x9c5530, line: 0.6, mesa: 1 },
  forest: { height: 760, near: 260, sharp: 1.1, low: 0x2c4a22, mid: 0x3a5433, high: 0xeef3f8, rock: 0x6d6f70, line: 0.58 },
  alpine: { height: 1050, near: 330, sharp: 1.25, low: 0x37513a, mid: 0x5e6a68, high: 0xf4f8fc, rock: 0x6a7078, line: 0.3 },
  city: { height: 420, near: 90, sharp: 0.7, low: 0x120d26, mid: 0x1a1233, high: 0x1f163c, rock: 0x1a1233, line: 0.9 },
  isles: { height: 520, near: 0, sharp: 0.9, low: 0x4c6b3a, mid: 0x5b6d4c, high: 0xe9eff5, rock: 0x7d7f7f, line: 0.72 },
};

const RIDGE_VERT = /* glsl */`
  attribute vec3 color;
  varying vec3 vCol, vN, vP;
  void main() {
    vCol = color; vN = normal; vP = position;
    gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0);
    gl_Position.z = gl_Position.w * 0.99998;     // behind everything; the triangles themselves run from far to near
  }`;
const RIDGE_FRAG = /* glsl */`
  uniform vec3 uHaze, uSun, uSunDir, uSkyLight;
  uniform sampler2D uDetail;
  uniform vec4 uAir;     // clear distance, distance of full haze, thickest haze, extra haze low down
  varying vec3 vCol, vN, vP;
  void main() {
    vec2 q = vP.xz / 900.0;
    vec4 a = texture2D(uDetail, q + vP.y / 700.0), b = texture2D(uDetail, q * 4.7 + vP.y / 160.0);
    vec3 n = normalize(vN + vec3(b.b - a.b, 0.0, a.b - b.a) * 1.5);
    vec3 c = vCol * (0.5 + 0.55 * a.b + 0.45 * b.b);
    float day = max(dot(n, uSunDir), 0.0);
    c *= uSun * day + uSkyLight * (0.55 + 0.45 * n.y);
    float far = length(vP.xz), air = clamp((far - uAir.x) / (uAir.y - uAir.x), 0.0, 1.0);
    c = mix(c, uHaze, min(1.0, uAir.z * sqrt(air) + uAir.w * exp(-max(vP.y + 60.0, 0.0) / 95.0)));
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/**
 * The land beyond a circuit, by theme (th.backdrop): foothills rising to peaks 2 to 8 km away.
 * `o.seaDir` (radians) leaves the side open where the sea is.
 */
export function buildBackdrop(scene, th, o = {}) {
  const R = RANGES[th.backdrop];
  if (!R) return null;
  const quality = o.quality || 'high', seed = o.seed || 1234;
  const A = quality === 'high' ? 720 : quality === 'medium' ? 480 : 300, D = quality === 'high' ? 34 : quality === 'medium' ? 24 : 16;
  const n1 = noise2(seed), n2 = noise2(seed + 5), n3 = noise2(seed + 9);
  const r0 = 1500, r1 = 8200;
  const open = (a) => { if (o.seaDir == null) return 1; const d = Math.abs(((a - o.seaDir) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI); return sstep(0.62, 1.35, d); };
  const height = (x, z) => {
    const r = Math.hypot(x, z), t = Math.min(1, Math.max(0, (r - r0) / (r1 - r0)));
    let s = 0, amp = 0.5, f = 1 / 1900, prev = 1;
    for (let k = 0; k < 6; k++) { const v = Math.pow(1 - Math.abs(n1(x * f + k * 7.3, z * f - k * 3.1)), 1 + R.sharp); s += v * amp * prev; prev = Math.min(1, v * 1.6); f *= 2.07; amp *= 0.52; }
    let far = Math.pow(Math.max(0, s - 0.12) * 1.25, 1.35) * R.height * sstep(0.12, 0.75, t) * (0.72 + 0.45 * n2(x / 3100, z / 3100));
    if (R.mesa) { const st = R.height * 0.5; const m = sstep(0.36, 0.5, s) * (0.6 + 0.4 * n3(x / 1300, z / 1300)); far = lerp(far * 0.3, st * m + far * 0.12, 0.85) * sstep(0.1, 0.4, t); }
    const near = R.near * (0.5 + 0.5 * n2(x / 620, z / 620) + 0.16 * n3(x / 170, z / 170)) * sstep(0, 0.14, t) * (1 - 0.6 * sstep(0.3, 0.8, t));
    return -85 + (far + near) * open(Math.atan2(z, x));
  };
  const nv = (A + 1) * (D + 1), pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), idx = new Uint32Array(A * D * 6);
  const low = new THREE.Color(R.low), mid = new THREE.Color(R.mid), high = new THREE.Color(R.high), rock = new THREE.Color(R.rock), c = new THREE.Color();
  let p = 0;
  for (let i = 0; i <= D; i++) {
    const r = r1 - (r1 - r0) * Math.pow(i / D, 0.8);      // from the far ring to the near one
    for (let j = 0; j <= A; j++, p += 3) {
      const a = (j % A) / A * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r, y = height(x, z), e = r * 0.011;
      const gx = (height(x + e, z) - height(x - e, z)) / (2 * e), gz = (height(x, z + e) - height(x, z - e)) / (2 * e), l = Math.hypot(gx, 1, gz);
      pos[p] = x; pos[p + 1] = y; pos[p + 2] = z;
      nor[p] = -gx / l; nor[p + 1] = 1 / l; nor[p + 2] = -gz / l;
      const t = (y + 85) / R.height + n3(x / 260, z / 260) * 0.07, steep = 1 - 1 / l;
      c.copy(low).lerp(mid, sstep(0.12, 0.4, t)).lerp(rock, sstep(0.12, 0.34, steep)).lerp(high, sstep(R.line - 0.09, R.line + 0.09, t) * (1 - sstep(0.3, 0.55, steep) * 0.75));
      col[p] = c.r; col[p + 1] = c.g; col[p + 2] = c.b;
    }
  }
  p = 0;
  for (let i = 0; i < D; i++) for (let j = 0; j < A; j++) { const a = i * (A + 1) + j, b = a + A + 1; idx[p++] = a; idx[p++] = b; idx[p++] = a + 1; idx[p++] = a + 1; idx[p++] = b; idx[p++] = b + 1; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const mat = new THREE.ShaderMaterial({
    vertexShader: RIDGE_VERT, fragmentShader: RIDGE_FRAG, side: THREE.DoubleSide, depthWrite: false, fog: false,
    uniforms: {
      uHaze: { value: new THREE.Color(th.fog) }, uSun: { value: new THREE.Color(th.sunColor ?? 0xffedc8).multiplyScalar(th.night ? 0.25 : 1.25) }, uSunDir: { value: sunDirection(th) },
      uSkyLight: { value: new THREE.Color(th.sky).lerp(new THREE.Color(0xffffff), 0.35).multiplyScalar(th.night ? 0.5 : 0.42) }, uDetail: { value: groundDetail() },
      uAir: { value: new THREE.Vector4(900, 8200, o.haze ?? 0.66, 0.55) },
    },
  });
  const group = new THREE.Group();
  group.name = 'backdrop';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.renderOrder = -999;
  group.add(mesh);
  if (th.backdrop === 'city') group.add(skyline(th, seed));
  scene.add(group);
  return group;
}

/** Night skyline: towers with lit windows in a ring, behind the circuit's own buildings. */
function skyline(th, seed) {
  const rand = mulberry32(seed + 3), pos = [], win = [], haze = [], idx = [];
  for (const [r, hMax, hz] of [[2300, 330, 0.62], [1900, 250, 0.38], [1600, 170, 0.18]]) {
    for (let a = 0; a < Math.PI * 2;) {
      const w = 26 + rand() * 52, h = 36 + Math.pow(rand(), 1.9) * hMax, da = w / r, n = pos.length / 3, y = -80, s = rand() * 50;
      for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { pos.push(Math.cos(a + da * u) * r, y + (h + 80) * v, Math.sin(a + da * u) * r); win.push(u * w + s * 100, v * (h + 80), s); haze.push(hz); }
      idx.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
      a += da * (1.02 + rand() * 0.35);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aWin', new THREE.Float32BufferAttribute(win, 3)); g.setAttribute('aHaze', new THREE.Float32BufferAttribute(haze, 1)); g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: { uHaze: { value: new THREE.Color(th.fog) } }, side: THREE.DoubleSide, depthWrite: false,
    vertexShader: 'attribute vec3 aWin; attribute float aHaze; varying vec3 vW; varying float vH; void main() { vW = aWin; vH = aHaze; gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0); gl_Position.z = gl_Position.w * 0.99997; }',
    fragmentShader: `uniform vec3 uHaze; varying vec3 vW; varying float vH;
      float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      void main() {
        vec2 g = vW.xy / vec2(4.6, 4.2), id = floor(g), f = fract(g);
        float r = h21(id), floorOn = h21(vec2(id.y, vW.z)), fw = max(fwidth(g.x), fwidth(g.y));
        float box = smoothstep(0.12, 0.2, f.x) * smoothstep(0.88, 0.8, f.x) * smoothstep(0.25, 0.33, f.y) * smoothstep(0.85, 0.77, f.y);
        float on = mix(box * step(0.62 - 0.3 * step(0.8, floorOn), r), 0.2, smoothstep(0.5, 1.4, fw));
        vec3 lamp = r > 0.95 ? vec3(0.35, 0.75, 1.0) : mix(vec3(1.0, 0.66, 0.32), vec3(1.0, 0.86, 0.66), h21(id + 7.0));
        vec3 c = vec3(0.010, 0.010, 0.022) + lamp * on * (0.25 + 0.75 * h21(id + 3.0));
        gl_FragColor = vec4(mix(c, uHaze, vH), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  m.frustumCulled = false; m.renderOrder = -998;
  return m;
}
