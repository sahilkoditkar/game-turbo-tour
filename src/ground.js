// The surfaces of the land: grass, sand, rock and snow; asphalt with its painted lines;
// curbs, barriers and gravel. Colour comes from the vertices (or one colour per material);
// the grain, stones, patches, lines and wear are worked out per pixel from the shared
// textures in textures.js, in world coordinates, so nothing stretches and lines stay sharp.
import * as THREE from 'three';
import { groundDetail, asphaltDetail } from './textures.js';

const POS_VERT = `
  vec4 gWorld = vec4(transformed, 1.0);
  #ifdef USE_BATCHING
    gWorld = batchingMatrix * gWorld;
  #endif
  #ifdef USE_INSTANCING
    gWorld = instanceMatrix * gWorld;
  #endif
  gWorld = modelMatrix * gWorld;
  vGround = gWorld.xyz;`;

/** Insert shader code: { vertHead, vert, fragHead, color, rough, normal, spec } */
function patch(mat, key, uniforms, p) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = 'varying vec3 vGround;\n' + (p.vertHead || '') + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>' + POS_VERT + (p.vert || ''));
    let f = 'varying vec3 vGround;\n' + (p.fragHead || '') + sh.fragmentShader;
    if (p.color) f = f.replace('#include <color_fragment>', '#include <color_fragment>\n' + p.color);
    if (p.rough) f = f.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + p.rough);
    if (p.normal) f = f.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + p.normal);
    if (p.spec) f = f.replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n' + p.spec);
    sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

/** Which kinds of ground a vertex is: shares of grass, sand or gravel, rock, snow. What is missing to 1 is paved. */
export const COVER = { grass: [1, 0, 0, 0], sand: [0, 1, 0, 0], rock: [0, 0, 1, 0], snow: [0, 0, 0, 1], paved: [0, 0, 0, 0] };

/**
 * Add what the ground shader needs to a terrain geometry.
 * near(x, z) -> { s: metres along the nearest road, dist: metres from its centreline, cycle?: metres per light+dark pair }
 * cover(x, z, i, out) fills out[0..3] with the shares above.
 * (ox, oz) is added to the geometry's x/z to get world coordinates.
 */
export function addGroundAttributes(geo, near, cover, ox = 0, oz = 0, cycle = 48) {
  const P = geo.attributes.position, n = P.count, band = new Float32Array(n * 2), cov = new Uint8Array(n * 4), out = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const x = P.getX(i) + ox, z = P.getZ(i) + oz, r = near(x, z);
    band[i * 2] = Math.sin((2 * Math.PI * r.s) / (r.cycle || cycle));
    band[i * 2 + 1] = Math.min(r.dist, 1e4);
    cover(x, z, i, out);
    for (let k = 0; k < 4; k++) cov[i * 4 + k] = Math.max(0, Math.min(255, out[k] * 255 + 0.5));
  }
  geo.setAttribute('aBand', new THREE.BufferAttribute(band, 2));
  geo.setAttribute('aCover', new THREE.BufferAttribute(cov, 4, true));
}

/** A whole number of band pairs round a loop of length L, each close to `cycle` metres. */
export function loopCycle(L, cycle = 48) { return L / Math.max(1, Math.round(L / cycle)); }

/**
 * Terrain. Needs vertex colours and addGroundAttributes(). Steep ground turns to bare rock;
 * mown stripes cross the road's verges (the arcade cue for speed) and fade out by `far` metres.
 */
