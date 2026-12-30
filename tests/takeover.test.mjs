// The Takeover: ground taken from the crews, the bosses, and what a save may hold.
import test from 'node:test';
import assert from 'node:assert/strict';
import './dom-stub.mjs';
import { Turf, CREWS, REGION_IDS, defaultTurf, crewOf, seriesGrid } from '../src/takeover.js';
import { CARS, STARTER, SERIES, AI_DRIVERS, getCar } from '../src/data.js';
import { REGIONS } from '../src/worlddef.js';
import { sanitizeProfile, defaultProfile } from '../src/save.js';
import { winCar, crewField, quickField, seriesField } from '../src/career.js';

const emptyWorld = { regionAt: () => REGIONS.find((r) => r.id === 'grass'), samples: [], markers: [], events: [], traps: [], drifts: [], zones: [], boards: [], championships: [] };

test('every region has a crew, and every boss drives a real car', () => {
  assert.deepEqual([...REGION_IDS].sort(), REGIONS.map((r) => r.id).sort());
  for (const c of CREWS) assert.ok(CARS.some((car) => car.id === c.bossCar), `${c.boss}: ${c.bossCar}`);
  assert.equal(new Set(CREWS.map((c) => c.bossCar)).size, CREWS.length, 'six different cars to win');
});

test('you start in the Raiden; the roadster is for sale, and no boss hands you the starter', () => {
  const p = defaultProfile();
  assert.deepEqual([p.cars, p.selected], [['raiden'], 'raiden']);
  assert.ok(CARS.find((c) => c.id === 'classic').price > 0);
  assert.ok(CREWS.every((c) => c.bossCar !== STARTER));
  const old = sanitizeProfile({ cars: ['classic'], selected: 'classic' });
  assert.deepEqual([old.cars, old.selected], [['classic', 'raiden'], 'classic'], 'an old save keeps its roadster and gains the starter');
});

test('street wins take ground, the boss comes out at 100 %, beating them takes the region', () => {
  const prog = { turf: defaultTurf(), boards: [], events: {}, traps: {}, drifts: {}, zones: {} };
  const turf = new Turf(prog, emptyWorld), crew = crewOf('grass');
  assert.equal(turf.percent('grass'), 0);
  turf.take(crew, 40);
  assert.equal(turf.percent('grass'), 40);
  assert.ok(!turf.bossOut('grass'));
  turf.take(crew, 80);
  assert.equal(turf.percent('grass'), 100, 'never more than all of it');
  assert.ok(turf.bossOut('grass') && !turf.owns('grass'));
  turf.win('grass');
  assert.ok(turf.owns('grass') && !turf.bossOut('grass') && !turf.complete);
  for (const id of REGION_IDS) turf.win(id);
  assert.ok(turf.complete);
});

test('a save can not smuggle odd ground, and an old save starts with none', () => {
  const p = defaultProfile();
  p.horizon.turf = { grass: { street: 1e9, pct: 'x', won: 'yes' }, evil: { street: 5 }, coast: null };
  p.settings.street = '<b>';
  const clean = sanitizeProfile(JSON.parse(JSON.stringify(p)));
  assert.deepEqual(Object.keys(clean.horizon.turf).sort(), [...REGION_IDS].sort());
  assert.ok(clean.horizon.turf.grass.street <= 100);
  assert.ok(['often', 'sometimes', 'off'].includes(clean.settings.street));
  const old = JSON.parse(JSON.stringify(defaultProfile())); delete old.horizon.turf;
  assert.deepEqual(sanitizeProfile(old).horizon.turf, defaultTurf());
});

test("a boss's car joins the garage once; the second time it is worth cash", () => {
  const p = defaultProfile(), had = p.cars.length, money = p.money;
  assert.deepEqual(winCar(p, 'muscle'), { won: true });
  assert.equal(p.cars.length, had + 1);
  assert.ok(p.upgrades.muscle);
  const again = winCar(p, 'muscle');
  assert.ok(again.cash > 0 && p.money === money + again.cash && p.cars.length === had + 1);
});

test('a race on crew ground has crew drivers in it', () => {
  const crew = crewOf('desert'), field = crewField(quickField(6, 0.85, 'raiden'), crew);
  assert.ok(field.filter((d) => crew.crew.includes(d.name)).length >= 2);
});

test('championships: the crew bosses are on the grid, in their own cars, and it is no harder for it', () => {
  const met = new Set();
  for (const s of SERIES) {
    const grid = seriesGrid(s), field = seriesField(s), bosses = grid.filter((d) => d.crew);
    assert.equal(grid.length, s.aiCount);
    assert.equal(new Set(grid.map((d) => d.name)).size, s.aiCount, `${s.name}: two drivers with one name`);
    assert.deepEqual(bosses.map((d) => d.crew.id).sort(), [...s.bosses].sort());
    assert.deepEqual(grid.map((d) => d.skill), AI_DRIVERS.slice(0, s.aiCount).map((d) => d.skill), `${s.name}: the skill in every seat stays`);
    for (const d of bosses) {
      met.add(d.crew.id);
      const car = field.find((f) => f.name === d.crew.boss);
      assert.equal(car.color, d.crew.color); assert.equal(car.shape, getCar(d.crew.bossCar).shape);
      assert.ok(grid.every((o) => o.crew || o.skill <= d.skill), `${d.name} has one of the best seats`);
    }
  }
  assert.equal(met.size, CREWS.length, 'every boss races somewhere');
});

test('a championship under way when the bosses joined keeps its points', () => {
  const pro = SERIES.find((s) => s.id === 'pro'), grid = seriesGrid(pro), seat = grid.find((d) => d.crew), other = grid.find((d) => !d.crew);
  const load = (points, name = 'You') => sanitizeProfile({ name, series: { pro: { event: 2, points } } }).series.pro.points;
  assert.deepEqual(load({ '@player': 30, [seat.was]: 40, [other.name]: 12 }), { '@player': 30, [seat.name]: 40, [other.name]: 12 });
  // loading it again changes nothing, whatever the player is called
  assert.deepEqual(load({ '@player': 30, [seat.name]: 40 }, seat.name), { '@player': 30, [seat.name]: 40 });
  assert.deepEqual(load({ [other.name]: 30, [seat.was]: 18 }, other.name), { '@player': 30, [seat.name]: 18 }, 'an old save: the player under their own name');
});
