// Free roam on the island: an open world streamed in 200 m chunks around the player. Six crews
// run its regions (takeover.js, streetlife.js); the circuits are drive-up events, with speed
// traps, drift zones, speed zones and bonus boards between them. Progress lives in profile.horizon.
import * as THREE from 'three';
import { World, fbm, smoothstep, mulberry32, coastDist, coastline, TERRAIN_CELL, FORD } from './world.js';
import { Car } from './car.js';
import { disposeCarMesh, warmModels } from './carmodels.js';
import { DriftFx } from './fx.js';
import { buildSun, aimSun, buildEnvironment, disposeEnvironment, disposeScene, releaseShadowTextures, updateChaseCamera, snapChaseCamera } from './scenekit.js';
import { buildSky, buildBackdrop } from './sky.js';
import { addGroundAttributes, groundMaterial, roadMaterial, addDetail } from './ground.js';
import { facadeMaterial, facadeUV } from './facade.js';
import { drawViews, compile, drawn } from './post.js';
import { warmTextures } from './textures.js';
import { seaMesh, riverMesh } from './water.js';
import { lighthouses } from './lighthouse.js';
import { vegetationMesh, vegetationSteps, hasGrass, wind, solidRadius } from './nature.js';
import { substeps, MAX_FRAME } from './step.js';
import { fmtSpeed } from './format.js';
import { terrainLayer } from './worldmap.js';
import { HorizonHUD } from './horizonhud.js';
import { Traffic, TRAFFIC_SHAPES } from './traffic.js';
import { PropKit, mergeByMaterial } from './props.js';
import { Batcher } from './batcher.js';
import { getCar, getSeries, PLAYER_COLORS } from './data.js';
import { getTrack } from './tracks.js';
import { playerStats, seriesState, seriesLock, paintOf } from './career.js';
import { getControl } from './input.js';
import { WORLD_HALF, SEA_LEVEL, CITY, CITY_OUTSKIRTS, BOARD_XP, REGIONS, levelForXp } from './worlddef.js';
import { crashShake } from './crash.js';
import { Turf, CREWS, REGION_IDS, crewOf } from './takeover.js';
import { StreetLife } from './streetlife.js';
import { TurfFlags } from './flags.js';

const CHUNK = 200;        // metres
const SEG = CHUNK / TERRAIN_CELL;   // terrain cells per chunk side
// chunks are kept within this radius of the player
const VIEW_RADIUS = { high: 1150, medium: 1000, low: 850 };
const BUILD_MS = 2;       // main-thread time a frame may spend building chunks while driving
const HURRY_MS = 8;       // ... when the nearest missing chunk is close enough to be seen
const PROP_DRAW = 900;    // markers, gantries and boards further than this are not drawn (beams always are)
const clamp = THREE.MathUtils.clamp;

const ROAD_COLORS = { highway: 0x57585b, road: 0x5a5a5c, lane: 0x626163, dirt: 0x937650, street: 0x525357, pad: 0x595a5c };

export class Horizon {
  /**
   * Open the island. Building it takes seconds on a slow device, so it is done in steps with
   * `tick(label, fraction)` awaited between them: the page keeps painting its progress bar.
   */
  static async create(o, tick = () => {}) {
    const world = await World.create((label, f) => tick(label, f * 0.45));
    await tick('Laying the asphalt', 0.45);
    await warmTextures(() => tick('Laying the asphalt', 0.47), o.quality);
    const h = new Horizon({ ...o, world });
    await h._load(tick);
    return h;
  }

