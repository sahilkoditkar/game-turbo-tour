// Spatial index over road samples: a dense cell table in typed arrays.
//
// The nearest-road lookup is the hottest function in the game (terrain heights, ground
// colours, plant placement and the physics all go through it). It used to be a Map keyed by
// "cx,cz" strings, so every lookup built and hashed dozens of strings. Here the cells are one
// flat table (compressed rows: `start[c] .. start[c + 1]` indexes `items`) and the sample
// positions sit next to it, so a lookup is plain array reads and allocates only its result.
export class SampleGrid {
  /**
   * @param {{p: {x: number, z: number}}[]} samples positions are copied: x/z must be final (heights may still change)
   * @param {number} cell cell size in metres
   */
  constructor(samples, cell = 40) {
    this.cell = cell;
    const n = samples.length;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const { p } of samples) {
      const cx = Math.floor(p.x / cell), cz = Math.floor(p.z / cell);
      if (cx < x0) x0 = cx; if (cx > x1) x1 = cx;
      if (cz < z0) z0 = cz; if (cz > z1) z1 = cz;
    }
    if (!n) { x0 = z0 = 0; x1 = z1 = -1; }
    this.x0 = x0; this.z0 = z0;
    this.nx = x1 - x0 + 1; this.nz = z1 - z0 + 1;
    const cells = this.nx * this.nz;
    const start = this.start = new Int32Array(cells + 1);
    const at = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const p = samples[i].p;
      const c = at[i] = (Math.floor(p.x / cell) - x0) * this.nz + (Math.floor(p.z / cell) - z0);
      start[c + 1]++;
    }
    for (let c = 0; c < cells; c++) start[c + 1] += start[c];
    const fill = start.slice(0, cells);
    this.items = new Int32Array(n); this.px = new Float64Array(n); this.pz = new Float64Array(n);
    for (let i = 0; i < n; i++) {          // in sample order, so each cell lists its samples in order
      const k = fill[at[i]]++;
      this.items[k] = i; this.px[k] = samples[i].p.x; this.pz[k] = samples[i].p.z;
    }
  }

  /** Sample indices in a cell (a view, not a copy); empty outside the table. */
  list(cx, cz) {
    const ix = cx - this.x0, iz = cz - this.z0;
    if (ix < 0 || iz < 0 || ix >= this.nx || iz >= this.nz) return EMPTY;
    const c = ix * this.nz + iz;
    return this.items.subarray(this.start[c], this.start[c + 1]);
  }

  /**
   * Nearest sample to a point, searching outwards ring by ring up to `maxRing` cells.
   * Returns { idx, dist }: idx -1 and dist Infinity when nothing is in reach.
   */
  nearest(x, z, maxRing = 4) {
    const { cell, nx, nz, start, items, px, pz } = this;
    const cx = Math.floor(x / cell) - this.x0, cz = Math.floor(z / cell) - this.z0;
    let best = -1, bestD = Infinity;
    for (let ring = 0; ring <= maxRing; ring++) {
      for (let dx = -ring; dx <= ring; dx++) {
        const ix = cx + dx;
        if (ix < 0 || ix >= nx) continue;
        const step = dx === -ring || dx === ring ? 1 : 2 * ring;   // whole edge columns, only the two end cells between
        for (let dz = -ring; dz <= ring; dz += step) {
          const iz = cz + dz;
          if (iz < 0 || iz >= nz) continue;
          const c = ix * nz + iz;
          for (let k = start[c], e = start[c + 1]; k < e; k++) {
            const ex = px[k] - x, ez = pz[k] - z, d = ex * ex + ez * ez;
            if (d < bestD) { bestD = d; best = items[k]; }
          }
        }
      }
      // anything in a further ring is at least ring × cell away
      if (best >= 0 && bestD < ring * cell * ring * cell) break;
    }
    return { idx: best, dist: best >= 0 ? Math.sqrt(bestD) : Infinity };
  }
}

const EMPTY = new Int32Array(0);
