// The island: rivers run downhill to the sea and stay clear of everything else, every crossing
// has a bridge, and a crew driver can find its way over them.
import test from 'node:test';
import assert from 'node:assert/strict';
import './dom-stub.mjs';
import { World, coastDist } from '../src/world.js';
import { SEA_LEVEL } from '../src/worlddef.js';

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