  /**
   * @param {object} o { renderer, input, audio, profile, quality, onEvent(marker), onSave(), onLevel(level), onTakeover(crew), world }
   *   onEvent is called with the marker the player pressed Enter at: an event, a championship venue or a garage.
   */
  constructor(o) {
    this.renderer = o.renderer; this.input = o.input; this.audio = o.audio; this.profile = o.profile;
    this.quality = o.quality || 'high';
    this.onEvent = o.onEvent; this.onSave = o.onSave; this.onLevel = o.onLevel || (() => {});
    this.onTakeover = o.onTakeover || (() => {});
    this.prog = this.profile.horizon;
    this.highQ = this.quality !== 'low';
    this.viewR = VIEW_RADIUS[this.quality] || VIEW_RADIUS.high;

    this.world = o.world || new World();
    this.scene = new THREE.Scene();
    this.batcher = new Batcher(this.scene);   // chunk meshes, one draw call per shared material
    const th = this.world.theme;
    this.scene.fog = new THREE.Fog(th.fog, 300, 1900);
    const dome = buildSky(this.scene, th, this.renderer, { seed: 41, quality: this.quality });
    buildBackdrop(this.scene, { ...th, backdrop: 'isles' }, { quality: this.quality, seed: 77, haze: 0.86 });   // other islands, far off in the haze
    this.sun = buildSun(this.scene, th, this.highQ, 100, this.quality);
    this.envTex = buildEnvironment(this.renderer, th, dome);
    this.scene.environment = this.envTex;
    this.scene.environmentIntensity = th.env ?? 0.6;

    this.tmp = new THREE.Vector3(); this.tmp2 = new THREE.Vector3();
    this.chunks = new Map();
    this.boardMeshes = new Map();
    this.time = 0;
    this.paused = false; this.suspended = false;
    this.job = null;            // the chunk being built, a slice per frame
    this.queue = [];            // chunks still to build, nearest last
    this.queueAt = null;        // where the player was when the queue was made
    this.waypoint = null;
    this.route = null; this.routeIdx = null; this.routeTimer = 0;
    this.prompt = null;
    this.promptCooldown = 0;
    this.requestMap = false;
    this.drift = null;    // active drift zone run
    this.zone = null;     // active speed zone run
    this.saveTimer = 0;
    this.toasts = [];

    this._buildRoads();
    this._buildStatic();
    // roadside props, bucketed by chunk for streaming
    this.propKit = new PropKit(this.highQ);
    this.propsByChunk = new Map();
    for (const p of this.world.props) {
      const key = this._chunkKey(Math.floor(p.x / CHUNK), Math.floor(p.z / CHUNK));
      if (!this.propsByChunk.has(key)) this.propsByChunk.set(key, []);
      this.propsByChunk.get(key).push(p);
    }
    this.turf = new Turf(this.prog, this.world);      // which crew runs which region, and how much of it is yours
    this._buildProps();
    this.flags = new TurfFlags(this.scene, this.world, this.turf, this.profile.name);
    this._setupPlayer();
    this.traffic = new Traffic(this, this.highQ ? 26 : 14);
    this.street = new StreetLife(this);
    this.fx = new DriftFx(this.scene, this.world, this.quality);
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.5, 6000);
    this.camera.userData.ground = (x, z) => this.world.groundAt(x, z);
    this.camera.userData.shake = 0;
    this.hud = new HorizonHUD(this);
    if (['new', 'moved', 'event', 'crews'].includes(this.prog.guide)) this._guideStep(this.prog.guide);
    this.resize();
  }

  /** Build the models of every car that drives on the island (the menu does this ahead of time). */
  static warmCars(quality, tick) { return warmModels([...TRAFFIC_SHAPES, ...CREWS.flatMap((c) => c.cars)], quality, tick); }

  /** The slow part of opening the world, in steps: the land around the player, the map, the shaders. */
  async _load(tick) {
    await this._buildAll(tick, 0.5, 0.8);
    this._cullProps(true);
    snapChaseCamera(this.camera, this.car, this.tmp2);
    aimSun(this.sun, this.tmp2.copy(this.car.pos));
    await tick('Drawing the map', 0.82);
    terrainLayer(this.world);        // the radar's and the map's background: made here, not on the first frame
    // the cars you will meet: made here, or each one's first appearance would stop the game for a moment
    await Horizon.warmCars(this.quality, (k) => tick('Rolling out the crews', 0.84 + k * 0.06));
    this.traffic.fill();
    await tick('Warming up the graphics', 0.9);
    await compile(this.renderer, this.scene, this.camera, (k) => tick('Warming up the graphics', 0.9 + k * 0.09));
    this.render();                   // the first frame uploads every buffer and texture: behind the loading screen
    await drawn(this.renderer);
    await tick('Ready', 1);
    this._setupAudio();
    this.input.setTouchVisible(true, 'roam');
  }

  /** Build every chunk around the player, reporting progress from `a` to `b`. */
  async _buildAll(tick, a, b) {
    this._queueChunks();
    const total = Math.max(1, this.queue.length);
    while (this.queue.length || this.job) {
      this._buildFor(30);
      await tick('Raising the land', a + (b - a) * (1 - this.queue.length / total));
    }
  }

  // ------------------------------------------------------------ Setup
  _makeCar() {
    const p = this.profile;
    const carDef = getCar(p.selected);
    this.car = new Car({ name: p.name, color: PLAYER_COLORS[paintOf(p)], stats: playerStats(p), shape: carDef.shape, isPlayer: true, playerIndex: 0, quality: this.quality });
    this.scene.add(this.car.mesh);
  }

  _setupPlayer() {
    // the first-drive guide: brand-new players get the full tour, everyone else a pointer to the new garage
    const P = this.prog;
    if (!P.guide) P.guide = (P.xp || 0) === 0 && !P.pos && !(P.discovered || []).length ? 'new' : 'moved';
    else if (P.guide === 'done' && !P.met) P.guide = 'crews';    // a save from before the crews came
    if (P.guide !== 'new') P.met = true;
    if (!P.discovered.includes('hq')) P.discovered.push('hq');   // the Home Garage is always on the map
    this._makeCar();
    const saved = P.pos;
    if (saved && Math.abs(saved[0]) < WORLD_HALF && Math.abs(saved[1]) < WORLD_HALF && coastDist(saved[0], saved[1]) > 20) {
      const idx = this.world.nearestGlobal(saved[0], saved[1]).idx;
      this.car.trackIdx = Math.max(0, idx);
      this.tmp.set(saved[0], 0, saved[1]);
      this.car.place(saved[0], saved[1], saved[2], this.world.heightAtPos(this.tmp, this.car.trackIdx));
    } else {
      // a fresh start: on the ring just short of the Home Garage, driving toward it
      const hq = this.world.garages[0];
      this.placeAt(this.world.roadWrap(this.world.roadOf(hq.idx), hq.idx - 30, true));
    }
  }

  /** After the garage: drive away in whichever car is now selected, with its upgrades and paint. */
  swapCar() {
    const old = this.car;
    const { x, z } = old.pos, heading = old.heading, idx = old.trackIdx, y = old.pos.y;
    this.scene.remove(old.mesh);
    disposeCarMesh(old.mesh);      // its own paint and plate textures; the geometry belongs to the shared model template
    this._makeCar();
    this.car.trackIdx = idx;
    this.car.place(x, z, heading, y);
    snapChaseCamera(this.camera, this.car, this.tmp2);
  }

  /** The guide banner for the current step (null hides it). */
  guideText() {
    const g = this.prog.guide;
    // on a phone the prompt is tapped and the map has its own button
    const touch = this.input.isTouchDevice;
    const enter = touch ? 'tap the prompt' : 'press Enter';
    if (g === 'new') return { title: 'Six crews run this island. Take it from them.', text: `First, your garage: drive onto the glowing pad by its doors and ${enter} to see your car.` };
    if (g === 'crews') return { title: 'New: six crews run this island', text: 'Races, drifts, speed traps and street duels take ground from the crew that runs the area. Take all of it and their boss comes out to race you.' };
    if (g === 'moved') return { title: 'New: your garage is on the island', text: `Cars, upgrades and championships now live in the world. The Home Garage is yours: follow the purple route and ${enter} on its pad.` };
    if (g === 'event') return { title: 'Now for some racing', text: 'Credits from races, duels, speed traps, drift zones and bonus boards all go to the wallet top right. Follow the route to your first race.' };
    if (g === 'race') return { title: touch ? 'Tap the prompt to race' : 'Press Enter to race', text: `Everything you do here takes ground from the ${crewOf(this.world.regionAt(this.car.pos.x, this.car.pos.z).id).name}, who run this area. Take all of it and their boss comes out to race you. The map (${touch ? 'MAP' : 'M'}) shows who holds what.` };
    return null;
  }

  _guideStep(step) {
    this.prog.guide = step;
    this.prog.met = true;
    this.guideTimer = 0;
    const W = this.world;
    if (step === 'new' || step === 'moved') this.setWaypoint(W.garages[0]);
    if (step === 'event') {
      // the nearest event by road from here
      let best = null, bd = Infinity;
      for (const e of W.events) { const r = W.route(this.car.trackIdx, e.idx); if (r && r.length < bd) { bd = r.length; best = e; } }
      this.setWaypoint(best);
    }
    this.saveState();
  }

  skipGuide() { this._guideStep('done'); this.setWaypoint(null); }

  /** Called when the player leaves the garage. */
  onGarageClosed() {
    if (this.prog.guide === 'new') this._guideStep('event');
    else if (this.prog.guide === 'moved') this._guideStep('race');
    this.promptCooldown = 1.5;
  }

  _setupAudio() { this.audio.init(); this.engine = this.audio.createEngine({ road: true }); }

  /** Put the car on the road at a sample index, stopped and facing along it. */
  placeAt(idx, back = 0) {
    const s = this.world.samples[this.world.roadWrap(this.world.roadOf(idx), idx - back, true)];
    this.car.trackIdx = idx;
    this.car.place(s.p.x, s.p.z, s.heading, s.p.y);
    this.car.slide = 0;
    this.prompt = null;
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.viewport = { x: 0, y: 0, w, h };
    this.hud.layout();
  }

  // ------------------------------------------------------------ Roads
  _buildRoads() {
    const g = new THREE.Group();
    const pieces = [];   // every strip, merged below into one mesh per material per map tile
    const add = (geo, mat) => pieces.push([geo, mat]);
    const matByKind = {}, shMats = {};
    const padMat = roadMaterial({ color: ROAD_COLORS.pad, lanes: 0, snow: true });
    this.snowAt = Float32Array.from(this.world.samples, (s) => this.world.regionWeights(s.p.x, s.p.z).alpine);   // how snowy each bit of road is
    for (const road of this.world.roads) {
      const yo = road.yOff;
      const every = road.kind === 'highway' ? 15 : 12;       // a whole number of dashes round a loop
      const reps = road.closed ? Math.max(1, Math.round(road.length / every)) * every : road.length;
      const uv = (li, side) => [side, (li / road.n) * reps];
      const wide = road.kind === 'highway' || road.kind === 'road', dirt = road.kind === 'dirt';
      const mat = matByKind[road.kind] || (matByKind[road.kind] = roadMaterial({ color: ROAD_COLORS[road.kind], width: road.width, lanes: dirt ? 0 : wide ? 4 : 2, centre: wide ? 'solid' : null, dirt, dash: road.kind === 'highway' ? [5, 15] : [4, 12], dust: dirt ? 0x6f7a44 : 0x8a8068, snow: true }));
      // Inside junctions the surface is plain asphalt (no edge or centre lines running
      // across the other road). A minor road there sits a few centimetres under the
      // major so the two never fight; both lie on the major road's surface.
      const W = this.world;
      const inJ = (li) => !!W.samples[road.i0 + (li % road.n)].jz;
      for (const [a, b] of runs(road, (li) => !inJ(li))) {
        add(this._strip(road, (s) => s.hw, (s) => -s.hw, yo, yo, uv, a, b), mat);
      }
      for (const [a, b] of runs(road, inJ)) {
        const sub = W.samples[road.i0 + (a % road.n)].jroad !== undefined ? -0.035 : 0;
        add(this._strip(road, (s) => s.hw, (s) => -s.hw, yo + sub, yo + sub, uv, a, b), road.kind === 'dirt' ? mat : padMat);
      }
      // shoulders: a pavement kerb in the city, a sloping gravel verge elsewhere; dropped
      // on whichever side another road joins
      const street = road.kind === 'street';
      const shW = street ? 2.4 : 2.8;
      const shColor = street ? 0x96958f : (road.kind === 'dirt' ? 0x6f6a42 : 0x857d6c);
      const shMat = shMats[shColor] || (shMats[shColor] = addDetail(new THREE.MeshStandardMaterial({ color: shColor, roughness: 1 }), street ? { mix: [0, 0.4, 0.6], scale: 0.42, amount: 0.6, snow: true } : { mix: [0.25, 0.75, 0], scale: 0.3, amount: 0.95, snow: true }));
      const yOuter = street ? yo + 0.14 : yo - 0.1, yInner = street ? yo + 0.14 : yo;
      const sideOk = (key) => (li) => !W.samples[road.i0 + (li % road.n)][key];
      for (const [a, b] of runs(road, sideOk('noL'))) {
        add(this._strip(road, (s) => s.hw + shW, (s) => s.hw, yOuter, yInner, null, a, b), shMat);
      }
      for (const [a, b] of runs(road, sideOk('noR'))) {
        add(this._strip(road, (s) => -s.hw, (s) => -s.hw - shW, yInner, yOuter, null, a, b), shMat);
      }
    }
    // one draw call per material per 1 km tile instead of one per strip (a road was dozens of
    // strips between its junctions and verge gaps); tiles out of view are still culled
    for (const m of mergeByTile(pieces, 1000)) { m.receiveShadow = true; g.add(m); }
    // and then into the world's batches: one draw call per road material for the whole island
    this.batcher.absorb(g, () => true);
    this.scene.add(g);
  }

  /**
   * Triangle strip along a road between lateral offsets a (left) and b (right), with
   * per-side height offsets. Loops get the first vertex pair duplicated at the end so
   * the texture coordinate keeps running across the seam instead of snapping back to 0.
   */
  _strip(road, a, b, ya, yb, uvFn = null, from = 0, to = null) {
    const W = this.world, N = road.n;
    const last = to === null ? (road.closed ? N : N - 1) : to;
    const M = last - from + 1;
    const pos = new Float32Array(M * 6), uv = new Float32Array(M * 4), snow = new Float32Array(M * 2);
    for (let m = 0; m < M; m++) {
      const li = from + m;
      const s = W.samples[road.i0 + (li % N)];
      const A = a(s), B = b(s);
      const yA = W.surfaceAt(s, A), yB = W.surfaceAt(s, B);      // at a junction a minor road is tilted to lie on the major road's surface
      pos.set([s.p.x + s.n.x * A, yA + ya, s.p.z + s.n.z * A, s.p.x + s.n.x * B, yB + yb, s.p.z + s.n.z * B], m * 6);
      const ua = uvFn ? uvFn(li, 0) : [0, li / 4], ub = uvFn ? uvFn(li, 1) : [1, li / 4];
      uv.set([ua[0], ua[1], ub[0], ub[1]], m * 4);
      snow[m * 2] = snow[m * 2 + 1] = this.snowAt[road.i0 + (li % N)];
    }
    const idx = [];
    for (let m = 0; m < M - 1; m++) {
      const j = m + 1;
      idx.push(m * 2, m * 2 + 1, j * 2, m * 2 + 1, j * 2 + 1, j * 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('aSnow', new THREE.BufferAttribute(snow, 1));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  // ------------------------------------------------------------ Static scenery
  _buildStatic() {
    const W = this.world;
    // Far ground: a coarse mesh of the natural terrain so nothing beyond the chunk radius shows the void.
    const far = new THREE.PlaneGeometry(WORLD_HALF * 3, WORLD_HALF * 3, 96, 96);
    far.rotateX(-Math.PI / 2);
    const fp = far.attributes.position, fc = new Float32Array(fp.count * 3);
    const col = new THREE.Color(), cover = [0, 0, 0, 0], covers = [];
    for (let i = 0; i < fp.count; i++) {
      const x = fp.getX(i), z = fp.getZ(i);
      // Roads are smoothed and grade-limited, so they can sit well below the natural ground;
      // keep the far mesh under any road within reach so it never pokes through a cutting.
      let h = W.baseHeight(x, z);
      const near = W.nearestGlobal(x, z, 5);
      if (near.idx >= 0) h = Math.min(h, W.samples[near.idx].p.y);
      const rv = W.rivers.at(x, z);
      if (rv && rv.d < 110) h = Math.min(h, rv.y - 3.5);        // and under the rivers
      fp.setY(i, h - 4);
      groundColor(W, x, z, fp.getY(i), col, cover);
      covers.push(cover[0], cover[1], cover[2], cover[3]);
      fc.set([col.r, col.g, col.b], i * 3);
    }
    far.setAttribute('color', new THREE.BufferAttribute(fc, 3));
    far.computeVertexNormals();
    addGroundAttributes(far, () => ({ s: 0, dist: 1e4 }), (x, z, i, out) => { for (let k = 0; k < 4; k++) out[k] = covers[i * 4 + k]; });
    this.scene.add(new THREE.Mesh(far, groundMaterial({ rock: 0x8a8580 })));

    // The sea, all the way round the island to the horizon, from where the land dips under it
    const coast = coastline(1440).map(([x, z]) => {
      const r = Math.hypot(x, z), c = x / r, s = z / r;
      let lo = r - 215, hi = r + 135;
      for (let k = 0; k < 9; k++) { const m = (lo + hi) / 2; if (W.baseHeight(c * m, s * m) > SEA_LEVEL) lo = m; else hi = m; }
      return [c * hi, s * hi];
    });
    const sea = seaMesh(coast, SEA_LEVEL, { deep: 0x0c4058, shallow: 0x2a9896 });
    this.seaTime = sea.userData.time;
    this.scene.add(sea);
    for (const r of W.rivers.list) this.scene.add(riverMesh(r, this.seaTime));
    this.scene.add(lighthouses(W.lighthouses, this.highQ));

    // Shared terrain material (ground.js): region colours with grain, patches and bare rock
    this.terrainMat = groundMaterial({ rock: 0x8a8580 });
  }

  // ------------------------------------------------------------ Props (markers, gantries, boards)
  _buildProps() {
    const W = this.world, g = new THREE.Group();
    this.props = g;
    // the gate on the ring road by the Home Garage: where a new game starts
    const gate = W.samples[W.gate.idx], arch = makeGantry(gate.hw * 2 + 10, 'TURBO TOUR', '#ff5a1f', '#fff', 7.5);
    arch.position.set(gate.p.x, gate.p.y, gate.p.z); arch.rotation.y = gate.heading; g.add(arch);

    // Events: roadside sign, light beam and a glowing start ring on the road
    this.eventRings = [];
    for (const e of W.events) {
      const s = W.samples[e.idx];
      g.add(makeSign(e.name, e.track.kind === 'stage' ? '#3ddc84' : '#ff5a1f', e.x, e.y, e.z, s.heading + Math.PI / 2 * e.side));
      g.add(makeBeam(e.track.kind === 'stage' ? 0x3ddc84 : 0xff8a3d, e.x, e.y, e.z, 70));
      const ring = new THREE.Mesh(new THREE.RingGeometry(Math.max(6, s.hw + 1) - 1.4, Math.max(6, s.hw + 1), 48), new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.7, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(s.p.x, s.p.y + W.roadOf(e.idx).yOff + 0.06, s.p.z);
      g.add(ring); this.eventRings.push(ring);
    }
    // Championship venues: a gold gantry over the road, a trophy-gold beam and start ring
    for (const c of W.championships) {
      const s = W.samples[c.idx];
      const gt = makeGantry(s.hw * 2 + 8, c.name, '#4a3600', '#ffd23f', 7.4);
      gt.position.set(s.p.x, s.p.y, s.p.z); gt.rotation.y = s.heading; g.add(gt);
      g.add(makeSign(c.name, '#ffd23f', c.x, c.y, c.z, s.heading + Math.PI / 2));
      g.add(makeBeam(0xffd23f, c.x, c.y, c.z, 110));
      const ring = new THREE.Mesh(new THREE.RingGeometry(Math.max(6, s.hw + 1) - 1.4, Math.max(6, s.hw + 1), 48), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.7, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(s.p.x, s.p.y + W.roadOf(c.idx).yOff + 0.06, s.p.z);
      g.add(ring); this.eventRings.push(ring);
    }
    // Garages: a coloured pad on the forecourt (drive onto it) and a beam to find it from afar
    const GARAGE_COLOR = { hq: 0x22d3b5, dealer: 0x38bdf8, tuning: 0xf97316 };
    for (const gr of W.garages) {
      const col = GARAGE_COLOR[gr.type];
      const ring = new THREE.Mesh(new THREE.RingGeometry(5.4, 7, 48), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.75, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(gr.x, gr.y + 0.1, gr.z);
      g.add(ring); this.eventRings.push(ring);
      g.add(makeBeam(col, gr.x, gr.y, gr.z, 90));
    }
    // Speed traps: a camera gantry across the road
    for (const t of W.traps) {
      const s = W.samples[t.idx];
      const gt = makeGantry(s.hw * 2 + 6, 'SPEED TRAP', '#1d3f7a', '#8fd0ff', 6.4, true);
      gt.position.set(s.p.x, s.p.y, s.p.z); gt.rotation.y = s.heading; g.add(gt);
    }
    // Drift and speed zones: start and finish gantries
    for (const z of [...W.drifts, ...W.zones]) {
      const drift = z.kind === 'drift';
      for (const [i, label] of [[z.i0, drift ? 'DRIFT ZONE' : 'SPEED ZONE'], [z.i1, 'END']]) {
        const s = W.samples[i];
        const gz = makeGantry(s.hw * 2 + 6, label, drift ? '#4a1d7a' : '#135a66', drift ? '#e3a7ff' : '#9df3ff', 5.8);
        gz.position.set(s.p.x, s.p.y, s.p.z); gz.rotation.y = s.heading; g.add(gz);
      }
    }
    // Bonus boards
    const boardTex = makeBoardTexture();
    for (const b of W.boards) {
      if (this.prog.boards.includes(b.id)) continue;
      const bm = new THREE.Group();
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 2.2, 6), new THREE.MeshStandardMaterial({ color: 0x5a5e66 }));
      post.position.y = 1.1; bm.add(post);
      const panel = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.1, 0.16), new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.6, emissive: 0x3ddc84, emissiveIntensity: 0.25 }));
      panel.position.y = 3.1; panel.castShadow = this.highQ; bm.add(panel);
      bm.position.set(b.x, b.y, b.z); bm.rotation.y = b.heading;
      g.add(bm); this.boardMeshes.set(b.id, bm);
    }
    this.scene.add(g);
  }

  /**
   * Markers stand all over the island in one group, so without this every gantry, sign, ring
   * and board was drawn even kilometres away in the haze. Beyond PROP_DRAW metres they are
   * hidden; the tall light beams (the way to find an event from afar) always show.
   */
  _cullProps(force = false) {
    if (!this.props || !this.car) return;
    this.propCull = (this.propCull || 0) - 1;
    if (this.propCull > 0 && !force) return;
    this.propCull = 10;   // every 10 frames is plenty at driving speed
    const p = this.car.pos, r2 = PROP_DRAW * PROP_DRAW;
    for (const o of this.props.children) {
      if (o.userData.beam) continue;
      const dx = o.position.x - p.x, dz = o.position.z - p.z;
      o.visible = dx * dx + dz * dz < r2;
    }
  }

  // ------------------------------------------------------------ Chunk streaming
  /** One number per chunk: the island is ±20 chunks across, so this never collides. */
  _chunkKey(cx, cz) { return (cx + 512) * 1024 + (cz + 512); }

  /** List the chunks missing around the player, nearest last (the queue is popped from its end). */
  _queueChunks() {
    const px = this.car.pos.x, pz = this.car.pos.z;
    const ccx = Math.floor(px / CHUNK), ccz = Math.floor(pz / CHUNK);
    const R = Math.ceil(this.viewR / CHUNK);
    const want = this.queue;
    want.length = 0;
    for (let dx = -R; dx <= R; dx++) for (let dz = -R; dz <= R; dz++) {
      const cx = ccx + dx, cz = ccz + dz;
      const wx = (cx + 0.5) * CHUNK, wz = (cz + 0.5) * CHUNK;
      const d = Math.hypot(wx - px, wz - pz);
      if (d > this.viewR) continue;
      const key = this._chunkKey(cx, cz);
      if (this.chunks.has(key) || (this.job && this.job.key === key)) continue;
      if (coastDist(wx, wz) < -CHUNK) continue;   // open sea: nothing to build
      want.push({ cx, cz, key, d });
    }
    want.sort((a, b) => b.d - a.d);
    this.queueAt = { x: px, z: pz };
  }

  /** Drop the chunks the player has left behind. */
  _evictChunks() {
    const px = this.car.pos.x, pz = this.car.pos.z, far = this.viewR + 320;
    for (const [key, c] of this.chunks) {
      if (Math.hypot(c.x - px, c.z - pz) <= far) continue;
      this.scene.remove(c.group);
      for (const h of c.batched) this.batcher.remove(h);
      disposeGroup(c.group);
      this.chunks.delete(key);
    }
  }

  /** Work on the queue for about `ms` milliseconds (at least one slice). */
  _buildFor(ms) {
    const end = performance.now() + ms;
    do {
      if (!this.job) {
        const w = this.queue.pop();
        if (!w) return;
        this.job = { key: w.key, steps: this._chunkSteps(w.cx, w.cz) };
      }
      const r = this.job.steps.next();
      if (r.done) {
        this.chunks.set(this.job.key, r.value);
        this.scene.add(r.value.group);
        this.job = null;
      }
    } while (performance.now() < end);
  }

  /**
   * Keep the land around the player built. While driving, a chunk is built a slice at a time
   * within a couple of milliseconds a frame (a whole one took 8-20 ms: a dropped frame each).
   * `all` builds everything now: after fast travel or an event, when a pause is expected.
   */
  _streamChunks(all = false, dt = 0) {
    // Drop far chunks once a second of game time, whatever the frame rate (a slow device must
    // not skip it, or it keeps ever more chunks and slows down further), and straight away
    // after a jump (`all`: fast travel, resume), before the new area is built.
    this.evictTimer = (this.evictTimer ?? 1) - dt;
    if (all || this.evictTimer <= 0) {
      this.evictTimer = 1;
      this._evictChunks();
      // after a jump the old area's slots rarely fit the new one's pieces: pack the batches
      if (all) this.batcher.compact();
    }
    const p = this.car.pos, q = this.queueAt;
    if (all || !q || Math.abs(p.x - q.x) > 40 || Math.abs(p.z - q.z) > 40) this._queueChunks();
    if (all) { while (this.queue.length || this.job) this._buildFor(1000); return; }
    if (!this.queue.length && !this.job) return;
    const next = this.queue[this.queue.length - 1];
    this._buildFor(next && next.d < 600 ? HURRY_MS : BUILD_MS);
  }

  /** Build one chunk as a generator: pauses between slices of a fraction of a millisecond, returns the chunk. */
  *_chunkSteps(cx, cz) {
    const W = this.world;
    const x0 = (cx + 0.5) * CHUNK, z0 = (cz + 0.5) * CHUNK;
    const group = new THREE.Group();
    const geo = new THREE.PlaneGeometry(CHUNK, CHUNK, SEG, SEG);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const n = pos.count;
    const colors = new Float32Array(n * 3), normals = new Float32Array(n * 3);
    const col = new THREE.Color(), cover = [0, 0, 0, 0], covers = new Float32Array(n * 4);
    const d = 3;
    for (let i = 0; i < n; i++) {
      if (i % (SEG + 1) === 0) yield;   // a row at a time
      const x = x0 + pos.getX(i), z = z0 + pos.getZ(i);
      const h = W.terrainHeight(x, z);
      pos.setY(i, h);
      const hx = W.terrainHeight(x + d, z) - W.terrainHeight(x - d, z);
      const hz = W.terrainHeight(x, z + d) - W.terrainHeight(x, z - d);
      const nx = -hx / (2 * d), nz = -hz / (2 * d);
      const l = Math.hypot(nx, 1, nz);
      normals[i * 3] = nx / l; normals[i * 3 + 1] = 1 / l; normals[i * 3 + 2] = nz / l;
      groundColor(W, x, z, h, col, cover);
      covers.set(cover, i * 4);
      colors[i * 3] = col.r; colors[i * 3 + 1] = col.g; colors[i * 3 + 2] = col.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    addGroundAttributes(geo, (x, z) => {
      const nr = W.nearestGlobal(x, z, 3);   // 40 m cells: reaches past the 110 m fade
      return nr.idx < 0 ? { s: 0, dist: 1e4 } : { s: W.samples[nr.idx].li * 2, dist: nr.dist };
    }, (x, z, i, out) => { for (let k = 0; k < 4; k++) out[k] = covers[i * 4 + k]; }, x0, z0);
    yield;
    const mesh = new THREE.Mesh(geo, this.terrainMat);
    mesh.position.set(x0, 0, z0);
    mesh.receiveShadow = true;
    group.add(mesh);

    const chunk = { group, x: x0, z: z0, buildings: [], trunks: [] };   // trunks: [x, z, radius] of trees and boulders
    const rand = mulberry32(cx * 73856093 ^ cz * 19349663 ^ 0x5bd1e995);
    const cityPad = CITY_OUTSKIRTS + CHUNK / 2 + 30;   // any chunk that can hold a city building
    const inCity = x0 > CITY.x0 - cityPad && x0 < CITY.x1 + cityPad && z0 > CITY.z0 - cityPad && z0 < CITY.z1 + cityPad;

    // Trees, then bushes and boulders (denser near the roads, where they frame the view)
    const here = new Set();       // every region with a part in this chunk: each plant belongs to the region it stands in
    for (let i = 0; i < 9; i++) here.add(W.regionAt(x0 + (i % 3 - 1) * CHUNK / 2, z0 + (Math.floor(i / 3) - 1) * CHUNK / 2).id);
    const standing = [];          // what was built here: nothing grows through it
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const p of this.propsByChunk.get(this._chunkKey(cx + dx, cz + dz)) || []) if (p.r > 1.5 && p.kind !== 'bridge') standing.push(p);
    const plants = [];
    for (const region of here) {
      const density = { forest: this.quality === 'high' ? 0.0016 : 0.0011, grass: 0.00028, alpine: 0.0004, coast: 0.0003, desert: 0.00016 }[region] || 0;
      const biome = { forest: 'forest', grass: 'meadow', alpine: 'alpine', coast: 'coast', desert: 'desert' }[region];
      if (!density || coastDist(x0, z0) <= -CHUNK) continue;
      const mixed = here.size > 1, foreign = (x, z) => mixed && W.regionAt(x, z).id !== region;
      const spot = (count, clearance, scale) => {
        const out = [];
        for (let t = 0; t < count * (mixed ? 1.3 : 3) && out.length < count; t++) {
          const x = x0 + (rand() - 0.5) * CHUNK, z = z0 + (rand() - 0.5) * CHUNK;
          if (foreign(x, z) || coastDist(x, z) < 45 || W.rivers.dist(x, z) < clearance * 0.6 || W.underSea(x, z)) continue;
          if (x > CITY.x0 - 90 && x < CITY.x1 + 90 && z > CITY.z0 - 90 && z < CITY.z1 + 90) continue;
          const near = W.nearestGlobal(x, z, 1);
          if (near.idx >= 0 && near.dist < W.samples[near.idx].hw + clearance) continue;
          if (standing.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + clearance * 0.3)) continue;
          const h = W.terrainHeight(x, z);
          if (region === 'alpine' && h > 190) continue;  // above the tree line
          out.push([x, z, scale[0] + rand() * scale[1], rand() * Math.PI * 2, h]);
        }
        return out;
      };
      const q = this.highQ ? 1 : 0.55;
      const trees = spot(Math.round(density * CHUNK * CHUNK * q), 6.5, [0.75, 0.6]);
      yield;
      const under = spot(Math.round(Math.max(6, density * CHUNK * CHUNK * 0.6) * q), 3.5, [0.7, 0.9]);
      yield;
      const grass = [];
      if (this.highQ && hasGrass(biome)) {      // tufts along the verges, thinning out away from the road
        for (let t = 0; t < 900 && grass.length < 260; t++) {
          const x = x0 + (rand() - 0.5) * CHUNK, z = z0 + (rand() - 0.5) * CHUNK, near = W.nearestGlobal(x, z, 1);
          if (near.idx < 0) continue;
          const off = near.dist - W.samples[near.idx].hw;
          if (off < 3.2 || off > 4 + rand() * 26 || coastDist(x, z) < 60 || W.rivers.dist(x, z) < 2.5 || foreign(x, z)) continue;
          grass.push([x, z, 0.8 + rand() * 0.8, rand() * 6.283, W.terrainHeight(x, z)]);
        }
        yield;
      }
      plants.push([biome, trees, 'trees'], [biome, under, 'under'], [biome, grass, 'grass']);
      for (const [layer, list] of [['trees', trees], ['under', under]]) for (const p of list) { const r = solidRadius(biome, layer, p); if (r) chunk.trunks.push([p[0], p[1], r]); }
    }
    if (plants.length) {
      const veg = yield* vegetationSteps(plants, this.highQ);   // one draw call per chunk
      if (veg) group.add(veg);
      yield;
    }

    // City blocks: buildings on lots between the streets
    if (inCity) { this._buildCityLots(chunk, x0, z0); yield; }
    // Roadside props; the solid ones join the chunk's colliders
    const props = this.propsByChunk.get(this._chunkKey(cx, cz));
    if (props) {
      this.propKit.build(group, props);
      for (const p of props) chunk.buildings.push(...p.colliders);
      yield;
    }
    // Terrain, plants, buildings and props share their materials with every other chunk:
    // move them into the world's batches (one draw call per material for all chunks).
    // Cars in showroom windows (LOD objects) stay as they are.
    const underLOD = (o) => { for (let x = o.parent; x && x !== group; x = x.parent) if (x.isLOD) return true; return false; };
    chunk.batched = this.batcher.absorb(group, (m) => m === this.terrainMat || m.userData.shared, underLOD);
    return chunk;
  }

  _buildCityLots(chunk, x0, z0) {
    const W = this.world;
    if (!this.facadeMats) {
      this.facadeMats = { office: facadeMaterial('office'), shop: facadeMaterial('shop'), warehouse: facadeMaterial('shed') };
      this.roofMat = addDetail(new THREE.MeshStandardMaterial({ color: 0x77787a, roughness: 1 }), { mix: [0, 0.6, 0.4], amount: 0.5 });
      this.plantMat = new THREE.MeshStandardMaterial({ color: 0xa8abae, roughness: 0.6, metalness: 0.3 });   // machines on the roofs
      for (const m of [...Object.values(this.facadeMats), this.roofMat, this.plantMat]) m.userData.shared = true;   // reused by every city chunk
    }
    const holder = new THREE.Group();   // merged per material below: one draw call per facade
    for (const b of W.buildings) {
      if (Math.abs(b.x - x0) > CHUNK / 2 || Math.abs(b.z - z0) > CHUNK / 2) continue;
      const { w, d, h } = b;
      const geo = new THREE.BoxGeometry(w, h, d);
      const style = this.facadeMats[b.style] ? b.style : 'office', facade = this.facadeMats[style], seed = Math.floor(b.mat * 997);
      facadeUV(geo, w, h, d, style === 'warehouse' ? 'shed' : style, seed);
      const m = new THREE.Mesh(geo, [facade, facade, this.roofMat, this.roofMat, facade, facade]);
      const gy = W.terrainHeight(b.x, b.z);
      m.position.set(b.x, gy + h / 2 - 0.4, b.z);
      m.rotation.y = b.rot;
      holder.add(m);
      this._roof(m, w, d, h, style, seed);
      chunk.buildings.push(b);
    }
    mergeByMaterial(chunk.group, holder);
    holder.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
    // the squares: a ring of trees round each one
    const trees = [];
    for (const q of W.plazas) {
      if (Math.abs(q.x - x0) > CHUNK / 2 || Math.abs(q.z - z0) > CHUNK / 2) continue;
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * Math.PI * 2, rr = k % 3 === 0 ? q.r * 0.35 : q.r * 0.75;
        const x = q.x + Math.cos(a) * rr, z = q.z + Math.sin(a) * rr;
        trees.push([x, z, 0.8 + ((k * 37) % 10) / 25, a, W.terrainHeight(x, z)]);
      }
    }
    const park = vegetationMesh([['park', trees, 'trees']], this.highQ);
    if (park) chunk.group.add(park);
  }

  /** The edge round a flat roof and what stands on it (children of the building `m`). */
  _roof(m, w, d, h, style, seed) {
    const add = (sx, sy, sz, x, y, z, mat) => { const o = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat); o.position.set(x, h / 2 + y, z); m.add(o); };
    const t = 0.4, up = style === 'office' ? 1.1 : 0.7, r = (k) => ((seed * (k * 2 + 7) * 13) % 101) / 101;
    for (const s of [-1, 1]) { add(w + t, up, t, 0, up / 2 - 0.3, s * d / 2, this.roofMat); add(t, up, d + t, s * w / 2, up / 2 - 0.3, 0, this.roofMat); }
    if (style === 'office') {
      add(w * (0.25 + r(1) * 0.2), 3.2, d * (0.25 + r(2) * 0.2), (r(3) - 0.5) * w * 0.35, 1.6, (r(4) - 0.5) * d * 0.35, this.roofMat);
      if (h > 40) add(0.25, 9 + r(5) * 8, 0.25, (r(3) - 0.5) * w * 0.35, 7, (r(4) - 0.5) * d * 0.35, this.plantMat);
    }
    const n = style === 'warehouse' ? 4 : 3;
    for (let i = 0; i < n; i++) add(1.8 + r(i + 6) * 1.6, 1.2, 1.6, (r(i + 10) - 0.5) * w * 0.7, 0.6, (r(i + 14) - 0.5) * d * 0.7, this.plantMat);
  }

  // ------------------------------------------------------------ Game loop
  setPaused(p) { this.paused = p; if (p) this.audio.stopEngines(); else this._setupAudio(); }

  /** Hide the world while a circuit event runs. */
  suspend() {
    this.suspended = true;
    this.audio.stopEngines();
    this.hud.hide();
    this.input.setTouchVisible(false);
    this.endDrift(true); this.zone = null;
    this.street.cancel();
  }

  /** Back from an event: car parked at the event marker. */
  resume(marker) {
    this.suspended = false;
    if (marker) this.placeAt(marker.idx, 4);
    this.car.input.throttle = 0; this.car.input.brake = 0;
    this.hud.show();
    this._streamChunks(true); this._cullProps(true);
    snapChaseCamera(this.camera, this.car, this.tmp2);
    this._setupAudio();
    this.input.setTouchVisible(true, 'roam');
    this.prompt = null; this.promptCooldown = 2;
    this.turfCheck();
  }

  /** Fast travel to a marker; the land there is built in steps, with `tick` awaited between them. */
  async travelTo(marker, tick) {
    this.street.cancel();
    this.placeAt(marker.idx, 4);
    this._updateRoute();
    this.endDrift(true); this.zone = null;
    this._evictChunks();
    this.batcher.compact();      // the old area's slots rarely fit the new one's pieces
    await this._buildAll(tick, 0.05, 0.95);
    this._cullProps(true);
    snapChaseCamera(this.camera, this.car, this.tmp2);
    aimSun(this.sun, this.tmp2.copy(this.car.pos));
    this.promptCooldown = 2;
    this.hud.popup(marker.name.toUpperCase(), 'fast travel');
  }

  resetCar() {
    this.placeAt(this.world.nearestIndex(this.car.pos));      // however far out in the wilds
    this.endDrift(true); this.zone = null;
  }

  update(dt) {
    if (this.paused || this.suspended) return;
    dt = Math.min(dt, MAX_FRAME);
    this.time += dt;
    this.seaTime.value = wind.value = this.time;
    const car = this.car;
    const p = this.profile;
    const ctl = getControl(p.settings.p1Control);
    this.input.vf = car.vf;
    const r = this.input.read(ctl.scheme === 'none' ? 'wasd' : ctl.scheme, this.padIndex(), 0);
    car.input.throttle = r.throttle; car.input.brake = r.brake; car.input.steer = r.steer; car.input.handbrake = r.handbrake;
    if (r.reset) this.resetCar();
    const accept = this.input.justPressed('Enter') || this.input.justPressed('NumpadEnter') || this.input.justPressed('KeyE') || this._padJust(0);
    if ((this.input.justPressed('KeyM') || this.input.justPressed('Tab') || this._padJust(8))) this.requestMap = true;
    if (this.promptCooldown > 0) this.promptCooldown -= dt;
    if (accept && this.prompt && this.promptCooldown <= 0) { this.acceptPrompt(); if (this.paused || this.suspended) return; }

    const prevIdx = car.trackIdx;
    const prevPos = this.tmp.copy(car.pos);
    const steps = substeps(dt), sdt = dt / steps, env = this.env || (this.env = { track: this.world, live: true });
    env.live = !this.hold;      // on the line before a boss race: engines running, wheels locked
    let wall = 0;     // the hardest hit of the frame (each step starts its own at 0)
    for (let s = 0; s < steps; s++) {
      car.update(sdt, env);
      this._collideWorld(car);
      if (car.wallHit > wall) wall = car.wallHit;
    }
    car.wallHit = wall;
    this.traffic.update(dt);
    this.street.update(dt);
    // car-to-car hits: shake and sound scale with the change of speed (ΔV) the hit gave us
    this.crashCd = (this.crashCd || 0) - dt;
    if (car.carHit > 1.5) {
      this.camera.userData.shake = Math.max(this.camera.userData.shake, crashShake(car.carHit));
      this.audio.impact(car.carHit);
      if (car.carHit > 6 && this.crashCd <= 0) { this.crashCd = 2; this.hud.toast(`Crash · ΔV ${fmtSpeed(car.carHit * 3.6)}`); }
    }
    car.carHit = 0;
    const moved = Math.hypot(car.pos.x - prevPos.x, car.pos.z - prevPos.z);
    this.prog.stats.distance = (this.prog.stats.distance || 0) + moved / 1000;

    this._updateZones(car, prevIdx, dt);
    this._updateBoards(car);
    this._updateMarkers(car, dt);
    this.routeTimer = (this.routeTimer || 0) - dt;
    if (this.waypoint && this.routeTimer <= 0) { this.routeTimer = 0.4; this._updateRoute(); }

    // Effects, camera, sound
    this.fx.setViewport(this.viewport.h * this.renderer.getPixelRatio(), this.camera.fov);
    const drivers = this.drivers || (this.drivers = []);
    drivers.length = 0; drivers.push(car);
    for (const r of this.street.rivals) if (!r.parked) drivers.push(r.car);
    this.fx.update(drivers, dt);
    if (car.wallHit > 4) { this.camera.userData.shake = Math.min(0.6, car.wallHit * 0.05); this.audio.impact(car.wallHit); }
    if (car.landed > 3) {         // down from a jump, or hard over a bump
      this.camera.userData.shake = Math.max(this.camera.userData.shake, Math.min(0.5, car.landed * 0.035));
      if (car.landed > 4.5) { this.audio.impact(car.landed * 0.6); this.fx.land(car, car.landed); }
    }
    car.landed = 0;
    updateChaseCamera(this.camera, car, dt, this.tmp2);
    aimSun(this.sun, this.tmp2.copy(car.pos));
    if (this.engine) this.audio.updateEngine(this.engine, clamp(car.speed / car.stats.maxSpeed, 0, 1), car.input.throttle, car.drifting || (car.input.handbrake && car.speed > 5), 1);
    if (this.engine) {
      const dirt = this.world.roadOf(car.trackIdx)?.kind === 'dirt';
      this.audio.updateRoad(this.engine, car.speed, car.offroad || dirt);
      // the traffic nearest the camera
      const e = this.camera.matrixWorld.elements, rl = Math.hypot(e[0], e[2]) || 1;
      this.audio.updateCrowd([...this.street.rivals.map((r) => ({ key: 'cr' + r.id, x: r.car.pos.x, z: r.car.pos.z, speedFrac: clamp(r.car.speed / r.car.stats.maxSpeed, 0, 1), throttle: r.car.input.throttle })),
        ...this.traffic.cars.map(t => ({ key: 'tr' + t.id, x: t.pos.x, z: t.pos.z, speedFrac: clamp(t.speed / 50, 0, 1), throttle: 0.4 }))],
        { x: this.camera.position.x, z: this.camera.position.z, rx: e[0] / rl, rz: e[2] / rl });
    }
    for (const ring of this.eventRings) ring.material.opacity = 0.45 + 0.3 * Math.sin(this.time * 3);

    this._streamChunks(false, dt);
    this._cullProps();
    this.hud.update(dt);

    this.saveTimer += dt;
    if (this.saveTimer > 6) { this.saveTimer = 0; this.saveState(); }
  }

  padIndex() {
    const m = /^pad(\d+)$/.exec(this.profile.settings.p1Control || '');
    return m ? +m[1] : (this.input.gamepad(0) ? 0 : -1);
  }

  _padJust(button) {
    const pi = this.padIndex();
    if (pi < 0) return false;
    const gp = this.input.gamepad(pi);
    const down = !!(gp && gp.buttons[button] && gp.buttons[button].pressed);
    const key = `hz:${pi}:${button}`;
    const was = this.input.padPressed.get(key);
    this.input.padPressed.set(key, down);
    return down && !was;
  }

  /** The shoreline (a little way into the water), buildings, tree trunks and boulders are solid. */
  _collideWorld(car) {
    let hit = 0;
    const push = (nx, nz, pen) => {
      car.pos.x += nx * pen; car.pos.z += nz * pen;
      const vn = car.vel.x * nx + car.vel.z * nz;
      if (vn < 0) { hit = Math.max(hit, -vn); car.vel.x -= nx * vn * 1.3; car.vel.z -= nz * vn * 1.3; }
    };
    // wading out to sea: pushed back toward the beach
    const DEEP = -20;
    const d = coastDist(car.pos.x, car.pos.z);
    if (d < DEEP) {
      const e = 3;
      let gx = coastDist(car.pos.x + e, car.pos.z) - coastDist(car.pos.x - e, car.pos.z);
      let gz = coastDist(car.pos.x, car.pos.z + e) - coastDist(car.pos.x, car.pos.z - e);
      const gl = Math.hypot(gx, gz) || 1;
      push(gx / gl, gz / gl, DEEP - d);
    }
    // a river: the car drives through it anywhere, water up to the door sills slowing it down
    const rv = this.world.rivers.at(car.pos.x, car.pos.z), wet = rv && rv.d < 0 ? clamp((rv.y + 0.12 - car.pos.y) / FORD, 0, 1) : 0;
    if (wet > 0.3 && car.wade <= 0.3 && car.speed > 6) { car.plunge = Math.min(1, car.speed / 30); if (car.isPlayer) this.audio.impact(4 * car.plunge, 1500, 0.55); }
    car.wade = wet;
    // under a bridge: the bank below its end is a wall, and the deck a ceiling
    const W = this.world, s = W.samples[car.trackIdx], bank = W.abutment(car.pos, car.trackIdx);
    if (bank) push(bank.x, bank.z, bank.depth);
    if (car.under && s.br && !W.underBridge(s, car.pos.y)) { car.pos.y = s.p.y - 1.62; car.vy = Math.min(car.vy, 0); }
    car.under = W.underBridge(s, car.pos.y);
    // buildings in the surrounding chunks (each is a box turned to face its street)
    const ccx = Math.floor(car.pos.x / CHUNK), ccz = Math.floor(car.pos.z / CHUNK);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const c = this.chunks.get(this._chunkKey(ccx + dx, ccz + dz));
      if (!c) continue;
      if (car.rough > 0) for (const [x, z, r] of c.trunks) {
        const ox = car.pos.x - x, oz = car.pos.z - z;
        if (ox * ox + oz * oz > (r + 3) * (r + 3)) continue;
        // the car as two circles, one over each axle: a glancing hit turns it round the trunk
        for (const a of [1.3, -1.2]) {
          const fx = Math.sin(car.heading), fz = Math.cos(car.heading), px = car.pos.x + fx * a - x, pz = car.pos.z + fz * a - z, d = Math.hypot(px, pz) || 0.01, pen = r + 0.92 - d;
          if (pen <= 0) continue;
          push(px / d, pz / d, pen);
          car.heading += clamp((px * fz - pz * fx) / d * Math.sign(a) * pen * 0.45, -0.12, 0.12);
        }
      }
      for (const b of c.buildings) {
        const ox = car.pos.x - b.x, oz = car.pos.z - b.z;
        if (ox * ox + oz * oz > (b.r + 3) * (b.r + 3) || car.pos.y < b.deck - 1.6) continue;      // (or passing under a bridge)
        const cs = Math.cos(b.rot), sn = Math.sin(b.rot);
        const lx = ox * cs - oz * sn, lz = ox * sn + oz * cs;     // car in the building's own frame
        const px = b.hw + 1.1 - Math.abs(lx), pz = b.hd + 1.1 - Math.abs(lz);
        if (px <= 0 || pz <= 0) continue;
        // push out along the shallower local axis, back in world space
        if (px < pz) { const sx = Math.sign(lx || 1); push(sx * cs, -sx * sn, px); }
        else { const sz = Math.sign(lz || 1); push(sz * sn, sz * cs, pz); }
      }
    }
    if (hit > 0) {
      const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
      car.vf = car.vel.x * fx + car.vel.z * fz;
      car.vr = car.vel.x * -fz + car.vel.z * fx;
      car.wallHit = Math.max(car.wallHit, hit);
    }
  }

  // ------------------------------------------------------------ Skills: traps, drift & speed zones, boards
  _updateZones(car, prevIdx, dt) {
    const W = this.world;
    const idx = car.trackIdx;
    const s = W.samples[idx];
    const onRoad = Math.abs(W.lateral(car.pos, idx)) < s.hw + 3;
    const sameRoad = W.samples[prevIdx].road === s.road && Math.abs(idx - prevIdx) < 60;
    const lo = Math.min(prevIdx, idx), hi = Math.max(prevIdx, idx);
    const crossed = (i) => sameRoad && onRoad && i > lo && i <= hi && car.speed > 2;

    // Speed traps
    for (const t of W.traps) if (crossed(t.idx)) this._trap(t, car.speed * 3.6);

    // Drift zones
    if (this.drift) {
      const z = this.drift.zone;
      const inside = W.roadOf(idx).id === z.road && W.inRange(idx, z.i0 - 2, z.i1 + 2);
      if (car.drifting && onRoad) this.drift.score += Math.abs(car.vr) * car.speed * dt * 2.2 * (1 + car.speed / 60);
      if (car.speed < 1.5) this.drift.stopped += dt; else this.drift.stopped = 0;
      if (!inside || this.drift.stopped > 2) this.endDrift(this.drift.stopped > 2 || !sameRoad);
    } else if (onRoad) {
      for (const z of W.drifts) if ((crossed(z.i0) && idx > prevIdx) || (crossed(z.i1) && idx < prevIdx)) {
        this.drift = { zone: z, score: 0, stopped: 0 };
        this.hud.popup('DRIFT ZONE', z.lengthM + ' m · slide to the END gantry');
      }
    }

    // Speed zones (average speed between the gantries, either direction)
    if (this.zone) {
      const z = this.zone.zone;
      this.zone.time += dt;
      const exitIdx = this.zone.dir > 0 ? z.i1 : z.i0;
      const entryIdx = this.zone.dir > 0 ? z.i0 : z.i1;
      if (crossed(exitIdx)) { this._zoneDone(z, this.zone.time); this.zone = null; }
      else if (crossed(entryIdx) || !onRoad && Math.abs(W.lateral(car.pos, idx)) > s.hw + 12 || W.roadOf(idx).id !== z.road) { this.zone = null; this.hud.toast('Speed zone cancelled'); }
    } else if (onRoad) {
      for (const z of W.zones) {
        if (crossed(z.i0) && idx > prevIdx) { this.zone = { zone: z, time: 0, dir: 1 }; this.hud.popup('SPEED ZONE', z.lengthM + ' m · average speed counts'); }
        else if (crossed(z.i1) && idx < prevIdx) { this.zone = { zone: z, time: 0, dir: -1 }; this.hud.popup('SPEED ZONE', z.lengthM + ' m · average speed counts'); }
      }
    }
    this.hud.live = this.drift ? { label: 'DRIFT ZONE', value: Math.round(this.drift.score).toLocaleString() } : this.zone ? { label: 'SPEED ZONE', value: this.zone.time.toFixed(1) + ' s' } : null;
  }

  _stars(value, thresholds) { let n = 0; for (const t of thresholds) if (value >= t) n++; return n; }
  _starStr(n) { return '★'.repeat(n) + '☆'.repeat(3 - n); }

  _trap(t, kph) {
    const stars = this._stars(kph, t.stars);
    const prev = this.prog.traps[t.id] || 0;
    const prevStars = this._stars(prev, t.stars);
    const best = kph > prev;
    if (best) this.prog.traps[t.id] = Math.round(kph);
    this.audio.lap();
    this.hud.popup(`${fmtSpeed(kph)} · ${this._starStr(stars)}`, best ? (prev ? 'SPEED TRAP · NEW BEST' : 'SPEED TRAP') : `SPEED TRAP · best ${fmtSpeed(prev)}`);
    this._reward(stars - prevStars, 300);
  }

  endDrift(cancel = false) {
    if (!this.drift) return;
    const { zone, score } = this.drift;
    this.drift = null;
    if (cancel || score < 50) { this.hud.toast('Drift zone ended'); return; }
    const stars = this._stars(score, zone.stars);
    const prev = this.prog.drifts[zone.id] || 0;
    const prevStars = this._stars(prev, zone.stars);
    if (score > prev) this.prog.drifts[zone.id] = Math.round(score);
    this.audio.lap();
    this.hud.popup(`${Math.round(score).toLocaleString()} · ${this._starStr(stars)}`, score > prev ? 'DRIFT ZONE · NEW BEST' : `DRIFT ZONE · best ${Math.round(prev).toLocaleString()}`);
    this._reward(stars - prevStars, 300);
  }

  _zoneDone(z, time) {
    const avg = (z.lengthM / Math.max(0.1, time)) * 3.6;
    const stars = this._stars(avg, z.stars);
    const prev = this.prog.zones[z.id] || 0;
    const prevStars = this._stars(prev, z.stars);
    if (avg > prev) this.prog.zones[z.id] = Math.round(avg);
    this.audio.lap();
    this.hud.popup(`${fmtSpeed(avg)} avg · ${this._starStr(stars)}`, avg > prev ? 'SPEED ZONE · NEW BEST' : `SPEED ZONE · best ${fmtSpeed(prev)}`);
    this._reward(stars - prevStars, 300);
  }

  /** New stars earned → XP and credits. */
  _reward(newStars, xpPerStar) {
    if (newStars <= 0) return;
    this.addXp(newStars * xpPerStar);
    this.profile.money += newStars * 250;
    this.hud.toast(`+${(newStars * 250).toLocaleString()} cr → wallet`);
    this.turfCheck();
    this.saveState();
  }

  addXp(n) {
    const before = levelForXp(this.prog.xp).level;
    this.prog.xp += n;
    this.hud.toast(`+${n} XP`);
    const after = levelForXp(this.prog.xp).level;
    if (after > before) {
      this.profile.money += 2000 * (after - before);
      setTimeout(() => this.hud.popup(`LEVEL ${after}`, `+${(2000 * (after - before)).toLocaleString()} cr → wallet`), 900);
      this.audio.finish();
      this.onLevel(after);
    }
  }

  /** Passing traffic closely at speed. */
  nearMiss() {
    this.hud.toast('NEAR MISS +40 XP');
    this.prog.xp += 40;
  }

  _updateBoards(car) {
    if (car.speed < 3) return;
    for (const b of this.world.boards) {
      const m = this.boardMeshes.get(b.id);
      if (!m) continue;
      const dx = car.pos.x - b.x, dz = car.pos.z - b.z;
      if (dx * dx + dz * dz > 3.4 * 3.4) continue;
      this.props.remove(m); disposeGroup(m); this.boardMeshes.delete(b.id);
      this.prog.boards.push(b.id);
      this.audio.impact(6);
      this.hud.popup('BONUS BOARD', `${this.prog.boards.length} / ${this.world.boards.length} found`);
      this.addXp(BOARD_XP);
      this.turfCheck();
      this.saveState();
    }
  }

  /** Discovery of markers and the "start event" prompt. */
  _updateMarkers(car, dt = 1 / 60) {
    const W = this.world;
    this.prompt = null;
    for (const m of W.markers) {
      const dx = car.pos.x - m.x, dz = car.pos.z - m.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 130 * 130 && !this.prog.discovered.includes(m.id)) {
        this.prog.discovered.push(m.id);
        this.hud.toast(`Discovered ${m.name}`);
        this.addXp(100);
      }
      if (m.kind === 'event' || m.kind === 'series') {
        const s = W.samples[m.idx];
        const ex = car.pos.x - s.p.x, ez = car.pos.z - s.p.z;
        const r = Math.max(15, s.hw + 5);
        if (ex * ex + ez * ez < r * r) this.prompt = m;
      } else if (m.kind === 'garage' && d2 < 9 * 9) this.prompt = m;
    }
    // someone on the road wants to race, or a boss is waiting (not while a race is on)
    if (this.street.busy) this.prompt = null;
    if (!this.prompt && this.street.offer) this.prompt = { kind: 'street', ...this.street.offer };
    // guide: reaching the first event's ring moves the tour on; the last tip times out
    this.guideTimer = (this.guideTimer || 0) + dt;
    if (this.prog.guide === 'event' && this.prompt && this.prompt.kind === 'event') this._guideStep('race');
    else if ((this.prog.guide === 'race' || this.prog.guide === 'crews') && this.guideTimer > 18) this._guideStep('done');
    if (this.waypoint) {
      const d = Math.hypot(car.pos.x - this.waypoint.x, car.pos.z - this.waypoint.z);
      if (d < 35 && this.waypoint.kind !== 'street') { this.hud.toast(`Arrived: ${this.waypoint.kind === 'custom' ? 'waypoint' : this.waypoint.name}`); this.setWaypoint(null); }
    }
  }

  // ------------------------------------------------------------ Progress summary (for the map screen)
  summary() {
    const W = this.world, P = this.prog;
    const stars = (list, key) => list.reduce((a, z) => a + this._stars(P[key][z.id] || 0, z.stars), 0);
    return {
      level: levelForXp(P.xp), xp: P.xp, money: this.profile.money,
      events: Object.keys(P.events).length, eventsTotal: W.events.length,
      trapStars: stars(W.traps, 'traps'), trapTotal: W.traps.length * 3,
      driftStars: stars(W.drifts, 'drifts'), driftTotal: W.drifts.length * 3,
      zoneStars: stars(W.zones, 'zones'), zoneTotal: W.zones.length * 3,
      boards: P.boards.length, boardsTotal: W.boards.length,
      distance: P.stats.distance || 0,
      discovered: W.markers.filter((m) => P.discovered.includes(m.id)).length, markers: W.markers.length,
      regions: this.turf.owned().length, regionsTotal: REGION_IDS.length, duels: P.stats.duels || 0,
    };
  }

  markerBest(m) {
    const P = this.prog;
    if (m.kind === 'trap') return P.traps[m.id] ? `${fmtSpeed(P.traps[m.id])} · ${this._starStr(this._stars(P.traps[m.id], m.stars))}` : 'Not set';
    if (m.kind === 'drift') return P.drifts[m.id] ? `${P.drifts[m.id].toLocaleString()} pts · ${this._starStr(this._stars(P.drifts[m.id], m.stars))}` : 'Not set';
    if (m.kind === 'zone') return P.zones[m.id] ? `${fmtSpeed(P.zones[m.id])} avg · ${this._starStr(this._stars(P.zones[m.id], m.stars))}` : 'Not set';
    if (m.kind === 'event') return P.events[m.id] ? `Best finish: P${P.events[m.id]}` : 'Not raced yet';
    if (m.kind === 'series') return this.seriesStatus(m.series).text;
    if (m.kind === 'boss') return `Beat ${m.crew.boss} and ${this.regionName(m.region)} is yours`;
    if (m.kind === 'garage') return { hq: 'Your cars: switch, paint, upgrade', dealer: 'Browse and buy cars', tuning: 'Upgrade your car' }[m.type];
    return '';
  }

  // ------------------------------------------------------------ The Takeover
  regionName(id) { return REGIONS.find((r) => r.id === id).name; }

  /** Say what has just changed on the ground: percentages taken, a boss coming out. */
  turfCheck() {
    for (const c of this.turf.changes()) {
      const name = this.regionName(c.region);
      if (!c.ready) { if (c.to < 100) this.hud.toast(`${name}: ${c.to}% yours`); continue; }
      const boss = this.street.bossMarker(c.region);
      setTimeout(() => {
        if (this.disposed) return;
        this.hud.popup(`${c.crew.boss.toUpperCase()} IS OUT`, `The ${c.crew.name}' boss wants to race you for ${name}`, 4.5);
        this.audio.beep(180, 0.5, 'sawtooth', 0.18);
        if (!this.waypoint && !this.street.busy) this.setWaypoint(boss);
      }, 1800);
    }
  }

  /** A region has just become yours: its flags change colour. */
  regionTaken(crew) { this.flags.refresh(); this.turf.changes(); this.hud.regionTimer = 0; return crew; }

  /** Markers for the map and the radar: the world's own and the bosses who are out. */
  markers() { return [...this.world.markers, ...this.street.bosses()]; }

  /** Enter, or a tap on the prompt. */
  acceptPrompt() {
    const m = this.prompt;
    if (!m) return;
    if (m.kind === 'street') { this.promptCooldown = 0.6; this.prompt = null; this.street.accept(); return; }
    if (m.kind === 'event' && (this.prog.guide === 'event' || this.prog.guide === 'race')) this._guideStep('done');
    this.onEvent(m);
  }

  /** A championship's state for prompts and the map: { text, locked, next }. */
  seriesStatus(id) {
    const series = getSeries(id), st = seriesState(this.profile, id), lock = seriesLock(this.profile, series);
    if (lock) {
      const why = [lock.rank ? `finish ${series.requireRank === 1 ? '1st' : 'top ' + series.requireRank} in ${getSeries(series.requires).name}` : '', lock.level ? `reach level ${series.level}` : ''].filter(Boolean).join(' and ');
      return { locked: true, text: `Locked: ${why}` };
    }
    if (st.complete) return { text: st.finalRank === 1 ? 'Champion 🏆' : `Finished ${st.finalRank}${['th', 'st', 'nd', 'rd'][st.finalRank] || 'th'}` };
    const next = series.events[st.event];
    return { next, nextName: getTrack(next.track).name, text: `Round ${st.event + 1} of ${series.events.length}` };
  }

  saveState() {
    this.prog.pos = [+this.car.pos.x.toFixed(1), +this.car.pos.z.toFixed(1), +this.car.heading.toFixed(3)];
    this.onSave();
  }

  // ------------------------------------------------------------ GPS
  setWaypoint(marker) {
    this.waypoint = marker || null;
    this.routeTimer = 0;
    this._updateRoute();
  }

  _updateRoute() {
    const wp = this.waypoint;
    if (!wp || wp.idx === undefined) { this.route = null; this.routeIdx = null; return; }
    this.route = this.world.route(this.car.trackIdx, wp.idx);
    this.routeIdx = this.world.routeIndices(this.route, 2);
  }

  /**
   * The next instruction on the route: { text, dist (m), turn: left|right|ahead|back|arrive }.
   */
  routeGuide() {
    const r = this.route, W = this.world, car = this.car;
    if (!r || !r.legs.length) return null;
    const legs = r.legs, l0 = legs[0], road0 = W.roads[l0.road];
    // driving the wrong way along the first leg?
    const s0 = W.samples[W.roadWrap(road0, road0.i0 + l0.from, true)];
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    const along = (s0.t.x * fx + s0.t.z * fz) * l0.dir;
    if (along < -0.3 && r.length > 60) return { text: 'Turn around', dist: 0, turn: 'back' };
    if (legs.length === 1) return { text: r.length < 120 ? 'Arriving' : `Follow ${road0.name}`, dist: r.length, turn: r.length < 120 ? 'arrive' : 'ahead' };
    const l1 = legs[1], road1 = W.roads[l1.road];
    const hAt = (road, li, dir) => { const s = W.samples[W.roadWrap(road, road.i0 + li, true)]; return s.heading + (dir < 0 ? Math.PI : 0); };
    const h0 = hAt(road0, l0.from + l0.dir * Math.max(0, l0.len - 6), l0.dir);
    const h1 = hAt(road1, l1.from + l1.dir * Math.min(l1.len, 8), l1.dir);
    let d = h1 - h0;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const turn = Math.abs(d) < 0.35 ? 'ahead' : d < 0 ? 'right' : 'left';
    const text = turn === 'ahead' ? `Continue onto ${road1.name}` : `Turn ${turn} onto ${road1.name}`;
    return { text, dist: l0.len * W.spacing, turn };
  }

  render() {
    const r = this.renderer;
    drawViews(r, [{ scene: this.scene, camera: this.camera, x: 0, y: 0, w: this.viewport.w, h: this.viewport.h }]);
  }

  dispose() {
    this.audio.stopEngines();
    this.disposed = true;
    this.street.dispose();
    this.flags.dispose();
    this.hud.dispose();
    this.fx.dispose();
    this.input.setTouchVisible(false);
    disposeEnvironment(this.envTex);
    disposeScene(this.scene);   // everything, lights' shadow maps and every texture slot included
    this.batcher.dispose();     // and the batches' own matrix textures
    // materials shared between chunks are only reachable through loaded chunks: free them
    // directly in case none of the chunks that use them is loaded now
    this.propKit.dispose();
    for (const m of [...Object.values(this.facadeMats || {}), this.roofMat, this.plantMat]) m?.dispose();
    releaseShadowTextures(this.renderer);
  }
}

