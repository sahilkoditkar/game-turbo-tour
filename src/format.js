// Numbers as the player reads them: lap times, places, and speeds in the unit chosen in Settings.

/** 83.4567 → "1:23.456"; "--:--.---" for no time. */
export function fmtTime(t) {
  if (t === null || t === undefined || !isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60), s = Math.floor(t % 60), ms = Math.floor((t * 1000) % 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

/** A signed difference: "+0.312" / "-0.105". */
export function fmtDelta(d, digits = 3) { return `${d < 0 ? '-' : '+'}${Math.abs(d).toFixed(digits)}`; }

/** 1 → "1st", 12 → "12th". */
export const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][((n % 100) - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');

const MPH = 0.621371;
let mph = false;
/** 'kmh' | 'mph'. */
export function setUnits(u) { mph = u === 'mph'; }
export function speedUnit() { return mph ? 'mph' : 'km/h'; }
/** A speed in km/h as a whole number in the player's unit. */
export function speedNum(kmh) { return Math.round(mph ? kmh * MPH : kmh); }
/** Metres as "420 m" or "1.3 km". */
export function fmtDist(m) { return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`; }
/** A speed in km/h with its unit: "212 km/h" / "132 mph". */
export function fmtSpeed(kmh) { return `${speedNum(kmh)} ${speedUnit()}`; }
