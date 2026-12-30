// What keeps happening while you drive (see takeover.js for why): a crew driver who wants a duel,
// a cash drop to reach first, a runner to chase down, a pack that hunts you, and the bosses.
// One at a time, every minute or so, and never while you are busy with something else.
import * as THREE from 'three';
import { Car } from './car.js';
import { disposeCarMesh } from './carmodels.js';
import { collideCars } from './crash.js';
import { substeps } from './step.js';
import { fmtDist } from './format.js';
import { Rival, pathAlong } from './rival.js';
import { snapChaseCamera } from './scenekit.js';
import { mulberry32 } from './world.js';
import { CREWS, GROUND, STREET_PRIZE, STREET_XP, BOSS_PRIZE, BOSS_XP, CAUGHT_COST, crewOf, cssColor, drawEmblem } from './takeover.js';

const GAP = { often: [32, 60], sometimes: [100, 170] };   // seconds of driving between two events
const FIRST = 14;                     // ... and before the first one
const clamp = THREE.MathUtils.clamp;
const cr = (n) => `${Math.round(n).toLocaleString()} cr`;

export class StreetLife {
  /** @param {import('./horizon.js').Horizon} hz */
  constructor(hz) {
    this.hz = hz; this.W = hz.world; this.turf = hz.turf;
    this.count = 0;
    this.rivals = [];         // crew cars with a driver of their own: { car, crew, name, tag, ... }
    this.job = null;          // what is going on: { kind, crew, phase, t, ... }
    this.card = null;         // what the display shows about it
    this.offer = null;        // the prompt for a duel or a boss
    this.wait = FIRST;
    this.last = null;
    this.emblems = {};
    this.env = { track: hz.world, live: true };
    this.spots = {};          // where each boss waits, and the finish of their race
    this._buildProps();
  }