// ------------------------------------------------------------------ Helpers
/**
 * Runs of consecutive local sample indices along a road where `keep(li)` holds, as
 * [from, to] pairs (inclusive, sharing their end samples so strips join up). A loop's
 * run may continue past N - 1 (indices are taken modulo N).
 */
/**
 * Merge [geometry, material] pieces into one mesh per material per square tile (by the
 * piece's centre). Pieces carry position, normal, uv and aSnow; the source geometries are freed.
 */
function mergeByTile(pieces, tile) {
  const bins = new Map();
  for (const [geo, mat] of pieces) {
    geo.computeBoundingBox();
    const c = geo.boundingBox.getCenter(new THREE.Vector3());
    const key = mat.uuid + ':' + Math.floor(c.x / tile) + ',' + Math.floor(c.z / tile);
    if (!bins.has(key)) bins.set(key, { mat, list: [] });
    bins.get(key).list.push(geo);
  }
  const out = [];
  for (const { mat, list } of bins.values()) {
    let nv = 0, ni = 0;
    for (const g of list) { nv += g.attributes.position.count; ni += g.index.count; }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), snow = new Float32Array(nv), idx = new Uint32Array(ni);
    let vo = 0, io = 0;
    for (const g of list) {
      pos.set(g.attributes.position.array, vo * 3);
      nor.set(g.attributes.normal.array, vo * 3);
      uv.set(g.attributes.uv.array, vo * 2);
      snow.set(g.attributes.aSnow.array, vo);
      const I = g.index.array;
      for (let i = 0; i < I.length; i++) idx[io++] = I[i] + vo;
      vo += g.attributes.position.count;
      g.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('aSnow', new THREE.BufferAttribute(snow, 1));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();
    out.push(new THREE.Mesh(geo, mat));
  }
  return out;
}

