// Static game data: cars, upgrades, career series, AI drivers.

/** The car every player begins with. The slower Retro 62 Roadster is on sale for its open top. */
export const STARTER = 'raiden';

export const CARS = [
  {
    id: 'classic', name: 'Retro 62 Roadster', price: 3500,
    desc: 'An open 1960s two-seater: long bonnet, wire wheels, chrome and a wooden steering wheel. The slowest car here, and nobody who buys one minds: no roof, all sky.',
    paint: 12,   // Racing Green: the colour it leaves the factory in
    stats: { maxSpeed: 58, accel: 16, grip: 6.8, turn: 1.04, brake: 36 },
    shape: 'classic',
  },
  {
    id: 'raiden', name: 'Raiden RZ', price: 4500,
    desc: 'A 90s twin-turbo coupe with soft shoulders, three round tail lamps a side and a tall hoop wing. Your first car: quick, forgiving, and it loves upgrades.',
    paint: 0,   // Turbo Orange: the colour it leaves the factory in
    stats: { maxSpeed: 62, accel: 18, grip: 7.2, turn: 1.06, brake: 38 },
    shape: 'raiden',
  },
  {
    id: 'muscle', name: 'Thunder V8', price: 9000,
    desc: 'A 60s fastback: lamps set in a wide black grille, bonnet scoop, louvres and twin stripes. Monster straight-line speed, needs respect in the corners.',
    paint: 9,   // Navy Blue: the colour it leaves the factory in
    stats: { maxSpeed: 68, accel: 21, grip: 6.4, turn: 0.96, brake: 36 },
    shape: 'muscle',
  },
  {
    id: 'hornet', name: 'Hornet SS', price: 16000,
    desc: 'A modern V8 coupe with a scowling black nose band, square tail lamps, four pipes and bold stripes.',
    paint: 3,   // Sunburst Yellow: the colour it leaves the factory in
    stats: { maxSpeed: 71, accel: 22, grip: 7.0, turn: 1.0, brake: 40 },
    shape: 'pony',
  },
  {
    id: 'rally', name: 'Gravel King', price: 19000,
    desc: 'A hot hatch in gravel trim: swollen arches, a pod of spotlights, roof scoop and mud flaps. All-wheel drive; barely slows down on grass and gravel.',
    paint: 7,   // Pearl White: the colour it leaves the factory in
    stats: { maxSpeed: 66, accel: 22, grip: 8.0, turn: 1.08, brake: 40, offroad: 0.88 },
    shape: 'rally',
  },
  {
    id: 'groupb', name: 'Group B Legend', price: 22000,
    desc: 'An 80s rally monster made of right angles: box arches, a shovel of a front spoiler and a wing you could sit on. All-wheel drive.',
    paint: 13,   // Desert Sand: the colour it leaves the factory in
    stats: { maxSpeed: 69, accel: 24, grip: 7.8, turn: 1.1, brake: 40, offroad: 0.84 },
    shape: 'groupb',
  },
  {
    id: 'mamba', name: 'Mamba GTS', price: 24000,
    desc: 'A front-engine V10: the bonnet never ends, the pipes run along the sills and the stripes go right over the top. Brutal, and a handful.',
    paint: 1,   // Electric Blue: the colour it leaves the factory in
    stats: { maxSpeed: 75, accel: 25, grip: 7.6, turn: 1.0, brake: 42 },
    shape: 'mamba',
  },
  {
    id: 'super', name: 'Vortex S9', price: 26000,
    desc: 'A mid-engine V10 wedge with Y-shaped lights, deep side intakes and a floating rear wing. Sharp, balanced, and very fast.',
    paint: 14,   // Acid Lime: the colour it leaves the factory in
    stats: { maxSpeed: 76, accel: 24, grip: 8.4, turn: 1.08, brake: 44 },
    shape: 'super',
  },
  {
    id: 'kaze', name: 'Kaze R1', price: 30000,
    desc: 'A light mid-engine coupe with a black glass canopy, blade wheels and one tail lamp from side to side. Precise and easy to drive fast.',
    paint: 10,   // Racing Red: the colour it leaves the factory in
    stats: { maxSpeed: 74, accel: 22, grip: 8.4, turn: 1.12, brake: 44 },
    shape: 'kaze',
  },
  {
    id: 'fiamma', name: 'Fiamma V12', price: 40000,
    desc: 'A mid-engine V12 all in curves: lamps on top of the wings, gold wheels and a wing that grows out of the bodywork.',
    paint: 15,   // Deep Violet: the colour it leaves the factory in
    stats: { maxSpeed: 79, accel: 25, grip: 8.5, turn: 1.08, brake: 45 },
    shape: 'v12',
  },
  {
    id: 'centro', name: 'Centro GT', price: 50000,
    desc: 'A teardrop hypercar with the driver in the middle, a snorkel on the roof and hoops of light at the back. The fastest thing with number plates.',
    paint: 11,   // Silver: the colour it leaves the factory in
    stats: { maxSpeed: 85, accel: 26, grip: 9.0, turn: 1.12, brake: 47 },
    shape: 'centro',
  },
  {
    id: 'formula', name: 'Turbo F1', price: 60000,
    desc: 'A ground-effect single-seater with halo, covered wheels and four-element front wing. The fastest thing on four wheels.',
    paint: 6,   // Cyan Rush: the colour it leaves the factory in
    stats: { maxSpeed: 90, accel: 27, grip: 9.8, turn: 1.18, brake: 52 },
    shape: 'formula',
  },
];

