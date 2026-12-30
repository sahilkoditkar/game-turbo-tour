import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeProfile, defaultProfile, exportSave, importSave, cleanGhost, cleanName, IMPORT_MAX, NAME_MAX, PLAYER_KEY } from '../src/save.js';
import { KEY, loadProfile, saveProfile, standings, applyCareerResult, seriesField, seriesState } from '../src/career.js';
import * as career from '../src/career.js';
import { CARS, SERIES } from '../src/data.js';

const memory = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, m }; };
globalThis.localStorage = memory();
const json = (v) => JSON.parse(JSON.stringify(v));

test('a normal save survives being cleaned, exported and imported', () => {
  const p = defaultProfile();
  p.money = 12345; p.cars.push('hornet'); p.upgrades.hornet = { engine: 2, tires: 0, brakes: 1, aero: 0 }; p.selected = 'hornet'; p.paint.hornet = 3;
  p.bestLaps['sunrise:hornet'] = 61.25; p.horizon.xp = 4200; p.settings.units = 'mph'; p.settings.keys = { wasd: { up: 'KeyI' } };
  const clean = json(sanitizeProfile(json(p)));
  assert.deepEqual(json(importSave(exportSave(clean))), clean);
  assert.equal(clean.money, 12345); assert.equal(clean.selected, 'hornet'); assert.equal(clean.paint.hornet, 3);
  assert.equal(clean.bestLaps['sunrise:hornet'], 61.25); assert.equal(clean.settings.units, 'mph'); assert.equal(clean.settings.keys.wasd.up, 'KeyI');
});

test('hostile values never get through', () => {
  const xss = '<img src=x onerror=alert(1)>';
  const p = sanitizeProfile({
    name: xss.repeat(20), money: 'Infinity', cars: [xss, '__proto__', 'constructor', 'hornet', 'hornet'], selected: xss, colorIndex: 1e9,
    paint: { hornet: xss, [xss]: 1 }, upgrades: { hornet: { engine: 999, tires: -5, brakes: NaN, aero: xss } },
    bestLaps: { [xss]: 1, 'sunrise:hornet': -4, 'sunrise:classic': xss, 'sunrise:classic:x': 60 },
    series: { rookie: { event: 1e6, points: { [xss]: 1e12 }, results: [{ position: xss, event: -4 }], finalRank: xss } },
    settings: { quality: xss, volume: 99, p1Control: xss, camera: 77, fps: 12, hudScale: 1e6, keys: { wasd: { up: xss } }, touch: { steer: xss, pos: xss } },
    setup: { trackId: xss, laps: 1e9, players: [{ name: xss, carId: xss, colorIndex: -1 }] }, horizon: { xp: -1, pos: [NaN, 1, 2], boards: xss, stats: xss },
  });
  assert.ok(p.name.length <= NAME_MAX);
  // apart from names (escaped where they are shown), no markup anywhere
  const q = json(p); q.name = ''; q.setup.players.forEach((x) => { x.name = ''; });
  assert.ok(!/[<>]/.test(JSON.stringify(q)), JSON.stringify(q));
  assert.deepEqual(p.cars, ['hornet', 'raiden']); assert.equal(p.selected, 'hornet');
  assert.ok(Number.isFinite(p.money) && p.upgrades.hornet.engine <= 10 && p.upgrades.hornet.tires === 0);
  assert.deepEqual(p.bestLaps, {});
  assert.ok(p.settings.volume <= 1 && p.settings.hudScale <= 1.5 && p.setup.laps <= 10);
  assert.equal({}.polluted, undefined);
});

test('any JSON at all gives a playable profile', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const keys = [...Object.keys(defaultProfile()), ...Object.keys(defaultProfile().settings), ...Object.keys(defaultProfile().horizon), '__proto__', 'x'];
  const any = (d) => { const k = Math.floor(rnd() * (d > 0 ? 8 : 6)); return [null, true, -1e308, 'x'.repeat(rnd() * 40), rnd() * 1e6, ''][k] ?? (k === 6 ? Array.from({ length: rnd() * 6 }, () => any(d - 1)) : k === 7 ? Object.fromEntries(Array.from({ length: rnd() * 14 }, () => [keys[Math.floor(rnd() * keys.length)], any(d - 1)])) : null); };
  const shape = Object.keys(defaultProfile()).sort();
  for (let i = 0; i < 3000; i++) {
    const p = sanitizeProfile(Object.fromEntries(keys.map((k) => [k, any(3)])));
    assert.deepEqual(Object.keys(p).sort(), shape);
    assert.ok(p.cars.length >= 1 && p.cars.includes(p.selected) && p.cars.every((c) => CARS.some((x) => x.id === c)));
    assert.ok(Number.isInteger(p.money) && p.money >= 0);
    assert.deepEqual(json(sanitizeProfile(json(p))), json(p), 'cleaning twice changes nothing');
  }
});

test('imports that are not saves are refused with a reason', () => {
  for (const bad of ['', '   ', '{', '[]', 'null', '{"type":"other","profile":{}}', 'x'.repeat(IMPORT_MAX + 1)]) assert.throws(() => importSave(bad), /That (file|is)/);
});

test('a damaged save falls back to the last good one', () => {
  const good = defaultProfile(); good.money = 777;
  const store = memory({ [KEY]: JSON.stringify(good) });
  assert.equal(loadProfile(store).money, 777);        // also writes the backup
  store.setItem(KEY, '{"money": 99');
  assert.equal(loadProfile(store).money, 777);
  assert.equal(career.loadStatus, 'backup');
  const lost = memory({ [KEY]: 'garbage' });
  assert.equal(loadProfile(lost).money, defaultProfile().money);
  assert.equal(career.loadStatus, 'lost');
  assert.equal(loadProfile({ getItem() { throw new Error('blocked'); } }).money, defaultProfile().money);
  assert.equal(saveProfile(good, { setItem() { throw new Error('full'); } }), false);
});

test('changing your name does not lose championship points', () => {
  const p = defaultProfile(), s = SERIES[0], field = seriesField(s);
  const results = (name) => [{ rank: 1, isPlayer: true, name }, ...field.map((a, i) => ({ rank: i + 2, isPlayer: false, name: a.name }))];
  applyCareerResult(p, s.id, results('You'));
  p.name = 'Someone';
  applyCareerResult(p, s.id, results('Someone'));
  const me = standings(p, s.id).filter((r) => r.isPlayer);
  assert.equal(me.length, 1); assert.equal(me[0].points, 50);
  assert.equal(seriesState(p, s.id).points[PLAYER_KEY], 50);
});

test('names and ghosts', () => {
  assert.equal(cleanName('  Ann\u0000\n  Lee '), 'Ann Lee');
  assert.equal(cleanName(42, 'You'), 'You');
  assert.equal(cleanGhost({ lapTime: 'x' }), null);
  assert.equal(cleanGhost(null), null);
});
