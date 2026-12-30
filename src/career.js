import { CARS, SERIES, UPGRADES, AI_DRIVERS, AI_COLORS, POINTS, PAINT_COST, upgradeCost, effectiveStats, getCar, getSeries } from './data.js';
import { levelForXp } from './worlddef.js';
import { seriesGrid } from './takeover.js';
import { defaultProfile, defaultHorizon, sanitizeProfile, PLAYER_KEY } from './save.js';

export { defaultProfile, defaultHorizon };

export const KEY = 'turbotour.save.v1';
const OLD_KEY = 'apexrush.save.v1';      // pre-rename save, migrated once on load
const BACKUP_KEY = 'turbotour.save.bak'; // the last save that loaded cleanly
const BAD_KEY = 'turbotour.save.bad';    // a save that would not load, kept so nothing is lost for good

/** 'ok' | 'new' | 'backup' (the save was damaged; the last good one was used) | 'lost' (damaged, no backup) */
export let loadStatus = 'ok';

function parse(raw) {
  try { const v = JSON.parse(raw); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch (e) { return null; }
}

export function loadProfile(store = globalThis.localStorage) {
  loadStatus = 'new';
  try {
    if (store.getItem(KEY) === null) {
      const old = store.getItem(OLD_KEY);
      if (old !== null) store.setItem(KEY, old);
    }
    const raw = store.getItem(KEY);
    if (raw === null) return defaultProfile();
    const data = parse(raw);
    if (data) {
      loadStatus = 'ok';
      try { store.setItem(BACKUP_KEY, raw); } catch (e) { /* no room for a backup */ }
      return sanitizeProfile(data);
    }
    try { store.setItem(BAD_KEY, raw.slice(0, 200000)); } catch (e) { /* no room */ }
    const bak = parse(store.getItem(BACKUP_KEY) || '');
    loadStatus = bak ? 'backup' : 'lost';
    return bak ? sanitizeProfile(bak) : defaultProfile();
  } catch (e) { return defaultProfile(); }   // storage blocked (private window, embedded page)
}

/** Write the save. False if the browser refused it (storage blocked or full). */
export function saveProfile(p, store = globalThis.localStorage) {
  try { store.setItem(KEY, JSON.stringify(p)); return true; } catch (e) { return false; }
}

export function resetProfile(store = globalThis.localStorage) {
  try { store.removeItem(KEY); store.removeItem(BACKUP_KEY); } catch (e) { /* ignore */ }
  return defaultProfile();
}

export function seriesState(profile, id) {
  if (!profile.series[id]) profile.series[id] = { event: 0, points: {}, complete: false, finalRank: null, results: [] };
  return profile.series[id];
}

/** Why a championship is locked ({ rank, level } flags), or null when it is open. */
export function seriesLock(profile, series) {
  const st = profile.series[series.id];
  if (st && (st.event > 0 || st.complete)) return null;      // already started: never lock it again
  const req = series.requires ? profile.series[series.requires] : null;
  const rank = !!series.requires && !(req && req.complete && req.finalRank !== null && req.finalRank <= series.requireRank);
  const level = levelForXp((profile.horizon || {}).xp || 0).level < (series.level || 1);
  return rank || level ? { rank, level } : null;
}

export function isSeriesUnlocked(profile, series) { return !seriesLock(profile, series); }

export function playerStats(profile, carId = profile.selected) {
  const car = getCar(carId);
  return effectiveStats(car, profile.upgrades[carId] || {});
}

export function canBuyUpgrade(profile, carId, upId) {
  const car = getCar(carId);
  const lvl = (profile.upgrades[carId] || {})[upId] || 0;
  const up = UPGRADES.find(u => u.id === upId);
  if (lvl >= up.maxLevel) return { ok: false, reason: 'MAX', cost: 0 };
  const cost = upgradeCost(car, upId, lvl);
  return { ok: profile.money >= cost, cost, reason: profile.money >= cost ? '' : 'Not enough credits' };
}

export function buyUpgrade(profile, carId, upId) {
  const r = canBuyUpgrade(profile, carId, upId);
  if (!r.ok) return false;
  profile.money -= r.cost;
  profile.upgrades[carId] = profile.upgrades[carId] || { engine: 0, tires: 0, brakes: 0, aero: 0 };
  profile.upgrades[carId][upId] = (profile.upgrades[carId][upId] || 0) + 1;
  saveProfile(profile);
  return true;
}

/** A car's paint (index into PLAYER_COLORS): its respray, else the one colour an old save had for every car, else the colour it left the factory in. */
export function paintOf(profile, carId = profile.selected) {
  const v = profile.paint && profile.paint[carId];
  return v ?? (profile.colorIndex || getCar(carId).paint);
}

/** Respray a car you own: PAINT_COST credits. Returns false (and changes nothing) if it is already that colour or you can't pay. */
export function setPaint(profile, carId, index) {
  if (paintOf(profile, carId) === index || profile.money < PAINT_COST) return false;
  profile.money -= PAINT_COST;
  profile.paint = profile.paint || {};
  profile.paint[carId] = index;
  saveProfile(profile);
  return true;
}

export function buyCar(profile, carId, paint) {
  const car = getCar(carId);
  if (profile.cars.includes(carId) || profile.money < car.price) return false;
  profile.money -= car.price;
  profile.cars.push(carId);
  if (paint !== undefined) { profile.paint = profile.paint || {}; profile.paint[carId] = paint; }
  profile.upgrades[carId] = { engine: 0, tires: 0, brakes: 0, aero: 0 };
  profile.selected = carId;
  saveProfile(profile);
  return true;
}

/** Standings for a series: [{name, points, isPlayer}] sorted. */
export function standings(profile, seriesId) {
  const st = seriesState(profile, seriesId);
  const rows = Object.entries(st.points).map(([who, points]) => ({ name: who === PLAYER_KEY ? profile.name : who, points, isPlayer: who === PLAYER_KEY }));
  rows.sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
  return rows;
}

/** Build the AI field for a series (consistent across its events). */
export function seriesField(series) {
  const tierCar = ['raiden', 'hornet', 'fiamma', 'formula'][series.tier - 1] || 'formula';
  const lvl = Math.min(5, series.tier - 1);
  const baseStats = effectiveStats(getCar(tierCar), { engine: lvl, tires: lvl, brakes: lvl, aero: lvl });
  return seriesGrid(series).map((d, i) => {
    const skill = series.aiSkill * d.skill;
    const stats = { ...baseStats, maxSpeed: baseStats.maxSpeed * (0.86 + 0.14 * skill), accel: baseStats.accel * (0.88 + 0.12 * skill), grip: baseStats.grip * (0.9 + 0.1 * skill) };
    // a boss comes in their own car and colour, tuned to the class like everyone else's
    return { name: d.name, skill, stats, color: d.crew ? d.crew.color : AI_COLORS[i % AI_COLORS.length], shape: getCar(d.crew ? d.crew.bossCar : tierCar).shape, crew: d.crew };
  });
}

/** A race on a crew's ground: some of the field is theirs, in their colour. */
export function crewField(field, crew) {
  return field.map((d, i) => (i % 2 || i > 5 ? d : { ...d, name: crew.crew[i / 2], color: crew.color }));
}

/** A car won from a boss: { won: true }, or its value in cash when you already have one: { cash }. */
export function winCar(profile, carId) {
  if (!profile.cars.includes(carId)) {
    profile.cars.push(carId);
    profile.upgrades[carId] = Object.fromEntries(UPGRADES.map((u) => [u.id, 0]));
    return { won: true };
  }
  const cash = Math.round(getCar(carId).price * 0.6 / 100) * 100;
  profile.money += cash;
  return { cash };
}

/** Generic AI field for quick races. difficulty 0..1 */
export function quickField(count, difficulty, carId) {
  const car = getCar(carId);
  const lvl = Math.round(difficulty * 4);
  const base = effectiveStats(car, { engine: lvl, tires: lvl, brakes: lvl, aero: lvl });
  return AI_DRIVERS.slice(0, count).map((d, i) => {
    const skill = (0.72 + difficulty * 0.34) * d.skill;
    const stats = { ...base, maxSpeed: base.maxSpeed * (0.88 + 0.14 * skill), accel: base.accel * (0.9 + 0.12 * skill), grip: base.grip * (0.9 + 0.1 * skill) };
    return { name: d.name, skill, color: AI_COLORS[i % AI_COLORS.length], stats, shape: car.shape };
  });
}

/**
 * Apply a finished career race to the profile.
 * Returns { pointsEarned, money, position, seriesComplete, finalRank, championBonus, unlocked }
 */
export function applyCareerResult(profile, seriesId, results) {
  const series = getSeries(seriesId);
  const st = seriesState(profile, seriesId);
  let summary = { pointsEarned: 0, money: 0, position: 0, seriesComplete: false, finalRank: null, championBonus: 0, unlocked: null };
  for (const r of results) {
    const pts = POINTS[r.rank - 1] || 0;
    const who = r.isPlayer ? PLAYER_KEY : r.name;
    st.points[who] = (st.points[who] || 0) + pts;
    if (r.isPlayer) {
      summary.pointsEarned = pts;
      summary.position = r.rank;
      summary.money = series.prize[r.rank - 1] || 0;
    }
  }
  profile.money += summary.money;
  profile.stats.earned += summary.money;
  profile.stats.races++;
  if (summary.position === 1) profile.stats.wins++;
  if (summary.position <= 3) profile.stats.podiums++;
  st.results.push({ event: st.event, position: summary.position });
  st.event++;
  if (st.event >= series.events.length) {
    st.complete = true;
    const rows = standings(profile, seriesId);
    st.finalRank = rows.findIndex(r => r.isPlayer) + 1;
    summary.seriesComplete = true;
    summary.finalRank = st.finalRank;
    const bonus = st.finalRank === 1 ? series.bonus : st.finalRank === 2 ? Math.round(series.bonus / 2) : st.finalRank === 3 ? Math.round(series.bonus / 4) : 0;
    summary.championBonus = bonus;
    profile.money += bonus;
    profile.stats.earned += bonus;
    const next = SERIES.find(s => s.requires === seriesId);
    if (next && isSeriesUnlocked(profile, next)) summary.unlocked = next;
  }
  saveProfile(profile);
  return summary;
}

export function restartSeries(profile, seriesId) {
  profile.series[seriesId] = { event: 0, points: {}, complete: false, finalRank: null, results: [] };
  saveProfile(profile);
}

export function recordBestLap(profile, trackId, carId, t) {
  const k = `${trackId}:${carId}`;
  if (t && (!profile.bestLaps[k] || t < profile.bestLaps[k])) { profile.bestLaps[k] = t; saveProfile(profile); return true; }
  return false;
}

export { CARS, SERIES, UPGRADES, getCar, getSeries, upgradeCost, effectiveStats };
