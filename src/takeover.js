// The Takeover: six crews run the six regions of the island, and you take it from them.
// Whatever you do in a region (races, speed traps, drift and speed zones, bonus boards, street
// duels) takes ground from the crew that runs it. Take all of it and their boss comes out to
// race you, with their own car as the stake. Win and the region is yours.
//
// Rules and data only: nothing here draws or touches the page except drawEmblem.

import { AI_DRIVERS } from './data.js';

/** Your own colour on flags and on the map. */
export const YOU = { id: 'you', name: 'You', color: 0xff6a1a };

/**
 * `cars`: shapes the crew drives; `bossCar`: the car (id in data.js) you win from the boss;
 * `pace`: how quick they are next to you (1 = your car, driven well).
 */
export const CREWS = [
  { id: 'hedge', region: 'grass', name: 'Hedgerunners', color: 0x9be15d, cars: ['classic', 'muscle'], pace: 0.92, boss: 'Bramble', bossCar: 'muscle',
    crew: ['Thorn', 'Clover', 'Fox'], about: 'Country-lane racers who know every hedge in Meadowvale.',
    dare: 'You have been all over my lanes. Beat me to the finish and they are yours.', beaten: 'Fair is fair. Take the keys, and mind the hedges.' },
  { id: 'salt', region: 'coast', name: 'Salt Riders', color: 0x2fe0c8, cars: ['mamba', 'classic'], pace: 0.94, boss: 'Riptide', bossCar: 'mamba',
    crew: ['Gull', 'Reef', 'Pearl'], about: 'Flat out along the water, windows down, all year round.',
    dare: 'The coast road is ours. One run says it stays that way.', beaten: 'Tide turned. The coast road is yours, and so is this.' },
  { id: 'mud', region: 'forest', name: 'Mud Dogs', color: 0xd9a066, cars: ['rally', 'groupb'], pace: 0.955, boss: 'Timber', bossCar: 'rally',
    crew: ['Moss', 'Badger', 'Axle'], about: 'Gravel, tree roots and no brakes. Pinewood Hills is their back yard.',
    dare: 'Tarmac hero, are you? Try the woods.', beaten: 'Did not think you had it in you. The woods are yours.' },
  { id: 'dust', region: 'desert', name: 'Dust Devils', color: 0xffd93b, cars: ['pony', 'raiden'], pace: 0.97, boss: 'Scorch', bossCar: 'hornet',
    crew: ['Cactus', 'Rattler', 'Ember'], about: 'Big engines on long desert straights.',
    dare: 'Eight cylinders say you eat my dust.', beaten: 'Quickest thing I have seen out here. Red Mesa is yours.' },
  { id: 'cold', region: 'alpine', name: 'Cold Front', color: 0x7cc8ff, cars: ['groupb', 'rally'], pace: 0.985, boss: 'Whiteout', bossCar: 'groupb',
    crew: ['Flurry', 'Sleet', 'Icicle'], about: 'They race the pass when the snow gates are shut.',
    dare: 'Nobody has ever beaten me down this mountain.', beaten: 'First time for everything. The pass is yours.' },
  { id: 'night', region: 'city', name: 'Night Shift', color: 0xff4fc3, cars: ['kaze', 'super'], pace: 1, boss: 'Voltage', bossCar: 'kaze',
    crew: ['Neon', 'Static', 'Pixel'], about: 'The fastest crew on the island. They own the city after dark, and before it.',
    dare: 'You took the rest. The city is where that stops.', beaten: 'Lights out. Turbo City is yours.' },
];
export const REGION_IDS = CREWS.map((c) => c.region);
export const crewOf = (region) => CREWS.find((c) => c.region === region) || CREWS[0];

/**
 * Who races you in a championship, in grid order: [{ name, skill, crew, was }]. The crew bosses
 * take the strongest seats (`crew` set, `was` = the driver they replace), the quickest boss the
 * best one, so a championship is as hard with them as without.
 */
export function seriesGrid(series) {
  const seats = AI_DRIVERS.slice(0, series.aiCount).map((d) => ({ ...d, was: d.name, crew: null }));
  const best = [...seats].sort((a, b) => b.skill - a.skill);
  CREWS.filter((c) => series.bosses.includes(c.id)).sort((a, b) => b.pace - a.pace).forEach((crew, i) => Object.assign(best[i], { name: crew.boss, crew }));
  return seats;
}

export const cssColor = (hex) => '#' + hex.toString(16).padStart(6, '0');

