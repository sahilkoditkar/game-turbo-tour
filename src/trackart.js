// Track outlines for the menus: the same control points the track is built from, drawn as a
// small SVG, so you can pick a track by its shape.

const W = 100, H = 62, PAD = 7;
const cache = new Map();

/** { d, km, start: [x, y], end: [x, y] } in a 100 × 62 box. */
export function trackShape(t) {
  let s = cache.get(t.id);
  if (s) return s;
  const P = t.points, n = P.length;
  const at = (i) => (t.open ? P[Math.max(0, Math.min(n - 1, i))] : P[(i + n) % n]);
  // the control points as cubic curves (Catmull-Rom), and points along them to measure
  const segs = [], pts = [];
  for (let i = 0; i < (t.open ? n - 1 : n); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const c1 = [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6], c2 = [c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6];
    segs.push([c1, c2, c]);
    for (let k = 0; k < 8; k++) {
      const u = k / 8, v = 1 - u;
      pts.push([0, 1].map((j) => v * v * v * b[j] + 3 * v * v * u * c1[j] + 3 * v * u * u * c2[j] + u * u * u * c[j]));
    }
  }
  pts.push(t.open ? P[n - 1] : pts[0]);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, len = 0;
  pts.forEach((p, i) => {
    x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]);
    if (i) len += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
  });
  // tall tracks lie on their side: the box is wide
  const turn = y1 - y0 > (x1 - x0) * 1.15, w = turn ? y1 - y0 : x1 - x0, h = turn ? x1 - x0 : y1 - y0;
  const k = Math.min((W - PAD * 2) / w, (H - PAD * 2) / h);
  const f = ([x, y]) => {
    const u = turn ? y - y0 : x - x0, v = turn ? x1 - x : y - y0;
    return [+((W - w * k) / 2 + u * k).toFixed(1), +((H - h * k) / 2 + v * k).toFixed(1)];
  };
  const start = f(P[0]);
  s = { d: `M${start}${segs.map((q) => `C${q.map(f).join(' ')}`).join('')}${t.open ? '' : 'Z'}`, km: t.lengthKm || len / 1000, start, end: f(P[n - 1]) };
  cache.set(t.id, s);
  return s;
}

export function trackSvg(t) {
  const s = trackShape(t);
  return `<svg class="track-art" viewBox="0 0 ${W} ${H}" aria-hidden="true"><path class="kerb" d="${s.d}"/><path class="road" d="${s.d}"/><circle class="start" cx="${s.start[0]}" cy="${s.start[1]}" r="2.6"/>${t.open ? `<rect class="finish" x="${s.end[0] - 2.4}" y="${s.end[1] - 2.4}" width="4.8" height="4.8"/>` : ''}</svg>`;
}

/** "3.1 km" */
export const trackLength = (t) => `${trackShape(t).km.toFixed(1)} km`;
