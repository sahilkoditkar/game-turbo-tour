// Traffic in the open world: cars drive on through every junction, never jump, and never vanish or appear where you can see it.
import test from 'node:test';
import assert from 'node:assert/strict';
import './dom-stub.mjs';
const THREE = await import('three');
const { World } = await import('../src/world.js');
const { Traffic } = await import('../src/traffic.js');

const W = new World();
/** Traffic round a player standing still at road sample `idx`, looking along the road. */
function setUp(idx, count = 26) {
  const s = W.samples[idx], camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.5, 6000);
  camera.position.set(s.p.x, s.p.y + 3, s.p.z); camera.lookAt(s.p.x + s.t.x * 10, s.p.y + 3, s.p.z + s.t.z * 10); camera.updateMatrixWorld();
  const hz = { world: W, scene: new THREE.Scene(), quality: 'low', camera, car: { pos: new THREE.Vector3(s.p.x + s.n.x * 40, s.p.y + 50, s.p.z + s.n.z * 40), vel: new THREE.Vector3(), speed: 0, trackIdx: idx, stats: {}, heading: 0 }, street: { rivals: [] }, turf: { rivalsIn: () => null }, nearMiss() {} };
  const t = new Traffic(hz, count); t._collideDriver = () => {};
  t.fill();
  return { hz, t, s };
}

test('cars turn at junctions without jumping, vanishing or getting stuck', () => {
  let turns = 0, ends = 0;
  const places = [W.events[2].idx, W.events[7].idx, W.events[12].idx, W.events[16].idx];
  for (const idx of places) {
    const { hz, t } = setUp(idx), last = new Map(), still = new Map(), dt = 1 / 30, recycle = t._recycle.bind(t);
    t._recycle = (c) => { const d = Math.hypot(c.pos.x - hz.car.pos.x, c.pos.z - hz.car.pos.z); assert.ok(d > 600, `${c.road.name}: a car vanished ${d.toFixed(0)} m away`); last.delete(c); recycle(c); };
    for (let k = 0; k < 30 * 120; k++) {
      t.update(dt);
      for (const c of t.cars) {
        const p = last.get(c);
        if (!p) { if (k > 0) { const d = Math.hypot(c.pos.x - hz.car.pos.x, c.pos.z - hz.car.pos.z); assert.ok(d > (t.inView(c.pos.x, c.pos.z) ? 500 : 110), `a car appeared ${d.toFixed(0)} m away`); } } else {
          const moved = Math.hypot(c.pos.x - p.x, c.pos.z - p.z), up = Math.abs(c.pos.y - p.y), swing = Math.abs(Math.atan2(Math.sin(c.heading - p.h), Math.cos(c.heading - p.h)));
          assert.ok(moved < Math.max(c.speed, p.v) * dt * 1.3 + 0.12, `${c.road.name}: jumped ${moved.toFixed(2)} m at ${c.speed.toFixed(1)} m/s (${c.turn ? 'turning' : 'in lane'})`);
          assert.ok(up < 0.35, `${c.road.name}: jumped ${up.toFixed(2)} m up or down`);
          assert.ok(swing < 0.25, `${c.road.name}: spun ${swing.toFixed(2)} rad in one frame`);
          if (c.turn && !p.turn) { turns++; if (!c.road.closed && (c.s < 20 || c.s > c.road.n - 21)) ends++; }
        }
        still.set(c, c.speed < 0.2 ? (still.get(c) || 0) + dt : 0);
        assert.ok(still.get(c) < 40, `${c.road.name}: stuck for 40 s`);
        last.set(c, { x: c.pos.x, y: c.pos.y, z: c.pos.z, h: c.heading, v: c.speed, turn: !!c.turn });
      }
    }
  }
  assert.ok(turns > 60, `${turns} turns`);
  assert.ok(ends > 15, `${ends} of them where a road ends`);
});

test('a car knocked off the road drives back to its lane', () => {
  const { t } = setUp(W.events[2].idx), c = t.cars[0];
  c.pos.x += 14; c.knock = { vx: 3, vz: 1, w: 1, rest: 0, idx: W.nearestIndex(c.pos) }; c.knockId = 1; c.speed = 0;
  let p = c.pos.clone(), worst = 0;
  for (let k = 0; k < 30 * 20; k++) { t.update(1 / 30); worst = Math.max(worst, Math.hypot(c.pos.x - p.x, c.pos.z - p.z)); p = c.pos.clone(); }
  assert.ok(worst < 1.2, `jumped ${worst.toFixed(1)} m`);
  assert.ok(!c.knock && !c.turn && Math.abs(c.lat - c.lane) < 0.1, 'back in lane');
});