/** Ground (percent of a region) for each thing done there. */
export const GROUND = { win: 20, podium: 14, finish: 8, star: 4, board: 2, duel: 12, runner: 10, drop: 8, hunted: 8 };
/** Street money by kind of event; bosses pay BOSS_PRIZE on top of their car. */
export const STREET_PRIZE = { duel: 1800, runner: 2200, drop: 2500, hunted: 1600 };
export const STREET_XP = { duel: 250, runner: 280, drop: 200, hunted: 220 };
export const BOSS_PRIZE = 10000, BOSS_XP = 1500, CAUGHT_COST = 500;

export const defaultTurf = () => Object.fromEntries(REGION_IDS.map((r) => [r, { street: 0, pct: 0, won: false }]));

const starsOf = (value, thresholds) => thresholds.reduce((n, t) => n + (value >= t ? 1 : 0), 0);

/** Ground taken by what is already in the save: `items` = the markers and boards standing in the region. */
export function groundFrom(prog, items) {
  let g = 0;
  for (const m of items) {
    if (m.kind === 'event') { const p = prog.events[m.id]; if (p) g += p === 1 ? GROUND.win : p <= 3 ? GROUND.podium : GROUND.finish; }
    else if (m.kind === 'trap') g += GROUND.star * starsOf(prog.traps[m.id] || 0, m.stars);
    else if (m.kind === 'drift') g += GROUND.star * starsOf(prog.drifts[m.id] || 0, m.stars);
    else if (m.kind === 'zone') g += GROUND.star * starsOf(prog.zones[m.id] || 0, m.stars);
    else if (m.kind === 'board' && prog.boards.includes(m.id)) g += GROUND.board;
  }
  return g;
}

/** The state of the takeover in one save (`prog` = profile.horizon), kept up to date while you drive. */
export class Turf {
  /** @param world anything with `markers`, `boards` and `regionAt(x, z)` */
  constructor(prog, world) {
    this.prog = prog;
    this.state = prog.turf || (prog.turf = defaultTurf());
    this.items = Object.fromEntries(REGION_IDS.map((r) => [r, []]));
    for (const m of [...world.markers, ...world.boards]) this.items[world.regionAt(m.x, m.z).id]?.push(m);
    for (const r of REGION_IDS) this.state[r].pct = this.percent(r);
  }

  /** How much of a region you hold: 0 to 100. */
  percent(region) {
    const s = this.state[region];
    return s.won ? 100 : Math.min(100, groundFrom(this.prog, this.items[region]) + s.street);
  }

  owns(region) { return this.state[region].won; }
  owned() { return REGION_IDS.filter((r) => this.state[r].won); }
  get complete() { return this.owned().length === REGION_IDS.length; }
  /** You hold all the ground but have not beaten the boss yet. */
  bossOut(region) { return !this.state[region].won && this.percent(region) >= 100; }
  colorOf(region) { return this.state[region].won ? YOU.color : crewOf(region).color; }

  /** Who races you in a region: its crew, or once it is yours, a crew you have yet to beat (they want it). */
  rivalsIn(region, rand = Math.random) {
    if (!this.state[region].won) return crewOf(region);
    const left = CREWS.filter((c) => !this.state[c.region].won);
    const from = left.length ? left : CREWS;
    return from[Math.floor(rand() * from.length)];
  }

  /** Ground won on the street from a crew: counts in their own region. */
  take(crew, points) {
    const s = this.state[crew.region];
    if (!s.won) s.street = Math.min(100, s.street + points);
  }

  /** The boss is beaten: the region changes hands. */
  win(region) { Object.assign(this.state[region], { won: true, pct: 100 }); }

  /**
   * What has changed since the last look: [{ region, crew, from, to, ready }], `ready` when the
   * last bit of ground has just been taken and the boss comes out.
   */
  changes() {
    const out = [];
    for (const r of REGION_IDS) {
      const s = this.state[r], to = this.percent(r);
      if (to === s.pct) continue;
      out.push({ region: r, crew: crewOf(r), from: s.pct, to, ready: to >= 100 && s.pct < 100 && !s.won });
      s.pct = to;
    }
    return out;
  }
}