function runs(road, keep) {
  const N = road.n, last = road.closed ? N : N - 1;
  const out = [];
  let start = -1;
  for (let li = 0; li <= last; li++) {
    const k = keep(li % N);
    if (k && start < 0) start = li;
    if ((!k || li === last) && start >= 0) {
      // a run ends on the first excluded sample so neighbouring strips share it and meet
      if (li > start) out.push([start, li]);
      start = -1;
    }
  }
  // a loop whose run wraps through index 0: join the last run onto the first
  if (road.closed && out.length > 1 && out[0][0] === 0 && out[out.length - 1][1] === last) {
    const tail = out.pop();
    out[0] = [tail[0], out[0][1] + N];
  }
  return out;
}

/** Free a group's GPU resources, keeping geometry, materials and textures marked shared. */
function disposeGroup(root, all = false) {
  root.traverse(o => {
    if (o.geometry && (all || !o.geometry.userData.shared)) o.geometry.dispose();
    if (o.material) {
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of ms) {
        if (!all && m.userData.shared) continue;
        for (const k of Object.keys(m)) if (m[k] && m[k].isTexture && (all || !m[k].userData.shared)) m[k].dispose();
        m.dispose();
      }
    }
  });
}

/** The colours of the land. */
const C = {
  grass: new THREE.Color(0x6c9340), grassAlt: new THREE.Color(0x5a8236), forest: new THREE.Color(0x537838), desert: new THREE.Color(0xc99f67), desertAlt: new THREE.Color(0xb27f50),
  rock: new THREE.Color(0x85827c), snow: new THREE.Color(0xf1f5fa), snowAlt: new THREE.Color(0xdfe8f2), city: new THREE.Color(0x96948e), sand: new THREE.Color(0xd3c096), seabed: new THREE.Color(0x4b6b62), bank: { meadow: new THREE.Color(0x8d8468), forest: new THREE.Color(0x5a5342), desert: new THREE.Color(0xb27a4e) }, coast: new THREE.Color(0x7b9c4a),
};
const tmpC = new THREE.Color();
/** Ground colour at a point and, in `cover`, the shares of [grass, sand, rock, snow] for the ground shader. */
function groundColor(W, x, z, h, out, cover) {
  const w = W.regionWeights(x, z);
  const n = fbm(x, z, 60, 2, 21) * 0.5 + 0.5, snow = tmpC.copy(C.snow).lerp(C.snowAlt, n);   // Frostpeak is white from end to end; the shader bares the rock on its cliffs
  out.setRGB(snow.r * w.alpine, snow.g * w.alpine, snow.b * w.alpine);
  const add = (c, k) => { if (k > 0.001) out.add(tmpC.copy(c).multiplyScalar(k)); };
  add(tmpC.copy(C.grass).lerp(C.grassAlt, n), w.grass);
  add(C.forest, w.forest);
  add(tmpC.copy(C.desert).lerp(C.desertAlt, n), w.desert);
  add(C.city, w.city);
  add(C.coast, w.coast);
  cover[0] = w.grass + w.forest + w.coast; cover[1] = w.desert; cover[2] = 0; cover[3] = w.alpine;   // the city is paved
  // beaches all round the island (under the mountains a narrow strip of rocks: the snow reaches almost to the water), sea bed beyond
  const cd = coastDist(x, z);
  const beach = 1 - smoothstep(25 - 10 * w.alpine, 120 - 70 * w.alpine, cd);
  if (beach > 0) {
    out.lerp(tmpC.copy(C.sand).lerp(C.rock, w.alpine * 0.85), beach);
    for (let k = 0; k < 4; k++) cover[k] *= 1 - beach;
    cover[1] += beach * (1 - w.alpine * 0.85); cover[2] += beach * w.alpine * 0.85;
  }
  if (cd < 0) out.lerp(C.seabed, smoothstep(0, -120, cd));
  // river banks: pebbles and mud at the water's edge, red sand in the desert
  const rv = W.rivers.at(x, z);
  if (rv && rv.d < 13) {
    const k = (1 - smoothstep(1, 13, rv.d)) * (1 - beach);
    out.lerp(C.bank[rv.river.look], k);
    for (let q = 0; q < 4; q++) cover[q] *= 1 - k;
    cover[rv.river.look === 'forest' ? 2 : 1] += k;
  }
  out.multiplyScalar(0.92 + n * 0.16);
}

