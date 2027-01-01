// The island: rivers run downhill to the sea and stay clear of everything else, every crossing
// has a bridge, and a crew driver can find its way over them.
import test from 'node:test';
import assert from 'node:assert/strict';
import './dom-stub.mjs';
import { World, coastDist } from '../src/world.js';
import { SEA_LEVEL } from '../src/worlddef.js';
import { GROUND, REGION_IDS } from '../src/takeover.js';
import { TRACKS } from '../src/tracks.js';
import { Track } from '../src/track.js';

const W = new World();

test('rivers fall all the way to the sea', () => {
  for (const r of W.rivers.list) {
    const S = r.samples;
    for (let i = 1; i < S.length; i++) assert.ok(S[i].y <= S[i - 1].y + 1e-6, `${r.name} runs uphill at ${i}`);
    const end = S[S.length - 1];
    assert.ok(coastDist(end.x, end.z) < 0 && end.y <= SEA_LEVEL + 0.1, `${r.name} reaches the sea`);
  }
});

test('the water has a bed under it and banks above it', () => {
  for (const r of W.rivers.list) for (let i = 6; i < r.samples.length - 16; i += 3) {
    const s = r.samples[i];
    assert.ok(W.terrainHeight(s.x, s.z) < s.y - 1.2, `${r.name} ${i}: no depth`);
    for (const side of [1, -1]) {
      const o = s.hw + 14, x = s.x - s.tz * side * o, z = s.z + s.tx * side * o, h = W.rivers.at(x, z);
      if (coastDist(x, z) > 60 && h.d > 8) assert.ok(W.terrainHeight(x, z) > h.y, `${r.name} ${i}: spills over at ${Math.round(x)}, ${Math.round(z)}`);
    }
  }
});

test('every road over a river has a bridge, high enough, clear of junctions', () => {
  assert.ok(W.bridges.length >= 8);
  for (const b of W.bridges) {
    assert.ok(b.crosses, `${b.road.name} only runs beside ${b.river.name}`);
    for (let i = b.i0; i <= b.i1; i++) {
      const s = W.samples[i], h = W.rivers.at(s.p.x, s.p.z);
      assert.ok(!s.jz, `${b.road.name}: a junction on the bridge`);
      if (h.d < 0) assert.ok(s.p.y - h.y > 3, `${b.road.name}: only ${(s.p.y - h.y).toFixed(1)} m over the water`);
    }
    // the ground at either end carries the road
    for (const i of [b.i0, b.i1]) { const p = W.samples[i].p; assert.ok(p.y - W.terrainHeight(p.x, p.z) < 1.2, `${b.road.name}: a gap at the end of the bridge`); }
  }
  for (const s of W.samples) { const d = W.rivers.dist(s.p.x, s.p.z); if (d < 0) assert.ok(s.br, 'a road under water'); }
});

test('nothing stands in a river, and the lighthouses stand on dry land by the sea', () => {
  for (const m of [...W.markers, ...W.boards]) assert.ok(W.rivers.dist(m.x, m.z) > 8, `${m.name} is in a river`);
  for (const p of W.props) if (p.kind !== 'rock' && p.kind !== 'bridge') assert.ok(W.rivers.dist(p.x, p.z) > 2, `${p.kind} in a river`);
  // nor half buried in a bank
  const near = W.props.filter((p) => p.w * p.d > 20 && p.kind !== 'rock' && p.kind !== 'bridge' && W.rivers.dist(p.x, p.z) < 60);
  for (const p of near) assert.ok(W.terrainHeight(p.x, p.z) - p.y < 2.5, `a ${p.kind} at ${Math.round(p.x)}, ${Math.round(p.z)} is ${(W.terrainHeight(p.x, p.z) - p.y).toFixed(1)} m under ground`);
  assert.equal(W.lighthouses.length, 5);
  for (const l of W.lighthouses) { assert.ok(W.terrainHeight(l.x, l.z) > SEA_LEVEL + 1, `${l.name} is awash`); assert.ok(coastDist(l.x, l.z) < 90); }
});

test('nothing stands in the sea', () => {
  for (const p of [...W.props, ...W.markers, ...W.boards]) if (p.kind !== 'bridge' && p.kind !== 'rock' && coastDist(p.x, p.z) < 300) assert.ok(W.terrainHeight(p.x, p.z) > SEA_LEVEL + 0.4, `a ${p.kind} at ${Math.round(p.x)}, ${Math.round(p.z)} is in the sea`);
});

