// Ambient traffic for Free Roam: kinematic cars that follow the road network in
// their lane, slow for corners, queue behind each other and the player, pick a
// turn at junctions and drive round the corner, and come and go out of the player's sight.
import * as THREE from 'three';
import { buildCarLOD, setBrakeLights } from './carmodels.js';
import { mulberry32 } from './world.js';
import { specOf, contact, resolve, applyToCar, carBody } from './crash.js';

/** Highways and main roads have two lanes each way. */
const multiLane = (road) => road.kind === 'highway' || road.kind === 'road';

export const TRAFFIC_SHAPES = ['pony', 'raiden', 'kaze', 'classic', 'muscle', 'raiden', 'pony', 'kaze', 'mamba', 'super'];
const COLORS = [0xd9d9df, 0x2b2e36, 0x8c939e, 0xb52a2a, 0x1f4e9c, 0xe6e6e6, 0x3f3f46, 0x6c8f3a, 0xc27a1a, 0x7a2d6d];
const KIND_SPEED = { highway: 29, road: 22, lane: 17, dirt: 12, street: 13 };
const SPAWN_MIN = 170, SPAWN_MAX = 520, DESPAWN = 640;     // metres from the player, out of sight
const SPAWN_SEEN = 560, DESPAWN_SEEN = 860;                // and in sight, where a car that far off is a few pixels