/**
 * Cars that left the roster, with the car a save that owned one is given instead and the
 * price refunded when it already owns that one (see career.loadProfile).
 */
export const RETIRED_CARS = {
  hatch: { to: 'raiden', price: 0 },
  gt: { to: 'hornet', price: 14000 },
  proto: { to: 'fiamma', price: 32000 },
  hyper: { to: 'fiamma', price: 48000 },
};

export const UPGRADES = [
  { id: 'engine', name: 'Engine', desc: '+top speed, +acceleration', maxLevel: 5 },
  { id: 'tires', name: 'Tires', desc: '+cornering grip', maxLevel: 5 },
  { id: 'brakes', name: 'Brakes', desc: '+braking power', maxLevel: 5 },
  { id: 'aero', name: 'Aero kit', desc: '+turn-in response, +high-speed stability', maxLevel: 5 },
];

export function upgradeCost(car, upgradeId, currentLevel) {
  const base = 900 + car.price * 0.045;
  return Math.round((base * Math.pow(currentLevel + 1, 1.45)) / 50) * 50;
}

/** Apply upgrade levels to a car's base stats. */
export function effectiveStats(car, levels = {}) {
  const e = levels.engine || 0, t = levels.tires || 0, b = levels.brakes || 0, a = levels.aero || 0;
  const s = car.stats;
  return {
    maxSpeed: s.maxSpeed * (1 + 0.045 * e),
    accel: s.accel * (1 + 0.07 * e),
    grip: s.grip * (1 + 0.06 * t + 0.02 * a),
    turn: s.turn * (1 + 0.035 * a),
    brake: s.brake * (1 + 0.08 * b),
    offroad: s.offroad,
  };
}

/** Paint colours: the player colours for split screen and the garage's paint shop (same order as PAINT_NAMES). */
export const PLAYER_COLORS = [
  0xff5a1f, 0x2f7bff, 0x3ddc84, 0xffd23f, 0xb04cff, 0xff4d9d, 0x00d4ff, 0xffffff,
  0x111111, 0x1e3a8a, 0xb91c1c, 0x9ca3af, 0x1f5a3c, 0xefe6d2, 0x9be22d, 0x6d28d9,
];
/** A respray at the Home Garage (a new car's colour at the dealer is free). */
export const PAINT_COST = 250;
export const PAINT_NAMES = [
  'Turbo Orange', 'Electric Blue', 'Mint Green', 'Sunburst Yellow', 'Ultraviolet', 'Hot Pink', 'Cyan Rush', 'Pearl White',
  'Midnight Black', 'Navy Blue', 'Racing Red', 'Silver', 'Racing Green', 'Desert Sand', 'Acid Lime', 'Deep Violet',
];