test('Shoreline Highway runs all the way round the island, by the sea', () => {
  const road = W.roads.find((r) => r.id === 'coast'), S = W.samples.slice(road.i0, road.i1 + 1);
  assert.ok(road.closed, 'the ring is open');
  const seen = new Set();
  for (const s of S) {
    seen.add(Math.floor((Math.atan2(s.p.z, s.p.x) + Math.PI) / (Math.PI / 18)) % 36);
    const d = coastDist(s.p.x, s.p.z);
    assert.ok(d > 100 && d < 650, `${Math.round(d)} m from the sea at ${Math.round(s.p.x)}, ${Math.round(s.p.z)}`);
    assert.ok(Math.abs(s.slope) < 0.11, `a ${(s.slope * 100).toFixed(0)}% hill at ${Math.round(s.p.x)}, ${Math.round(s.p.z)}`);
    assert.ok(s.p.y > SEA_LEVEL + 2 && s.p.y < 70, `${Math.round(s.p.y)} m up at ${Math.round(s.p.x)}, ${Math.round(s.p.z)}`);
  }
  assert.equal(seen.size, 36, 'it does not go all the way round');
  assert.ok(S.at(-1).p.distanceTo(S[0].p) < 4, 'its ends do not meet');
});

test('every race stands where it should, and no region leans on street duels for most of its ground', () => {
  const ground = Object.fromEntries(REGION_IDS.map((r) => [r, 0]));
  for (const m of [...W.markers, ...W.boards]) ground[W.regionAt(m.x, m.z).id] += { event: GROUND.win, trap: 3 * GROUND.star, drift: 3 * GROUND.star, zone: 3 * GROUND.star, board: GROUND.board }[m.kind] || 0;
  for (const r of REGION_IDS) assert.ok(ground[r] >= 90, `${r}: only ${ground[r]}% to win without a duel`);
  for (const e of W.events) assert.equal(e.track.id, e.id, `${e.id} has no track of its own`);
  assert.equal(W.events.length, TRACKS.length, 'a track nobody can race on the island');
  assert.deepEqual(W.events.filter((e) => W.regionAt(e.x, e.z).id === 'city').map((e) => e.id).sort(), ['downtown', 'midnight', 'neon', 'skyline']);
});

test('the city tracks: no pinched corners, and no two parts of a track in each other\'s way', () => {
  for (const id of ['downtown', 'skyline', 'midnight']) {
    const t = new Track(TRACKS.find((d) => d.id === id), 'low'), S = t.samples, n = S.length;
    for (const s of S) assert.ok(Math.abs(s.curv) < 1 / 25, `${id}: a bend of ${(1 / Math.abs(s.curv)).toFixed(0)} m`);
    for (let i = 0; i < n; i += 5) for (let j = i + 60; j < n; j += 5) {
      if (!t.open && n - j + i < 60) continue;
      assert.ok(Math.hypot(S[i].p.x - S[j].p.x, S[i].p.z - S[j].p.z) > S[i].wall + S[j].wall + 40, `${id}: too close to itself at ${Math.round(S[i].p.x)}, ${Math.round(S[i].p.z)}`);
    }
  }
});

test('the city: buildings off the roads and out of each other, shops on every street, towers taller than wide', () => {
  const near = (b, x, z) => { const c = Math.cos(b.rot), s = Math.sin(b.rot), px = b.x + x * b.hw * c + z * b.hd * s, pz = b.z - x * b.hw * s + z * b.hd * c, n = W.nearestGlobal(px, pz, 3); return n.idx < 0 ? 99 : n.dist - W.samples[n.idx].hw; };
  const inside = (b, x, z, gap) => { const c = Math.cos(b.rot), s = Math.sin(b.rot), dx = x - b.x, dz = z - b.z; return Math.abs(dx * c - dz * s) < b.hw + gap && Math.abs(dx * s + dz * c) < b.hd + gap; };
  assert.ok(W.buildings.length > 400 && W.buildings.filter((b) => b.fronts).length > 400, `${W.buildings.length} buildings`);
  for (const b of W.buildings) {
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 1], [1, 0], [0, -1], [-1, 0]]) assert.ok(near(b, x, z) > 4, `a building on the road at ${b.x.toFixed(0)}, ${b.z.toFixed(0)}`);
    for (const o of W.buildings) if (o !== b) assert.ok(!inside(o, b.x, b.z, 0), `two buildings in one spot at ${b.x.toFixed(0)}, ${b.z.toFixed(0)}`);
    for (const m of W.markers) assert.ok(!inside(b, m.x, m.z, 2), `${m.name} stands in a building`);
    if (b.fronts & 1) assert.ok(near(b, 0, 1) < 12, 'shops face the street');
    if (b.tower) assert.ok(b.h > b.w * 0.9 && b.w < 34, `a squat tower: ${b.w.toFixed(0)} wide, ${b.h.toFixed(0)} high`);
  }
});
