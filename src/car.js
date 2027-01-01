import * as THREE from 'three';
import { buildCarMesh, buildCarLOD, setBrakeLights } from './carmodels.js';

const WHEEL_R = 0.36;
const WHEELBASE = 2.6;
const clamp = THREE.MathUtils.clamp;

/** Slide-regime tyre tuning (see Car.update). Forces are accelerations as fractions of grip lateral-g. */
const DRIFT = {
  muF: 0.55,      // front axle lateral limit
  peakF: 0.2,     // front slip angle (rad) at which it saturates
  rearHb: 0.2,    // rear axle limit with the handbrake on
  rearOff: 0.5,   // rear limit while sliding, throttle off
  rearOn: 0.36,   // rear limit while sliding, full throttle (power-over holds the drift)
  peakR: 0.1,     // rear slip angle (rad) at which it saturates
  bite: 4,        // how fast the rear bites again past `biteAt` rad of rear slip (self-limits the angle)
  biteAt: 0.35,
  yawDamp: 1.2,   // yaw-rate damping (1/s)
  align: 1,       // restoring yaw toward the velocity direction (rad/s^2 per rad of slip)
  assist: 0.7,    // counter-steer assist: fraction of the front slip the fronts follow by themselves
  hold: 5,        // while a drift is held: pull toward the target drift angle (rad/s^2 per rad)
};

/**
 * Off the road in the open world (see Car._ride). The body floats on springs over the ground
 * under the four wheels, so dips and crests are soaked up, and a fast crest throws the car clear.
 */
const RIDE = {
  gravity: 16,          // m/s^2, for the springs and in the air: a little heavier than life, so jumps stay short
  spring: 150, damp: 11,
  dip: 0.11,            // how far the body can sink before the springs bottom out (m)
  light: 0.3,           // this far above its rest height the car has left the ground (m)
  rise: 7,              // fastest take-off (m/s, upwards)
  turn: 170, turnDamp: 17,   // how the body follows the tilt of the ground (1/s^2, 1/s)
  track: 0.8,           // half the distance between left and right wheels (m)
  hold: 0.65,           // a standing car stays put on slopes up to this (rise over run)
};
const mix = (a, b, k) => a + (b - a) * k;
const spot = new THREE.Vector3();

export class Car {
  /**
   * @param {object} o
   * @param {string} o.name
   * @param {number} o.color
   * @param {object} o.stats   effective stats {maxSpeed, accel, grip, turn, brake}
   * @param {string} o.shape   model id from carmodels.js (e.g. 'classic', 'super', 'formula')
   * @param {boolean} o.isPlayer
   * @param {number} o.playerIndex
   * @param {string} [o.quality] 'high' | 'low' mesh detail
   */
  constructor(o) {
    this.name = o.name;
    this.color = o.color;
    this.stats = o.stats;
    this.shape = o.shape || 'classic';
    this.isPlayer = !!o.isPlayer;
    this.playerIndex = o.playerIndex ?? -1;
    this.aiSkill = o.aiSkill ?? 1;

    this.pos = new THREE.Vector3();
    this.heading = 0;
    this.vel = new THREE.Vector3();
    this.vf = 0; // forward speed
    this.vr = 0; // lateral speed (positive = sliding right)
    this.yawRate = 0;
    this.pitch = 0;         // the car's tilt with the ground (radians, nose-down positive)
    this.roll = 0;          // and sideways (radians, left side up positive)
    this.climb = 0;         // slope of the ground ahead (rise over run, uphill positive)
    this.rough = 0;         // 0 on a road .. 1 off it (eased; open world only)
    this.air = false;       // all four wheels off the ground
    this.airTime = 0;       // seconds of the current jump, or the last one
    this.landed = 0;        // how hard the wheels hit the ground this frame (m/s; for the camera and sound)
    this.lift = 0;          // body above its rest height over the ground (m)
    this.vy = 0;
    this.wade = 0;          // standing in a river: 0 dry .. 1 up to the door sills (set by horizon.js)
    this.groundY = null;    // the ground's height under the car a step ago
    this.pitchRate = this.rollRate = 0;
    this.wheelY = new Float32Array(4);   // ground under the wheels: front left, front right, rear left, rear right
    this.latAccel = 0;      // smoothed lateral acceleration (for body roll)
    this.longAccel = 0;     // smoothed longitudinal acceleration (for pitch)
    this.steer = 0;          // smoothed steering [-1,1]
    this.input = { throttle: 0, brake: 0, steer: 0, handbrake: false };
    this.offroad = false;
    this.drifting = false;
    this.slide = 0;          // 0 = tyres gripping, 1 = rear axle sliding (drift state)
    this.wallHit = 0;        // impulse magnitude this frame (for fx/audio)
    this.carHit = 0;         // change of speed (m/s) from the last car-to-car hit (see crash.js)
    this.spinTime = 0;       // seconds the rear stays loose after a hard or off-centre hit
    this.autopilot = false;  // finished players cruise under AI control

    // race bookkeeping
    this.trackIdx = 0;
    this.progress = 0;       // continuous, in samples, grows with laps
    this.lap = 0;
    this.nextSector = 1;
    this.lapStart = 0;
    this.lapTimes = [];
    this.bestLap = Infinity;
    this.finished = false;
    this.finishTime = 0;
    this.wrongWay = false;
    this.stuckTimer = 0;
    this.reverseTimer = 0;
    this.rank = 1;

    this.wheelSpin = 0;
    // the player's camera is always close: full detail; AI cars go one-piece when far away
    this.mesh = o.isPlayer ? buildCarMesh(this.shape, this.color, o.quality, { shadowProxy: true }) : buildCarLOD(this.shape, this.color, o.quality, { liteShadow: true });
    this.wheels = this.mesh.userData.wheels;
    this.frontWheels = this.mesh.userData.frontWheels;
    this.body = this.mesh.userData.body;
    this.brakeLights = this.mesh.userData.brakeLights;
    this.mesh.userData.car = this;
  }