/** A crew's emblem on a canvas, centred on (x, y), about `r` in every direction. */
export function drawEmblem(ctx, id, x, y, r, color = '#fff') {
  ctx.save();
  ctx.translate(x, y); ctx.scale(r, r);
  ctx.fillStyle = ctx.strokeStyle = color; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const line = (w, ...pts) => { ctx.lineWidth = w; ctx.beginPath(); pts.forEach(([a, b], i) => (i ? ctx.lineTo(a, b) : ctx.moveTo(a, b))); ctx.stroke(); };
  const shape = (...pts) => { ctx.beginPath(); pts.forEach(([a, b], i) => (i ? ctx.lineTo(a, b) : ctx.moveTo(a, b))); ctx.closePath(); ctx.fill(); };
  if (id === 'hedge') {                       // a leaf with its midrib cut out
    ctx.beginPath(); ctx.moveTo(-0.75, 0.8); ctx.bezierCurveTo(-1.15, -0.35, -0.2, -1.05, 0.95, -0.9); ctx.bezierCurveTo(1.05, 0.25, 0.3, 1.1, -0.75, 0.8); ctx.fill();
    ctx.globalCompositeOperation = 'destination-out'; line(0.15, [-0.62, 0.66], [0.55, -0.5]); line(0.1, [-0.15, 0.2], [-0.1, -0.3]); line(0.1, [0.08, -0.02], [0.55, 0.06]);
    ctx.globalCompositeOperation = 'source-over'; line(0.16, [-0.7, 0.75], [-0.95, 1]);
  } else if (id === 'salt') {                 // a breaking wave over two swells
    ctx.beginPath(); ctx.moveTo(-1, 0.25); ctx.bezierCurveTo(-0.7, -0.75, 0.25, -1.1, 0.75, -0.5); ctx.bezierCurveTo(0.95, -0.2, 0.6, 0.1, 0.35, -0.1); ctx.bezierCurveTo(0.5, -0.45, -0.05, -0.45, -0.1, 0); ctx.bezierCurveTo(-0.1, 0.25, 0.4, 0.35, 1, 0.25); ctx.closePath(); ctx.fill();
    for (const yy of [0.5, 0.85]) { ctx.lineWidth = 0.17; ctx.beginPath(); ctx.moveTo(-0.9, yy); ctx.bezierCurveTo(-0.5, yy - 0.22, -0.4, yy + 0.22, 0, yy); ctx.bezierCurveTo(0.4, yy - 0.22, 0.5, yy + 0.22, 0.9, yy); ctx.stroke(); }
  } else if (id === 'mud') {                  // a paw print
    ctx.beginPath(); ctx.moveTo(0, -0.05); ctx.bezierCurveTo(0.5, -0.05, 0.85, 0.45, 0.6, 0.8); ctx.bezierCurveTo(0.35, 1.05, 0.2, 0.75, 0, 0.75); ctx.bezierCurveTo(-0.2, 0.75, -0.35, 1.05, -0.6, 0.8); ctx.bezierCurveTo(-0.85, 0.45, -0.5, -0.05, 0, -0.05); ctx.fill();
    for (const [a, b, t] of [[-0.78, -0.12, -0.45], [-0.32, -0.62, -0.12], [0.32, -0.62, 0.12], [0.78, -0.12, 0.45]]) { ctx.beginPath(); ctx.ellipse(a, b, 0.21, 0.32, t, 0, Math.PI * 2); ctx.fill(); }
  } else if (id === 'dust') {                 // a whirlwind
    for (const [yy, w, o] of [[-0.8, 0.95, 0], [-0.42, 0.72, 0.1], [-0.05, 0.5, -0.04], [0.32, 0.32, 0.08], [0.66, 0.16, -0.05]]) line(0.24, [o - w, yy], [o + w, yy]);
    line(0.16, [0, 0.75], [0.12, 1]);
  } else if (id === 'cold') {                 // a snowflake
    for (let k = 0; k < 6; k++) { ctx.save(); ctx.rotate((k * Math.PI) / 3); line(0.17, [0, 0], [0, -0.98]); line(0.14, [-0.26, -0.86], [0, -0.58], [0.26, -0.86]); ctx.restore(); }
  } else if (id === 'night') {                // a lightning bolt across a crescent moon
    ctx.beginPath(); ctx.arc(0, 0, 0.98, 0.45 * Math.PI, 1.65 * Math.PI); ctx.bezierCurveTo(-0.55, -0.65, -0.55, 0.65, 0.15, 0.97); ctx.fill();
    shape([0.62, -0.8], [0, 0.12], [0.36, 0.12], [0.12, 0.85], [0.86, -0.18], [0.44, -0.18]);
  } else {                                    // you: a double chevron, flat out
    shape([-0.95, -0.8], [-0.3, -0.8], [0.35, 0], [-0.3, 0.8], [-0.95, 0.8], [-0.3, 0]); shape([-0.02, -0.8], [0.4, -0.8], [1, 0], [0.4, 0.8], [-0.02, 0.8], [0.55, 0]);
  }
  ctx.restore();
}

/** The six regions as data for the menus, from a save alone (no world needed). */
export function turfRows(prog, regions) {
  const turf = (prog && prog.turf) || defaultTurf();
  return CREWS.map((c) => {
    const s = turf[c.region];
    return { crew: c, region: regions.find((r) => r.id === c.region).name, pct: s.pct, won: s.won, bossOut: !s.won && s.pct >= 100, color: s.won ? YOU.color : c.color };
  });
}