/** A cubic curve from its four control values, and its derivative. */
const pointOf = (p, t) => { const u = 1 - t; return u * u * u * p[0] + 3 * u * u * t * p[1] + 3 * u * t * t * p[2] + t * t * t * p[3]; };
const slopeOf = (p, t) => { const u = 1 - t; return 3 * (u * u * (p[1] - p[0]) + 2 * u * t * (p[2] - p[1]) + t * t * (p[3] - p[2])); };
/** Where two straight lines { x, z, h } cross: metres ahead along each, { a, b }; null when they run nearly the same way. */
const lanesMeet = (A, B) => {
  const ax = Math.sin(A.h), az = Math.cos(A.h), bx = Math.sin(B.h), bz = Math.cos(B.h), c = ax * bz - az * bx;
  if (Math.abs(c) < 0.3) return null;
  const dx = B.x - A.x, dz = B.z - A.z;
  return { a: (dx * bz - dz * bx) / c, b: (dx * az - dz * ax) / c };
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/** From one heading to another the short way round. */
const turnBy = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

export class Traffic {
  /** @param {import('./horizon.js').Horizon} hz */
  constructor(hz, count) {
    this.hz = hz; this.W = hz.world;
    this.count = count;
    this.cars = [];
    this.group = new THREE.Group();
    hz.scene.add(this.group);
    this.rand = mulberry32(1337);
    this.pool = [];
    this.nearMissCd = 0;
    this.knocks = 0;
    this.tmp = new THREE.Vector3();
    this.fresh = count;       // the first cars may appear anywhere: nobody is looking yet
    this._readRoads();
  }

  /**
   * The road network as the traffic drives it. `ends`: the part of each open road to drive on ([first,
   * last] sample; some streets fold back on themselves in their last few metres, under the junction).
   * `junctions`: per road { li, road, o (sample on that other road), hw, node }, where the cars driving
   * through a node { x, z, cars } are known to each other.
   */
  _readRoads() {
    const W = this.W, nodes = [], S = (road, li) => W.samples[road.i0 + li];
    const fold = (road, li) => { const a = S(road, li - 1).n, b = S(road, li).n; return a.x * b.x + a.z * b.z < 0.85; };
    this.ends = W.roads.map((road) => {
      let first = 1, last = road.n - 2;
      if (!road.closed) for (let k = 1; k < 14; k++) { if (fold(road, k)) first = k + 1; if (fold(road, road.n - k)) last = road.n - k - 2; }
      return [first, last];
    });
    this.junctions = W.roads.map(() => []);
    for (const [i, j] of W.junctionPairs) {
      const p = W.samples[i].p;
      let node = nodes.find((q) => Math.hypot(q.x - p.x, q.z - p.z) < 16);
      if (!node) nodes.push(node = { x: p.x, z: p.z, cars: [] });
      const at = [i, j].map((idx) => {          // the sample nearest to the meeting point on the part that is driven
        const k = W.samples[idx].road, road = W.roads[k], [first, last] = this.ends[k];
        let li = W.samples[idx].li, bd = Infinity;
        if (!road.closed) for (let q = Math.max(first, li - 20); q <= Math.min(last, li + 20); q++) { const e = S(road, q).p, d = Math.hypot(e.x - p.x, e.z - p.z); if (d < bd) { bd = d; li = q; } }
        return { k, road, li };
      });
      for (const [a, b] of [at, [at[1], at[0]]]) {
        const list = this.junctions[a.k];
        if (!list.some((e) => e.node === node && e.road === b.road && Math.abs(e.li - a.li) < 20)) list.push({ li: a.li, road: b.road, o: b.li, hw: b.road.width / 2, node });
      }
    }
  }

  /** Right-hand lane offset (metres along the left normal) for a road and travel direction. */
  laneFor(road, dir, slot = 0) {
    const hw = road.width / 2;
    const k = multiLane(road) ? (slot ? 0.74 : 0.28) : 0.5;
    return -dir * hw * k;
  }

  _spawn() {
    const W = this.W, p = this.hz.car.pos;
    for (let tries = 0; tries < 60; tries++) {
      const idx = Math.floor(this.rand() * W.count);
      const s = W.samples[idx];
      const d = Math.hypot(s.p.x - p.x, s.p.z - p.z);
      const seen = !this.fresh && this.inView(s.p.x, s.p.z);
      if (d < (seen ? SPAWN_SEEN : this.fresh ? 60 : SPAWN_MIN) || d > (seen ? DESPAWN_SEEN - 60 : SPAWN_MAX)) continue;
      if (!seen && !this.fresh && this.hz.car.speed > 12 && this.rand() < 0.6) continue;       // on the move, most of them belong ahead
      const road = W.roadOf(idx);
      if (road.kind === 'dirt' && this.rand() < 0.7) continue;
      if (!road.closed && (s.li < 30 || s.li > road.n - 30)) continue;
      // keep a gap from other traffic
      if (this.cars.some(c => Math.hypot(c.pos.x - s.p.x, c.pos.z - s.p.z) < 25)) continue;
      const dir = this.rand() < 0.5 ? 1 : -1;
      // about one car in six belongs to the crew that wants this region: pull up beside it to challenge its driver
      const crew = this.rand() < 0.17 ? this.hz.turf.rivalsIn(W.regionAt(s.p.x, s.p.z).id, this.rand) : null;
      const spare = this.pool.findIndex((c) => c.crew === crew);
      const car = spare >= 0 ? this.pool.splice(spare, 1)[0] : this._makeCar(crew);
      car.road = road; car.dir = dir; car.s = s.li; car.slot = multiLane(road) && this.rand() < 0.4 ? 1 : 0;
      car.lane = this.laneFor(road, dir, car.slot); car.lat = car.lane;
      car.speed = KIND_SPEED[road.kind] * (0.8 + this.rand() * 0.2); car.cruise = KIND_SPEED[road.kind] * (0.85 + this.rand() * 0.25);
      car.brake = false; car.heading = s.heading + (dir < 0 ? Math.PI : 0); car.knock = car.turn = car.plan = null; car.waited = 0;
      car.mesh.visible = true;
      this._placeMesh(car);
      this.cars.push(car);
      return true;
    }
    return false;
  }

  _makeCar(crew = null) {
    const shape = crew ? crew.cars[Math.floor(this.rand() * crew.cars.length)] : TRAFFIC_SHAPES[Math.floor(this.rand() * TRAFFIC_SHAPES.length)];
    const color = crew ? crew.color : COLORS[Math.floor(this.rand() * COLORS.length)];
    // full detail up close; one draw call per car beyond CAR_LITE_FROM metres (the renderer picks per frame)
    const mesh = buildCarLOD(shape, color, this.hz.quality);
    this.group.add(mesh);
    // traffic carries a driver and a passenger or two
    this.nextId = (this.nextId || 0) + 1;
    return { id: this.nextId, shape, crew, mesh, pos: new THREE.Vector3(), wheels: mesh.userData.wheels, front: mesh.userData.frontWheels, brakeLights: mesh.userData.brakeLights, spin: 0, steer: 0, crash: specOf(shape, 150), knock: null };
  }

  /** Put the first cars on the road (behind the loading screen). */
  fill() { while (this.cars.length < this.count && this._spawn()); }

  /** Take a car out of the traffic: a crew driver joins a race. */
  remove(car) { this._recycle(car); this.cars.splice(this.cars.indexOf(car), 1); }

  _recycle(car) {
    this._release(car);
    car.turn = car.plan = null;
    car.mesh.visible = false;
    this.pool.push(car);
  }

  /** Could the player see a car here? (Hills and houses are not taken into account.) */
  inView(x, z) {
    const v = this.view;
    if (!v) return false;
    const dx = x - v.x, dz = z - v.z;
    return dx * v.fx + dz * v.fz > 0.5 * Math.hypot(dx, dz);
  }

  _look() {
    const cam = this.hz.camera;
    if (!cam) return;
    const f = cam.getWorldDirection(this.tmp), l = Math.hypot(f.x, f.z) || 1;
    this.view = { x: cam.position.x, z: cam.position.z, fx: f.x / l, fz: f.z / l };
  }

  // ------------------------------------------------------------ junctions
  /** Does a road go on past sample `li`, to another junction more than `room` samples away? */
  _leads(road, li, dir, room) {
    return road.closed || this.junctions[this.W.samples[road.i0].road].some((j) => (j.li - li) * dir > room);
  }

  /**
   * What a car will do at the next junction on its road, once it is near:
   * { node, d (metres to its middle), li, clear (from the middle to its edge), way }, where `way` is null
   * to drive straight on, or the road, direction and sample to turn onto. Where its road ends it must turn.
   */
  _plan(car) {
    const W = this.W, road = car.road, sp = W.spacing, L = road.n;
    let j = null, d = 80;
    for (const e of this.junctions[W.samples[road.i0].road]) {
      let ds = (e.li - car.s) * car.dir;
      if (road.closed) ds = ((ds % L) + L) % L;
      if (ds > 0.01 && ds * sp < d) { d = ds * sp; j = e; }
    }
    if (!j) return null;
    const here = W.samples[road.i0 + j.li], other = j.road, clear = j.hw + 4.5;
    const plan = { node: j.node, d, li: j.li, clear, way: null, v: 0, from: 0 };
    const on = this._leads(road, j.li, car.dir, clear / sp + 2);
    if (on && this.rand() < 0.6) return plan;
    const ways = [], slot = multiLane(other) && this.rand() < 0.4 ? 1 : 0, A = this._pose(road, j.li, car.lane, car.dir);
    for (const dir of [1, -1]) {
      // an arc between the two lanes: it starts and ends `leg` metres from where they cross
      const lane = this.laneFor(other, dir, slot), B = this._pose(other, j.o, lane, dir), turn = turnBy(A.h, B.h), bend = Math.abs(turn);
      const meet = lanesMeet(A, B), leg = clamp((turn > 0 ? 9 : 6.5) * Math.tan(Math.min(bend, 2.3) / 2), 5, 14);
      const from = meet ? Math.max(1, leg - meet.a) : clear, late = Math.max(0, from - d);       // (late: already inside the turn, it has to swing wide)
      const reach = Math.max(2, (meet ? leg + meet.b : here.hw + 4.5) + late) / sp;
      if (late > 2 && on) continue;
      if (this._leads(other, j.o, dir, reach + 2) && (bend < 2.7 || !on)) ways.push({ road: other, dir, slot, from, s: other.closed ? (j.o + dir * reach + other.n) % other.n : j.o + dir * reach, bend });
    }
    if (!ways.length) return plan;
    plan.way = ways[Math.floor(this.rand() * ways.length)];
    plan.from = plan.way.from; plan.v = Math.max(4.5, 14 - 6 * plan.way.bend);
    return plan;
  }

  /** Cars take a junction in turns: true once this one may drive in. Two going straight along the same road share it; nobody waits for ever. */
  _enter(car, plan, dt) {
    const turn = !!plan.way, busy = plan.node.cars.some((c) => c !== car && !(c.road === car.road && !turn && !c.turn && !(c.plan && c.plan.way)));
    if (busy && car.waited < 7) { if (car.speed < 1) car.waited += dt; return false; }
    this._release(car);
    car.hold = plan.node; car.waited = 0;
    plan.node.cars.push(car);
    return true;
  }

  _release(car) {
    if (!car.hold) return;
    const c = car.hold.cars, i = c.indexOf(car);
    if (i >= 0) c.splice(i, 1);
    car.hold = null;
  }

  /** Leave the lane on a smooth curve that ends in the lane of `road` at sample `s`, driving `dir`. `li`: where the car's old road meets it. */
  _curve(car, road, dir, s, li, slot = 0) {
    const W = this.W, lane = this.laneFor(road, dir, slot);
    if (!road.closed) { const [first, last] = this.ends[W.samples[road.i0].road]; s = Math.max(first + 1, Math.min(last - 1, s)); }
    const from = W.nearestIndex(car.pos, W.roadWrap(car.road, car.road.i0 + Math.round(car.s), true)), to = W.roadWrap(road, road.i0 + Math.round(s), true);
    const e = this._pose(road, s, lane, dir), P = car.pos, h = car.heading, bend = Math.abs(turnBy(h, e.h)), gap = Math.hypot(e.x - P.x, e.z - P.z);
    const meet = lanesMeet({ x: P.x, z: P.z, h }, e);
    const k = gap * (bend < 0.2 ? 0.34 : Math.min(0.7, (4 / 3) * Math.tan(bend / 4) / (2 * Math.sin(bend / 2))));       // the handles that make an even arc
    const k0 = meet && meet.a > 1 ? Math.min(k, meet.a * 0.8) : k, k1 = meet && meet.b < -1 ? Math.min(k, -meet.b * 0.8) : k;
    const t = car.turn = {
      road, dir, s, slot, lane, li, s0: car.s, t: 0, idx: from, stuck: 0, v: Math.max(3.5, Math.min(13, Math.sqrt(3.4 * gap / Math.max(0.3, 2 * Math.sin(bend / 2))))),
      x: [P.x, P.x + Math.sin(h) * k0, e.x - Math.sin(e.h) * k1, e.x], z: [P.z, P.z + Math.cos(h) * k0, e.z - Math.cos(e.h) * k1, e.z],
    };
    // heights come from the road surface; what the car stands above it at either end is eased from one to the other
    t.up0 = P.y - W.heightAtPos(P, from); t.up1 = e.y - W.heightAtPos(this.tmp.set(e.x, 0, e.z), to);
  }

  /** A car on its curve: through a junction, or back to its lane after a crash. */
  _turning(car, dt) {
    const T = car.turn, W = this.W, fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    let target = Math.min(T.v, this._playerAhead(car, 4 + car.speed));
    for (const o of this.cars) {        // another car right in front
      if (o === car) continue;
      const dx = o.pos.x - car.pos.x, dz = o.pos.z - car.pos.z, ahead = dx * fx + dz * fz;
      if (ahead > 0 && ahead < 7 && Math.abs(dx * fz - dz * fx) < 1.9 && T.stuck < 4) target = 0;
    }
    T.stuck = target === 0 && car.speed < 0.5 ? T.stuck + dt : T.stuck > 4 ? T.stuck : 0;
    this._pace(car, target, dt);
    const [dx, dz] = [slopeOf(T.x, T.t), slopeOf(T.z, T.t)], step = car.speed * dt;
    T.t += step / Math.max(1, Math.hypot(dx, dz));
    if (T.t >= 1) {
      car.road = T.road; car.dir = T.dir; car.s = T.s; car.slot = T.slot; car.lane = car.lat = T.lane;
      car.cruise = KIND_SPEED[T.road.kind] * (0.85 + this.rand() * 0.25);
      car.turn = car.plan = null; car.waited = 0;
      this._release(car);
      this._placeMesh(car);
      this._steer(car, 0);
    } else {
      const was = car.heading, u = T.t, y = car.pos.y;
      car.pos.x = pointOf(T.x, u); car.pos.z = pointOf(T.z, u);
      T.idx = W.nearestIndex(car.pos, T.idx);
      car.pos.y = W.heightAtPos(car.pos, T.idx, y) + T.up0 + (T.up1 - T.up0) * u;
      if (step > 1e-4) {
        car.heading = Math.atan2(slopeOf(T.x, u), slopeOf(T.z, u));
        car.pitch += (-Math.atan((car.pos.y - y) / step) - car.pitch) * Math.min(1, dt * 10);
        this._steer(car, Math.atan(2.6 * turnBy(was, car.heading) / step));
      }
      car.s = T.s0 + (T.li - T.s0) * u;       // for the cars queueing behind it
      car.mesh.position.copy(car.pos);
      car.mesh.rotation.set(car.pitch, car.heading, 0, 'YXZ');
    }
    this._animate(car, dt);
  }

  _steer(car, angle) { for (const w of car.front) w.rotation.y = Math.max(-0.6, Math.min(0.6, angle)); }

  /** Speed up or brake towards `target` m/s. */
  _pace(car, target, dt) {
    const dv = target - car.speed;
    car.speed = Math.max(0, car.speed + Math.max(-9 * dt, Math.min(2.8 * dt, dv)));
    car.brake = dv < -1.5;
  }

  /** Wheels and brake lights. */
  _animate(car, dt) {
    car.spin += (car.speed / 0.36) * dt;
    for (const w of car.wheels) w.rotation.x = car.spin;
    setBrakeLights(car.brakeLights, car.brake);
  }

  /** How fast a car may go with the player's car straight in front of it, whichever road that is on (m/s; Infinity when clear). */
  _playerAhead(car, range) {
    const p = this.hz.car, dx = p.pos.x - car.pos.x, dz = p.pos.z - car.pos.z, fx = Math.sin(car.heading), fz = Math.cos(car.heading), ahead = dx * fx + dz * fz;
    if (ahead < 0 || ahead > range || Math.abs(dx * fz - dz * fx) > 2.2 || Math.abs(p.pos.y - car.pos.y) > 3) return Infinity;
    return ahead < 7 ? 0 : Math.max(0, p.vel.x * fx + p.vel.z * fz) + (ahead - 7) * 0.5;
  }

  /** Where a car stands on a road: { x, y, z, h (heading), slope } at sample `s`, `lat` metres left of its middle. */
  _pose(road, s, lat, dir) {
    const W = this.W, N = road.n;
    const f = road.closed ? ((s % N) + N) % N : Math.max(0, Math.min(N - 1, s));
    const i0 = Math.floor(f), u = f - i0;
    const a = W.samples[road.i0 + i0], b = W.samples[W.roadWrap(road, road.i0 + i0 + 1, true)];
    const ta = W.surfaceAt(a, lat) - a.p.y, tilt = ta + (W.surfaceAt(b, lat) - b.p.y - ta) * u;   // junctions: lie on the major road
    const turn = Math.atan2(a.t.x * b.t.z - a.t.z * b.t.x, a.t.x * b.t.x + a.t.z * b.t.z);
    return {
      x: a.p.x + (b.p.x - a.p.x) * u + (a.n.x + (b.n.x - a.n.x) * u) * lat, z: a.p.z + (b.p.z - a.p.z) * u + (a.n.z + (b.n.z - a.n.z) * u) * lat,
      y: a.p.y + (b.p.y - a.p.y) * u + tilt + road.yOff + 0.02, h: Math.atan2(a.t.x, a.t.z) - turn * u + (dir < 0 ? Math.PI : 0), slope: (a.slope + (b.slope - a.slope) * u) * dir,
    };
  }

  /** Put a car in its lane: position and heading from its road parameter and lateral offset. */
  _placeMesh(car, dt = Infinity) {
    const p = this._pose(car.road, car.s, car.lat, car.dir);
    car.pos.set(p.x, p.y, p.z);
    car.heading += turnBy(car.heading, p.h) * (1 - Math.exp(-dt * 12)); car.pitch = -Math.atan(p.slope);
    car.mesh.position.copy(car.pos);
    car.mesh.rotation.set(car.pitch, car.heading, 0, 'YXZ');
  }

  update(dt) {
    const W = this.W, player = this.hz.car;
    const pp = player.pos;
    // population: cars come and go out of sight, or so far off that they are a dot. After a jump across the map the roads fill up at once.
    this._look();
    const at = this.at || (this.at = { x: pp.x, z: pp.z }), jumped = Math.hypot(pp.x - at.x, pp.z - at.z) > 60;
    at.x = pp.x; at.z = pp.z;
    if (jumped) this.fresh = this.count;
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i], d = Math.hypot(c.pos.x - pp.x, c.pos.z - pp.z);
      if (d > (this.inView(c.pos.x, c.pos.z) ? DESPAWN_SEEN : DESPAWN)) { this._recycle(c); this.cars.splice(i, 1); }
    }
    let spawnBudget = this.fresh ? this.count : 2;
    while (this.cars.length < this.count && spawnBudget-- > 0) if (!this._spawn()) break;
    this.fresh = 0;

    const playerRoad = W.roadOf(player.trackIdx);
    const playerLat = W.lateral(pp, player.trackIdx);
    const playerLi = W.samples[player.trackIdx].li;
    const playerOnRoad = Math.abs(playerLat) < W.samples[player.trackIdx].hw + 1.5;

    for (let i = this.cars.length - 1; i >= 0; i--) {
      const car = this.cars[i];
      if (car.knock) { this._knocked(car, dt); continue; }
      if (car.turn) { this._turning(car, dt); continue; }
      const road = car.road, N = road.n, sp = W.spacing;
      // target speed: cruise, limited by curvature ahead
      let target = car.cruise;
      const lookM = 12 + car.speed * 2.2;
      let maxCurv = 0;
      for (let m = 4; m < lookM; m += 8) {
        const idx = W.roadWrap(road, road.i0 + Math.round(car.s) + car.dir * Math.round(m / sp), true);
        maxCurv = Math.max(maxCurv, Math.abs(W.samples[idx].curv));
      }
      if (maxCurv > 1e-4) target = Math.min(target, Math.sqrt(3.2 / maxCurv));
      // queue behind traffic in the same lane and direction
      for (const o of this.cars) {
        if (o === car || o.road !== road || o.dir !== car.dir || Math.abs(o.lane - car.lane) > 2) continue;
        let ds = (o.s - car.s) * car.dir * sp;
        if (road.closed) { const L = N * sp; ds = ((ds % L) + L) % L; }
        if (ds > 0 && ds < 45) {
          const gap = 7 + car.speed * 0.9;
          if (ds < gap) target = Math.min(target, ds < 6 ? 0 : o.speed * 0.9);
          else target = Math.min(target, o.speed + (ds - gap) * 0.3);
        }
      }
      // the player ahead in our lane
      if (playerOnRoad && playerRoad === road && Math.abs(playerLat - car.lat) < 2.6) {
        let ds = (playerLi - car.s) * car.dir * sp;
        if (road.closed) { const L = N * sp; ds = ((ds % L) + L) % L; }
        if (ds > 0 && ds < 40) {
          const along = player.vel.x * Math.sin(car.heading) + player.vel.z * Math.cos(car.heading);
          target = Math.min(target, ds < 9 ? 0 : Math.max(0, along) + (ds - 9) * 0.4);
        }
      }
      target = Math.min(target, this._playerAhead(car, 6 + car.speed * 0.9));
      // the junction ahead: slow down for a turn, and wait at its edge until it is free
      const plan = car.plan || (car.plan = this._plan(car));
      if (plan) {
        if (plan.way) target = Math.min(target, Math.sqrt(plan.v * plan.v + 5 * Math.max(0, plan.d - plan.from)));
        const line = plan.d - plan.clear;
        if (car.hold !== plan.node && line < 10 + car.speed * 1.6 && !this._enter(car, plan, dt)) target = Math.min(target, Math.sqrt(7 * Math.max(0, line - 1)));
      }
      this._pace(car, target, dt);
      // lane change easing
      car.lat += Math.max(-3 * dt, Math.min(3 * dt, car.lane - car.lat));
      // advance; a turn leaves the lane on a curve, and so does a road that simply stops
      const step = car.speed * dt;
      car.s += (car.dir * step) / sp;
      if (plan) {
        plan.d -= step;
        if (plan.way && plan.d <= plan.from) { this._curve(car, plan.way.road, plan.way.dir, plan.way.s, plan.li, plan.way.slot); this._animate(car, dt); continue; }
        if (plan.d < -plan.clear) { this._release(car); car.plan = null; }
      }
      const [first, last] = this.ends[W.samples[road.i0].road];
      if (!road.closed && (car.dir < 0 ? car.s < first : car.s > last)) { car.s = Math.max(first, Math.min(last, car.s)); this._curve(car, road, -car.dir, car.s - car.dir * 3, car.s); continue; }
      this._placeMesh(car, dt);
      this._animate(car, dt);
    }
    this._collidePlayer(dt);
    this._collideKnocked();
  }

  /** A car sliding out of control hits the traffic around it: pile-ups. */
  _collideKnocked() {
    for (const a of this.cars) {
      if (!a.knock) continue;
      for (const b of this.cars) {
        if (b === a || (b.knock && b.knockId < a.knockId)) continue;
        const A = this._body(a), B = this._body(b);
        const hit = contact(A, B);
        if (!hit) continue;
        const r = resolve(A, B, hit);
        a.pos.x = A.x; a.pos.z = A.z;
        if (!r) { b.pos.x = B.x; b.pos.z = B.z; continue; }
        Object.assign(a.knock, { vx: A.vx, vz: A.vz, w: A.w, rest: 0 });
        this._knock(b, B, r);
      }
    }
  }

  /**
   * The player and traffic crash as rigid bodies (crash.js): both cars' mass, where they
   * touch and how fast they close decide the new speeds and spins. A traffic car that is
   * hit stops driving its lane and slides free (knocked) until it comes to rest, then
   * pulls back into traffic. Close passes without a touch give near-miss XP.
   */
  _collidePlayer(dt) {
    this.nearMissCd -= dt;
    this._collideDriver(this.hz.car, true);
    for (const r of this.hz.street.rivals) if (!r.parked) this._collideDriver(r.car, false);
  }

  _collideDriver(player, you) {
    for (const c of this.cars) {
      const dx = player.pos.x - c.pos.x, dz = player.pos.z - c.pos.z;
      if (dx * dx + dz * dz > 6 * 6 || Math.abs(player.pos.y - c.pos.y) > 2.5) continue;      // (or one on a bridge, the other in the river below)
      const P = carBody(player), T = this._body(c);
      const hit = contact(P, T);
      if (hit) {
        const r = resolve(P, T, hit);
        player.pos.x = P.x; player.pos.z = P.z;
        if (!r) continue;
        applyToCar(player, P, r.dvA, r.dwA);
        this._knock(c, T, r);
      } else if (you && this.nearMissCd <= 0 && player.speed > 18 && !c.knock && Math.hypot(dx, dz) < 4.2) {
        const rel = Math.hypot(player.vel.x - Math.sin(c.heading) * c.speed, player.vel.z - Math.cos(c.heading) * c.speed);
        if (rel > 12) { this.nearMissCd = 1.5; this.hz.nearMiss(); }
      }
    }
  }

  /** A traffic car as a crash body: driving its lane, or sliding free after a hit. */
  _body(c) {
    const k = c.knock, S = c.crash;
    return { x: c.pos.x, z: c.pos.z, h: c.heading, vx: k ? k.vx : Math.sin(c.heading) * c.speed, vz: k ? k.vz : Math.cos(c.heading) * c.speed, w: k ? k.w : 0, m: S.m, I: S.I, hl: S.hl, hw: S.hw };
  }

  _knock(c, T, r) {
    c.pos.x = T.x; c.pos.z = T.z;
    if (c.knock) { Object.assign(c.knock, { vx: T.vx, vz: T.vz, w: T.w, rest: 0 }); return; }
    // a nudge at parking speed: it just brakes; anything harder knocks it out of its lane
    if (r.dvB < 1.2 && r.dwB < 0.3) { c.speed = Math.max(0, T.vx * Math.sin(c.heading) + T.vz * Math.cos(c.heading)); return; }
    c.knock = { vx: T.vx, vz: T.vz, w: T.w, rest: 0, idx: c.turn ? c.turn.idx : this.W.roadWrap(c.road, c.road.i0 + Math.round(c.s), true) };
    this._release(c); c.turn = c.plan = null;
    c.knockId = ++this.knocks;
    c.speed = 0; c.brake = true;
    setBrakeLights(c.brakeLights, true);
  }

  /**
   * A knocked car slides on its tyres: its velocity splits into rolling (along the nose,
   * slowed by the driver braking, ~6 m/s²) and sideways scrub (tyres sliding, ~8 m/s²),
   * while yaw friction bleeds off the spin. Once it has been at rest for a moment it
   * rejoins the nearest lane, facing whichever way it ended up pointing.
   */
  _knocked(car, dt) {
    const W = this.W, k = car.knock;
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    let vf = k.vx * fx + k.vz * fz, vr = k.vx * -fz + k.vz * fx;
    vf -= Math.sign(vf) * Math.min(Math.abs(vf), 6 * dt);
    vr -= Math.sign(vr) * Math.min(Math.abs(vr), 8 * dt);
    k.vx = fx * vf - fz * vr; k.vz = fz * vf + fx * vr;
    k.w -= Math.sign(k.w) * Math.min(Math.abs(k.w), (1.6 + 0.6 * Math.abs(k.w)) * dt);
    car.pos.x += k.vx * dt; car.pos.z += k.vz * dt;
    car.heading -= k.w * dt;
    k.idx = W.nearestIndex(car.pos, k.idx);
    car.pos.y = W.heightAtPos(car.pos, k.idx, car.pos.y) + 0.12;
    car.mesh.position.copy(car.pos);
    car.mesh.rotation.set(0, car.heading, 0, 'YXZ');
    car.spin += (vf / 0.36) * dt;
    for (const w of car.wheels) w.rotation.x = car.spin;
    const still = Math.hypot(k.vx, k.vz) < 0.4 && Math.abs(k.w) < 0.15;
    k.rest = still ? k.rest + dt : 0;
    if (k.rest < 1.6) return;
    // back into traffic on the nearest road, in the lane for the way it is facing: it drives there
    const s = W.samples[k.idx], road = W.roadOf(k.idx), off = Math.abs(W.lateral(car.pos, k.idx));
    let dir = (fx * s.t.x + fz * s.t.z) >= 0 ? 1 : -1;
    const reach = Math.max(9, off * 0.6);
    if (!this._leads(road, s.li, dir, reach)) dir = -dir;
    car.road = road; car.dir = dir; car.s = s.li; car.speed = 0; car.knock = null;
    this._curve(car, road, dir, road.closed ? (s.li + dir * reach + road.n) % road.n : s.li + dir * reach, s.li);
  }
}