  place(x, z, heading, y = 0) {
    this.pos.set(x, y + 0.12, z);
    this.heading = heading;
    this.pitch = this.roll = this.climb = this.pitchRate = this.rollRate = 0;
    this.lift = this.vy = this.rough = 0; this.air = false; this.groundY = null;
    this.vf = this.vr = 0;
    this.yawRate = 0; this.latAccel = 0; this.longAccel = 0;
    this.slide = 0; this.drifting = false; this.spinTime = 0;
    this.vel.set(0, 0, 0);
    this.updateMesh();
  }

  get speed() { return Math.abs(this.vf); }
  get forward() { return new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading)); }

  /** Advance physics by dt seconds. `env` = { track, live } */
  update(dt, env) {
    const { track } = env;
    const s = this.stats;
    const inp = this.input;
    if (!env.live) { inp.throttle = 0; inp.brake = 0; inp.steer = 0; inp.handbrake = false; }

    // Smooth steering: quick to apply, quicker to release, and gentler at speed
    const target = clamp(inp.steer, -1, 1);
    const rate = Math.abs(target) > Math.abs(this.steer) ? 6 : 10;
    this.steer += clamp(target - this.steer, -rate * dt, rate * dt);

    // Track relation
    this.trackIdx = track.nearestIndex(this.pos, this.trackIdx);
    const lat = track.lateral(this.pos, this.trackIdx);
    const wild = !!track.groundAt;        // the open world; a circuit has only a strip of verge inside its barriers
    this.offroad = wild ? track.offRoad(this.pos, this.trackIdx) : Math.abs(lat) > track.samples[this.trackIdx].hw + 0.6;
    this.rough = wild ? this.rough + ((this.offroad ? 1 : 0) - this.rough) * Math.min(1, dt * 8) : 0;
    const rough = this.rough, hold = this.air ? 0 : 1;      // in the air nothing but the air touches the car
    const throttle = inp.throttle * hold, brake = inp.brake * hold;

    const prevVf = this.vf;

    // ---- Longitudinal ----------------------------------------------------
    const offroadK = s.offroad ?? 0.6;
    const maxS = s.maxSpeed * (wild ? mix(1, 0.08 + 0.9 * offroadK, rough) : this.offroad ? offroadK : 1);
    // soft ground puts down less power, and on a steep climb the wheels run out of grip (about 40 degrees; rally cars a little more)
    const bite = mix(1, (0.62 + 0.3 * offroadK) * clamp(offroadK + 0.65 - 1.1 * Math.abs(this.climb), 0, 1), rough);
    if (throttle > 0) {
      const room = Math.max(0, 1 - this.vf / maxS);
      // strong low-end, tapering toward top speed
      // sliding or locked rear wheels put less power down
      this.vf += s.accel * throttle * (this.climb > 0 ? bite : Math.max(bite, mix(1, 0.8, rough))) * (0.3 + 0.9 * Math.pow(room, 0.8)) * (1 - 0.35 * this.slide) * dt;
    }
    if (brake > 0) {
      if (this.vf > 0.3) this.vf = Math.max(0, this.vf - s.brake * mix(1, 0.62, rough) * brake * dt);
      else this.vf = Math.max(-14, this.vf - s.accel * 0.5 * (this.climb < 0 ? bite : 1) * brake * dt);
    }
    // passive drag & rolling resistance
    const drag = wild ? mix(0.035, 0.15 * (0.6 / offroadK), rough * hold) : this.offroad ? 0.9 * (0.6 / offroadK) : 0.035;
    this.vf -= this.vf * (drag + 0.45 * this.wade) * dt + Math.sign(this.vf) * Math.min(Math.abs(this.vf), 1.2 * hold * dt);
    if (this.vf > maxS) this.vf -= (this.vf - maxS) * mix(2.5, 0.3, rough) * hold * dt;
    if (inp.handbrake) this.vf -= Math.sign(this.vf) * Math.min(Math.abs(this.vf), 7 * hold * dt);

    // ---- Tyres: grip regime vs. slide regime ----------------------------
    // Grip: a kinematic bicycle model (yaw follows the steering angle directly) with the
    // lateral velocity scrubbed off by tyre grip and a lateral-g cap that gives understeer.
    // Slide: the rear axle has let go (handbrake, a spin from an impact). Front and rear
    // tyres then generate real lateral forces from their slip angles and the yaw rate is
    // integrated with inertia, so the tail steps out, the car holds a drift angle under
    // throttle, counter-steering catches it, and it hooks up again as the slip decays.
    // `slide` in [0,1] blends the two and is the drift state exposed to fx/audio.
    const v = Math.abs(this.vf);
    const grip = s.grip * (wild ? mix(1, 0.5 * (offroadK / 0.6), rough) : this.offroad ? 0.45 * (offroadK / 0.6) : 1);
    const maxLat = s.grip * 2.6 * (wild ? mix(1, 0.62 * Math.sqrt(offroadK / 0.6), rough) : this.offroad ? 0.5 : 1);    // m/s^2 the tyres can hold on grip
    const handbrake = inp.handbrake && v > 2;
    const slipV = Math.abs(this.vr);
    const hookSlip = (maxLat / grip) * 1.3 + 0.8;               // lateral speed the tyres can carry without letting go
    // Holding a drift: handbrake, or a driver steering into the slide with the throttle on.
    // AI cars always recover instead, so one can never get stuck in an endless slide.
    const intoSlide = inp.steer * -Math.sign(this.vr) > 0.25;
    const holding = handbrake || (this.isPlayer && !this.autopilot && intoSlide && inp.throttle > 0.2);
    let slideT = 0;
    if (handbrake) slideT = 1;
    else if (this.slide > 0.05 && holding && v > 8) slideT = 1;            // a drift lasts as long as it is held
    else if (this.slide > 0.05 && slipV > hookSlip && v > 4) slideT = 1;  // keep sliding until hooked up
    else if (slipV > hookSlip * 2.5 && v > 6) slideT = 1;               // spun by an impact / overload
    if (this.spinTime > 0) { this.spinTime -= dt; slideT = 1; }          // knocked loose by another car
    this.slide += (slideT - this.slide) * Math.min(1, dt * (slideT > this.slide ? 16 : 4));
    const sl = this.slide;
    this.drifting = sl > 0.5 && v > 5 && slipV > 2.5 && this.spinTime <= 0;   // being spun round is not a drift

    // Steering lock shrinks with speed on grip; sliding frees up more lock for counter-steer.
    const lockGrip = (0.62 * s.turn) / (1 + v / 22);
    const lockSlide = (0.62 * s.turn) / (1 + v / 70);
    const maxSteer = lockGrip + (lockSlide - lockGrip) * sl;
    const delta = this.steer * maxSteer;

    // Grip regime: kinematic yaw rate, capped by the lateral-g the tyres can hold (understeer).
    let yawK = (v * Math.tan(delta)) / WHEELBASE;
    if (v > 1 && Math.abs(yawK) * v > maxLat) {
      const excess = Math.abs(yawK) * v - maxLat;
      yawK = Math.sign(yawK) * (maxLat / v);
      this.vf -= Math.sign(this.vf) * Math.min(Math.abs(this.vf), excess * 0.15 * (1 - sl) * dt);
    }
    if (this.vf < 0) yawK = -yawK;

    // Slide regime: front/rear slip angles -> saturating lateral forces (accelerations, m/s^2).
    // Conventions: yawRate > 0 turns the nose right, vr > 0 is velocity to the right of the nose.
    const P = DRIFT;
    const A = 1.2, B = WHEELBASE - A, K2 = 1.6;                 // CG to front/rear axle, yaw inertia / mass
    const vFwd = Math.max(v, 1);
    const yaw0 = this.yawRate;
    const dir = this.vf < 0 ? -1 : 1;
    const slipF = this.vr + A * yaw0, slipR = this.vr - B * yaw0;    // lateral velocity at each axle
    // Counter-steer assist: the fronts follow the slide partly on their own (like an arcade
    // drift), so steering into the corner deepens the angle and letting go straightens up.
    const alphaF = Math.atan2(slipF, vFwd) * (1 - P.assist) - delta * dir;
    const alphaR = Math.atan2(slipR, vFwd);
    const muF = maxLat * P.muF;
    // rear: locked by the handbrake, loosened by throttle (power-over), and biting again past ~25deg
    // so a held drift settles at an angle instead of spinning out.
    const rearK = handbrake ? P.rearHb : P.rearOff - (P.rearOff - P.rearOn) * inp.throttle;
    const muR = maxLat * rearK * (1 + P.bite * Math.max(0, Math.abs(alphaR) - P.biteAt));
    // Each axle can at most cancel its own slip within a step (keeps big frames stable).
    const capF = Math.abs(slipF - vFwd * Math.tan(delta * dir)) / dt * 0.5;
    const capR = Math.abs(slipR) / dt * 0.5;
    const FF = -Math.sign(alphaF) * Math.min((muF / P.peakF) * Math.abs(alphaF), muF, capF);
    const FR = -Math.sign(alphaR) * Math.min((muR / P.peakR) * Math.abs(alphaR), muR, capR);
    const latAccD = FF + FR;
    const beta = Math.atan2(this.vr, vFwd);
    const yawAccD = (A * FF - B * FR) / K2 - yaw0 * P.yawDamp + beta * P.align;

    // What the slide does depends on the driver. Holding a drift (handbrake, or steering into
    // the slide on the throttle) runs the tyre model above, whose restoring forces keep the
    // angle steady. Knocked loose by a hit, the car spins freely and the spin dies away with
    // friction. Otherwise (steering released or counter-steering) the car is recovering: it
    // turns only as the steering asks and its velocity swings round to where the nose points,
    // so it drives off the way it is facing instead of the nose swinging back to the old line.
    // While held, the slip angle is drawn toward a natural drift angle (~17 deg at full lock),
    // so even a quick handbrake flick turns into a proper drift instead of fizzling out.
    let yawSlide, vrSlide;
    if (this.spinTime > 0) { yawSlide = -yaw0 * 2.5 * dt; vrSlide = -this.vr * (1 - Math.exp(-1.5 * dt)); }
    else if (holding) {
      const betaT = -Math.sign(inp.steer) * 0.3 * Math.min(1, Math.abs(inp.steer));
      yawSlide = (yawAccD + (handbrake ? 0 : P.hold * (beta - betaT))) * dt;
      vrSlide = latAccD * dt;
    }
    else { yawSlide = (yawK - yaw0) * Math.min(1, dt * 8); vrSlide = -this.vr * (1 - Math.exp(-3.2 * dt)); }

    // Blend regimes. Grip: yaw snaps to the kinematic value and lateral velocity decays.
    this.yawRate += ((yawK - this.yawRate) * (1 - sl) * Math.min(1, dt * 30) + sl * yawSlide) * hold;
    this.vr *= Math.exp(-grip * (1 - sl) * hold * dt);
    this.vr += sl * vrSlide * hold;
    // Sliding tyres scrub speed: the rear drags, and the fronts when they are heavily slipped.
    this.vf -= Math.sign(this.vf) * Math.min(v, sl * (Math.abs(FR) * 0.18 + Math.abs(FF) * Math.abs(Math.sin(alphaF)) * 0.5) * hold * dt);
    const yaw = this.yawRate;
    this.heading -= yaw * dt;

    // Rotating the frame keeps the velocity vector fixed in the world while the nose turns:
    // turning the nose right (yaw > 0) leaves the velocity pointing left of it, so vr goes negative.
    const th = yaw * dt;
    const cos = Math.cos(th), sin = Math.sin(th);
    const nvf = this.vf * cos + this.vr * sin;
    const nvr = -this.vf * sin + this.vr * cos;
    this.vf = nvf; this.vr = nvr;

    // Integrate
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const rx = -fz, rz = fx;
    this.vel.set(fx * this.vf + rx * this.vr, 0, fz * this.vf + rz * this.vr);
    const level = rough > 0.01 ? 1 / Math.hypot(1, this.climb * rough * hold) : 1;      // speed is along the slope: less of it goes forward on the map
    this.pos.x += this.vel.x * level * dt;
    this.pos.z += this.vel.z * level * dt;

    // ---- Barrier collision ---------------------------------------------
    this.wallHit = 0;
    this.trackIdx = track.nearestIndex(this.pos, this.trackIdx);
    const samp = track.samples[this.trackIdx];
    const lat2 = track.lateral(this.pos, this.trackIdx);
    const limit = samp.wall - 1.0;
    if (Math.abs(lat2) > limit) {
      const side = Math.sign(lat2);
      const pen = Math.abs(lat2) - limit;
      this.pos.x -= samp.n.x * side * pen;
      this.pos.z -= samp.n.z * side * pen;
      const vn = this.vel.x * samp.n.x + this.vel.z * samp.n.z;
      if (vn * side > 0) {
        this.vel.x -= samp.n.x * vn * 1.4;
        this.vel.z -= samp.n.z * vn * 1.4;
        this.wallHit = Math.abs(vn);
        this.vf = this.vel.x * fx + this.vel.z * fz;
        this.vr = this.vel.x * rx + this.vel.z * rz;
        this.vf *= 0.85;
        // On a glancing scrape, nudge the heading toward the track so cars don't grind along
        // the wall. A real hit (steeper than ~25 deg) keeps whatever angle it left the car at.
        let d = samp.heading - this.heading;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        if (Math.abs(d) < 0.45) this.heading += d * Math.min(0.5, this.wallHit * 0.03);
      }
    }

    // Point-to-point stages: solid barriers across both ends of the road
    if (track.open) {
      const N = track.samples.length;
      const f = track._param(this.pos, this.trackIdx);
      if ((this.trackIdx >= N - 1 && f > 0.2) || (this.trackIdx <= 0 && f < -0.2)) {
        const along = this.trackIdx >= N - 1 ? 0.4 : -0.4; // metres from the end sample
        const latC = Math.max(-samp.wall + 1, Math.min(samp.wall - 1, lat2));
        this.pos.x = samp.p.x + samp.t.x * along + samp.n.x * latC;
        this.pos.z = samp.p.z + samp.t.z * along + samp.n.z * latC;
        this.wallHit = Math.max(this.wallHit, Math.abs(this.vf));
        this.vf *= -0.2; this.vr = 0;
        this.vel.set(fx * this.vf, 0, fz * this.vf);
      }
    }

    // Elevation: sit on the road surface, pitch with it, and feel gravity on climbs
    const dot = fx * samp.t.x + fz * samp.t.z;
    if (wild) this._ride(dt, track, samp, lat2, dot, fx, fz);
    else {
      const grade = track.slopeAtPos(this.pos, this.trackIdx) * dot; // positive = climbing in the direction we face
      this.pos.y = track.heightAtPos(this.pos, this.trackIdx) + 0.12;
      this.pitch += (-Math.atan(grade) - this.pitch) * Math.min(1, dt * 12);
      this.vf -= 9.81 * grade * 0.6 * dt;
    }

    // Wrong way detection
    this.wrongWay = this.vf > 3 && dot < -0.3;

    // Stuck detection for AI
    if (!this.isPlayer || this.autopilot) {
      if (this.speed < 1.5 && env.live) this.stuckTimer += dt; else this.stuckTimer = 0;
    }

    // Smoothed accelerations for body animation
    const la = this.yawRate * this.vf * (1 - sl) + latAccD * sl;   // lateral accel felt (m/s^2)
    const lo = (this.vf - prevVf) / Math.max(dt, 1e-4);
    this.latAccel += (la - this.latAccel) * Math.min(1, dt * 6);
    this.longAccel += (clamp(lo, -30, 30) - this.longAccel) * Math.min(1, dt * 5);

    this.wheelSpin += (this.vf / WHEEL_R) * dt;
    this.updateMesh(dt);
  }

  /**
   * The open world under the wheels: height, tilt, springs, jumps and gravity. On a road the car
   * is held to its surface, as on a circuit; off it, the four wheels each find the ground.
   */
  _ride(dt, track, samp, lat, dot, fx, fz) {
    const P = this.pos, i = this.trackIdx, rough = this.rough, H = this.wheelY;
    const paved = !this.offroad && Math.abs(lat) < samp.hw - 1.2 && samp.yl === undefined && samp.jroad === undefined;
    let ground = track.heightAtPos(P, i, P.y), climb, side = 0;
    if (paved) climb = track.slopeAtPos(P, i) * dot;
    else {
      const a = WHEELBASE / 2, b = RIDE.track;
      for (let k = 0; k < 4; k++) {
        const f = k < 2 ? a : -a, l = k & 1 ? -b : b;              // the car's left is (fz, -fx)
        H[k] = track.heightAtPos(spot.set(P.x + fx * f + fz * l, 0, P.z + fz * f - fx * l), i, P.y);
      }
      climb = (H[0] + H[1] - H[2] - H[3]) / (4 * a);
      side = (H[0] + H[2] - H[1] - H[3]) / (4 * b);               // positive: the left is higher
      ground = Math.max((H[0] + H[1] + H[2] + H[3]) / 4, ground - 0.1);   // over a sharp ridge the belly rides on it
    }
    this.paved = paved; this.climb = climb;
    ground += 0.12;
    const up = this.groundY === null ? 0 : clamp((ground - this.groundY) / dt, -40, 40);      // how fast the ground rises under the car
    this.groundY = ground;

    // ---- Height
    const R = RIDE;
    if (this.air) {
      this.vy -= R.gravity * dt;
      P.y += this.vy * dt;
      this.airTime += dt;
      this.lift = P.y - ground;
      if (this.lift < 0.04) { this.air = false; this._bump(up - this.vy, 5); }
    } else if (rough < 0.05) {
      this.lift *= Math.exp(-12 * dt);
      P.y = ground + this.lift;
      this.vy = up;
    } else {
      const rest = R.gravity / R.spring;
      this.vy += (Math.max(0, R.spring * (rest - this.lift) + R.damp * (up - this.vy)) - R.gravity) * dt;
      P.y += this.vy * dt;
      this.lift = P.y - ground;
      if (this.lift < -R.dip) { const hit = up - this.vy; this.lift = -R.dip; this.vy = up; this._bump(hit, 2.5); }
      if (this.lift > R.light) { this.air = true; this.airTime = 0; this.vy = Math.min(this.vy, R.rise); }
    }
    if (!this.air && this.lift < -R.dip) this.lift = -R.dip;
    P.y = ground + this.lift;

    // ---- Tilt
    const pitch = -Math.atan(climb), roll = Math.atan(side);
    if (this.air) {        // the nose follows the arc of the jump
      this.pitchRate += ((-Math.atan2(this.vy, Math.max(12, Math.abs(this.vf))) * 0.7 - this.pitch) * 7 - this.pitchRate * 3) * dt;
      this.rollRate += (-this.roll * 3 - this.rollRate * 2) * dt;
    } else if (rough < 0.05) {
      const k = Math.min(1, dt * 12);
      this.pitch += (pitch - this.pitch) * k; this.roll += (roll - this.roll) * k;
      this.pitchRate = this.rollRate = 0;
    } else {
      this.pitchRate += ((pitch - this.pitch) * R.turn - this.pitchRate * R.turnDamp) * dt;
      this.rollRate += ((roll - this.roll) * R.turn - this.rollRate * R.turnDamp) * dt;
    }
    this.pitch += this.pitchRate * dt; this.roll += this.rollRate * dt;

    // ---- Gravity along and across the slope
    if (this.air) return;
    const steep = Math.hypot(climb, side), v = Math.abs(this.vf), idle = this.input.throttle === 0 && this.input.brake === 0;
    if (rough > 0.5 && steep < R.hold && v < 1.2 && idle) return;       // parked on a hillside
    this.vf -= 9.81 * climb * mix(0.6, 1 / Math.hypot(1, climb), rough) * dt;
    if (rough > 0.05) this.vr += 9.81 * side / Math.hypot(1, side) * rough * (steep > R.hold ? 1 : Math.min(1, v / 4)) * dt;
  }

  /** The springs bottomed out, or the car came down from a jump, `hit` m/s harder than the ground gave way: past `free` it costs speed. */
  _bump(hit, free) {
    if (hit > this.landed) this.landed = hit;
    if (hit > free) { const keep = 1 - Math.min(0.4, (hit - free) * 0.035); this.vf *= keep; this.vr *= keep; }
  }

  /** Wheels that reach down into dips and up over bumps while the body floats above them. */
  _hangWheels() {
    const sinP = Math.sin(this.pitch), sinR = Math.sin(this.roll) * Math.cos(this.pitch), loose = this.rough > 0.02 || Math.abs(this.lift) > 0.01;
    if (!loose && !this.hanging) return;
    for (const w of this.wheels) {
      const p = w.parent.position, base = (w.parent.userData.restY ??= p.y);
      const ground = this.paved ? this.pos.y - this.lift : this.wheelY[(p.z > 0 ? 0 : 2) + (p.x > 0 ? 0 : 1)] + 0.12;
      p.y = loose ? base + clamp(ground - (this.pos.y + p.x * sinR - p.z * sinP), -0.16, 0.12) : base;
    }
    this.hanging = loose;
  }

  updateMesh(dt = 0.016) {
    this.mesh.position.copy(this.pos);
    this.mesh.rotation.set(this.pitch, this.heading, this.roll, 'YXZ');
    this._hangWheels();
    // Body roll/pitch: only the painted shell moves, wheels stay planted.
    // Positive latAccel = turning right (yawRate > 0) -> body leans out to the left (+z roll lifts the left side).
    const roll = clamp(-this.latAccel * 0.0028, -0.06, 0.06);
    const pitch = clamp(-this.longAccel * 0.0025, -0.035, 0.035);
    this.body.rotation.z = roll;
    this.body.rotation.x = pitch;
    for (const w of this.wheels) w.rotation.x = this.wheelSpin;
    for (const w of this.frontWheels) w.rotation.y = -this.steer * 0.42;
    const braking = this.input.brake > 0 || this.input.handbrake;
    setBrakeLights(this.brakeLights, braking);
  }
}

/* ----------------------------------------------------------------- Meshes */

export { buildCarMesh };

/** Make a translucent copy of a car mesh for ghost replays. */
export function makeGhost(shape, color, quality) {
  const m = buildCarMesh(shape, color, quality);
  m.traverse((o) => {
    if (o.isMesh) {
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      o.material = ms.map((mm) => { const c = mm.clone(); c.transparent = true; c.opacity = 0.35; c.depthWrite = false; return c; });
      if (o.material.length === 1) o.material = o.material[0];
      o.castShadow = false; o.receiveShadow = false;
    }
  });
  return m;
}
