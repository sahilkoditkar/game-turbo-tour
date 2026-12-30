// The save file: what may be in it, and reading it back safely.
//
// A save is text from outside the program: localStorage can be edited, half-written, or come
// from an older or newer version, and since saves can be imported it may have been written by
// someone else. Every field is therefore rebuilt here from a known shape: numbers are finite
// and in range, ids exist in the game's own lists, strings are short, unknown keys are dropped.
// Nothing downstream has to wonder what a profile field holds.
import { CARS, STARTER, SERIES, UPGRADES, PLAYER_COLORS, RETIRED_CARS, getCar } from './data.js';
import { TRACKS } from './tracks.js';
import { REGION_IDS, defaultTurf, seriesGrid } from './takeover.js';
import { TOUCH_DEFAULTS, TOUCH_LAYOUTS, SCHEMES } from './input.js';

export const SAVE_VERSION = 2;
export const NAME_MAX = 14;
/** The player's row in a championship table, whatever name they race under (a rename used to lose the points). */
export const PLAYER_KEY = '@player';
const MONEY_MAX = 1e9;

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const arr = (v) => (Array.isArray(v) ? v : []);
export const num = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
export const int = (v, lo, hi, d) => Math.round(num(v, lo, hi, d));
const bool = (v, d) => (typeof v === 'boolean' ? v : d);
const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const ID = /^[a-z0-9][\w-]{0,39}$/i;

/** A display name: printable, one line, at most NAME_MAX characters. */
export function cleanName(v, fallback = 'You') {
  if (typeof v !== 'string') return fallback;
  // control characters, and the invisible ones that reorder or hide the text around them
  const s = v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  return Array.from(s).slice(0, NAME_MAX).join('').trim() || fallback;
}

export function defaultSettings() {
  return {
    rev: SAVE_VERSION,
    quality: 'auto', fps: 0, volume: 0.7, sound: true, p1Control: 'wasd', p2Control: 'arrows',
    units: 'kmh', camera: 0, shake: true, motion: 'auto', hudScale: 1, contrast: false, showFps: false, street: 'often', keys: {},
  };
}

/** { id: number } maps: only well-formed ids, only finite numbers. */
function numberMap(v, lo, hi, cap = 200) {
  const out = {};
  for (const [k, x] of Object.entries(obj(v)).slice(0, cap)) if (ID.test(k) && typeof x === 'number' && Number.isFinite(x)) out[k] = Math.min(hi, Math.max(lo, x));
  return out;
}
const idList = (v, cap = 400) => [...new Set(arr(v).filter((x) => typeof x === 'string' && ID.test(x)))].slice(0, cap);

function cleanTouch(v) {
  if (!v || typeof v !== 'object') return undefined;
  const t = obj(v), d = TOUCH_DEFAULTS, out = { ...d };
  out.steer = oneOf(t.steer, TOUCH_LAYOUTS, d.steer);
  out.sens = num(t.sens, 0.3, 3, d.sens);
  out.size = num(t.size, 0.5, 2, d.size);
  for (const k of ['autoGas', 'swap', 'haptics', 'fullscreen', 'chosen']) out[k] = bool(t[k], d[k]);
  const pos = {};
  for (const k of ['steer', 'pedals', 'gear', 'mbtns']) {
    const p = obj(t.pos)[k];
    if (Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === 'number' && x >= 0 && x <= 1)) pos[k] = [p[0], p[1]];
  }
  out.pos = Object.keys(pos).length ? pos : null;
  return out;
}

/** Rebound keys: { wasd: { up: 'KeyI', ... }, arrows: { ... } }. */
function cleanKeys(v) {
  const out = {};
  for (const id of Object.keys(SCHEMES)) {
    const src = obj(obj(v)[id]), m = {};
    for (const action of ['up', 'down', 'left', 'right', 'hb', 'reset']) if (typeof src[action] === 'string' && /^[A-Za-z0-9]{1,24}$/.test(src[action])) m[action] = src[action];
    if (Object.keys(m).length) out[id] = m;
  }
  return out;
}

export function cleanSettings(v) {
  const s = obj(v), d = defaultSettings();
  const control = (c, f) => (typeof c === 'string' && /^(wasd|arrows|touch|pad\d{1,2})$/.test(c) ? c : f);
  let quality = oneOf(s.quality, ['auto', 'low', 'medium', 'high'], d.quality);
  // until version 2 everyone's save said 'high' (it was the default, chosen or not): let the game pick now
  if ((s.rev || 1) < 2 && quality === 'high') quality = 'auto';
  const out = {
    rev: SAVE_VERSION, quality,
    fps: oneOf(s.fps, [0, 30, 60], d.fps),
    volume: num(s.volume, 0, 1, d.volume), sound: bool(s.sound, d.sound),
    p1Control: control(s.p1Control, d.p1Control), p2Control: control(s.p2Control, d.p2Control),
    units: oneOf(s.units, ['kmh', 'mph'], d.units),
    camera: int(s.camera, 0, 2, d.camera), shake: bool(s.shake, d.shake), motion: oneOf(s.motion, ['auto', 'reduced', 'full'], d.motion),
    hudScale: num(s.hudScale, 0.75, 1.5, d.hudScale), contrast: bool(s.contrast, d.contrast), showFps: bool(s.showFps, d.showFps),
    street: oneOf(s.street, ['often', 'sometimes', 'off'], d.street),
    keys: cleanKeys(s.keys), autoDrop: int(s.autoDrop, 0, 2, 0),
  };
  const touch = cleanTouch(s.touch);
  if (touch) out.touch = touch;
  return out;
}

