// A crew driver on the island's roads: the same car physics as yours (car.js), steered along a
// route from the world's road graph, or after you. Used by streetlife.js.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const STEP = 3;            // metres between the points of a path

/**
 * A route as an evenly spaced line to drive: the roads' centre lines joined up, with the turns at
 * junctions rounded off. { x, z, hw, curv, idx (nearest road sample), n, step }.
 */
export function pathAlong(world, route) {
  const S = world.samples, raw = [];
  for (const i of world.routeIndices(route, 1)) {
    const p = S[i].p, last = raw[raw.length - 1];
    if (!last || Math.hypot(p.x - S[last].p.x, p.z - S[last].p.z) > 0.4) raw.push(i);
  }
  if (raw.length < 2) return null;
  const X = [], Z = [], I = [];
  let carry = 0;
  for (let k = 0; k < raw.length - 1; k++) {
    const a = S[raw[k]].p, b = S[raw[k + 1]].p, d = Math.hypot(b.x - a.x, b.z - a.z);
    for (; carry < d; carry += STEP) { const u = carry / d; X.push(a.x + (b.x - a.x) * u); Z.push(a.z + (b.z - a.z) * u); I.push(raw[u < 0.5 ? k : k + 1]); }
    carry -= d;
  }
  const end = raw[raw.length - 1];
  X.push(S[end].p.x); Z.push(S[end].p.z); I.push(end);
  const n = X.length;
  // smoothing pulls the line across the inside of a corner by about 4 m: still on the junction
  for (let pass = 0; pass < 10; pass++) for (const A of [X, Z]) {
    let prev = A[0];
    for (let k = 1; k < n - 1; k++) { const c = A[k]; A[k] = (prev + 2 * c + A[k + 1]) / 4; prev = c; }
  }
  const curv = new Float32Array(n), hw = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    hw[k] = S[I[k]].hw;
    if (k < 2 || k > n - 3) continue;
    const h0 = Math.atan2(X[k] - X[k - 2], Z[k] - Z[k - 2]), h1 = Math.atan2(X[k + 2] - X[k], Z[k + 2] - Z[k]);
    curv[k] = wrap(h1 - h0) / (2 * STEP);
  }
  return { x: X, z: Z, hw, curv, idx: I, n, step: STEP };
}

export class Rival {
  /**
   * @param o { car, crew, name, side, top } `side` (-1 left, 1 right): where it draws alongside;
   * `top`: the speed (m/s) `pace` is a share of (the car itself has a little more, to catch up with)
   */
  constructor(o) {
    Object.assign(this, { side: 1, pace: 1, path: null, at: 0, top: o.car.stats.maxSpeed, lane: 0, slow: 0, lost: 0, phase: Math.random() * 100 }, o);
  }

  follow(path) {
    this.path = path; this.at = 0;
    if (!path) return;
    // start at the point nearest the car: a route begins at the road sample beside it
    let bd = Infinity;
    for (let k = 0; k < Math.min(path.n, 30); k++) { const d = this._d2(k); if (d < bd) { bd = d; this.at = k; } }
  }

  _d2(k) { const dx = this.path.x[k] - this.car.pos.x, dz = this.path.z[k] - this.car.pos.z; return dx * dx + dz * dz; }

  /** Metres still to drive along the path. */
  get left() { return this.path ? (this.path.n - 1 - this.at) * this.path.step : 0; }

  /** Room to pass what is ahead: how far to move sideways (right positive) and how much too fast we close in. */
  _avoid(others) {
    const car = this.car, fx = Math.sin(car.heading), fz = Math.cos(car.heading), reach = 14 + car.speed * 1.3;
    let shift = 0, slow = 0, near = reach;
    for (const o of others) {
      if (o === car) continue;
      const dx = o.pos.x - car.pos.x, dz = o.pos.z - car.pos.z, fwd = dx * fx + dz * fz, side = -dx * fz + dz * fx;
      if (fwd < 0 || fwd > near || Math.abs(side) > 3.4) continue;
      near = fwd;
      shift = (side >= 0 ? -1 : 1) * 3.6;
      const along = (o.speed || 0) * Math.cos((o.heading || 0) - car.heading), closing = car.speed - along;
      slow = fwd < 5 + closing * 0.55 && Math.abs(side) < 2 && along > -2 ? closing : 0;
    }
    return { shift, slow };
  }