function textTexture(text, bg, fg, w = 1024, h = 128, font = 'italic 900 64px Arial') {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = fg; ctx.fillRect(0, 0, w, 10); ctx.fillRect(0, h - 10, w, 10);
  ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const label = text.toUpperCase();
  const m = /(\d+)px/.exec(font);
  if (m) {
    let px = +m[1];
    while (px > 20 && ctx.measureText(label).width > w - 70) { px -= 4; ctx.font = font.replace(/\d+px/, px + 'px'); }
  }
  ctx.fillText(label, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Two posts and a banner beam across the road. `camera` adds a speed-camera box. */
function makeGantry(span, text, bg, fg, height = 6.4, camera = false) {
  const g = new THREE.Group();
  const postMat = new THREE.MeshStandardMaterial({ color: 0x8a8f99, metalness: 0.5, roughness: 0.4 });
  const postGeo = new THREE.BoxGeometry(0.45, height, 0.45);
  for (const sd of [1, -1]) { const post = new THREE.Mesh(postGeo, postMat); post.position.set(sd * (span / 2), height / 2, 0); g.add(post); }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(span + 1, 1.4, 0.8), new THREE.MeshStandardMaterial({ map: textTexture(text, bg, fg), roughness: 0.6 }));
  beam.position.set(0, height - 0.2, 0); g.add(beam);
  if (camera) {
    const cam = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.6, 1.2), new THREE.MeshStandardMaterial({ color: 0x222228, metalness: 0.6, roughness: 0.3 }));
    cam.position.set(0, height - 1.3, 0.3); g.add(cam);
    const lens = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 8), new THREE.MeshStandardMaterial({ color: 0x8fd0ff, emissive: 0x8fd0ff, emissiveIntensity: 2 }));
    lens.position.set(0, height - 1.3, 0.95); g.add(lens);
  }
  return g;
}