const levels = () => Object.fromEntries(UPGRADES.map((u) => [u.id, 0]));

function cleanSeries(v, name) {
  const out = {};
  for (const s of SERIES) {
    if (!own(obj(v), s.id)) continue;
    const st = obj(v[s.id]), n = s.events.length;
    const points = {}, old = obj(st.points), keyed = own(old, PLAYER_KEY);
    // rivals by name; a boss carries on from the driver whose seat they took (saves from before the bosses joined)
    const rivals = new Map(seriesGrid(s).flatMap((d) => [[d.was, d.name], [d.name, d.name]]));
    let mine = 0;
    for (const [who, pts] of Object.entries(old).slice(0, 40)) {
      const p = int(pts, 0, 100000, 0);
      if (rivals.has(who) && (keyed || who !== name)) points[rivals.get(who)] = (points[rivals.get(who)] || 0) + p;
      else mine += p;     // the player: under this name, an earlier one, or the fixed key
    }
    const event = int(st.event, 0, n, 0);
    if (event > 0) points[PLAYER_KEY] = mine;
    const complete = event >= n;
    out[s.id] = {
      event, points, complete,
      finalRank: complete ? int(st.finalRank, 1, 20, 20) : null,
      results: arr(st.results).slice(0, n).map((r, i) => ({ event: int(obj(r).event, 0, n - 1, i), position: int(obj(r).position, 1, 20, 20) })),
    };
  }
  return out;
}

export function defaultHorizon() {
  return { xp: 0, traps: {}, drifts: {}, zones: {}, boards: [], events: {}, discovered: [], pos: null, stats: { distance: 0, duels: 0 }, guide: null, turf: defaultTurf(), met: false };
}

function cleanHorizon(v) {
  const h = obj(v);
  const pos = arr(h.pos);
  return {
    xp: num(h.xp, 0, 1e7, 0),
    traps: numberMap(h.traps, 0, 1e4), drifts: numberMap(h.drifts, 0, 1e8), zones: numberMap(h.zones, 0, 1e4),
    boards: idList(h.boards), events: numberMap(h.events, 1, 20), discovered: idList(h.discovered),
    pos: pos.length === 3 && pos.every((x) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) < 1e5) ? pos.slice() : null,
    stats: { distance: num(obj(h.stats).distance, 0, 1e9, 0), duels: int(obj(h.stats).duels, 0, 1e6, 0) },
    guide: oneOf(h.guide, ['new', 'moved', 'garage', 'event', 'race', 'crews', 'done'], null),
    turf: Object.fromEntries(REGION_IDS.map((r) => {
      const t = obj(obj(h.turf)[r]), won = bool(t.won, false);
      return [r, { street: int(t.street, 0, 100, 0), pct: won ? 100 : int(t.pct, 0, 100, 0), won }];
    })),
    met: bool(h.met, false),
  };
}

/** The race set-up screen's choices. Controls are not here: they follow the settings. */
export function defaultSetup() {
  return {
    trackId: 'sunrise', laps: 3, aiCount: 5, difficulty: 1,
    players: [{ name: 'Player 1', carId: STARTER, colorIndex: getCar(STARTER).paint }, { name: 'Player 2', carId: 'hornet', colorIndex: getCar('hornet').paint }],
  };
}
function cleanSetup(v) {
  if (!v || typeof v !== 'object') return null;
  const d = defaultSetup(), pl = arr(v.players);
  return {
    trackId: oneOf(v.trackId, TRACKS.map((t) => t.id), d.trackId), laps: int(v.laps, 1, 10, d.laps), aiCount: int(v.aiCount, 0, 11, d.aiCount), difficulty: int(v.difficulty, 0, 3, d.difficulty),
    players: d.players.map((q, i) => ({ name: cleanName(obj(pl[i]).name, q.name), carId: oneOf(obj(pl[i]).carId, CARS.map((c) => c.id), q.carId), colorIndex: int(obj(pl[i]).colorIndex, 0, PLAYER_COLORS.length - 1, q.colorIndex) })),
  };
}

