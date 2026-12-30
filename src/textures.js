// Procedural textures for the land, the roads, the sea and the plants. Nothing is downloaded:
// each is computed once from tileable noise, on first use, and shared by every scene.
import * as THREE from 'three';

const keep = (t) => { t.userData.shared = t.userData.keep = true; return t; };   // never freed with a scene
const CACHE = new Map();
const once = (key, make) => { if (!CACHE.has(key)) CACHE.set(key, make()); return CACHE.get(key); };
/** Sharper at grazing angles; set from the renderer's limit by the first scene. */
export const quality = { aniso: 8 };

function rng(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/** Add one octave of smooth tileable noise (-1..1 times amp) with `cells` cells across to an N×N field. */
function octave(out, N, cells, amp, seed, cellsY = cells) {
  const r = rng(seed * 7919 + cells * 31 + cellsY), lat = new Float32Array(cells * cellsY);
  for (let i = 0; i < lat.length; i++) lat[i] = (r() * 2 - 1) * amp;
  const xi = new Int32Array(N), xj = new Int32Array(N), xf = new Float32Array(N);
  for (let x = 0; x < N; x++) { const u = x * cells / N, i = Math.floor(u), f = u - i; xi[x] = i % cells; xj[x] = (i + 1) % cells; xf[x] = f * f * (3 - 2 * f); }
  for (let y = 0; y < N; y++) {
    const v = y * cellsY / N, j = Math.floor(v), g = v - j, gy = g * g * (3 - 2 * g), a = (j % cellsY) * cells, b = ((j + 1) % cellsY) * cells;
    for (let x = 0, o = y * N; x < N; x++, o++) {
      const t = xf[x], p = lat[a + xi[x]], q = lat[a + xj[x]], s = lat[b + xi[x]], w = lat[b + xj[x]];
      const top = p + (q - p) * t;
      out[o] += top + (s + (w - s) * t - top) * gy;
    }
  }
  return out;
}
function fbm(N, cells, octaves, seed, gain = 0.5) {
  const f = new Float32Array(N * N);
  for (let k = 0, a = 1; k < octaves && cells <= N; k++, a *= gain, cells *= 2) octave(f, N, cells, a, seed + k);
  return f;
}
/** Distance to the nearest of `cells`² jittered points (0 at a point, about 1 between them), tileable; optionally each cell's own shade. */
function cellular(N, cells, seed, shade = null) {
  const r = rng(seed), px = new Float32Array(cells * cells), py = new Float32Array(cells * cells), sh = new Float32Array(cells * cells);
  for (let i = 0; i < px.length; i++) { px[i] = r(); py[i] = r(); sh[i] = r(); }
  const out = new Float32Array(N * N), k = cells / N;
  for (let y = 0, o = 0; y < N; y++) for (let x = 0; x < N; x++, o++) {
    const u = x * k, v = y * k, ci = Math.floor(u), cj = Math.floor(v);
    let best = 9, who = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const c = ((cj + dj + cells) % cells) * cells + (ci + di + cells) % cells;
      const dx = ci + di + px[c] - u, dy = cj + dj + py[c] - v, d = dx * dx + dy * dy;
      if (d < best) { best = d; who = c; }
    }
    out[o] = Math.sqrt(best);
    if (shade) shade[o] = sh[who];
  }
  return out;
}
/** Shift and scale a field so its mean is `mean` and its standard deviation `dev`. */
function level(f, mean, dev) {
  let m = 0, s = 0;
  for (let i = 0; i < f.length; i++) m += f[i];
  m /= f.length;
  for (let i = 0; i < f.length; i++) s += (f[i] - m) ** 2;
  const k = dev / Math.sqrt(s / f.length || 1);
  for (let i = 0; i < f.length; i++) f[i] = mean + (f[i] - m) * k;
  return f;
}
const byte = (v) => (v <= 0 ? 0 : v >= 1 ? 255 : v * 255 + 0.5) | 0;

