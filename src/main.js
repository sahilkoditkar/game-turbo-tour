import * as THREE from 'three';
import { Input, getControl, connectedPads, TOUCH_DEFAULTS } from './input.js';
import { AudioSystem } from './audio.js';
import { UI, loadMap } from './ui.js';
import { MenuNav } from './menunav.js';
import { Loading, paint } from './loading.js';
import { disposeCarMesh } from './carmodels.js';
import { cameraPrefs, VIEWS } from './scenekit.js';
import { setupRenderer } from './look.js';
import { setFinish, drawViews, compile } from './post.js';
import { studioEnvironment, studioFloor, mirrorImage } from './studio.js';
import { TIERS, LEVELS, guessLevel, gpuName, Governor } from './quality.js';
import { setUnits, speedUnit } from './format.js';
import { cleanGhost } from './save.js';
import { EVENT_PRIZE } from './worlddef.js';
import { getTrack } from './tracks.js';
import { getCar, getSeries, PLAYER_COLORS, effectiveStats } from './data.js';
import {
  KEY as SAVE_KEY, loadStatus, loadProfile, saveProfile, resetProfile, seriesState, seriesField, quickField, crewField, playerStats,
  applyCareerResult, restartSeries, buyCar, winCar, buyUpgrade, recordBestLap, paintOf,
} from './career.js';

// The driving code (races, the island, the garage) is about two thirds of the game's JavaScript
// and none of it is needed to show the menu: it is fetched once the menu is up.
const modules = {
  race: () => import('./race.js').then((m) => m.Race),
  horizon: () => Promise.all([import('./horizon.js'), loadMap()]).then(([m]) => m.Horizon),
  garage: () => import('./garage3d.js').then((m) => m.GarageStage),
};

// The static About section in index.html is for crawlers and no-JS visitors; with JS running it
// lives behind the main menu's "About Turbo Tour" button (UI.openAbout).
document.getElementById('about')?.classList.add('hidden');

const GHOST_PREFIX = 'turbotour.ghost.';
const OLD_GHOST_PREFIX = 'apexrush.ghost.';
// one-time copy of pre-rename ghosts to the new prefix
function migrateGhosts() {
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
    for (const k of keys) {
      if (!k || !k.startsWith(OLD_GHOST_PREFIX)) continue;
      const nk = GHOST_PREFIX + k.slice(OLD_GHOST_PREFIX.length);
      if (localStorage.getItem(nk) === null) localStorage.setItem(nk, localStorage.getItem(k));
    }
  } catch (e) { /* storage unavailable or full */ }
}
migrateGhosts();
function loadGhost(key) {
  try { const raw = localStorage.getItem(GHOST_PREFIX + key); return raw ? cleanGhost(JSON.parse(raw)) : null; } catch (e) { return null; }
}
function saveGhost(key, data) {
  try {
    const json = JSON.stringify(data);
    if (json.length > 600000) return false; // keep well inside localStorage limits
    localStorage.setItem(GHOST_PREFIX + key, json);
    return true;
  } catch (e) { return false; }
}

const MENU_FPS = 30;    // the turntable behind the menus: smooth enough, at half the battery

