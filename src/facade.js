// The outside of buildings. One material per kind (offices, shops, sheds) draws every
// building of that kind: walls, windows, shopfronts, blinds and lit rooms are worked out per
// pixel, so edges stay sharp up close and calm in the distance, and each building gets its
// own colour and window pattern from a number baked into its texture coordinates.
import * as THREE from 'three';
import { groundDetail } from './textures.js';

/** Metres per window bay and per floor. */
export const BAY = { office: [4, 3.6], shop: [5, 3.8], shed: [6, 4.4] };
const WALLS = {
  office: [0xb4b7ba, 0xa9a090, 0x8d99a6, 0xc9c2b4], shop: [0xa86a50, 0xc7b18c, 0x9b8a7c, 0xd6cfc0], shed: [0x9fabb3, 0x7f9486, 0xb39a76, 0xa7aeb8],
  night: [0x20242f, 0x2a2733, 0x1b2330, 0x302b30],
};

/**
 * Texture coordinates for a box building: x counts window bays (a whole number across each
 * wall), y counts floors. `seed` (a whole number, 0..999) picks its colours and windows.
 */
export function facadeUV(geo, w, h, d, kind, seed) {
  const uv = geo.attributes.uv, [bw, fh] = BAY[kind];
  const floors = Math.max(1, Math.round(h / fh));
  for (let v = 0; v < uv.count; v++) {
    const face = Math.floor(v / 4), along = face < 2 ? d : w, bays = Math.max(1, Math.round(along / bw));
    if (face === 2 || face === 3) uv.setXY(v, 0, 0);
    else uv.setXY(v, seed * 64 + 16 * (face > 3 ? face - 2 : face) + uv.getX(v) * bays, uv.getY(v) * floors);
  }
  return geo;
}

const HEAD = /* glsl */`
varying vec2 vWall;
uniform vec3 uWalls[4];
uniform vec3 uLight;      // share of rooms lit, brightness, night
uniform vec2 uBay;
uniform sampler2D uDetail;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// how much of this pixel (w wide) lies between a and b in a pattern that repeats every 1; far away it settles on the average
float span(float x, float a, float b, float w) { return mix(clamp((min(x + w * 0.5, b) - max(x - w * 0.5, a)) / w, 0.0, 1.0), b - a, smoothstep(0.5, 1.1, w)); }
`;

const COMMON = /* glsl */`
  vec3 wEmit = vec3(0.0); float wGlass = 0.0, wRough = 0.85, wRib = 0.0; vec2 wTilt = vec2(0.0);
  {
    float id = floor(vWall.x / 64.0), s1 = hash(vec2(id, 1.7)), s2 = hash(vec2(id, 5.3));
    vec2 w = fwidth(vWall) + 1e-4, cell = floor(vWall), p = fract(vWall), m = vWall * uBay;
    float far = smoothstep(0.35, 1.0, max(w.x, w.y));
    vec3 wall = uWalls[int(floor(s1 * 3.99))];
    float r1 = hash(cell + 0.5), r2 = hash(cell + 17.3), r3 = hash(cell + 41.9);
    float stain = texture2D(uDetail, vec2(m.x * 0.03 + s2, m.y * 0.012)).a;
    vec3 glassCol = vec3(0.42, 0.50, 0.56);
    float blind = 0.0, inner = 0.0;
`;
const TAIL = /* glsl */`
    wall *= 0.78 + stain * 0.42;
    wall *= 0.72 + 0.28 * smoothstep(0.0, 2.2, m.y);                       // grubby near the ground
    diffuseColor.rgb = mix(wall, glassCol, wGlass);
    wTilt = (vec2(r1, r3) - 0.5) * 0.05 * wGlass * (1.0 - far);            // no two panes sit quite the same
    wRough = mix(wRough, 0.07 + blind * 0.3, wGlass);
  }`;