/** Roadside sign with the event name. */
function makeSign(text, color, x, y, z, heading) {
  const g = new THREE.Group();
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 3.2, 6), new THREE.MeshStandardMaterial({ color: 0x8a8f99 }));
  post.position.y = 1.6; g.add(post);
  const board = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.3, 0.16), new THREE.MeshStandardMaterial({ map: textTexture(text, '#15171d', color, 1024, 300, 'italic 900 150px Arial'), roughness: 0.6 }));
  board.position.y = 3.6; g.add(board);
  g.position.set(x, y, z); g.rotation.y = heading;
  return g;
}

/** Tall translucent light beam marking a point of interest from afar. */
function makeBeam(color, x, y, z, h) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.6, h, 10, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false }));
  m.userData.beam = true;   // always drawn: see Horizon._cullProps
  m.position.set(x, y + h / 2, z);
  return m;
}

function makeBoardTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 320;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1f9a58'; ctx.fillRect(0, 0, 512, 320);
  ctx.fillStyle = '#3ddc84'; ctx.fillRect(16, 16, 480, 288);
  ctx.fillStyle = '#0b3d22'; ctx.font = 'italic 900 150px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('XP', 256, 150);
  ctx.font = '700 44px Arial'; ctx.fillText('BONUS BOARD', 256, 262);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.userData.shared = true;
  return t;
}

export { REGIONS };