class App {
  constructor(loading) {
    this.loading = loading;
    this.canvas = document.getElementById('game');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    // Asking the driver for every shader's log makes the page wait for each compile in turn (over
    // a second in all): only worth it when looking for a shader bug, with ?debug in the address.
    this.renderer.debug.checkShaderErrors = /[?&]debug\b/.test(location.search);
    setupRenderer(this.renderer);
    this.gpu = gpuName(this.renderer.getContext());

    this.input = new Input();
    this.audio = new AudioSystem();
    this.profile = loadProfile();
    this.governor = new Governor();
    this.busy = false;             // something is loading: no frames, no second start
    this.dirty = true;             // draw one frame even though the game is paused
    this.last = this.lastDraw = performance.now();
    this.perf = { frames: 0, cpu: 0, at: 0 };
    this._initTouchScreen();
    this.ui = new UI(this);
    this.nav = new MenuNav(this);
    this.input.menuOpen = () => !!this.nav.layer();
    this.applySettings();
    this.race = null;
    this.horizon = null;
    this.raceCtx = null;
    this.lastRaceConfig = null;
    this.paused = false;

    window.addEventListener('resize', () => this.onResize());
    // First user gesture unlocks audio
    const unlock = () => { this.audio.init(); };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    // Leaving the tab or locking the phone pauses the game (it used to run on) and saves it
    document.addEventListener('visibilitychange', () => {
      this.audio.setHidden(document.hidden);
      if (document.hidden) { this._autoPause(); this._saveNow(); }
      else this.last = performance.now();
    });
    window.addEventListener('pagehide', () => this._saveNow());
    window.addEventListener('gamepaddisconnected', (e) => {
      const drivers = this.race ? this.race.players.map((p) => p.pad) : this.horizon ? [this.horizon.padIndex()] : [];
      if (this.live && (drivers.includes(e.gamepad.index) || /^pad/.test(this.profile.settings.p1Control || ''))) this._autoPause();
    });
    window.addEventListener('storage', (e) => {
      if (e.key === SAVE_KEY && !this._warnedTabs) { this._warnedTabs = true; this.ui.toast('Turbo Tour is open in another tab too. The last one to save wins.', 6000); }
    });
    // The graphics driver can drop the page (a sleep, an update, too many tabs)
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.renderer.setAnimationLoop(null);
      this._saveNow();
      this.ui.crash({ title: 'The graphics card took a break', text: 'The browser lost its connection to the graphics card. Your progress is saved: reload to carry on.' });
    });

    this.ui.mainMenu();
    if (loadStatus === 'backup') this.ui.toast('Your save was damaged, so the last good one was loaded.', 7000);
    if (loadStatus === 'lost') this.ui.toast('Your save could not be read. A copy is kept in this browser; you are starting fresh.', 8000);
    this.loading.hide();
    this.renderer.setAnimationLoop((now) => this._safeFrame(now));
    this.onResize();
    this._openIdleScene();
    // fetch the driving code while the player reads the menu, so Play starts at once
    const idle = window.requestIdleCallback || ((f) => setTimeout(f, 400));
    idle(async () => {
      for (const load of Object.values(modules)) load().catch(() => { /* fetched again when it is needed */ });
      // the textures every place shares and the cars on the island, one per quiet moment
      const quiet = () => new Promise((r) => idle(r));
      import('./textures.js').then((t) => t.warmTextures(quiet, this.level())).then(() => modules.horizon()).then((H) => H.warmCars(this.level(), quiet)).catch(() => { /* made when they are needed */ });
    });
  }

  /** The race or the world that is running, if any. */
  get live() { return this.race || this.horizon; }

  // ------------------------------------------------------------ Settings
  /** The graphics level to build with: the player's choice, or a guess for this device. */
  level() {
    const s = this.profile.settings;
    if (s.quality !== 'auto') return s.quality;
    const guess = guessLevel({ gpu: this.gpu, cores: navigator.hardwareConcurrency, memory: navigator.deviceMemory, touch: this.input.isTouchDevice, minSide: Math.min(screen.width, screen.height) });
    // it ran out of resolution to give up last time: a level lower than the guess
    return LEVELS[Math.max(0, LEVELS.indexOf(guess) - (s.autoDrop || 0))];
  }

  /** Make everything match the settings. Called at start-up and whenever one changes. */
  applySettings() {
    const s = this.profile.settings;
    this.audio.setVolume(s.volume);
    this.audio.setEnabled(s.sound);
    this.input.setTouchPrefs(s.touch);
    this.input.setKeys(s.keys);
    setUnits(s.units);
    for (const el of document.querySelectorAll('.hud .speed small')) el.textContent = speedUnit();
    const calm = s.motion === 'reduced' || (s.motion === 'auto' && matchMedia('(prefers-reduced-motion: reduce)').matches);
    cameraPrefs.view = s.camera; cameraPrefs.shake = s.shake; cameraPrefs.calm = calm;
    const root = document.documentElement;
    root.style.setProperty('--hud', String(s.hudScale));
    root.classList.toggle('calm', calm);
    root.classList.toggle('contrast', s.contrast);
    if (s.quality !== 'auto') this.governor.reset();
    setFinish(this.renderer, this.level() === 'high');
    this._applyResolution();
    this.dirty = true;
  }

  _applyResolution() {
    const ratio = Math.min(window.devicePixelRatio || 1, TIERS[this.level()].ratio) * this.governor.scale;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.dirty = true;
  }

  /** The next camera view (C, or the left bumper). */
  nextCamera() {
    const s = this.profile.settings;
    s.camera = (s.camera + 1) % VIEWS.length;
    cameraPrefs.view = s.camera;
    this.save();
    this.dirty = true;
    this.ui.toast(`Camera: ${VIEWS[s.camera].name}`, 1200);
  }

  _autoPause() {
    if (this.live && !this.busy && !this.paused && !this.ui.mapOpen && !this.ui.worldPanelClose && !(this.race && this.race.state === 'finished')) this.togglePause();
  }

  _saveNow() {
    if (this.horizon && !this.race) this.horizon.saveState(); else this.save();
  }

  /** The menu is on screen first; the showroom behind it follows, a piece at a time so buttons keep working. */
  async _openIdleScene() {
    await paint();
    this._buildIdleScene();
    await this.idle.loaded;
    await compile(this.renderer, this.idle.scene, this.idle.camera, paint);
    this.idle.ready = true;
  }

  // A showroom with the player's current car, shown behind the menus.
  _buildIdleScene() {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0d12);
    scene.fog = new THREE.Fog(0x0b0d12, 13, 34);
    scene.add(new THREE.HemisphereLight(0x8ab4ff, 0x1a1c24, 0.3));
    const key = new THREE.SpotLight(0xfff3e2, 300, 40, 0.46, 0.7, 1.6); key.position.set(2, 11, 4); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0006; scene.add(key); scene.add(key.target);
    const rim = new THREE.DirectionalLight(0xff5a1f, 1.6); rim.position.set(-6, 3, -6); scene.add(rim);
    scene.add(studioFloor({ color: 0x1a1d25 }));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.7, 0.022, 8, 96), new THREE.MeshStandardMaterial({ color: 0xff5a1f, emissive: 0xff5a1f, emissiveIntensity: 2.4 }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.012; scene.add(ring);
    scene.environment = studioEnvironment(this.renderer).texture;   // light boxes for the paint to reflect
    this.idle = { scene, camera: new THREE.PerspectiveCamera(40, 1, 0.1, 100), cars: [], t: 0, pivot: new THREE.Group() };
    scene.add(this.idle.pivot);
    this._refreshIdleCars();
    this.onResize();
  }

  _refreshIdleCars() {
    if (!this.idle) return;
    this.idle.pivot.clear();
    for (const c of this.idle.cars) disposeCarMesh(c);
    this.idle.cars = [];
    // the model loads asynchronously: if another refresh starts before it lands, only the
    // latest one adds its car (otherwise two calls in a row would stack two cars)
    const token = this.idle.token = (this.idle.token || 0) + 1;
    this.idle.loaded = import('./car.js').then(({ buildCarMesh }) => {
      if (token !== this.idle.token) return;
      const car = getCar(this.profile.selected);
      const m = buildCarMesh(car.shape, PLAYER_COLORS[paintOf(this.profile)]);
      this.idle.pivot.add(m, mirrorImage(m));
      this.idle.cars.push(m);
    });
  }

  onResize() {
    const w = window.innerWidth, h = window.innerHeight;
    this._applyResolution();
    if (this.idle) { this.idle.camera.aspect = w / h; this.idle.camera.updateProjectionMatrix(); }
    if (this.race) this.race.resize();
    if (this.horizon) this.horizon.resize();
    if (this.paused && this.horizon && !this.race) this.horizon.snapCamera?.();
  }

  // ------------------------------------------------------------ Phones: landscape + full screen
  _initTouchScreen() {
    this._portraitMQ = matchMedia('(orientation: portrait)');
    this._appMQ = matchMedia('(display-mode: fullscreen), (display-mode: standalone)');
    const ov = document.createElement('div');
    ov.id = 'rotate-overlay';
    ov.innerHTML = '<div class="phone" aria-hidden="true"></div><h2>Turn your phone sideways</h2><p>Turbo Tour is played in landscape. The game is paused until you turn your phone.</p>';
    document.body.appendChild(ov);
    this.input.onFullscreen = () => this.fullscreenTap();
    const sync = () => this.input.setFullscreenButton(!this.isFullscreen());
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    sync();
    // Starting to drive from a tap goes full screen (the browser only allows it during a tap).
    document.addEventListener('click', (e) => {
      if (!this.input.isTouchDevice || !this.input.touchPrefs.fullscreen) return;
      if (e.target.closest && e.target.closest('[data-start],[data-fresh],[data-resume],[data-drive]')) this.enterFullscreen();
    }, true);
  }

  fullscreenSupported() { const d = document.documentElement; return !!(d.requestFullscreen || d.webkitRequestFullscreen); }
  isFullscreen() { return !!(document.fullscreenElement || document.webkitFullscreenElement) || this._appMQ.matches || navigator.standalone === true; }

  enterFullscreen() {
    if (this.isFullscreen() || !this.fullscreenSupported()) return;
    const d = document.documentElement;
    const lock = () => { try { const p = screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape'); if (p && p.catch) p.catch(() => {}); } catch (e) { /* not supported */ } };
    try {
      const p = d.requestFullscreen ? d.requestFullscreen({ navigationUI: 'hide' }) : d.webkitRequestFullscreen();
      if (p && p.then) p.then(lock, () => {}); else lock();
    } catch (e) { /* refused */ }
  }

  /** The ⛶ button: full screen where the browser allows it, otherwise how to get it (iPhone). */
  fullscreenTap() {
    if (this.fullscreenSupported()) this.enterFullscreen();
    else this.ui.toast('For full screen on iPhone: tap Share, then “Add to Home Screen”, and open Turbo Tour from your home screen.', 7000);
  }

  /** While driving on a phone: portrait pauses the game behind a "turn your phone" screen, and the
   * first drive on a touch screen asks which control layout to use. */
  _touchGuard() {
    const raceDone = this.race && this.race.state === 'finished';
    const busy = raceDone || this.ui.mapOpen || this.ui.worldPanelClose;
    const need = this.input.isTouchDevice && !!(this.race || this.horizon) && this._portraitMQ.matches;
    if (need !== this._needLandscape) {
      this._needLandscape = need;
      document.body.classList.toggle('need-landscape', need);
    }
    if (need) { if (!this.paused && !busy) this.togglePause(); return; }
    if (this.input.touchVisible && !this.paused && !busy && !this.input.touchPrefs.chosen) {
      const t = this.profile.settings.touch = { ...TOUCH_DEFAULTS, ...(this.profile.settings.touch || {}), chosen: true };
      this.input.setTouchPrefs(t);
      this.save();
      this.togglePause();
      this.ui.touchSettings({ firstRun: true });
    }
  }

  /** Esc, Start or B: close what is open over the game, or pause / resume it. */
  escape() {
    if (this.ui.subBack) this.ui.subBack();
    else if (this.ui.mapOpen) this.closeMap();
    else if (this.ui.worldPanelClose) this.ui.worldPanelClose();   // garage / championship screen over the world
    else this.togglePause();
  }

  _safeFrame(now) {
    try { this.frame(now); } catch (err) {
      // a bug must not leave a frozen picture: stop, save, and say so
      console.error(err);
      this.renderer.setAnimationLoop(null);
      this.save();
      this.ui.crash({ title: 'Something went wrong', text: 'The game hit an error and stopped. Your progress is saved.', detail: err });
    }
  }

  frame(now = performance.now()) {
    if (this.busy) { this.last = now; return; }
    const driving = this.live && !this.paused;
    const cap = driving ? this.profile.settings.fps : MENU_FPS;
    if (cap && !(this.live && this.paused) && now - this.last < 1000 / cap - 2) return;
    const real = (now - this.last) / 1000, dt = Math.min(real, 0.1);
    if (!(real > 0)) return;      // a frame's time stamp can be from before `last` was set
    this.last = now;
    const t0 = performance.now();
    this.nav.poll(now);
    if (this.live) {
      this._touchGuard();
      let pauseKey = this.input.justPressed('Escape') || this.input.touch.pause;
      for (const pd of connectedPads()) if (this.input.read('none', pd.index, -1).pause) pauseKey = true;
      if (pauseKey && !this.input.editing && !(this.race && this.race.state === 'finished')) this.escape();
      if (!this.paused && (this.input.justPressed('KeyC') || this._padView())) this.nextCamera();
      if (driving && !this.paused) this._watchSpeed(real);     // before drawing: a new size clears the canvas
      if (this.race) {
        if (!this.paused) this.race.update(dt);
        // a paused or finished-and-covered picture does not change: draw it once
        if (!this.paused || this.dirty) { this.dirty = false; this.race.render(); }
      } else {
        if (!this.paused) {
          this.horizon.update(dt);
          if (this.horizon && this.horizon.requestMap) { this.horizon.requestMap = false; this.openMap(); }
        }
        if (this.garage3d) { this.garage3d.update(dt); this.garage3d.render(); }   // inside a garage: its room instead of the island
        else if (this.horizon && !this.busy && (!this.paused || this.dirty)) { this.dirty = false; this.horizon.render(); }
      }
    } else if (this.idle && this.idle.ready && !document.hidden) {
      this.idle.t += dt;
      this.idle.pivot.rotation.y = 0.55 + (cameraPrefs.calm ? 0 : this.idle.t * 0.35);
      // keep the car clear of the menu: on the right, or above it on an upright phone
      const wide = window.innerWidth > 900, tall = !wide && window.innerHeight > window.innerWidth;
      this.idle.camera.position.set(wide ? 2.4 : 0, 2.1 + Math.sin(this.idle.t * 0.3) * (cameraPrefs.calm ? 0 : 0.2), wide ? 8.4 : 13);
      this.idle.camera.lookAt(wide ? -1.9 : 0, tall ? -2.4 : 0.55, 0);
      drawViews(this.renderer, [{ scene: this.idle.scene, camera: this.idle.camera, x: 0, y: 0, w: window.innerWidth, h: window.innerHeight }]);
    }
    this.input.endFrame();
    this._meter(now, performance.now() - t0);
  }

  /** The left bumper changes camera, once per press. */
  _padView() {
    let hit = false;
    for (const { index } of connectedPads()) {
      const gp = this.input.gamepad(index), down = !!(gp && gp.buttons[4] && gp.buttons[4].pressed), k = `${index}:view`;
      if (down && !this.input.padPressed.get(k)) hit = true;
      this.input.padPressed.set(k, down);
    }
    return hit;
  }

  /** On Auto, give up or win back resolution to hold the frame rate. */
  _watchSpeed(dt) {
    const s = this.profile.settings;
    if (s.quality !== 'auto') return;
    const scale = this.governor.frame(dt, 1 / (s.fps || 60));
    if (scale === null) return;
    this._applyResolution();
    // still slow with nothing left to give: start a level lower next time
    if (scale <= this.governor.min && !this._dropped && this.level() !== 'low') { this._dropped = true; s.autoDrop = Math.min(2, (s.autoDrop || 0) + 1); this.save(); }
  }

  /** The optional frame-rate readout. */
  _meter(now, cpu) {
    const on = this.profile.settings.showFps, m = this.perf;
    if (!on) { if (m.el) { m.el.remove(); m.el = null; } return; }
    if (!m.el) { m.el = document.createElement('div'); m.el.id = 'perf'; document.body.appendChild(m.el); m.at = now; m.frames = 0; m.cpu = 0; }
    m.frames++; m.cpu += cpu;
    if (now - m.at < 500) return;
    m.el.textContent = `${Math.round(m.frames * 1000 / (now - m.at))} fps · ${(m.cpu / m.frames).toFixed(1)} ms · ${Math.round(this.renderer.getPixelRatio() * 100) / 100}×`;
    m.at = now; m.frames = 0; m.cpu = 0;
  }

  /**
   * Run something slow behind the loading screen: `job(tick)` builds in steps. One at a time,
   * so a double click can't build two worlds. If it fails (offline before the code was
   * fetched, say) the player gets a menu and a reason, not a dead screen.
   */
  async _open(label, job) {
    if (this.busy) return false;
    this.busy = true;
    this.ui.hide();
    this.loading.show(label);
    await paint();
    let ok = true;
    try { await job(this.loading.tick); } catch (err) {
      ok = false;
      console.error(err);
      const offline = /import|fetch|load/i.test(String(err && err.message));
      this.ui.toast(offline ? 'That part of the game could not be downloaded. Check your connection and try again.' : 'That could not be started. Please try again.', 6000);
    }
    this.busy = false;
    this.dirty = true;
    this.last = performance.now();
    this.governor.times.length = 0;
    this.loading.hide();
    return ok;
  }

  // ------------------------------------------------------------ Races
  _playerEntry(p, i, stats, shape) {
    const c = getControl(p.control || (i === 0 ? 'wasd' : 'arrows'));
    return { name: p.name, color: PLAYER_COLORS[p.colorIndex % PLAYER_COLORS.length], stats, shape, scheme: c.scheme, pad: c.pad };
  }

  startQuickRace(mode) {
    const st = this.setup;
    const track = getTrack(st.trackId);
    const nPlayers = mode === 'split' ? 2 : 1;
    const players = st.players.slice(0, nPlayers).map((p, i) => {
      const car = getCar(p.carId);
      return this._playerEntry(p, i, effectiveStats(car, { engine: 2, tires: 2, brakes: 2, aero: 2 }), car.shape);
    });
    const dynamic = st.difficulty === 3;
    const difficulty = dynamic ? 0.85 : ([0.45, 0.75, 1.0][st.difficulty] ?? 0.75);
    const ai = mode === 'timetrial' ? [] : quickField(st.aiCount, difficulty, st.players[0].carId);
    const ghost = mode === 'timetrial' ? loadGhost(`${track.id}:${st.players[0].carId}`) : null;
    const laps = track.open ? 1 : st.laps;
    return this.startRace({ track, laps, players, ai, mode, ghost, dynamic, quality: this.level() }, { mode, trackName: track.name, laps, trackId: track.id, carId: st.players[0].carId, hasGhost: !!ghost, dynamic, stage: !!track.open });
  }

  /** Enter pressed at a marker in the world: race an event, open a championship or the garage. */
  onWorldMarker(marker) {
    if (marker.kind === 'event') this.startHorizonEvent(marker);
    else if (marker.kind === 'garage') this.openGarage(marker);
    else if (marker.kind === 'series') this.openSeries(marker);
  }

  /** Pause the world under a full-screen panel; `show(close)` draws it and must call close() to leave. */
  _worldPanel(show, after = () => {}) {
    const hz = this.horizon;
    if (!hz || this.race) return;
    this.paused = this.dirty = true;
    hz.setPaused(true);
    const close = () => {
      this.ui.worldPanelClose = null;
      this.ui.hide();
      this.paused = false;
      hz.setPaused(false);
      hz.promptCooldown = 1.5;
      after();
    };
    this.ui.worldPanelClose = close;
    show(close);
  }

  /** A garage in the world: the Home Garage (everything), the dealership (buy) or a tuning shop (upgrades). */
  async openGarage(marker = this.horizon && this.horizon.world.garages[0]) {
    const hz = this.horizon;
    if (!hz || this._opening) return;
    this._opening = true;
    let GarageStage;
    try { GarageStage = await modules.garage(); } catch (e) { this.ui.toast('The garage could not be downloaded. Check your connection.', 5000); return; } finally { this._opening = false; }
    if (this.horizon !== hz || this.race) return;
    if (this.garage3d) this.garage3d.dispose();
    this.garage3d = new GarageStage(this.renderer, marker.type);
    document.body.classList.add('in-garage');   // hides the driving HUD
    this._worldPanel((close) => this.ui.garage({ inWorld: true, mode: marker.type, name: marker.name, stage: this.garage3d, onClose: close }), () => {
      this._closeGarageStage();
      hz.swapCar(); hz.onGarageClosed();
    });
  }

  openSeries(marker) {
    this._worldPanel((close) => this.ui.seriesPanel(marker.series, { onClose: close, onRace: () => { this.ui.worldPanelClose = null; this.horizon.paused = false; this.startWorldSeriesRace(marker); } }));
  }

  /** Pause menu → "Go to garage": fast travel to the Home Garage and open it. */
  async goToGarage() {
    const hz = this.horizon;
    if (!hz) return;
    const hq = hz.world.garages[0];
    if (await this.travel(hq)) await this.openGarage(hq);
  }

  /** Fast travel: the land at the other end is built behind the loading screen. */
  async travel(marker) {
    const hz = this.horizon;
    if (!hz) return false;
    const ok = await this._open(`Travelling to ${marker.name}`, (tick) => hz.travelTo(marker, tick));
    if (this.horizon === hz) { this.paused = false; hz.setPaused(false); }
    return ok;
  }

  /** A championship round raced from its venue; the results screen returns to the world. */
  startWorldSeriesRace(marker) {
    const hz = this.horizon;
    hz.saveState();
    hz.suspend();
    return this.startCareerRace(marker.series, marker);
  }

  startCareerRace(seriesId, marker = null) {
    const series = getSeries(seriesId);
    const st = seriesState(this.profile, seriesId);
    const ev = series.events[st.event];
    if (!ev) return;
    const track = getTrack(ev.track);
    const car = getCar(this.profile.selected);
    const players = [this._playerEntry({ name: this.profile.name, colorIndex: paintOf(this.profile), control: this.profile.settings.p1Control }, 0, playerStats(this.profile), car.shape)];
    const ai = seriesField(series);
    return this.startRace({ track, laps: ev.laps, players, ai, mode: 'career', quality: this.level() },
      { mode: 'career', seriesId, trackName: track.name, laps: ev.laps, trackId: track.id, carId: car.id, marker });
  }

  // ------------------------------------------------------------ Free Roam
  async startHorizon() {
    if (this.busy) return;
    this.audio.init();
    const ok = await this._open('Opening the island', async (tick) => {
      const Horizon = await modules.horizon();
      this.disposeRace();
      this.disposeHorizon();
      this.horizon = await Horizon.create({
        renderer: this.renderer, input: this.input, audio: this.audio, profile: this.profile, quality: this.level(),
        onEvent: (marker) => this.onWorldMarker(marker),
        onSave: () => this.save(),
        onLevel: () => this._refreshIdleCars(),
        onTakeover: (crew) => this.onTakeover(crew),
      }, tick);
    });
    this.paused = false;
    if (!ok) { this.disposeHorizon(); this.ui.mainMenu(); } else if (document.hidden) this._autoPause();
  }

  /** Drive-up event inside Free Roam: run the circuit as a race, then return to the world. */
  startHorizonEvent(marker) {
    const hz = this.horizon;
    if (!hz) return;
    hz.saveState();
    hz.suspend();
    const car = getCar(this.profile.selected);
    const players = [this._playerEntry({ name: this.profile.name, colorIndex: paintOf(this.profile), control: this.profile.settings.p1Control }, 0, playerStats(this.profile), car.shape)];
    const ai = crewField(quickField(marker.ai, 0.85, car.id), hz.turf.rivalsIn(hz.world.regionAt(marker.x, marker.z).id));
    const laps = marker.track.open ? 1 : marker.laps;
    return this.startRace({ track: marker.track, laps, players, ai, mode: 'horizon', dynamic: true, quality: this.level() },
      { mode: 'horizon', eventId: marker.id, trackName: marker.track.name, laps, trackId: marker.track.id, carId: car.id, dynamic: true, stage: !!marker.track.open, marker });
  }

  /** A boss is beaten and a region is yours: their car joins your garage (or its value, if you have one). */
  onTakeover(crew) {
    const hz = this.horizon;
    if (!hz || this.race) return;
    const prize = winCar(this.profile, crew.bossCar);
    this._refreshIdleCars();
    this.save();
    this._worldPanel((close) => this.ui.takeoverPanel(crew, prize, hz.turf, { onClose: close }));
  }

  /** Back to the world after an event (results screen "Back to Free Roam"). */
  returnToHorizon() {
    const marker = this.raceCtx && this.raceCtx.marker;
    this.disposeRace();
    this.paused = false;
    this.ui.hide();
    if (this.horizon) { this.horizon.resume(marker); this.last = performance.now(); }
    else return this.startHorizon();
  }

  quitHorizon() {
    if (this.horizon) this.horizon.saveState();
    this.disposeHorizon();
    this.paused = false;
    this.ui.mapOpen = false;
    this.ui.worldPanelClose = null;
    this.ui.mainMenu();
  }

  _closeGarageStage() {
    if (this.garage3d) { this.garage3d.dispose(); this.garage3d = null; }
    document.body.classList.remove('in-garage');
  }

  disposeHorizon() {
    this._closeGarageStage();
    if (this.horizon) { this.horizon.dispose(); this.horizon = null; }
    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, window.innerWidth, window.innerHeight);
  }

  openMap(fromPause = false) {
    if (!this.horizon || this.race) return;
    this.paused = true;
    this.horizon.setPaused(true);
    this.dirty = false;
    this.ui.horizonMap(fromPause);
  }

  closeMap() {
    this.ui.mapOpen = false;
    // the key that closed the map must not reopen it on the next frame
    for (const k of ['KeyM', 'Tab']) this.input.pressed.delete(k);
    if (!this.horizon) return;
    this.horizon.requestMap = false;
    this.paused = false;
    this.horizon.setPaused(false);
    this.ui.hide();
  }

  setWaypoint(marker) { if (this.horizon) this.horizon.setWaypoint(marker); }

  fastTravel(marker) {
    if (!this.horizon) return;
    this.ui.mapOpen = false;
    this.horizon.requestMap = false;
    return this.travel(marker);
  }

  async startRace(config, ctx) {
    if (this.busy) return;
    this.audio.init();
    const ok = await this._open(ctx.trackName, async (tick) => {
      const Race = await modules.race();
      this.disposeRace();
      this.lastRaceConfig = { config, ctx };
      this.raceCtx = ctx;
      this.race = await Race.create({ renderer: this.renderer, config, input: this.input, audio: this.audio, onFinish: (results) => this.onRaceFinished(results) }, tick);
    });
    this.paused = false;
    if (!ok) { if (this.horizon) this.returnToHorizon(); else { this.disposeRace(); this.ui.mainMenu(); } } else if (document.hidden) this._autoPause();
  }

  onRaceFinished(results) {
    const ctx = { ...this.raceCtx };
    const me = results.find(r => r.isPlayer && r.playerIndex === 0);
    if (me && me.bestLap && ctx.carId && recordBestLap(this.profile, ctx.trackId, ctx.carId, me.bestLap)) ctx.newBest = me.bestLap;
    if (ctx.mode === 'timetrial' && this.race) {
      const g = this.race.ghostCandidate();
      const key = `${ctx.trackId}:${ctx.carId}`;
      const prev = loadGhost(key);
      if (g && (!prev || g.lapTime < prev.lapTime)) { saveGhost(key, g); ctx.ghostSaved = true; }
    }
    if (ctx.mode === 'career') {
      ctx.career = applyCareerResult(this.profile, ctx.seriesId, results);
      this._refreshIdleCars();
    }
    if (ctx.mode === 'horizon' && me && this.horizon) {
      const field = results.length;
      const credits = Math.round((EVENT_PRIZE[me.rank - 1] || 200) * (ctx.laps > 2 ? 1.3 : 1));
      const xp = 500 + Math.max(0, field - me.rank) * 90 + (me.rank === 1 ? 500 : me.rank <= 3 ? 200 : 0);
      this.profile.money += credits;
      this.profile.stats.earned += credits;
      this.profile.stats.races++;
      if (me.rank === 1) this.profile.stats.wins++;
      if (me.rank <= 3) this.profile.stats.podiums++;
      const prev = this.profile.horizon.events[ctx.eventId];
      if (!prev || me.rank < prev) this.profile.horizon.events[ctx.eventId] = me.rank;
      this.horizon.addXp(xp);
      const T = this.horizon.turf, region = this.horizon.world.regionAt(ctx.marker.x, ctx.marker.z);
      ctx.horizonReward = { credits, xp, region: region.name, from: T.state[region.id].pct, to: T.percent(region.id), won: T.owns(region.id) };
      this.save();
    }
    document.getElementById('hud-layer').classList.add('hidden');
    this.ui.results(results, ctx);
  }

  restartRace() {
    if (!this.lastRaceConfig) return this.ui.mainMenu();
    const { config, ctx } = this.lastRaceConfig;
    config.quality = this.level();
    if (ctx.mode === 'timetrial') { config.ghost = loadGhost(`${ctx.trackId}:${ctx.carId}`); ctx.hasGhost = !!config.ghost; }
    if (ctx.mode === 'career') {
      // Career events can't be replayed once scored; only allow restart mid-race.
      if (this.race && this.race.state !== 'finished') return this.startRace(config, ctx);
      return this.horizon ? this.returnToHorizon() : this.ui.mainMenu();
    }
    return this.startRace(config, ctx);
  }

  quitRace() {
    if (this.horizon) return this.returnToHorizon();
    this.disposeRace();
    this.paused = false;
    this.ui.mainMenu();
  }

  /** Leave a finished race and show a menu screen ('menu' | 'career'). */
  leaveRace(where = 'menu') {
    // championships are raced from the world, so they go back to it
    if (where === 'horizon' || (where === 'career' && this.horizon)) return this.returnToHorizon();
    this.disposeRace();
    this.paused = false;
    this.ui.mainMenu();
  }

  disposeRace() {
    if (this.race) { this.race.dispose(); this.race = null; }
    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, window.innerWidth, window.innerHeight);
  }

  togglePause() {
    const live = this.live;
    if (!live || this.busy) return;
    this.paused = !this.paused;
    this.dirty = true;
    live.setPaused(this.paused);
    if (this.paused) this.ui.pause(); else { this.ui.hide(); this.last = performance.now(); }
  }

  // ------------------------------------------------------------ Profile
  save() {
    if (saveProfile(this.profile) || this._warnedSave) return;
    this._warnedSave = true;
    this.ui.toast('This browser is not letting the game save (private window, blocked or full storage). Progress will be lost when you close it.', 8000);
  }

  /** Start over. The controls, graphics and accessibility settings are kept: only progress goes. */
  resetProfile() {
    const settings = this.profile.settings;
    this.replaceProfile({ ...resetProfile(), settings });
  }

  /** Swap in a whole profile (reset or import). */
  replaceProfile(p) {
    this.profile = p;
    this.setup = null;
    this.save();
    this.applySettings();
    this._refreshIdleCars();
  }
  buyCar(id, paint) { const ok = buyCar(this.profile, id, paint); if (ok) this._refreshIdleCars(); return ok; }
  buyUpgrade(carId, upId) { return buyUpgrade(this.profile, carId, upId); }
  restartSeries(id) { restartSeries(this.profile, id); }

  toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else if (document.webkitFullscreenElement) document.webkitExitFullscreen?.();
    else this.fullscreenTap();
  }
}