const BODY = {
  office: /* glsl */`
    float ribbon = step(s2, 0.36), curtain = step(0.7, s2), base = step(cell.y, 0.5);
    float x0 = mix(mix(0.17, 0.0, ribbon), 0.03, curtain), y0 = mix(mix(0.24, 0.30, ribbon), 0.10, curtain), y1 = mix(0.86, 0.97, curtain);
    x0 = mix(x0, 0.06, base); y0 = mix(y0, 0.05, base); y1 = mix(y1, 0.80, base);
    float gx = span(p.x, x0, 1.0 - x0, w.x), gy = span(p.y, y0, y1, w.y);
    float bars = span(p.x, 0.488, 0.512, w.x) + span(fract(p.x * 2.0), 0.0, 0.03, w.x * 2.0) * curtain;
    wGlass = gx * gy * (1.0 - min(1.0, bars));
    wall *= 1.0 - 0.30 * span(p.y, 0.0, 0.035, w.y);                        // a joint at every floor
    wall *= 1.0 + 0.16 * gx * span(p.y, y0 - 0.05, y0, w.y);                // sunlit sills
    wall *= mix(1.0, 0.72, curtain * (1.0 - base));
    blind = step(0.42, r3) * smoothstep(y1 - (y1 - y0) * r1 * 0.8 - w.y, y1 - (y1 - y0) * r1 * 0.8 + w.y, p.y) * (1.0 - far);
    inner = (p.y - y0) / (y1 - y0);
    glassCol = mix(glassCol, vec3(0.62, 0.62, 0.58), blind * 0.7);
    glassCol *= 1.0 - 0.45 * smoothstep(y1 - 0.09, y1, p.y) * (1.0 - far);  // shadow under the lintel
    float lit = mix(step(1.0 - uLight.x, r2), uLight.x, far);
    vec3 tone = mix(vec3(1.0, 0.72, 0.42), vec3(0.72, 0.88, 1.0), step(0.70, fract(r1 * 7.0) * 0.55 + s1 * 0.55));
    wEmit = tone * lit * wGlass * uLight.y * (0.35 + 0.95 * r1) * mix(1.0, 0.45 + 0.75 * inner * inner, 1.0 - far) * (1.0 - blind * 0.45);
    wEmit = mix(wEmit, vec3(1.0, 0.80, 0.55) * wGlass * uLight.y * (0.5 + 0.6 * p.y), base * uLight.z);
`,
  shop: /* glsl */`
    float base = step(cell.y, 0.5);
    float up = span(p.x, 0.16, 0.42, w.x) + span(p.x, 0.58, 0.84, w.x), uy = span(p.y, 0.24, 0.80, w.y);
    float frame = clamp(span(p.x, 0.135, 0.445, w.x) + span(p.x, 0.555, 0.865, w.x), 0.0, 1.0) * span(p.y, 0.20, 0.835, w.y);
    float front = span(p.x, 0.05, 0.95, w.x) * span(p.y, 0.09, 0.66, w.y) * (1.0 - span(p.x, 0.32, 0.345, w.x) - span(p.x, 0.655, 0.68, w.x));
    // brick courses upstairs
    vec2 b = vec2(m.x * 2.2, m.y * 6.0); b.x += 0.5 * mod(floor(b.y), 2.0);
    vec2 bw = fwidth(vec2(m.x * 2.2, m.y * 6.0)) + 1e-4;
    wall *= (0.90 + 0.2 * mix(hash(floor(b)), 0.5, smoothstep(0.4, 1.0, bw.y))) * (1.0 - 0.25 * max(span(fract(b.x), 0.0, 0.06, bw.x), span(fract(b.y), 0.0, 0.14, bw.y)) * (1.0 - smoothstep(0.4, 1.0, bw.y)));
    wall = mix(wall, vec3(0.80, 0.78, 0.73), frame * (1.0 - base));
    wall = mix(wall, vec3(0.13, 0.12, 0.12), base * 0.85);
    // a striped awning and a sign board over every shop
    vec3 aw = 0.5 + 0.42 * cos(6.283 * (hash(vec2(cell.x, 3.0)) + vec3(0.0, 0.33, 0.62)));
    float awn = base * span(p.y, 0.62, 0.79, w.y);
    vec3 cloth = mix(mix(aw, aw * aw, 0.4), vec3(0.88), step(0.5, fract(p.x * 6.0)) * step(0.4, r2) * (1.0 - far)) * (0.72 + 0.4 * smoothstep(0.62, 0.79, p.y));
    wGlass = mix(up * uy, front, base) * (1.0 - awn);
    wall = mix(wall, cloth, awn);
    wall = mix(wall, mix(aw * 0.35, vec3(0.9), 0.12), base * span(p.y, 0.82, 0.96, w.y) * span(p.x, 0.04, 0.96, w.x));
    blind = (1.0 - base) * step(0.5, r3) * step(0.80 - 0.4 * r1, p.y) * (1.0 - far);
    glassCol = mix(glassCol, vec3(0.70, 0.68, 0.62), blind * 0.7) * (1.0 - 0.35 * smoothstep(0.72, 0.80, p.y) * (1.0 - far));
    float lit = mix(step(1.0 - uLight.x, r2), uLight.x, far);
    // goods on show behind the glass
    float shelf = hash(floor(vec2(p.x * 14.0, p.y * 9.0)) + cell * 3.1);
    glassCol = mix(glassCol, vec3(0.26, 0.29, 0.31), base);
    wEmit = vec3(1.0, 0.78, 0.5) * wGlass * uLight.y * mix(lit, (0.20 + 0.75 * p.y) * mix(1.0, 0.25 + shelf, (1.0 - far) * step(p.y, 0.36)), base);
`,
  shed: /* glsl */`
    float base = step(cell.y, 0.5), door = base * step(0.5, fract(cell.x * 0.5 + 0.25));
    float ribs = fwidth(m.x * 3.0);
    wRib = sin(m.x * 18.85) * (1.0 - smoothstep(0.3, 0.8, ribs));
    wall *= 1.0 - 0.10 * (0.5 - 0.5 * cos(m.x * 18.85 + 1.0)) * (1.0 - smoothstep(0.3, 0.8, ribs));
    float dx = span(p.x, 0.14, 0.86, w.x), dy = span(p.y, 0.0, 0.84, w.y), slat = fract(m.y * 2.6);
    vec3 dc = vec3(0.30, 0.33, 0.36) * (0.86 + 0.28 * mix(slat, 0.5, smoothstep(0.3, 0.9, fwidth(m.y * 2.6))));
    wall = mix(wall, vec3(0.80, 0.62, 0.16), door * span(p.x, 0.10, 0.90, w.x) * span(p.y, 0.0, 0.88, w.y));
    wall = mix(wall, dc, door * dx * dy);
    wRib *= 1.0 - door * dx * dy;
    wGlass = (1.0 - door) * span(p.x, 0.12, 0.88, w.x) * span(p.y, 0.62, 0.80, w.y) * (1.0 - span(fract(p.x * 4.0), 0.0, 0.06, w.x * 4.0));
    wRough = 0.55;
    wEmit = vec3(0.9, 0.95, 1.0) * wGlass * uLight.y * mix(step(1.0 - uLight.x, r2), uLight.x, far);
`,
};