  /** Point the wheels at a spot and ask for a speed. */
  _steer(tx, tz, speed, slow = 0) {
    const car = this.car, inp = car.input;
    inp.handbrake = false;
    if (car.reverseTimer > 0) { inp.throttle = 0; inp.brake = 1; inp.steer = -this.lastSteer; return; }
    if (car.stuckTimer > 1.4 && speed > 3) { car.reverseTimer = 1; car.stuckTimer = 0; }
    const diff = wrap(Math.atan2(tx - car.pos.x, tz - car.pos.z) - car.heading);
    inp.steer = clamp(-diff * 2.6 + Math.sin(this.phase * 1.7) * 0.02, -1, 1);
    this.lastSteer = inp.steer || 0.5;
    const over = car.speed - speed;
    if (over > 1.2 || slow > 2) { inp.throttle = 0; inp.brake = clamp(over / 10 + slow * 0.05, 0.25, 1); }
    else { inp.throttle = over > 0 ? 0.3 : 1; inp.brake = 0; }
  }

  /** Drive on along the path. `cap`: no faster than this (m/s). Returns false at its end. */
  drive(dt, others, cap = Infinity) {
    const P = this.path, car = this.car;
    this.phase += dt;
    if (car.reverseTimer > 0) car.reverseTimer -= dt;
    if (!P) { this._steer(car.pos.x + Math.sin(car.heading) * 9, car.pos.z + Math.cos(car.heading) * 9, Math.min(cap, 8)); return false; }
    let bd = Infinity, best = this.at;
    for (let k = Math.max(0, this.at - 4); k < Math.min(P.n, this.at + 26); k++) { const d = this._d2(k); if (d < bd) { bd = d; best = k; } }
    this.at = best;
    this.lost = bd > 22 * 22 ? this.lost + dt : 0;
    if (this.at >= P.n - 2) { this._steer(P.x[P.n - 1], P.z[P.n - 1], 0); return false; }
    const v = car.speed, ahead = Math.min(P.n - 1, this.at + Math.round(clamp(6 + v * 0.42, 8, 36) / P.step));
    const { shift, slow } = this._avoid(others);
    const room = Math.max(0, P.hw[ahead] - 1.7);
    // keep a little right of the centre line; hug the inside of a bend (curv > 0 turns left)
    const line = clamp(room * 0.2 - Math.sign(P.curv[ahead]) * Math.min(1, Math.abs(P.curv[ahead]) * 40) * room * 0.45 + shift, -room, room);
    this.lane += (line - this.lane) * Math.min(1, dt * 2.6);
    const j = Math.min(P.n - 1, ahead + 1), i = j - 1, h = Math.atan2(P.x[j] - P.x[i], P.z[j] - P.z[i]);
    // the fastest speed from which every bend ahead can still be braked for
    const grip = car.stats.grip * 2.1 * Math.min(1.1, this.pace), brake = car.stats.brake * 0.55;
    let speed = Math.min(cap, this.top * this.pace);
    for (let k = this.at, m = 0; k < P.n && m < 24 + v * 2.2; k++, m += P.step) {
      const c = Math.abs(P.curv[k]);
      if (c > 0.002) speed = Math.min(speed, Math.sqrt(grip / c + 2 * brake * Math.max(0, m - 4)));
    }
    this._steer(P.x[ahead] - Math.cos(h) * this.lane, P.z[ahead] + Math.sin(h) * this.lane, speed, slow);
    return true;
  }

  /**
   * Stay with another car: draw alongside it, or with `ram` lean on it. Works from about 60 m;
   * further away, follow a path to it.
   */
  shadow(dt, who, others, { ram = false, back = 0, over = 12 } = {}) {
    this.phase += dt;
    const car = this.car, fx = Math.sin(who.heading), fz = Math.cos(who.heading);
    if (car.reverseTimer > 0) car.reverseTimer -= dt;
    const dx = who.pos.x - car.pos.x, dz = who.pos.z - car.pos.z, d = Math.hypot(dx, dz), along = dx * fx + dz * fz;
    const lead = ram ? Math.min(0.5, d / 50) : 0.35, off = ram ? 0 : 3.7 * this.side;
    const tx = who.pos.x + who.vel.x * lead - fz * off + fx * (ram ? 1 : 7), tz = who.pos.z + who.vel.z * lead + fx * off + fz * (ram ? 1 : 7);
    const speed = Math.max(0, who.vf + clamp((along - back) * 0.55, -14, over));
    const { shift, slow } = ram ? { shift: 0, slow: 0 } : this._avoid(others.filter((o) => o !== who));
    this._steer(tx - Math.cos(car.heading) * shift, tz + Math.sin(car.heading) * shift, Math.min(speed, car.stats.maxSpeed), slow);
  }
}