export function groundMaterial({ rock = 0x85807a, near = 26, far = 80, stripes = 0.16 } = {}) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  return patch(mat, 'ground', { uDetail: { value: groundDetail() }, uRock: { value: new THREE.Color(rock) }, uStripe: { value: new THREE.Vector3(near, far, stripes) } }, {
    vertHead: 'attribute vec2 aBand;\nattribute vec4 aCover;\nvarying vec2 vBand;\nvarying vec4 vCover;\nvarying float vUp;\n',
    vert: '\n  vBand = aBand; vCover = aCover; vUp = normal.y;',
    fragHead: 'uniform sampler2D uDetail;\nuniform vec3 uRock, uStripe;\nvarying vec2 vBand;\nvarying vec4 vCover;\nvarying float vUp;\n',
    color: /* glsl */`
  float gFine, gRock;
  {
    vec2 q = vGround.xz;
    vec4 a = texture2D(uDetail, q * 0.19), b = texture2D(uDetail, q.yx * vec2(0.041, -0.041) + 0.37), m = texture2D(uDetail, q * 0.0047);
    vec4 cov = vCover;
    float paved = smoothstep(0.35, 0.75, 1.0 - dot(cov, vec4(1.0)));
    float patchy = m.a * 0.62 + b.a * 0.38;
    // bare rock on banks and cliffs, with a ragged edge
    // (snow holds on to steeper slopes than grass does)
    gRock = smoothstep(0.84, 0.68, vUp + cov.w * 0.07 + (b.b - 0.5) * 0.22) * (1.0 - cov.y * 0.6);
    vec3 rk = mix(uRock, uRock * vec3(0.72, 0.80, 0.92), vCover.w);
    // where two kinds meet, the coarse grain decides which one shows
    cov *= 0.25 + vec4(b.r, b.g, b.b, 0.5) * vec4(1.0, 1.5, 1.5, 1.6);
    cov /= max(dot(cov, vec4(1.0)), 0.001);
    vec3 c = diffuseColor.rgb;
    // meadows: lush hollows, dry sunny patches
    c = mix(c, c * vec3(1.42, 1.10, 0.62), cov.x * smoothstep(0.50, 0.78, patchy) * 0.8);
    c *= 1.0 - cov.x * 0.34 * smoothstep(0.50, 0.24, patchy);
    // snow lies thin in a few places
    c = mix(c, rk * 0.9, cov.w * smoothstep(0.80, 0.92, patchy * 0.6 + b.b * 0.4) * 0.5);
    float stripe = step(0.0, vBand.x) * 2.0 - 1.0;
    c *= 1.0 + cov.x * uStripe.z * stripe * (1.0 - smoothstep(uStripe.x, uStripe.y, vBand.y));
    c = mix(c, rk * (0.75 + 0.5 * m.a), gRock);
    cov = mix(cov, vec4(0.0, 0.0, 1.0, 0.0), gRock);
    vec4 snowy = vec4(1.0, 1.0, 1.0, 0.0);
    float fa = dot(cov.xyz, a.rgb) + cov.w * (0.5 + (a.g - 0.5) * 0.22), fb = dot(cov.xyz, b.rgb) + cov.w * (0.5 + (b.b - 0.5) * 0.3);
    gFine = fa;
    c *= mix(1.0, fa * 2.0, 0.92) * mix(1.0, fb * 2.0, 0.62);
    c = mix(c, c * vec3(0.86, 0.95, 1.1), cov.w * (1.0 - fb) * 0.7);          // blue in the snow's hollows
    // city squares and yards: big slabs with dark joints and old stains
    vec2 slab = vec2(q.x + 1.5 * mod(floor(q.y / 3.0), 2.0), q.y) / 3.0, sw = fwidth(slab) + 1e-4, sf = abs(fract(slab) - 0.5);
    float joint = max(clamp((sf.x - 0.488) / sw.x + 0.5, 0.0, 1.0), clamp((sf.y - 0.488) / sw.y + 0.5, 0.0, 1.0)) * (1.0 - smoothstep(0.15, 0.5, max(sw.x, sw.y)));
    float tone = fract(sin(dot(floor(slab), vec2(12.9898, 78.233))) * 43758.5453);
    vec3 pv = diffuseColor.rgb * (0.80 + 0.34 * patchy) * mix(0.93 + 0.14 * tone, 1.0, smoothstep(0.3, 1.0, max(sw.x, sw.y))) * mix(1.0, a.g * 2.0, 0.22) * (1.0 - 0.42 * joint);
    c = mix(c, pv, paved); gFine = mix(gFine, 0.5, paved);
    diffuseColor.rgb = c;
  }`,
    normal: `
  { float gx = dFdx(gFine), gy = dFdy(gFine); vec3 gdx = dFdx(vViewPosition), gdy = dFdy(vViewPosition);   // a little relief from the grain
    float gl = length(vViewPosition); normal = normalize(normal + (normalize(gdx) * gx + normalize(gdy) * gy) * 0.8 * exp(-gl / 26.0)); }`,
    spec: 'material.specularF90 = 0.12;',
  });
}