export function defaultProfile() {
  return {
    v: SAVE_VERSION, name: 'You', money: 5000, cars: [STARTER], selected: STARTER, colorIndex: 0, paint: {},
    upgrades: { classic: levels() },
    series: {}, stats: { races: 0, wins: 0, podiums: 0, earned: 0 },
    bestLaps: {},
    settings: defaultSettings(),
    setup: null,
    horizon: defaultHorizon(),
  };
}

/** Rebuild a profile from untrusted data. Always returns a complete, valid profile. */
export function sanitizeProfile(raw) {
  const p = obj(raw), d = defaultProfile();
  const out = { v: SAVE_VERSION, name: cleanName(p.name, d.name), money: int(p.money, 0, MONEY_MAX, d.money) };

  // Cars. A car that left the roster becomes its replacement, which takes over its upgrades and
  // selection; if the save already has the replacement, the retired car's price is refunded.
  const known = new Set(CARS.map((c) => c.id));
  const had = arr(p.cars).filter((id) => typeof id === 'string');
  const ups = obj(p.upgrades), cars = [], upFrom = {};
  for (const id of new Set(had)) {
    const r = own(RETIRED_CARS, id) ? RETIRED_CARS[id] : null;
    if (!r) { if (known.has(id)) cars.push(id); continue; }
    if (cars.includes(r.to) || had.includes(r.to)) out.money = Math.min(MONEY_MAX, out.money + r.price);
    else { cars.push(r.to); if (own(ups, id) && !own(ups, r.to)) upFrom[r.to] = id; }
  }
  if (!cars.includes(STARTER)) cars.push(STARTER);      // everyone has the starter, saves from before it changed too
  out.cars = cars;
  const sel = typeof p.selected === 'string' && own(RETIRED_CARS, p.selected) ? RETIRED_CARS[p.selected].to : p.selected;
  out.selected = cars.includes(sel) ? sel : cars[0];
  out.colorIndex = int(p.colorIndex, 0, PLAYER_COLORS.length - 1, 0);
  out.paint = {}; out.upgrades = {};
  for (const id of cars) {
    const paint = obj(p.paint)[id];
    if (typeof paint === 'number' && Number.isFinite(paint)) out.paint[id] = int(paint, 0, PLAYER_COLORS.length - 1, 0);
    const lv = obj(ups[upFrom[id] || id]);
    out.upgrades[id] = Object.fromEntries(UPGRADES.map((u) => [u.id, int(lv[u.id], 0, u.maxLevel, 0)]));
  }

  out.series = cleanSeries(p.series, out.name);
  const st = obj(p.stats);
  out.stats = Object.fromEntries(Object.keys(d.stats).map((k) => [k, int(st[k], 0, MONEY_MAX * 10, 0)]));
  out.bestLaps = {};
  const tracks = new Set(TRACKS.map((t) => t.id));
  for (const [k, t] of Object.entries(obj(p.bestLaps)).slice(0, 1000)) {
    const [track, car, extra] = k.split(':');
    if (extra === undefined && tracks.has(track) && known.has(car) && typeof t === 'number' && t >= 3 && t < 7200) out.bestLaps[k] = t;
  }
  out.settings = cleanSettings(p.settings);
  out.setup = cleanSetup(p.setup);
  out.horizon = cleanHorizon(p.horizon);
  return out;
}

// ------------------------------------------------------------------ Moving a save between devices
const FILE_TYPE = 'turbo-tour-save';
export const IMPORT_MAX = 256 * 1024;

export function exportSave(profile) {
  return JSON.stringify({ type: FILE_TYPE, v: SAVE_VERSION, saved: new Date().toISOString(), profile }, null, 1);
}

/** Read an exported save. Throws an Error whose message can be shown to the player. */
export function importSave(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('That file is empty.');
  if (text.length > IMPORT_MAX) throw new Error('That file is too big to be a Turbo Tour save.');
  let data;
  try { data = JSON.parse(text); } catch (e) { throw new Error('That is not a Turbo Tour save (it could not be read).'); }
  if (!data || data.type !== FILE_TYPE || !data.profile || typeof data.profile !== 'object') throw new Error('That is not a Turbo Tour save.');
  return sanitizeProfile(data.profile);
}

// ------------------------------------------------------------------ Ghost laps
/** A recorded lap from storage, or null if it isn't one. */
export function cleanGhost(raw) {
  const g = obj(raw);
  if (!(typeof g.step === 'number' && g.step >= 0.02 && g.step <= 1) || !(typeof g.lapTime === 'number' && g.lapTime > 3 && g.lapTime < 7200)) return null;
  const s = g.samples;
  if (!Array.isArray(s) || s.length < 10 || s.length > 40000) return null;
  for (const p of s) if (!Array.isArray(p) || p.length !== 3 || !p.every((x) => typeof x === 'number' && Number.isFinite(x))) return null;
  return { step: g.step, lapTime: g.lapTime, samples: s };
}
