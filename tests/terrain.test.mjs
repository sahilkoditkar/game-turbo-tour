// Off the road: the car stands on the ground you see, tilts with it, climbs, crosses rivers; and the regions are whole.
import test from 'node:test';
import assert from 'node:assert/strict';
import './dom-stub.mjs';
const { World, FORD, coastDist } = await import('../src/world.js');
const { REGIONS } = await import('../src/worlddef.js');
const { Car } = await import('../src/car.js');
const { getCar, effectiveStats } = await import('../src/data.js');

const W = new World();
const newCar = (id = 'raiden') => { const c = getCar(id); return new Car({ stats: effectiveStats(c), shape: c.shape, color: 0xffffff, isPlayer: true, quality: 'low' }); };
/** An endless hillside, far from any road. */
const hill = (height) => ({
  groundAt: height, heightAtPos: (p) => height(p.x, p.z) - 0.15, slopeAtPos: () => 0, offRoad: () => true, nearestIndex: () => 0, lateral: () => 500,
  samples: [{ p: { x: 1e6, y: 0, z: 0 }, hw: 5, n: { x: 1, z: 0 }, t: { x: 0, z: 1 }, wall: Infinity, slope: 0, heading: 0 }],
});
/** Drive for a while on `track`; input is (time, car) => controls. */
function drive(car, track, seconds, input, fps = 120) {
  for (let k = 0; k < seconds * fps; k++) { Object.assign(car.input, { throttle: 0, brake: 0, steer: 0, handbrake: false }, input(k / fps, car)); car.update(1 / fps, { track, live: true }); }
  return car;
}
const onHill = (height, heading, speed, seconds, input, id, fps) => { const car = newCar(id); car.place(0, 0, heading, height(0, 0)); car.rough = 1; car.vf = speed; return drive(car, hill(height), seconds, input, fps); };

test('every region is one piece of land, and no small one', () => {
  const step = 25, half = W.half, n = Math.floor(half * 2 / step), of = new Array(n * n).fill(null);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = -half + i * step, z = -half + j * step; if (coastDist(x, z) > 20) of[j * n + i] = W.regionAt(x, z).id; }
  const pieces = {}, seen = new Uint8Array(n * n);
  for (let k = 0; k < n * n; k++) {
    if (!of[k] || seen[k]) continue;
    const todo = [k]; let size = 0; seen[k] = 1;
    while (todo.length) { const q = todo.pop(), i = q % n; size++; for (const [o, ok] of [[q - 1, i > 0], [q + 1, i < n - 1], [q - n, q >= n], [q + n, q < n * n - n]]) if (ok && !seen[o] && of[o] === of[k]) { seen[o] = 1; todo.push(o); } }
    (pieces[of[k]] ||= []).push(size);
  }
  for (const r of REGIONS) assert.equal(pieces[r.id]?.length, 1, `${r.name} is in pieces of ${pieces[r.id]} squares`);
  const land = of.filter(Boolean).length;
  for (const r of REGIONS) if (r.id !== 'city') assert.ok(pieces[r.id][0] / land > 0.12, `${r.name}: ${(pieces[r.id][0] / land * 100).toFixed(1)}% of the land`);
});

test('the Island Ring has a good stretch in every region but the city', () => {
  const ring = W.roads.find((r) => r.name === 'Island Ring'), n = {};
  for (let i = ring.i0; i <= ring.i1; i++) { const p = W.samples[i].p, r = W.regionAt(p.x, p.z).id; n[r] = (n[r] || 0) + 1; }
  for (const r of REGIONS) if (r.id !== 'city') assert.ok(n[r.id] / ring.n > 0.12, `${r.name}: ${((n[r.id] || 0) / ring.n * 100).toFixed(0)}% of the ring`);
});

test('one lighthouse for every region by the sea, well apart', () => {
  const L = W.lighthouses.map((l) => ({ ...l, region: W.regionAt(l.x, l.z).id }));
  assert.deepEqual(L.map((l) => l.region).sort(), REGIONS.map((r) => r.id).filter((r) => r !== 'city').sort());
  for (const a of L) for (const b of L) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 3000, `${a.name} and ${b.name}: ${Math.hypot(a.x - b.x, a.z - b.z).toFixed(0)} m`);
});

test('off the road the car stands on the drawn ground and tilts with it', () => {
  const up = onHill((x, z) => z * 0.3, 0, 8, 1, () => ({ throttle: 0.5 }));
  assert.ok(Math.abs(up.pos.y - 0.3 * up.pos.z) < 0.15, `${(up.pos.y - 0.3 * up.pos.z).toFixed(2)} m off the ground`);
  assert.ok(Math.abs(up.pitch + Math.atan(0.3)) < 0.03, 'nose up on a climb');
  const across = onHill((x) => x * 0.3, 0, 8, 1, () => ({ throttle: 0.5 }));
  assert.ok(Math.abs(across.roll - Math.atan(0.3)) < 0.03, 'leaning with a slope that rises to the left');
  // and on the island itself: heights come from the mesh's flat triangles
  for (const [x, z] of [[-60, -2400], [700, -2300], [2300, -900]]) { const h = W.groundAt(x + 3, z + 4), c = [[0, 0], [10, 0], [0, 10], [10, 10]].map(([a, b]) => W.terrainHeight(x + a, z + b)); assert.ok(h >= Math.min(...c) - 1e-3 && h <= Math.max(...c) + 1e-3); }
});