function dataTexture(N, channels) {
  const d = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) for (let c = 0; c < 4; c++) d[i * 4 + c] = channels[c] ? byte(channels[c][i]) : 255;
  const t = new THREE.DataTexture(d, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = quality.aniso; t.needsUpdate = true;
  return keep(t);
}
/** Slopes of a tileable height field, as two 0..1 channels centred on 0.5. */
function slopes(h, N, k) {
  const nx = new Float32Array(N * N), ny = new Float32Array(N * N);
  for (let y = 0, o = 0; y < N; y++) for (let x = 0; x < N; x++, o++) {
    nx[o] = 0.5 + (h[y * N + (x + N - 1) % N] - h[y * N + (x + 1) % N]) * k;
    ny[o] = 0.5 + (h[((y + N - 1) % N) * N + x] - h[((y + 1) % N) * N + x]) * k;
  }
  return [nx, ny];
}

/** Ground detail, each channel a brightness around 0.5: r grass, g sand and gravel, b rock, a large soft patches. */
export const groundDetail = () => once('ground', () => {
  const N = 512;
  // grass seen from above: short strands leaning every way, in clumps
  const grass = new Float32Array(N * N), r = rng(11);
  const strands = 26000;
  for (let i = 0; i < strands; i++) {
    let x = r() * N, y = r() * N;
    const a = r() * 6.283, len = 5 + r() * 11, v = (r() * 2 - 0.9) * 0.5, dx = Math.cos(a), dy = Math.sin(a);
    for (let k = 0; k < len; k++) { grass[((y & (N - 1)) * N) + (x & (N - 1))] += v * (0.4 + k / len); x += dx; y += dy; if (x < 0) x += N; if (y < 0) y += N; }
  }
  octave(grass, N, 256, 0.25, 12); octave(grass, N, 32, 0.3, 13); octave(grass, N, 11, 0.32, 14);
  const pebble = cellular(N, 72, 21), sand = fbm(N, 64, 3, 22, 0.8);
  for (let i = 0; i < sand.length; i++) sand[i] = sand[i] * 0.5 + (pebble[i] < 0.24 ? 0.9 - pebble[i] * 2 : 0);
  octave(sand, N, 9, 0.35, 24);
  const rock = fbm(N, 6, 7, 31, 0.62), crack = cellular(N, 9, 32);
  for (let i = 0; i < rock.length; i++) rock[i] = -Math.abs(rock[i]) * 1.2 + rock[i] * 0.4 - crack[i] * 0.5;
  return dataTexture(N, [level(grass, 0.5, 0.15), level(sand, 0.5, 0.12), level(rock, 0.5, 0.17), level(fbm(N, 3, 5, 41, 0.55), 0.5, 0.17)]);
});

/** Asphalt: r brightness of the stones, gb their slopes, a cracks and old patches (1 = sound). */
export const asphaltDetail = () => once('asphalt', () => {
  const N = 512, shade = new Float32Array(N * N), d = cellular(N, 128, 51, shade);
  const h = new Float32Array(N * N), lum = new Float32Array(N * N);
  for (let i = 0; i < h.length; i++) { h[i] = Math.max(0, 0.62 - d[i]) * (0.5 + shade[i]); lum[i] = h[i] * 0.55 + (shade[i] > 0.9 ? 0.5 : shade[i] * 0.25); }
  octave(lum, N, 256, 0.12, 52);
  const [nx, ny] = slopes(h, N, 0.55);
  // cracks: thin lines where two broad noises cross zero
  const a = fbm(N, 4, 5, 53, 0.55), b = fbm(N, 3, 4, 57, 0.5), wear = new Float32Array(N * N);
  for (let i = 0; i < wear.length; i++) wear[i] = 1 - Math.max(0, 1 - Math.abs(a[i]) * 55) * (b[i] > 0.28 ? 1 : 0) * 0.85;
  return dataTexture(N, [level(lum, 0.5, 0.16), nx, ny, wear]);
});