  // ------------------------------------------------------------ Things in the world
  _buildProps() {
    const g = this.props = new THREE.Group();
    // the finish: an arch over the road and a beam you can see from afar
    const glow = this.finishMat = new THREE.MeshStandardMaterial({ color: 0x111318, emissive: 0xffffff, emissiveIntensity: 1.1, roughness: 0.5 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x15181f, roughness: 0.6 });
    const finish = this.finish = new THREE.Group();
    for (const s of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(1.1, 7, 1.1), dark); leg.position.set(s, 3.5, 0); leg.userData.leg = s; finish.add(leg);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.34, 6.4, 1.16), glow); strip.position.set(s, 3.4, 0); strip.userData.leg = s; finish.add(strip);
    }
    this.finishBar = new THREE.Mesh(new THREE.BoxGeometry(1, 1.5, 0.9), new THREE.MeshStandardMaterial({ map: finishTexture(), roughness: 0.6 }));
    this.finishBar.position.y = 7.2; finish.add(this.finishBar);
    this.beamMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const beamGeo = new THREE.CylinderGeometry(1, 1.8, 130, 12, 1, true);
    const beam = () => { const b = new THREE.Mesh(beamGeo, this.beamMat); b.position.y = 65; return b; };
    finish.add(beam());
    // the cash drop: a strapped crate that turns slowly under its own beam
    const crate = this.crate = new THREE.Group(), box = this.crateBox = new THREE.Group();
    box.add(new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.2, 1.5), new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.5, metalness: 0.4 })));
    const gold = new THREE.MeshStandardMaterial({ color: 0xffc93d, emissive: 0xffb01f, emissiveIntensity: 0.9, roughness: 0.4 });
    for (const [w, h, d] of [[1.56, 0.16, 1.56], [0.2, 1.26, 1.56], [1.56, 1.26, 0.2]]) box.add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), gold));
    box.position.y = 1.3; crate.add(box, beam());
    finish.visible = crate.visible = false;
    g.add(finish, crate);
    this.hz.scene.add(g);
  }

  _emblem(crew) {
    if (!this.emblems[crew.id]) {
      const c = document.createElement('canvas'); c.width = c.height = 128;
      const x = c.getContext('2d');
      x.fillStyle = cssColor(crew.color); x.beginPath(); x.arc(64, 54, 50, 0, 7); x.fill();
      x.beginPath(); x.moveTo(46, 96); x.lineTo(82, 96); x.lineTo(64, 126); x.fill();
      drawEmblem(x, crew.id, 64, 54, 30, '#12151c');
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      this.emblems[crew.id] = new THREE.SpriteMaterial({ map: t, depthWrite: false, fog: false, toneMapped: false });
    }
    return this.emblems[crew.id];
  }

  // ------------------------------------------------------------ Crew cars
  /** Put a crew car on the road at a sample, facing along `dir`. Its performance follows yours, so a race is close in any car. */
  _spawn(crew, o) {
    const hz = this.hz, mine = hz.car.stats, s = this.W.samples[o.idx];
    const stats = { ...mine, maxSpeed: mine.maxSpeed * 1.22, accel: mine.accel * 1.12, offroad: Math.max(mine.offroad || 0.6, 0.75) };
    const car = new Car({ name: o.name, color: crew.color, stats, shape: o.shape, isPlayer: false, quality: hz.quality });
    car.trackIdx = o.idx;
    const lat = o.lat ?? 0, x = o.x ?? s.p.x + s.n.x * lat, z = o.z ?? s.p.z + s.n.z * lat;
    car.place(x, z, o.heading ?? s.heading + (o.dir < 0 ? Math.PI : 0), s.p.y);
    if (o.speed) { car.vf = o.speed; car.vel.set(Math.sin(car.heading) * o.speed, 0, Math.cos(car.heading) * o.speed); }
    const tag = new THREE.Sprite(this._emblem(crew));
    tag.scale.set(1.5, 1.5, 1); tag.position.y = 3; tag.renderOrder = 5;
    car.mesh.add(tag);
    hz.scene.add(car.mesh);
    const r = new Rival({ id: ++this.count, car, crew, name: o.name, side: o.side || 1, top: mine.maxSpeed, tag });
    this.rivals.push(r);
    return r;
  }

  _remove(r) {
    this.hz.scene.remove(r.car.mesh);
    disposeCarMesh(r.car.mesh);
    this.rivals.splice(this.rivals.indexOf(r), 1);
  }

  _name(crew) { return crew.crew[Math.floor(Math.random() * crew.crew.length)]; }
  _shape(crew) { return crew.cars[Math.floor(Math.random() * crew.cars.length)]; }

  /** A road sample `min` to `max` metres from you, ahead (1) or behind (-1), with the direction that heads your way. */
  _spot(min, max, where) {
    const W = this.W, p = this.hz.car.pos, h = this.hz.car.heading, fx = Math.sin(h), fz = Math.cos(h), mine = W.samples[this.hz.car.trackIdx].road;
    const same = [], other = [];
    for (let i = 0; i < W.count; i += 4) {
      const s = W.samples[i], dx = s.p.x - p.x, dz = s.p.z - p.z, d = Math.hypot(dx, dz);
      if (d < min || d > max || (dx * fx + dz * fz) * where < d * 0.55) continue;
      const road = W.roadOf(i);
      if (!road.closed && (s.li < 8 || s.li > road.n - 8)) continue;
      (s.road === mine ? same : other).push(i);
    }
    const list = same.length ? same : other;
    if (!list.length) return null;
    const idx = list[Math.floor(Math.random() * list.length)], t = W.samples[idx].t;
    return { idx, dir: t.x * fx + t.z * fz >= 0 ? 1 : -1 };
  }

  /** Somewhere to race to: `min` to `max` metres by road from a sample, setting off roughly along (fx, fz). */
  _goal(from, min, max, { fx = 0, fz = 0, region = null, rand = Math.random } = {}) {
    const W = this.W, S = W.samples, p = S[from].p;
    let best = null, routes = 0;
    for (let k = 0; k < 6000 && routes < 14; k++) {
      const i = Math.floor(rand() * W.count), s = S[i], d = Math.hypot(s.p.x - p.x, s.p.z - p.z), road = W.roadOf(i);
      if (d < min * 0.45 || d > max || s.jz || s.br || (!road.closed && (s.li < 25 || s.li > road.n - 25))) continue;
      if (region && W.regionAt(s.p.x, s.p.z).id !== region) continue;
      routes++;
      const route = W.route(from, i);
      if (!route || route.length < min || route.length > max) continue;
      const l = route.legs[0], t = S[W.roadWrap(W.roads[l.road], W.roads[l.road].i0 + l.from, true)].t;
      const right = (t.x * fx + t.z * fz) * l.dir;
      if (!best || right > best.right) best = { idx: i, route, right };
      if (right > 0.3) break;
    }
    return best;
  }

  // ------------------------------------------------------------ Bosses
  /** The boss's marker in a region: a quiet stretch of road, always the same one, and a finish across the region. */
  bossMarker(region) {
    if (this.spots[region]) return this.spots[region];
    const W = this.W, crew = crewOf(region), rand = mulberry32(977 + CREWS.indexOf(crew) * 131);
    const range = region === 'city' ? [1500, 2500] : [1900, 3200];
    let pick = null;
    for (let k = 0; k < 4000 && !pick; k++) {
      const i = Math.floor(rand() * W.count), s = W.samples[i], road = W.roadOf(i);
      if (W.regionAt(s.p.x, s.p.z).id !== region || road.kind === 'dirt' || s.jz || s.br || Math.abs(s.slope) > 0.05 || (!road.closed && (s.li < 40 || s.li > road.n - 40))) continue;
      if (W.markers.some((m) => Math.hypot(m.x - s.p.x, m.z - s.p.z) < 120)) continue;
      const goal = this._goal(i, range[0], range[1], { region, rand });
      if (goal) pick = { i, goal };
    }
    const s = W.samples[pick.i], l = pick.goal.route.legs[0], dir = l.dir;
    return (this.spots[region] = { id: `boss-${region}`, kind: 'boss', crew, region, name: crew.boss, idx: pick.i, dir, goal: pick.goal, x: s.p.x, z: s.p.z, y: s.p.y });
  }

  /** The bosses who are out and waiting. */
  bosses() { return CREWS.filter((c) => this.turf.bossOut(c.region)).map((c) => this.bossMarker(c.region)); }

  // ------------------------------------------------------------ Starting things
  get busy() { return !!this.job; }

  /** Start an event of a kind now; false when there is no room for it here. */
  start(kind) {
    const hz = this.hz, W = this.W, car = hz.car, region = W.regionAt(car.pos.x, car.pos.z).id;
    const crew = this.turf.rivalsIn(region), h = car.heading, dirs = { fx: Math.sin(h), fz: Math.cos(h) };
    const from = car.trackIdx;
    if (kind === 'duel') {
      const at = this._spot(60, 110, -1);
      if (!at) return false;
      const r = this._spawn(crew, { ...at, name: this._name(crew), shape: this._shape(crew), speed: Math.min(car.speed + 6, car.stats.maxSpeed), lat: -at.dir * 2.5 });
      this.job = { kind, crew, rival: r, phase: 'approach', t: 0 };
    } else if (kind === 'drop') {
      const goal = this._goal(from, 600, 1300, dirs);
      if (!goal) return false;
      this.job = { kind, crew, phase: 'go', t: 0, limit: goal.route.length / (car.stats.maxSpeed * 0.5) + 8 };
      this._target(goal.idx, 'Cash drop', 0xffc93d, this.crate);
    } else if (kind === 'runner') {
      const at = this._spot(120, 210, 1);
      if (!at) return false;
      const r = this._spawn(crew, { ...at, name: this._name(crew), shape: this._shape(crew), speed: Math.min(20, car.speed), lat: -at.dir * 2.5 });
      if (!this._flee(r)) { this._remove(r); return false; }
      this.job = { kind, crew, rival: r, phase: 'go', t: 0, hold: 0, limit: 90, away: 0 };
    } else if (kind === 'hunted') {
      const n = 2, pack = [];
      for (let k = 0; k < n; k++) {
        const at = this._spot(70 + k * 30, 120 + k * 40, -1);
        if (at) pack.push(this._spawn(crew, { ...at, name: crew.crew[k % crew.crew.length], shape: crew.cars[k % crew.cars.length], speed: car.speed, side: k ? 1 : -1, lat: (k ? 1 : -1) * 2 }));
      }
      if (!pack.length) return false;
      this.job = { kind, crew, pack, phase: 'go', t: 0, free: 0, caught: 0 };
    }
    this.last = kind;
    hz.audio.beep(520, 0.12, 'triangle', 0.2);
    const say = { duel: null, drop: ['CASH DROP', `Get there before the ${crew.name}`], runner: ['RUNNER', `${this.job.rival?.name} of the ${crew.name} has your money. Catch them.`], hunted: ['YOU ARE BEING HUNTED', `Shake off the ${crew.name}`] }[kind];
    if (say) hz.hud.popup(say[0], say[1]);
    return true;
  }

  /** Pick the next thing to happen. */
  _next() {
    const kinds = ['duel', 'duel', 'drop', 'runner', 'hunted'].filter((k) => k !== this.last);
    for (let k = 0; k < 4; k++) if (this.start(kinds[Math.floor(Math.random() * kinds.length)])) return true;
    return false;
  }

  /** Show the finish (or the crate) on the road, and route the GPS there; your own waypoint comes back afterwards. */
  _target(idx, name, color, what) {
    const W = this.W, s = W.samples[idx], hz = this.hz;
    what.visible = true;
    what.position.set(s.p.x, s.p.y, s.p.z); what.rotation.y = s.heading;
    if (what === this.finish) {
      for (const o of what.children) if (o.userData.leg) o.position.x = o.userData.leg * (s.hw + 2.2);
      this.finishBar.scale.x = s.hw * 2 + 5.4;
      this.finishMat.emissive.setHex(color);
    }
    this.beamMat.color.setHex(color);
    if (this.saved === undefined) this.saved = hz.waypoint;
    this.goal = { id: 'street', kind: 'street', name, idx, x: s.p.x, z: s.p.z, y: s.p.y, hw: s.hw };
    hz.setWaypoint(this.goal);
  }

  _untarget() {
    this.finish.visible = this.crate.visible = false;
    this.goal = null;
    if (this.saved !== undefined) { const w = this.saved; this.saved = undefined; this.hz.setWaypoint(w); }
  }

  /** Send a crew car off along the roads, away from here. */
  _flee(r) {
    const h = r.car.heading, goal = this._goal(r.car.trackIdx, 1200, 3200, { fx: Math.sin(h), fz: Math.cos(h) });
    const path = goal && pathAlong(this.W, goal.route);
    if (!path) return false;
    r.follow(path);
    return true;
  }

  /** Enter (or a tap) at the prompt. */
  accept() {
    const o = this.offer;
    if (!o) return;
    this.offer = this.retry = null;
    if (o.boss) { this._grid(o.boss); return; }
    if (o.traffic) {
      // a crew car out for a drive: its driver takes over from the traffic
      const t = o.traffic, T = this.hz.traffic, idx = this.W.nearestIndex(t.pos, this.W.roadWrap(t.road, t.road.i0 + Math.round(t.s), true));
      const r = this._spawn(o.crew, { idx, x: t.pos.x, z: t.pos.z, heading: t.heading, speed: t.speed, name: this._name(o.crew), shape: t.shape });
      T.remove(t);
      this.job = { kind: 'duel', crew: o.crew, rival: r };
    }
    Object.assign(this.job, { phase: 'count', t: 0, n: 4 });
    this.last = 'duel';
  }

  /** The boss race: both cars on the line, engines running. */
  _grid(m) {
    const hz = this.hz, s = this.W.samples[m.idx], heading = s.heading + (m.dir < 0 ? Math.PI : 0);
    this._clear();
    const lane = Math.min(3, s.hw * 0.45), at = (k) => [s.p.x + s.n.x * lane * k, s.p.z + s.n.z * lane * k];
    hz.car.trackIdx = m.idx; hz.car.place(...at(1), heading, s.p.y);
    hz.endDrift(true); hz.zone = null;
    const [x, z] = at(-1);
    const r = this._spawn(m.crew, { idx: m.idx, x, z, heading, name: m.crew.boss, shape: bossShape(m.crew) });
    snapChaseCamera(hz.camera, hz.car, hz.tmp2);
    this.job = { kind: 'duel', boss: m, crew: m.crew, rival: r, phase: 'grid', t: 0, n: 4 };
    hz.hold = true;
    hz.audio.beep(180, 0.5, 'sawtooth', 0.18);
  }

  // ------------------------------------------------------------ Every frame
  update(dt) {
    const hz = this.hz, car = hz.car, others = this.others || (this.others = []);
    others.length = 0;
    others.push(car, ...this.rivals.map((r) => r.car), ...hz.traffic.cars);
    if (this.job) this[`_${this.job.kind}`](dt, this.job);
    else this._idle(dt);
    this._bossCars();
    // drivers whose part is over go their own way, until you no longer see them
    // the badge over a crew car: small beside you, still easy to spot a street away
    const eye = this.hz.camera.position;
    for (const r of this.rivals) {
      const size = Math.min(3.4, Math.max(0.7, r.car.pos.distanceTo(eye) * 0.045));
      r.tag.scale.set(size, size, 1); r.tag.position.y = 1.65 + size * 0.5;
    }
    for (const r of [...this.rivals]) {
      const d = Math.hypot(r.car.pos.x - car.pos.x, r.car.pos.z - car.pos.z);
      if (r.leaving === undefined) continue;
      r.leaving += dt;
      if (d > 330 || (r.leaving > 14 && d > 90) || r.leaving > 40) { this._remove(r); continue; }
      r.drive(dt, others, r.top * 0.62);
    }
    this._physics(dt);
    if (this.crate.visible) this.crateBox.rotation.y += dt * 1.4;
    if (this.taken && (this.taken.t -= dt) <= 0) { const { crew } = this.taken; this.taken = null; hz.onTakeover(crew); }
    if (this.result) { this.result.t -= dt; if (this.result.t <= 0) { this.result = null; if (!this.job) this.card = null; } }
  }

  _physics(dt) {
    if (!this.rivals.length) return;
    const hz = this.hz, steps = substeps(dt), sdt = dt / steps;
    for (let k = 0; k < steps; k++) {
      for (const r of this.rivals) {
        if (r.parked) continue;
        r.car.update(sdt, this.env);
        hz._collideWorld(r.car);
      }
      for (let i = 0; i < this.rivals.length; i++) {
        const a = this.rivals[i].car;
        if (collideCars(hz.car, a)) this.rivals[i].hit = 0.4;
        if (this.rivals[i].parked) { a.vf = a.vr = a.yawRate = 0; a.vel.set(0, 0, 0); a.updateMesh(sdt); continue; }
        for (let j = i + 1; j < this.rivals.length; j++) collideCars(a, this.rivals[j].car);
      }
    }
    for (const r of this.rivals) {
      if (r.hit > 0) r.hit -= dt;
      // hopelessly off its line, and out of your sight: put it back on the road
      if (r.lost > 2.5 && r.path && Math.hypot(r.car.pos.x - hz.car.pos.x, r.car.pos.z - hz.car.pos.z) > 45) {
        const P = r.path, j = Math.min(P.n - 2, r.at + 1), idx = P.idx[j];
        r.car.trackIdx = idx; r.car.place(P.x[j], P.z[j], Math.atan2(P.x[j + 1] - P.x[j], P.z[j + 1] - P.z[j]), this.W.samples[idx].p.y);
        r.lost = 0;
      }
    }
  }

  /** Nothing going on: a crew car near enough to challenge, a boss to face, or time for the next event. */
  _idle(dt) {
    const hz = this.hz, car = hz.car;
    this.offer = null;
    if (this.retry) { if ((this.retry.t -= dt) > 0) this.offer = { boss: this.retry.boss, crew: this.retry.boss.crew, name: this.retry.boss.name, again: true }; else this.retry = null; }
    else for (const m of this.bosses()) if (Math.hypot(car.pos.x - m.x, car.pos.z - m.z) < 16) this.offer = { boss: m, crew: m.crew, name: m.crew.boss };
    if (!this.offer && car.speed > 4) {
      for (const t of hz.traffic.cars) {
        if (!t.crew || t.knock) continue;
        if (Math.hypot(car.pos.x - t.pos.x, car.pos.z - t.pos.z) < 20) { this.offer = { traffic: t, crew: t.crew, name: t.crew.name }; break; }
      }
    }
    const gap = GAP[hz.profile.settings.street];
    if (!gap || hz.prompt || hz.drift || hz.zone || this.offer || car.speed < 7 || ['new', 'event'].includes(hz.prog.guide)) return;
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = this._next() ? gap[0] + Math.random() * (gap[1] - gap[0]) : 6;
  }

  /** A boss who is out waits by their car at the start line. */
  _bossCars() {
    const p = this.hz.car.pos;
    for (const m of this.bosses()) {
      const d = Math.hypot(p.x - m.x, p.z - m.z), there = this.rivals.find((r) => r.parked === m);
      if (!there && d < 420 && !(this.job && this.job.boss)) {
        const s = this.W.samples[m.idx], r = this._spawn(m.crew, { idx: m.idx, dir: m.dir, lat: -(s.hw + 2) * m.dir, name: m.crew.boss, shape: bossShape(m.crew) });
        r.parked = m;
      } else if (there && d > 560) this._remove(there);
    }
  }

  // ------------------------------------------------------------ A duel, or a boss race
  _duel(dt, J) {
    const hz = this.hz, W = this.W, car = hz.car, r = J.rival, others = this.others;
    J.t += dt;
    const d = Math.hypot(r.car.pos.x - car.pos.x, r.car.pos.z - car.pos.z);
    const who = `${r.name} · ${J.crew.name}`;
    if (J.phase === 'approach') {
      this._catchUp(r, dt, d);
      if (d < 26) { Object.assign(J, { phase: 'offer', t: 0 }); hz.audio.beep(392, 0.16, 'square', 0.16); setTimeout(() => hz.audio.beep(392, 0.22, 'square', 0.16), 210); }
      else if (J.t > 45 || d > 700) this._over();
    } else if (J.phase === 'offer') {
      this._catchUp(r, dt, d);
      this.offer = { crew: J.crew, name: r.name };
      this._show(J.crew, who, 'wants to race you', `${Math.ceil(12 - J.t)}`, 1 - J.t / 12);
      if (J.t > 12 || d > 160) { this.offer = null; hz.hud.toast(`${r.name} drives on`); this._over(); }
    } else if (J.phase === 'grid') {
      this._show(J.crew, who, `“${J.crew.dare}”`, '', null);
      if (J.t > 4.2) Object.assign(J, { phase: 'count', t: 0 });
    } else if (J.phase === 'count') {
      if (!J.boss) this._catchUp(r, dt, d);
      this._show(J.crew, who, J.boss ? 'First to the finish takes the region' : 'First to the finish. Any way you like.', '', null);
      const n = 3 - Math.floor(J.t / 0.8);
      if (n !== J.n && n >= 0) { J.n = n; hz.audio.countdown(n); hz.hud.popup(n ? String(n) : 'GO!', n ? '' : 'Follow the purple route'); }
      if (!J.goal) {
        const h = car.heading;
        J.goal = J.boss ? J.boss.goal : this._goal(car.trackIdx, 900, 1700, { fx: Math.sin(h), fz: Math.cos(h) }) || this._goal(car.trackIdx, 600, 2600);
        if (!J.goal) return this._over();
      }
      if (n <= 0) {
        hz.hold = false;
        this._target(J.goal.idx, 'Finish', J.crew.color, this.finish);
        r.follow(pathAlong(W, W.route(r.car.trackIdx, J.goal.idx)));
        Object.assign(J, { phase: 'race', t: 0, best: Infinity });
      }
    } else if (J.phase === 'race') {
      const g = this.goal, crow = Math.hypot(car.pos.x - g.x, car.pos.z - g.z);
      const mine = crow < 90 || !hz.route ? crow : Math.max(crow, hz.route.length), theirs = r.left;
      J.best = Math.min(J.best, mine);
      // keep it close: a leader eases off a little, a straggler tries harder
      const lead = mine - theirs, base = J.crew.pace + (J.boss ? 0.02 : 0);
      r.pace = base * (1 - clamp(lead / 650, -0.12, 0.22));
      const there = !r.drive(dt, others) || Math.hypot(r.car.pos.x - g.x, r.car.pos.z - g.z) < g.hw + 5;
      this._show(J.crew, who, `${fmtDist(mine)} to go`, Math.abs(lead) < 4 ? 'level' : lead < 0 ? `ahead ${Math.round(-lead)} m` : `behind ${Math.round(lead)} m`, clamp(0.5 - lead / 300, 0, 1), lead > 0);
      if (crow < g.hw + 7) this._done(true, J);
      else if (there) this._done(false, J, `${r.name} got there first`);
      else if (mine > J.best + 700) this._done(false, J, 'You drove off');
    }
  }

  /** Bring a crew car to you: by road from afar, alongside once it is close. */
  _catchUp(r, dt, d, o) {
    const car = this.hz.car, fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    if (d < (r.path ? 34 : 48)) { r.path = null; r.shadow(dt, car, this.others, o); return; }
    // how far in front of you it is (negative: behind)
    const front = (r.car.pos.x - car.pos.x) * fx + (r.car.pos.z - car.pos.z) * fz;
    r.reroute = (r.reroute || 0) - dt;
    if (!r.path || r.reroute <= 0 || r.left < r.car.speed * 0.9) {
      r.reroute = 1.1;
      // aim well past you, where you are heading: a path that ended at your bumper would have it brake there
      const at = this.W.samples[car.trackIdx], road = this.W.roads[at.road], dir = at.t.x * fx + at.t.z * fz >= 0 ? 1 : -1;
      const past = Math.max(60 + car.speed * 2.4, front + 80);
      const route = this.W.route(r.car.trackIdx, this.W.roadWrap(road, car.trackIdx + dir * Math.round(past / this.W.spacing), true));
      r.follow(route && pathAlong(this.W, route));
    }
    r.pace = o && o.pace || 1.2;
    r.drive(dt, this.others, front > 0 ? Math.max(12, car.speed - 4 - front * 0.12) : Infinity);
  }

  // ------------------------------------------------------------ Cash drop, runner, pack
  _drop(dt, J) {
    const car = this.hz.car, g = this.goal, d = Math.hypot(car.pos.x - g.x, car.pos.z - g.z), left = J.limit - (J.t += dt);
    this._show(J.crew, 'Cash drop', `The ${J.crew.name} are on their way`, `${Math.max(0, left).toFixed(0)} s`, left / J.limit, left < 10);
    if (d < 6.5) this._done(true, J);
    else if (left <= 0) this._done(false, J, `The ${J.crew.name} got there first`);
  }

  _runner(dt, J) {
    const car = this.hz.car, r = J.rival, d = Math.hypot(r.car.pos.x - car.pos.x, r.car.pos.z - car.pos.z);
    J.t += dt;
    r.pace = d > 160 ? 0.68 : d < 30 ? 0.86 : 0.8;
    if (!r.drive(dt, this.others) || r.left < 80) this._flee(r);
    if (r.hit > 0 && !J.bump) { J.hold += 0.34; J.bump = 0.8; }
    J.bump = Math.max(0, (J.bump || 0) - dt);
    J.hold = clamp(J.hold + (d < 21 ? dt / 2.4 : -dt * 0.07), 0, 1);
    J.away = d > 420 ? J.away + dt : 0;
    const left = J.limit - J.t;
    this._show(J.crew, `Runner · ${r.name}`, d < 21 ? 'Stay on them!' : 'Stay on their bumper, or ram them', d < 60 ? `${left.toFixed(0)} s` : fmtDist(d), J.hold, left < 12);
    if (J.hold >= 1) this._done(true, J);
    else if (left <= 0 || J.away > 4) this._done(false, J, `${r.name} got away`);
  }

  _hunted(dt, J) {
    const car = this.hz.car;
    let near = Infinity;
    J.t += dt;
    for (const r of J.pack) {
      const d = Math.hypot(r.car.pos.x - car.pos.x, r.car.pos.z - car.pos.z);
      near = Math.min(near, d);
      // they give up ground once you have shaken them off, and lean on you when they are close
      this._catchUp(r, dt, d, { ram: J.t % 7 < 4.5, back: 2, over: 10, pace: d > 95 ? 0.93 : 1.04 });
    }
    J.free = clamp(J.free + (near > 80 ? dt / 7 : near > 45 ? dt / 16 : dt / 60), 0, 1);
    J.caught = car.speed < 4 && near < 9 ? J.caught + dt : 0;
    this._show(J.crew, 'Hunted', J.caught > 0.5 ? 'They have you boxed in. Move!' : `Lose the ${J.crew.name}`, fmtDist(near), J.free, J.caught > 0.5);
    if (J.free >= 1) this._done(true, J);
    else if (J.caught > 3) this._done(false, J, 'They boxed you in');
  }

  // ------------------------------------------------------------ How it ends
  _done(won, J, why = '') {
    const hz = this.hz, kind = J.kind, crew = J.crew;
    let text = why;
    if (won && J.boss) {
      hz.profile.money += BOSS_PRIZE; hz.profile.stats.earned += BOSS_PRIZE;
      this.turf.win(crew.region);
      hz.addXp(BOSS_XP);
      hz.regionTaken(crew);
      text = `${hz.regionName(crew.region)} is yours`;
      this.taken = { t: 2.6, crew };
    } else if (won) {
      const pay = Math.round(STREET_PRIZE[kind] * (1 + 0.15 * this.turf.owned().length) / 50) * 50;
      hz.profile.money += pay; hz.profile.stats.earned += pay;
      this.turf.take(crew, GROUND[kind]);
      if (kind === 'duel') hz.prog.stats.duels = (hz.prog.stats.duels || 0) + 1;
      hz.addXp(STREET_XP[kind]);
      text = `+${cr(pay)}${this.turf.owns(crew.region) ? '' : ` · +${GROUND[kind]}% of ${hz.regionName(crew.region)}`}`;
    } else if (kind === 'hunted') {
      const lost = Math.min(CAUGHT_COST, hz.profile.money);
      hz.profile.money -= lost;
      text = `${why}${lost ? ` and took ${cr(lost)}` : ''}`;
    }
    const title = J.boss ? (won ? `${crew.boss} is beaten` : `${crew.boss} wins this one`) : won ? { duel: 'Duel won', drop: 'Cash is yours', runner: 'Caught', hunted: 'You lost them' }[kind] : { duel: 'Duel lost', drop: 'Too late', runner: 'They got away', hunted: 'Caught' }[kind];
    if (!won && J.boss) this.retry = { boss: J.boss, t: 16 };
    hz.audio[won ? 'finish' : 'lose']();
    this._show(crew, title, text, '', null, !won, won);
    this.result = { t: 4.5 };
    this._over(true);
    hz.turfCheck();
    hz.saveState();
  }

  /** Pack up: the finish goes, the GPS goes back to your own waypoint, the drivers drive off. */
  _over(keepCard = false) {
    if (!keepCard) this.card = null;
    this.job = null; this.offer = null;
    this.hz.hold = false;
    this._untarget();
    for (const r of [...this.rivals]) if (!r.parked && r.leaving === undefined) { r.leaving = 0; r.pace = 0.7; if (!this._flee(r)) this._remove(r); }
  }

  /** Stop everything at once: the player leaves for a race, a garage or another part of the island. */
  cancel() {
    this._clear();
    this.card = this.result = this.retry = null;
    this.wait = Math.max(this.wait, 10);
  }

  _clear() {
    this.job = null; this.offer = null;
    this.hz.hold = false;
    this._untarget();
    for (const r of [...this.rivals]) this._remove(r);
  }

  _show(crew, title, text, value = '', bar = null, hot = false, good = false) {
    const c = this.card || (this.card = {});
    c.crew = crew; c.title = title; c.text = text; c.value = value; c.bar = bar; c.hot = hot; c.good = good;
  }

  dispose() { this._clear(); for (const m of Object.values(this.emblems)) { m.map.dispose(); m.dispose(); } }
}

const BOSS_SHAPE = { raiden: 'raiden', mamba: 'mamba', rally: 'rally', hornet: 'pony', groupb: 'groupb', kaze: 'kaze' };
const bossShape = (crew) => BOSS_SHAPE[crew.bossCar];

/** Black and white squares with the word on them. */
function finishTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 96;
  const x = c.getContext('2d');
  for (let i = 0; i < 64; i++) for (let j = 0; j < 6; j++) { x.fillStyle = (i + j) % 2 ? '#f4f4f4' : '#15171c'; x.fillRect(i * 16, j * 16, 16, 16); }
  x.fillStyle = '#15171c'; x.fillRect(352, 0, 320, 96);
  x.fillStyle = '#fff'; x.font = 'italic 900 74px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('FINISH', 512, 52);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