export const AI_COLORS = [
  0xc0392b, 0x2980b9, 0x27ae60, 0xf39c12, 0x8e44ad, 0x16a085, 0xd35400, 0x7f8c8d,
  0x2c3e50, 0xe91e63, 0x00bcd4, 0x9e9d24,
];

export const AI_DRIVERS = [
  { name: 'M. Vettore', skill: 1.00 },
  { name: 'K. Raiko', skill: 0.97 },
  { name: 'L. Hamil', skill: 0.99 },
  { name: 'S. Perez-Ortiz', skill: 0.94 },
  { name: 'A. Nakamura', skill: 0.95 },
  { name: 'J. Kowalski', skill: 0.91 },
  { name: 'D. Okafor', skill: 0.93 },
  { name: 'E. Lindqvist', skill: 0.90 },
  { name: 'R. Da Silva', skill: 0.92 },
  { name: 'T. Brennan', skill: 0.88 },
  { name: 'Y. Petrova', skill: 0.89 },
  { name: 'F. Moreau', skill: 0.87 },
];

export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

/** Championships. `bosses`: the crews (takeover.js) whose bosses are on the grid. */
export const SERIES = [
  {
    id: 'rookie', name: 'Rookie Cup', tier: 1,
    desc: 'Three short races against club drivers. Win it to earn your Pro licence.',
    aiCount: 5, aiSkill: 0.72, requires: null, requireRank: 3, level: 1, bosses: ['hedge', 'salt'],
    prize: [3000, 2200, 1600, 1100, 800, 500],
    bonus: 6000,
    events: [
      { track: 'sunrise', laps: 2 },
      { track: 'coastal', laps: 2 },
      { track: 'alpine', laps: 2 },
    ],
  },
  {
    id: 'pro', name: 'Pro Series', tier: 2,
    desc: 'Longer races, sharper opponents, real prize money.',
    aiCount: 7, aiSkill: 0.9, requires: 'rookie', requireRank: 3, level: 5, bosses: ['mud', 'dust', 'cold'],
    prize: [6000, 4400, 3200, 2400, 1800, 1200, 800, 500],
    bonus: 15000,
    events: [
      { track: 'desert', laps: 3 },
      { track: 'monza', laps: 2 },
      { track: 'neon', laps: 3 },
      { track: 'interlagos', laps: 2 },
      { track: 'coastal', laps: 3 },
    ],
  },
  {
    id: 'gp', name: 'Grand Prix Championship', tier: 3,
    desc: 'The world championship. Nine elite drivers, six circuits, no mercy.',
    aiCount: 9, aiSkill: 1.0, requires: 'pro', requireRank: 2, level: 8, bosses: ['mud', 'dust', 'cold', 'night'],
    prize: [14000, 10000, 7500, 5500, 4000, 3000, 2200, 1500, 1000, 600],
    bonus: 40000,
    events: [
      { track: 'silverstone', laps: 3 },
      { track: 'alpine', laps: 4 },
      { track: 'monza', laps: 3 },
      { track: 'spa', laps: 3 },
      { track: 'interlagos', laps: 3 },
      { track: 'neon', laps: 4 },
    ],
  },
  {
    id: 'legends', name: 'Legends Endurance', tier: 4,
    desc: 'Long-distance showdown for champions only. Everything you own, on the line.',
    aiCount: 11, aiSkill: 1.06, requires: 'gp', requireRank: 1, level: 12, bosses: ['hedge', 'salt', 'mud', 'dust', 'cold', 'night'],
    prize: [30000, 20000, 14000, 10000, 8000, 6000, 4500, 3500, 2500, 2000, 1500, 1000],
    bonus: 100000,
    events: [
      { track: 'spa', laps: 5 },
      { track: 'silverstone', laps: 5 },
      { track: 'monza', laps: 6 },
      { track: 'neon', laps: 6 },
    ],
  },
];

export function getCar(id) { return CARS.find(c => c.id === id) || CARS.find(c => c.id === STARTER); }
export function getSeries(id) { return SERIES.find(s => s.id === id); }