// All modules are loaded: say so, and give the browser one frame to paint it before the
// (synchronous) renderer and menu set-up below blocks the main thread.
const loading = new Loading();
loading.set('Starting engine');
await paint();

try {
  window.app = new App(loading);
} catch (err) {
  // No WebGL (or another start-up failure): clear the loading screen and show the About page instead.
  console.error(err);
  document.getElementById('loading')?.remove();
  const about = document.getElementById('about');
  if (about) {
    const webgl = (() => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch (e) { return false; } })();
    about.querySelectorAll('.about-back, .about-done').forEach((b) => b.remove());
    const p = document.createElement('p');
    p.className = 'notice';
    p.textContent = webgl ? 'Turbo Tour could not start. Reload the page; if it keeps happening, try another browser.'
      : 'Turbo Tour could not start: this browser or device does not seem to support WebGL 2. Try a current version of Chrome, Edge, Firefox or Safari, with hardware acceleration turned on.';
    about.querySelector('.about-panel')?.prepend(p);
    about.classList.remove('hidden');
  }
}

// Installable and playable offline. Not in a frame or from a file, and never fatal.
if ('serviceWorker' in navigator && window.top === window && /^https?:$/.test(location.protocol)) {
  const register = () => navigator.serviceWorker.register('./sw.js').catch(() => { /* no offline play */ });
  if (document.readyState === 'complete') register(); else addEventListener('load', register);
}
