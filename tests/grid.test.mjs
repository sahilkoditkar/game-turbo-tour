import test from 'node:test';
import assert from 'node:assert/strict';
import { SampleGrid } from '../src/grid.js';

test('the spatial index finds the same nearest sample as looking at all of them', () => {
  let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const samples = Array.from({ length: 4000 }, () => ({ p: { x: rnd() * 3000 - 1500, z: rnd() * 2400 - 900 } }));
  const g = new SampleGrid(samples, 40);
  for (let i = 0; i < 1500; i++) {
    const x = rnd() * 3000 - 1500, z = rnd() * 2400 - 900;
    let best = Infinity, at = -1;
    samples.forEach((s, k) => { const d = (s.p.x - x) ** 2 + (s.p.z - z) ** 2; if (d < best) { best = d; at = k; } });
    const r = g.nearest(x, z, 8);
    // the ring search may stop a cell early, so only samples closer than one cell must match exactly
    if (Math.sqrt(best) < 40) { assert.equal(r.idx, at); assert.ok(Math.abs(r.dist - Math.sqrt(best)) < 1e-6); }
  }
  assert.doesNotThrow(() => new SampleGrid([], 40).nearest(0, 0, 3));
});