/**
 * The material for a kind of building ('office' | 'shop' | 'shed').
 * night: dark walls and glowing rooms; lit: share of rooms with a light on; glow: how bright.
 */
export function facadeMaterial(kind, { night = false, lit = night ? 0.36 : 0.06, glow = night ? 0.95 : 0.3 } = {}) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      uWalls: { value: WALLS[night ? 'night' : kind].map((c) => new THREE.Color(c)) }, uLight: { value: new THREE.Vector3(lit, glow, night ? 1 : 0) },
      uBay: { value: new THREE.Vector2(...BAY[kind]) }, uDetail: { value: groundDetail() },
    });
    sh.vertexShader = 'varying vec2 vWall;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vWall = uv;');
    sh.fragmentShader = HEAD + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>' + COMMON + BODY[kind] + TAIL)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = wRough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  metalnessFactor = wGlass * 0.85;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  { vec3 along = dFdx(vViewPosition) * dFdy(vWall.y) - dFdy(vViewPosition) * dFdx(vWall.y);      // direction across the wall
    normal = normalize(normal + normalize(along + vec3(1e-6)) * (wTilt.x + wRib * 0.28) + vec3(0.0, wTilt.y, 0.0)); }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += wEmit;');
  };
  mat.customProgramCacheKey = () => 'facade-' + kind;
  return mat;
}