test('hills: climbs what it should, slides where it should, stays where it is parked', () => {
  const climb = (grade, id) => onHill((x, z) => z * grade, 0, 0, 6, () => ({ throttle: 1 }), id).vf * 3.6;
  assert.ok(climb(0.3) > 60, `${climb(0.3).toFixed(0)} km/h up a 30 % hill`);
  assert.ok(climb(0.6) > 15, `${climb(0.6).toFixed(0)} km/h up a 60 % hill`);
  assert.ok(climb(1.2) < 0, 'nothing climbs a cliff');
  assert.ok(climb(0.6, 'rally') > climb(0.6) * 1.5, 'the rally car climbs better');
  const parked = onHill((x, z) => z * 0.4, 0, 0, 5, () => ({}));
  assert.ok(Math.abs(parked.pos.z) < 0.5, `a parked car rolled ${parked.pos.z.toFixed(1)} m`);
  assert.ok(onHill((x, z) => -z * 0.4, 0, 3, 5, () => ({})).vf > 5, 'rolls downhill');
});

test('a ramp throws the car into the air and it comes down again, the same at 30 and 144 fps', () => {
  const ramp = (x, z) => (z > 20 && z < 40 ? (z - 20) * 0.3 : 0);
  const jump = (fps) => { let top = 0; const car = onHill(ramp, 0, 28, 4, (t, c) => { top = Math.max(top, c.airTime); return { throttle: 1 }; }, 'raiden', fps); return { top, car }; };
  const a = jump(144), b = jump(60);
  assert.ok(a.top > 0.4 && a.top < 2.5, `${a.top.toFixed(2)} s in the air`);
  assert.ok(!a.car.air && Math.abs(a.car.pos.y) < 0.2, 'back on its wheels');
  assert.ok(Math.abs(a.car.pos.z / b.car.pos.z - 1) < 0.04, `${a.car.pos.z.toFixed(0)} m against ${b.car.pos.z.toFixed(0)}`);
});

test('every river can be driven through, and under its bridges', () => {
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  let tried = 0, over = 0;
  for (const r of W.rivers.list) for (let i = 15; i < r.samples.length - 15; i += 40) {
    const s = r.samples[i], nx = -s.tz, nz = s.tx, off = s.hw + 45, x = s.x - nx * off, z = s.z - nz * off;
    if (coastDist(s.x, s.z) < 120 || W.rivers.dist(x, z) < 20) continue;
    const car = newCar(); car.trackIdx = W.nearestIndex({ x, z }); car.place(x, z, Math.atan2(nx, nz), W.groundAt(x, z)); car.vf = 12; tried++;
    for (let t = 0; t < 20; t += 1 / 60) {
      drive(car, W, 1 / 60, () => { const e = Math.atan2(nx, nz) - car.heading; return { throttle: 1, steer: clamp(-Math.atan2(Math.sin(e), Math.cos(e)) * 2.5, -1, 1) }; }, 60);
      const rv = W.rivers.at(car.pos.x, car.pos.z);
      if (rv && rv.d < -2) assert.ok(rv.y - car.pos.y < FORD + 0.15, `under water at ${car.pos.x.toFixed(0)}, ${car.pos.z.toFixed(0)}`);
      car.wade = rv && rv.d < 0 ? clamp((rv.y + 0.12 - car.pos.y) / FORD, 0, 1) : 0;
      if ((car.pos.x - s.x) * nx + (car.pos.z - s.z) * nz > s.hw + 40) { over++; break; }
    }
  }
  assert.ok(tried > 20 && over >= tried - 1, `${over} of ${tried} crossings`);
  for (const b of W.bridges) {          // one point, two heights: the deck and the river below it
    const i = b.mid, s = W.samples[i], deck = W.heightAtPos(s.p, i, s.p.y), low = W.heightAtPos(s.p, i, b.water);
    assert.ok(Math.abs(deck - s.p.y) < 0.3, 'on the bridge'); if (s.p.y - b.water > 3) assert.ok(low < b.water, 'under the bridge');
  }
});

test('from the middle of nowhere the nearest road is still found', () => {
  for (const [x, z] of [[-900, 300], [1000, -1000], [300, -2000], [-1200, -400], [1500, 900]]) { const i = W.nearestIndex({ x, z }), p = W.samples[i].p; assert.ok(Math.hypot(p.x - x, p.z - z) < 800, `${Math.hypot(p.x - x, p.z - z).toFixed(0)} m`); }
});