/** Ripples: rg slopes, b height. */
export const waterDetail = () => once('water', () => {
  const N = 256, h = fbm(N, 5, 5, 61, 0.52);
  for (let i = 0; i < h.length; i++) h[i] = 1 - Math.abs(h[i]);   // sharp crests, round troughs
  octave(h, N, 7, 0.4, 66);
  const [nx, ny] = slopes(h, N, 2.4);
  return dataTexture(N, [nx, ny, level(h, 0.5, 0.2)]);
});

// ---------------------------------------------------------------- leaves

/**
 * One picture with everything plants are made of, in four squares: broad leaves, a fir branch,
 * a palm leaf, grass blades; and bark and stone as solid strips. Grey, so vertex colours tint it.
 */
export const LEAF = { broad: [0, 0.5, 0.5, 1], fir: [0.5, 0.5, 1, 1], palm: [0, 0.125, 0.5, 0.5], grass: [0.5, 0.125, 1, 0.5], bark: [0.01, 0.01, 0.49, 0.115], stone: [0.51, 0.01, 0.99, 0.115] };
export const leafAtlas = () => once('leaves', () => {
  const N = 1024, H = N / 2, c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d', { willReadFrequently: true }), r = rng(77);
  const grey = (v) => { const g = Math.max(0, Math.min(255, v * 255)) | 0; return `rgb(${g},${g},${g})`; };
  const cell = (ox, oy, w, h, draw) => { x.save(); x.beginPath(); x.rect(ox, oy, w, h); x.clip(); x.translate(ox, oy); draw(); x.restore(); };
  // broad leaves: a round spray, dark underneath and lighter on top
  const leaf = (px, py, a, len, v) => {
    x.save(); x.translate(px, py); x.rotate(a);
    x.fillStyle = grey(v); x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(len * 0.45, -len * 0.42, len, 0); x.quadraticCurveTo(len * 0.45, len * 0.42, 0, 0); x.fill();
    x.fillStyle = grey(v * 1.13); x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(len * 0.45, -len * 0.42, len, 0); x.lineTo(0, 0); x.fill();
    x.restore();
  };
  cell(0, 0, H, H, () => {
    for (let i = 0; i < 520; i++) {
      const t = i / 520, a = r() * 6.283, d = Math.sqrt(r()) * H * 0.41 * (1 - t * 0.12);
      const px = H / 2 + Math.cos(a) * d, py = H / 2 + Math.sin(a) * d;
      leaf(px, py, a + (r() - 0.5) * 2.2, 22 + r() * 20, 0.42 + t * 0.42 + (r() - 0.5) * 0.16 - (py / H - 0.5) * 0.2);
    }
  });
  // a fir branch, pointing up: a stem with side twigs full of needles
  cell(H, 0, H, H, () => {
    const twig = (px, py, a, len, depth) => {
      const ex = px + Math.cos(a) * len, ey = py + Math.sin(a) * len;
      const n = Math.round(len / 2.6);
      for (let i = 0; i <= n; i++) {
        const t = i / n, qx = px + (ex - px) * t, qy = py + (ey - py) * t;
        for (const s of [-1, 1]) {
          const na = a + s * (0.75 + r() * 0.35), nl = (15 - t * 6) * (0.8 + r() * 0.4) * (depth ? 1 : 0.9);
          x.strokeStyle = grey(0.4 + r() * 0.3 + t * 0.22 + (depth ? 0.05 : 0)); x.lineWidth = 2.2;
          x.beginPath(); x.moveTo(qx, qy); x.lineTo(qx + Math.cos(na) * nl, qy + Math.sin(na) * nl); x.stroke();
        }
      }
    };
    for (let i = 13; i >= 0; i--) {
      const t = i / 14, y = H * (0.97 - t * 0.85), len = H * 0.45 * Math.pow(1 - t, 0.75) + 14;
      for (const s of [-1, 1]) twig(H / 2, y, -Math.PI / 2 + s * (1.12 - t * 0.35), len * (0.85 + r() * 0.2), 1);
    }
    twig(H / 2, H * 0.98, -Math.PI / 2, H * 0.94, 0);
  });
  // a palm leaf, pointing up: long narrow leaflets either side of a rib
  const P = N * 0.375;
  cell(0, H, H, P, () => {
    for (let i = 0; i < 34; i++) {
      const t = i / 34, y = P * (0.97 - t * 0.93), len = H * 0.47 * Math.sin(Math.PI * Math.min(1, 0.16 + t * 0.86)) + 8;
      for (const s of [-1, 1]) {
        const a = -Math.PI / 2 + s * (1.25 - t * 0.8), ex = H / 2 + Math.cos(a) * len, ey = y + Math.sin(a) * len * 0.8;
        x.fillStyle = grey(0.5 + r() * 0.35); x.beginPath(); x.moveTo(H / 2, y - 6); x.quadraticCurveTo((H / 2 + ex) / 2, (y + ey) / 2 - 7, ex, ey); x.quadraticCurveTo((H / 2 + ex) / 2, (y + ey) / 2 + 7, H / 2, y + 6); x.fill();
      }
    }
    x.strokeStyle = grey(0.86); x.lineWidth = 5; x.beginPath(); x.moveTo(H / 2, P); x.lineTo(H / 2, P * 0.04); x.stroke();
  });
  // grass blades standing up from the bottom edge
  cell(H, H, H, P, () => {
    for (let i = 0; i < 120; i++) {
      const t = i / 120, px = H * (0.06 + r() * 0.88), h = P * (0.45 + r() * 0.5) * (1 - Math.abs(px / H - 0.5) * 0.7), lean = (r() - 0.5) * 90, w = 4 + r() * 4;
      const g = x.createLinearGradient(0, P, 0, P - h); g.addColorStop(0, grey(0.28 + t * 0.1)); g.addColorStop(1, grey(0.62 + r() * 0.36));
      x.fillStyle = g; x.beginPath(); x.moveTo(px - w, P); x.quadraticCurveTo(px - w * 0.6 + lean * 0.2, P - h * 0.6, px + lean, P - h); x.quadraticCurveTo(px + w * 0.8 + lean * 0.3, P - h * 0.55, px + w, P); x.fill();
    }
  });
  const img = x.getImageData(0, 0, N, N), d = img.data;
  // see-through pixels take a leafy grey, or their black would show as a dark outline
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 8) { d[i] = d[i + 1] = d[i + 2] = 138; d[i + 3] = 0; }
  const bark = fbm(256, 8, 5, 91, 0.6), stone = level(fbm(256, 8, 5, 95, 0.62), 0.68, 0.13), strip = new Float32Array(256 * 256);
  octave(strip, 256, 64, 0.7, 92, 4); octave(strip, 256, 32, 0.5, 93, 8);
  for (let i = 0; i < strip.length; i++) strip[i] += bark[i] * 0.4;
  level(strip, 0.62, 0.17);
  const y0 = Math.floor(N * 0.875);
  for (let y = y0; y < N; y++) for (let px = 0; px < N; px++) {
    const o = (y * N + px) * 4, v = px < H ? strip[(y & 255) * 256 + (px & 255)] : stone[(y & 255) * 256 + (px & 255)];
    d[o] = d[o + 1] = d[o + 2] = byte(v); d[o + 3] = 255;
  }
  const flip = new Uint8Array(d.length), row = N * 4;
  for (let y = 0; y < N; y++) flip.set(d.subarray((N - 1 - y) * row, (N - y) * row), y * row);
  const t = new THREE.DataTexture(flip, N, N);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4;
  t.needsUpdate = true;
  return keep(t);
});

/** Make the textures a scene needs, one per step, so a loading screen can keep painting. */
export async function warmTextures(tick = async () => {}, level = 'high') {
  if (level === 'low') quality.aniso = 2;
  const list = [groundDetail, asphaltDetail, waterDetail, leafAtlas];
  for (let i = 0; i < list.length; i++) { list[i](); await tick((i + 1) / list.length); }
}