/**
 * Break up a plain surface with stone, gravel or grass grain in world coordinates (any
 * MeshStandardMaterial, also batched or instanced). mix: shares of [grass, sand, rock] grain.
 * `snow`: the geometry has an aSnow attribute (0..1), how much of the surface is snowed over.
 */
export function addDetail(mat, { mix = [0, 0, 1], scale = 0.25, amount = 0.8, grime = 0, snow = false } = {}) {
  return patch(mat, `detail${mat.map ? 'm' : ''}${snow ? 's' : ''}`, { uDetail: { value: groundDetail() }, uMix: { value: new THREE.Vector3(...mix) }, uAmt: { value: new THREE.Vector3(scale, amount, grime) } }, {
    ...(snow ? SNOW_VERT : {}),
    fragHead: 'uniform sampler2D uDetail;\nuniform vec3 uMix, uAmt;\n' + (snow ? 'varying float vSnow;\n' : ''),
    color: /* glsl */`
  {
    vec3 fn = abs(normalize(cross(dFdx(vGround), dFdy(vGround))));
    vec2 q = fn.y > 0.6 ? vGround.xz : fn.x > fn.z ? vGround.zy : vGround.xy;
    vec4 a = texture2D(uDetail, q * uAmt.x), b = texture2D(uDetail, q.yx * uAmt.x * 0.17 + 0.21);
    float d = dot(a.rgb, uMix), e = dot(b.rgb, uMix);
    diffuseColor.rgb *= mix(1.0, d * 2.0, uAmt.y) * mix(1.0, e * 2.0, uAmt.y * 0.6);
    if (uAmt.z > 0.0 && fn.y < 0.6) diffuseColor.rgb *= 1.0 - uAmt.z * smoothstep(0.42, 0.75, b.a * 0.5 + texture2D(uDetail, vec2(q.x * 0.6, q.y * 0.045)).r * 0.5);
    ` + (snow ? 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.86, 0.93) * (0.86 + 0.28 * b.b), smoothstep(0.35, 0.75, vSnow + (b.g - 0.5) * 0.7));' : '') + `
  }`,
  });
}

/** Passes a geometry's aSnow on to the pixels. */
const SNOW_VERT = { vertHead: 'attribute float aSnow;\nvarying float vSnow;\n', vert: '\n  vSnow = aSnow;' };

const LINE = /* glsl */`
  // how much of this pixel a painted line of half width h at c covers
  float lineAt(float x, float c, float h, float w) { return clamp((h - abs(x - c)) / w + 0.5, 0.0, 1.0) * min(1.0, 2.0 * h / w); }
`;

/**
 * Road surface. Texture coordinates: x 0..1 across the road, y metres along it.
 * @param {object} o { color, width (m), lanes (0 = no lines), centre: 'solid' (yellow) | null, dirt, wet (0..1), dash: [paint, every] m,
 *   snow: the geometry has an aSnow attribute (0..1): snow blown in over the edges (not where roads meet: lanes 0) and between the wheel tracks }
 */
export function roadMaterial({ color = 0x58585b, width = 12, lanes = 2, centre = null, dirt = false, wet = 0, dash = [4, 12], racing = false, dust = 0x8a8068, snow = false } = {}) {
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0 });
  return patch(mat, `road${dirt ? 'd' : ''}${lanes ? 'l' : ''}${wet ? 'w' : ''}${snow ? 's' : ''}`, {
    uDetail: { value: groundDetail() }, uAsphalt: { value: asphaltDetail() }, uDust: { value: new THREE.Color(dust) },
    uRoad: { value: new THREE.Vector4(width, Math.max(1, lanes), centre === 'solid' ? 1 : 0, racing ? 1 : 0) }, uDash: { value: new THREE.Vector3(dash[0], dash[1], wet) },
  }, {
    vertHead: 'varying vec2 vRoad;\n' + (snow ? SNOW_VERT.vertHead : ''),
    vert: '\n  vRoad = uv;' + (snow ? SNOW_VERT.vert : ''),
    fragHead: 'uniform sampler2D uDetail, uAsphalt;\nuniform vec3 uDust, uDash;\nuniform vec4 uRoad;\nvarying vec2 vRoad;\n' + (snow ? 'varying float vSnow;\n' : '') + LINE,
    color: /* glsl */`
  float rRough = 0.9, rBump = 1.0;
  vec4 rStone;
  {
    vec2 q = vGround.xz;
    float x = vRoad.x * uRoad.x, y = vRoad.y, edge = min(x, uRoad.x - x);
    vec4 big = texture2D(uDetail, q * 0.013), mid = texture2D(uDetail, q * 0.09);
    vec3 c = diffuseColor.rgb;
  ` + (dirt ? /* glsl */`
    vec4 g = texture2D(uDetail, q * 0.21);
    rStone = vec4(g.g, 0.5, 0.5, 1.0);
    float rut = exp(-pow((abs(x - uRoad.x * 0.5) - 1.0) / 0.42, 2.0));
    c *= (0.35 + g.g * 1.3) * (0.62 + mid.g * 0.5 + big.a * 0.3) * (1.0 - rut * 0.24);
    c = mix(c, uDust * (0.4 + g.r * 1.2), smoothstep(0.75, 0.0, edge + (mid.a - 0.5) * 1.6) * 0.75);   // grass creeps in from the sides
    rBump = 0.5;
  ` : /* glsl */`
    vec4 s = texture2D(uAsphalt, q * 0.42), t = texture2D(uAsphalt, q.yx * 0.047 + 0.13);
    rStone = s;
    c *= mix(1.0, s.r * 2.0, 0.62) * (0.72 + 0.56 * big.a) * (0.86 + 0.28 * mid.b);
    // tyres polish two tracks in every lane and leave a darker strip of oil between them
    float lane = uRoad.x / uRoad.y, lx = abs(fract(x / lane) - 0.5) * lane;
    float polish = exp(-pow((lx - 0.82) / 0.36, 2.0));
    c *= 1.0 - 0.12 * polish - 0.10 * exp(-lx * lx * 5.0);
    if (uRoad.w > 0.5) { float off = (x / uRoad.x - 0.5 + 0.2 * sin(y * 0.011) * sin(y * 0.0047 + 1.0)) * 4.4; c *= 1.0 - 0.36 * exp(-off * off) * (0.7 + 0.6 * mid.a); }
    c *= mix(1.0, t.a, 0.38);                                                              // cracks
    rRough = 0.93 - 0.14 * polish - 0.1 * (s.r - 0.5);
    float dusty = smoothstep(0.7, 0.0, edge + (mid.a - 0.5) * 0.9);
    c = mix(c, uDust * (0.3 + mid.g), dusty * 0.55);
  ` + (lanes ? /* glsl */`
    float w = max(fwidth(x), 0.004), wy = max(fwidth(y), 0.004), white = 0.0, yellow = 0.0;
    white = max(lineAt(x, 0.42, 0.085, w), lineAt(x, uRoad.x - 0.42, 0.085, w));
    float d = mod(y, uDash.y), dashOn = clamp((uDash.x - d) / wy + 0.5, 0.0, 1.0) * clamp(d / wy + 0.5, 0.0, 1.0);
    dashOn = mix(dashOn, uDash.x / uDash.y, smoothstep(uDash.y * 0.35, uDash.y, wy));
    float k = floor(x / lane + 0.5);
    if (k > 0.5 && k < uRoad.y - 0.5) {
      if (uRoad.z > 0.5 && abs(k - uRoad.y * 0.5) < 0.25) yellow = max(lineAt(x, k * lane - 0.14, 0.07, w), lineAt(x, k * lane + 0.14, 0.07, w));
      else white = max(white, lineAt(x, k * lane, 0.075, w) * dashOn);
    }
    float worn = smoothstep(0.16, 0.42, s.r * 0.55 + mid.a * 0.5) * mix(1.0, t.a, 0.7);
    c = mix(c, vec3(0.74, 0.74, 0.72), white * worn);
    c = mix(c, vec3(0.80, 0.47, 0.045), yellow * worn);
    rRough = mix(rRough, 0.6, max(white, yellow) * worn);
  ` : '') + (wet ? /* glsl */`
    float pool = smoothstep(0.42, 0.72, big.a * 0.6 + mid.a * 0.4) * uDash.z;
    c *= mix(0.62, 0.36, pool);
    rRough = mix(rRough * 0.46, 0.05, pool); rBump = mix(0.28, 0.02, pool);
  ` : '')) + (snow ? /* glsl */`
    float drift = ${lanes || dirt ? 'smoothstep(1.7, 0.15, edge + (mid.a - 0.5) * 2.6 + (big.a - 0.5) * 1.6)' : '0.0'}, track2 = abs(fract(x / (uRoad.x / uRoad.y)) - 0.5) * uRoad.x / uRoad.y;
    float film = smoothstep(0.35, 0.8, big.a * 0.5 + mid.g * 0.5) * (1.0 - 0.75 * exp(-pow((track2 - 0.82) / 0.5, 2.0))) * 0.4;
    c = mix(c, vec3(0.74, 0.80, 0.87) * (0.82 + 0.36 * mid.b), vSnow * max(drift, film));
  ` : '') + `
    diffuseColor.rgb = c;
  }`,
    rough: 'roughnessFactor = rRough;',
    normal: 'normal = normalize(normal + (viewMatrix * vec4((rStone.g - 0.5) * 1.5, 0.0, (rStone.b - 0.5) * 1.5, 0.0)).xyz * rBump * exp(-length(vViewPosition) / 32.0));',
    spec: 'material.specularF90 = ' + (wet ? '1.0' : '0.4') + ';',
  });
}

/**
 * Curbs and barriers: painted blocks along the track. Texture coordinates: x 0..1 across (or
 * up), y metres along. Vertex colour red channel: 1 = painted blocks, 0 = bare concrete.
 */
export function blockMaterial({ a = 0xc9241c, b = 0xe9e9e6, bare = 0x8d8d8a, block = 2, wall = false, double = false } = {}) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0, side: double ? THREE.DoubleSide : THREE.FrontSide });
  return patch(mat, wall ? 'blockwall' : 'block', { uDetail: { value: groundDetail() }, uA: { value: new THREE.Color(a) }, uB: { value: new THREE.Color(b) }, uBare: { value: new THREE.Color(bare) }, uBlock: { value: block } }, {
    vertHead: 'varying vec2 vRoad;\n', vert: '\n  vRoad = uv;',
    fragHead: 'uniform sampler2D uDetail;\nuniform vec3 uA, uB, uBare;\nuniform float uBlock;\nvarying vec2 vRoad;\n' + LINE,
    color: /* glsl */`
  {
    float y = vRoad.y / uBlock, w = max(fwidth(y), 0.0005), f = fract(y * 0.5) * 2.0;
    float on = clamp((0.5 - abs(f - 0.5)) / w + 0.5, 0.0, 1.0) + clamp((f - 1.5 - 0.5) / w + 0.5, 0.0, 1.0);
    on = mix(clamp(on, 0.0, 1.0), 0.5, smoothstep(0.6, 1.6, w));
    vec3 paint = mix(uB, uA, on);
    vec4 g = texture2D(uDetail, vec2(vRoad.y * 0.33, vRoad.x * 0.4 + vGround.y * 0.3)), h = texture2D(uDetail, vec2(vRoad.y * 0.045, vRoad.x * 0.3));
    float chip = smoothstep(0.30, 0.44, g.b * 0.6 + h.b * 0.4);
    vec3 c = mix(uBare, paint, vColor.r * mix(0.45, 1.0, chip)) * (0.6 + 0.8 * mix(g.b, h.a, 0.5));
    c *= 1.0 - 0.55 * lineAt(fract(y) , 0.0, 0.012, w) - 0.55 * lineAt(fract(y), 1.0, 0.012, w);
  ` + (wall ? /* glsl */`
    float up = vRoad.x;
    c *= mix(0.42, 1.0, smoothstep(0.0, 0.5, up + (h.b - 0.5) * 0.35));                         // dirt thrown up from the road
    c *= 1.0 - 0.35 * smoothstep(0.35, 0.8, texture2D(uDetail, vec2(vRoad.y * 0.12, up * 0.05)).a) * up;
    c = mix(c, uA * 0.9, (1.0 - vColor.r) * smoothstep(0.80, 0.82, up) * 0.85);                  // a painted top edge on the straights
  ` : '') + `
    diffuseColor.rgb = c;
  }`,
  });
}
