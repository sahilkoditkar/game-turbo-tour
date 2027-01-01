// The island's rivers: their course, how high the water stands and how wide it is, and the
// valley each one cuts. Pure maths on worlddef's RIVERS; world.js uses it for the ground and the
// bridges, water.js for the surface, worldmap.js for the map.
import { sampleSpline } from './track.js';
import { SEA_LEVEL } from './worlddef.js';

const STEP = 6;               // metres between samples along a river
const REACH = 170;            // how far from its centre line a river can shape the ground
const CELL = 20;
const DEPTH = 2.4;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export class Rivers {
  /**
   * @param defs   worlddef RIVERS: { id, name, points: [[x, z, half width]…] from the spring to the sea }
   * @param ground (x, z) => natural ground height
   */
  constructor(defs, ground, half) {
    this.list = defs.map((def) => this._course(def, ground));
    // which samples are near each square of the map: a look-up is then a handful of distances
    this.n = Math.ceil((half * 2 + 800) / CELL); this.o = -(this.n * CELL) / 2;
    this.near = new Int32Array(this.n * this.n).fill(-1);
    this.S = [];
    for (const r of this.list) { r.first = this.S.length; for (const s of r.samples) this.S.push(s); }
    const best = new Float32Array(this.n * this.n).fill(Infinity);
    this.S.forEach((s, k) => {
      const R = REACH + s.hw, i0 = Math.floor((s.x - R - this.o) / CELL), i1 = Math.floor((s.x + R - this.o) / CELL), j0 = Math.floor((s.z - R - this.o) / CELL), j1 = Math.floor((s.z + R - this.o) / CELL);
      for (let j = Math.max(0, j0); j <= Math.min(this.n - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(this.n - 1, i1); i++) {
        const d = Math.hypot(this.o + (i + 0.5) * CELL - s.x, this.o + (j + 0.5) * CELL - s.z) - s.hw;
        if (d < REACH && d < best[j * this.n + i]) { best[j * this.n + i] = d; this.near[j * this.n + i] = k; }
      }
    });
    this.hit = { d: Infinity, y: 0, i: -1, river: null };
  }

  /** One river as samples { x, z, hw, y (water level), along, tx, tz, rapid }, falling all the way to the sea. */
  _course(def, ground) {
    const pts = sampleSpline(def.points, STEP, true), n = pts.length, S = pts.map(([x, z], i) => ({ x, z, along: i * STEP }));
    // widths: from one control point to the next
    const at = def.points.map(([x, z]) => { let b = 0, bd = Infinity; pts.forEach((p, i) => { const d = Math.hypot(p[0] - x, p[1] - z); if (d < bd) { bd = d; b = i; } }); return b; });
    for (let k = 0; k < at.length - 1; k++) for (let i = at[k]; i <= at[k + 1]; i++) S[i].hw = def.points[k][2] + (def.points[k + 1][2] - def.points[k][2]) * smooth(0, 1, (i - at[k]) / Math.max(1, at[k + 1] - at[k]));
    // the water lies under the lowest ground so far and never runs uphill; a lake is level
    let y = Infinity;
    for (const s of S) { y = Math.min(y, ground(s.x, s.z) - 2.6); s.y = Math.max(SEA_LEVEL + 0.05, y); }
    for (let i = 0; i < n; i++) if (S[i].hw > 45) { let j = i; while (j + 1 < n && S[j + 1].hw > 45) j++; for (let k = i; k <= j; k++) S[k].y = S[j].y; i = j; }
    for (let i = n - 2; i >= 0; i--) S[i].y = Math.min(S[i].y, S[i + 1].y + STEP * 0.09);
    const flat = S.map((s) => s.y);
    for (let i = 0; i < n; i++) { let a = 0, c = 0; for (let k = -4; k <= 4; k++) { const q = flat[clamp(i + k, 0, n - 1)]; a += q; c++; } S[i].y = Math.max(SEA_LEVEL + 0.05, a / c); }
    S.forEach((s, i) => {
      const a = S[Math.max(0, i - 1)], b = S[Math.min(n - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      s.tx = (b.x - a.x) / l; s.tz = (b.z - a.z) / l; s.rapid = clamp((a.y - b.y) / l / 0.05, 0, 1);
    });
    return { id: def.id, name: def.name, look: def.look, samples: S, length: n * STEP };
  }

  /**
   * The river near a point, or null: { d: metres to the water's edge (negative in the water),
   * y: water level, i: sample, river }. The same object every time: read it before asking again.
   */
  at(x, z) {
    const i = Math.floor((x - this.o) / CELL), j = Math.floor((z - this.o) / CELL);
    if (i < 0 || j < 0 || i >= this.n || j >= this.n) return null;
    let k = this.near[j * this.n + i];
    if (k < 0) return null;
    // from the square's sample to the nearest one to the point itself, then between the two samples
    const S = this.S, d2 = (q) => (S[q].x - x) ** 2 + (S[q].z - z) ** 2, linked = (q) => S[q] && Math.abs(S[q].x - S[k].x) + Math.abs(S[q].z - S[k].z) < STEP * 1.6;
    let bd = d2(k);
    for (const dir of [1, -1]) for (let q = k + dir; linked(q); q += dir) { const d = d2(q); if (d >= bd) break; bd = d; k = q; }
    const s = S[k], along = (x - s.x) * s.tx + (z - s.z) * s.tz, o = S[k + (along > 0 ? 1 : -1)];
    const u = o && Math.abs(o.x - s.x) + Math.abs(o.z - s.z) < STEP * 1.6 ? clamp(Math.abs(along) / STEP, 0, 1) : 0;
    const cx = s.x + (u ? (o.x - s.x) * u : 0), cz = s.z + (u ? (o.z - s.z) * u : 0), hw = s.hw + (u ? (o.hw - s.hw) * u : 0);
    const h = this.hit;
    h.d = Math.hypot(x - cx, z - cz) - hw; h.y = s.y + (u ? (o.y - s.y) * u : 0); h.i = k;
    h.river = this.list.length > 1 ? this.list.find((r) => k < r.first + r.samples.length) : this.list[0];
    return h;
  }

  /** Metres to the nearest water's edge (Infinity when no river is near). */
  dist(x, z) { const h = this.at(x, z); return h ? h.d : Infinity; }

  /** The ground with the river's valley cut into it: a bed under the water, banks that ease back to `base` (never too steep for a car to climb out). */
  carve(h, base) {
    if (h.d <= 0) return h.y - 0.3 - DEPTH * smooth(0, 9, -h.d);
    // land lower than the river gets a low bank, so the water has something to run between
    const rim = Math.max(base, h.y + 1.1), land = rim + (base - rim) * smooth(14, 60, h.d);
    const wide = h.river.look === 'desert' ? clamp(10 + (land - h.y) * 1.7, 14, 125) : clamp(9 + (land - h.y) * 1.5, 14, 105), t = clamp(h.d / wide, 0, 1);
    return h.y - 0.3 + (land - h.y + 0.3) * (0.35 * t + 0.65 * t * t * (3 - 2 * t));
  }

  /**
   * How much of a road's own ground is left near water: 0 over it, 1 from `reach` metres on.
   * What is missing in between is what the bridge has to span; a deeper valley needs a longer one.
   */
  reach(roadY, y) { return clamp(13 + (roadY - y - 5) * 0.9, 13, 62); }
  footing(h, roadY) { return smooth(-1, this.reach(roadY, h.y), h.d); }
}
