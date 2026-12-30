// Settings, in tabs, reached from the main menu or from a paused game.
import { listControls, connectedPads, getControl, gamepadDiagnostics, TOUCH_DEFAULTS, ACTIONS, RESERVED_KEYS, keyLabel, requestTiltPermission } from './input.js';
import { VIEWS } from './scenekit.js';
import { TIERS } from './quality.js';
import { exportSave, importSave, IMPORT_MAX } from './save.js';
import { esc } from './dom.js';
import { chip, tabs, money } from './widgets.js';

const TABS = [['graphics', 'Graphics'], ['sound', 'Sound'], ['controls', 'Controls'], ['comfort', 'Comfort'], ['data', 'Save data']];
const PAD_KEYS = [['Accelerate', 'RT or A'], ['Brake / reverse', 'LT or X'], ['Steer', 'Left stick'], ['Drift', 'B or RB'], ['Back to the road', 'Y'], ['Camera', 'LB'], ['Pause', 'Start'], ['Map', 'Back']];

const field = (label, body, note = '') => `<div class="field"><span class="label">${label}</span>${body}${note ? `<div class="meta">${note}</div>` : ''}</div>`;
/** Choices for one setting: [[value, label]]. Values are read back with JSON.parse. */
const choice = (key, current, items) => `<div class="chips" role="group">${items.map(([v, label]) => chip(label, current === v, `data-set="${key}" data-val="${esc(JSON.stringify(v))}"`)).join('')}</div>`;
const ON_OFF = [[true, 'On'], [false, 'Off']];

export const settingsScreens = {
  settings(tab = this._settingsTab || 'graphics') {
    this._settingsTab = tab;
    const app = this.app, s = app.profile.settings;
    const back = () => (app.live ? this.pause() : this.mainMenu());
    const body = { graphics: () => this._setGraphics(s), sound: () => this._setSound(s), controls: () => this._setControls(s), comfort: () => this._setComfort(s), data: () => this._setData() }[tab]();
    this.show(`
      <div class="panel settings">
        <div class="row between"><h2>Settings</h2><button type="button" class="small ghost" data-back>← Back</button></div>
        ${tabs('Settings', TABS, tab, 'tab')}
        <div class="settings-body" role="tabpanel" data-scroll="${tab}">${body}</div>
      </div>`, { title: 'Settings', key: 'settings' });
    this.subBack = app.live ? back : null;
    this.rerender = () => this.settings();
    this.on('[data-back]', 'click', back);
    this.on('[data-tab]', 'click', (e, el) => this.settings(el.dataset.tab));
    this.on('[data-set]', 'click', (e, el) => {
      s[el.dataset.set] = JSON.parse(el.dataset.val);
      if (el.dataset.set === 'quality') s.autoDrop = 0;
      app.applySettings(); app.save(); this.settings();
    });
    this.on('[data-range]', 'input', (e, el) => {
      s[el.dataset.range] = parseFloat(el.value);
      const out = this.el.querySelector(`[data-out="${el.dataset.range}"]`);
      if (out) out.textContent = Math.round(el.value * 100) + '%';
      app.applySettings();
    });
    this.on('[data-range]', 'change', () => app.save());
    this.on('[data-ctl]', 'click', (e, el) => {
      const k = el.dataset.ctl, o = k === 'p1Control' ? 'p2Control' : 'p1Control';
      if (s[o] === el.dataset.id) s[o] = s[k];       // two players can't share one: swap
      s[k] = el.dataset.id; app.save(); this.settings();
    });
    this.on('[data-fullscreen]', 'click', () => app.toggleFullscreen());
    this._bindTouchFields(() => this.settings());
    if (tab === 'controls') { this._bindKeys(s); this._startPadDiag(); }
    if (tab === 'data') this._bindData();
  },

  _setGraphics(s) {
    const lv = this.app.level();
    return `
      ${field('Quality', choice('quality', s.quality, [['auto', `Auto (${TIERS[lv].name})`], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]),
        `${s.quality === 'auto' ? 'Picked for this device; resolution drops for a moment when the game can’t keep up. ' : ''}${this.app.live ? 'Shadows and view distance change the next time you load.' : ''}`)}
      ${field('Frame-rate limit', choice('fps', s.fps, [[0, 'None'], [60, '60 fps'], [30, '30 fps']]), 'A limit keeps laptops and phones cooler and saves battery.')}
      ${field('Camera', choice('camera', s.camera, VIEWS.map((v, i) => [i, v.name])), '<span class="kbd-only"><kbd>C</kbd> changes it while you drive.</span>')}
      ${field('Show frame rate', choice('showFps', s.showFps, ON_OFF))}
      ${field('Full screen', '<button type="button" class="small" data-fullscreen>Toggle full screen</button>')}`;
  },

  _setSound(s) {
    return `${field('Sound', choice('sound', s.sound, ON_OFF))}
      <div class="field"><label for="f-vol">Volume <b data-out="volume">${Math.round(s.volume * 100)}%</b></label><input id="f-vol" type="range" min="0" max="1" step="0.05" value="${s.volume}" data-range="volume" ${s.sound ? '' : 'disabled'}></div>`;
  },

  _setComfort(s) {
    return `
      ${field('Speed in', choice('units', s.units, [['kmh', 'km/h'], ['mph', 'mph']]))}
      ${field('Motion', choice('motion', s.motion, [['auto', 'Same as my device'], ['reduced', 'Reduced'], ['full', 'Full']]), 'Reduced stops the camera widening and leaning with speed, and the menu animations.')}
      ${field('Street events', choice('street', s.street, [['often', 'Often'], ['sometimes', 'Now and then'], ['off', 'Off']]), 'How often crews come after you on the island. Off leaves the roads quiet; you can still challenge crew cars yourself.')}
      ${field('Camera shake', choice('shake', s.shake, ON_OFF))}
      <div class="field"><label for="f-hud">Size of the driving display <b data-out="hudScale">${Math.round(s.hudScale * 100)}%</b></label><input id="f-hud" type="range" min="0.75" max="1.5" step="0.05" value="${s.hudScale}" data-range="hudScale"></div>
      ${field('High contrast', choice('contrast', s.contrast, ON_OFF), 'Solid panels behind the driving display and the menus.')}`;
  },

  _setControls(s) {
    const app = this.app, K = app.input.schemes;
    const key = (id, action) => `<button type="button" class="key" data-bind="${id}:${action}" aria-label="Change key">${K[id][action].map((c) => esc(keyLabel(c))).join(' <i>or</i> ')}</button>`;
    return `
      ${app.input.isTouchDevice ? `<h3>Touch</h3>${this._touchFields()}` : ''}
      <div class="grid-2">
        <div class="field"><span class="label">Player 1</span>${this._controlChips(s.p1Control, 'data-ctl="p1Control"', 0)}</div>
        <div class="field"><span class="label">Player 2</span>${this._controlChips(s.p2Control, 'data-ctl="p2Control"', 1)}</div>
      </div>
      <div class="kbd-only"><h3>Keys</h3>
        <table class="controls-table"><tr><th></th><th>WASD set</th><th>Arrow set</th></tr>
          ${ACTIONS.map(([a, label]) => `<tr><td>${label}</td><td>${key('wasd', a)}</td><td>${key('arrows', a)}</td></tr>`).join('')}</table>
        <div class="row"><span class="meta">Select a key to change it. On your own, both sets drive your car.</span>
          ${Object.keys(s.keys).length ? '<button type="button" class="small ghost" data-keysreset>Reset keys</button>' : ''}</div>
      </div>
      <details class="pad"><summary>Gamepad</summary>
        <table class="controls-table">${PAD_KEYS.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>
        <h3>Test your controller</h3><div id="pad-diag" class="card"></div>
      </details>`;
  },

  _bindKeys(s) {
    const app = this.app;
    this.on('[data-keysreset]', 'click', () => { s.keys = {}; app.applySettings(); app.save(); this.settings(); });
    this.on('[data-bind]', 'click', (e, el) => {
      if (this.capturing) return;
      this.capturing = true;
      const old = el.innerHTML;
      el.textContent = 'Press a key'; el.classList.add('wait');
      const done = (code) => {
        removeEventListener('keydown', onKey, true); removeEventListener('pointerdown', cancel, true);
        // after this key press is over, so it doesn't also press the button again
        setTimeout(() => { this.capturing = false; }, 0);
        if (!code) { el.innerHTML = old; el.classList.remove('wait'); return; }
        const [id, action] = el.dataset.bind.split(':');
        const moved = this._setKey(s, id, action, code);
        app.applySettings(); app.save(); this.settings();
        if (moved) this.toast(moved, 4000);
      };
      const cancel = () => done(null);
      const onKey = (ev) => {
        ev.preventDefault(); ev.stopImmediatePropagation();
        if (ev.code === 'Escape') return done(null);
        if (RESERVED_KEYS[ev.code] || !ev.code) { this.toast(ev.code ? `${keyLabel(ev.code)} is taken: it is for ${RESERVED_KEYS[ev.code]}` : 'That key can’t be used'); return; }
        done(ev.code);
      };
      addEventListener('keydown', onKey, true);
      setTimeout(() => { if (this.capturing) addEventListener('pointerdown', cancel, { capture: true, once: true }); }, 0);
    });
  },

  /** Give a key to an action. An action that had it gets the old one, and the player is told. */
  _setKey(s, id, action, code) {
    const K = this.app.input.schemes, old = K[id][action][0];
    const set = (i, a, c) => { s.keys[i] = { ...(s.keys[i] || {}), [a]: c }; };
    let note = '';
    for (const i of Object.keys(K)) for (const [a, label] of ACTIONS) {
      if ((i === id && a === action) || !K[i][a].includes(code)) continue;
      const rest = K[i][a].filter((c) => c !== code);
      set(i, a, rest[0] || old);
      if (!rest.length) note = `${keyLabel(code)} was “${label}”, which is now on ${keyLabel(old)}`;
    }
    set(id, action, code);
    return note;
  },

  // ------------------------------------------------------------ Save data
  _setData() {
    const p = this.app.profile;
    return `
      <p>Your progress lives in this browser only: ${money(p.money)}, ${p.cars.length} car${p.cars.length === 1 ? '' : 's'}, ${Object.keys(p.bestLaps).length} best lap${Object.keys(p.bestLaps).length === 1 ? '' : 's'}. Clearing site data deletes it, so keep a copy, or use one to move to another device.</p>
      ${field('Keep a copy', '<div class="row"><button type="button" class="small" data-export>Download save</button><button type="button" class="small" data-copy>Copy as text</button></div>')}
      ${field('Load a copy', '<div class="row"><button type="button" class="small" data-import>Choose file</button><button type="button" class="small" data-paste>Paste text</button></div><input type="file" accept=".json,application/json,text/plain" class="hidden" data-file>', this.app.live ? 'Quit to the main menu first to load a save.' : 'Replaces the progress in this browser.')}
      ${field('Start over', '<button type="button" class="small danger" data-reset>Delete my progress</button>', this.app.live ? 'Quit to the main menu first to start over.' : 'Your settings are kept.')}`;
  },

  _bindData() {
    const app = this.app;
    if (app.live) this.el.querySelectorAll('[data-import],[data-paste],[data-reset]').forEach((b) => { b.disabled = true; });
    this.on('[data-export]', 'click', () => {
      const url = URL.createObjectURL(new Blob([exportSave(app.profile)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url; a.download = `turbo-tour-save-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    });
    this.on('[data-copy]', 'click', async () => {
      try { await navigator.clipboard.writeText(exportSave(app.profile)); this.toast('Save copied. Paste it somewhere safe.'); } catch (e) { this.toast('The browser did not allow copying. Use Download save.', 4000); }
    });
    const load = async (text) => {
      let p;
      try { p = importSave(text); } catch (e) { this.toast(e.message, 5000); return; }
      const ok = await this.ask({ title: 'Load this save?', text: `It has ${money(p.money)}, ${p.cars.length} car${p.cars.length === 1 ? '' : 's'} and ${p.stats.races} races. It replaces the progress in this browser.`, yes: 'Load it' });
      if (ok) { app.replaceProfile(p); this.toast('Save loaded'); this.settings('data'); }
    };
    const file = this.el.querySelector('[data-file]');
    this.on('[data-import]', 'click', () => file.click());
    file.addEventListener('change', async () => {
      const f = file.files[0];
      file.value = '';
      if (!f) return;
      if (f.size > IMPORT_MAX) { this.toast('That file is too big to be a Turbo Tour save.', 5000); return; }
      load(await f.text());
    });
    this.on('[data-paste]', 'click', async () => {
      const text = await this.ask({ title: 'Paste your save', input: true, yes: 'Continue' });
      if (text) load(text);
    });
    this.on('[data-reset]', 'click', async () => {
      if (await this.ask({ title: 'Delete your progress?', text: 'Your money, cars, championships and best laps go, and can’t be brought back. Your settings are kept.', yes: 'Delete it', no: 'Keep it', danger: true })) {
        app.resetProfile(); this.toast('Progress deleted'); this.settings('data');
      }
    });
  },

  // ------------------------------------------------------------ Who drives with what
  _controlChips(current, attr, playerIndex = 0) {
    const touch = this.app.input.isTouchDevice, pads = connectedPads();
    const list = listControls().filter((c) => !c.touchOnly || (touch && playerIndex === 0));
    const chips = list.map((c) => chip(c.name, current === c.id, `${attr} data-id="${esc(c.id)}"`, { title: c.keys, badge: c.sub }));
    if (/^pad\d+$/.test(current || '') && !list.some((c) => c.id === current)) chips.push(chip(getControl(current).name, true, `${attr} data-id="${esc(current)}"`, { title: 'Reconnect the controller', badge: 'disconnected', locked: true }));
    return `<div class="chips" role="group" aria-label="Controls">${chips.join('')}</div>${pads.length ? '' : '<div class="meta">To use a gamepad, plug it in and press any of its buttons.</div>'}`;
  },

  // ------------------------------------------------------------ Touch controls
  /** A small landscape-phone diagram of where each touch layout puts the controls. */
  _layoutIcon(id) {
    const phone = '<rect x="2" y="2" width="116" height="60" rx="9" fill="rgba(255,255,255,.04)" stroke="rgba(255,255,255,.35)" stroke-width="2"/>';
    const G = '#3ddc84', R = '#ff5a5a', O = '#ff7a3d', W = 'rgba(255,255,255,.75)';
    const pedals = `<rect x="96" y="26" width="15" height="30" rx="4" fill="${G}" opacity=".8"/><rect x="79" y="36" width="14" height="20" rx="4" fill="${R}" opacity=".8"/><rect x="79" y="24" width="14" height="9" rx="3" fill="${O}" opacity=".8"/>`;
    const parts = {
      drag: `<rect x="9" y="38" width="44" height="13" rx="6.5" fill="none" stroke="${W}" stroke-width="1.5"/><circle cx="38" cy="44.5" r="6" fill="${W}"/><path d="M22 44.5h-8m0 0l3-3m-3 3l3 3M44 30h6m0 0l-2.5-2.5M50 30l-2.5 2.5" stroke="${W}" stroke-width="1.3" fill="none"/>${pedals}`,
      wheel: `<circle cx="28" cy="40" r="14" fill="none" stroke="${W}" stroke-width="3"/><path d="M28 40V54M28 40L16 33M28 40L40 33" stroke="${W}" stroke-width="2"/><circle cx="28" cy="40" r="3.5" fill="${W}"/>${pedals}`,
      tilt: `<path d="M44 14a24 24 0 0 1 32 0" fill="none" stroke="${W}" stroke-width="1.6"/><path d="M76 14l-5-1m5 1l-1 -5M44 14l5-1m-5 1l1-5" stroke="${W}" stroke-width="1.6"/><rect x="12" y="30" width="22" height="22" rx="5" fill="${R}" opacity=".8"/><rect x="96" y="26" width="15" height="30" rx="4" fill="${G}" opacity=".8"/><rect x="79" y="40" width="14" height="16" rx="3" fill="${O}" opacity=".8"/>`,
      thumbs: `<circle cx="19" cy="42" r="11" fill="rgba(255,255,255,.15)" stroke="${W}" stroke-width="1.5"/><path d="M22 37l-7 5 7 5z" fill="${W}"/><circle cx="101" cy="42" r="11" fill="rgba(255,255,255,.15)" stroke="${W}" stroke-width="1.5"/><path d="M98 37l7 5-7 5z" fill="${W}"/><rect x="43" y="26" width="9" height="30" rx="3" fill="rgba(0,0,0,.3)" stroke="${W}" stroke-width="1.2"/><rect x="42" y="27" width="11" height="9" rx="2.5" fill="${G}"/><rect x="66" y="40" width="12" height="16" rx="3" fill="${R}" opacity=".8"/><rect x="66" y="31" width="12" height="7" rx="2" fill="${O}" opacity=".8"/><path d="M57 50c1-6 4-9 3-14" stroke="rgba(255,255,255,.25)" stroke-width="1" fill="none"/>`,
    };
    return `<svg viewBox="0 0 120 64" aria-hidden="true">${phone}${parts[id]}</svg>`;
  },

  /** Touch-control options (Settings, the pause menu and the first-drive chooser). */
  _touchFields() {
    const t = { ...TOUCH_DEFAULTS, ...(this.app.profile.settings.touch || {}) };
    const pick = (key, val, label) => chip(label, t[key] === val, `data-touch="${key}" data-val="${val}"`);
    const layouts = [
      ['drag', 'Slide', 'Slide your thumb to steer · gas, brake, drift pedals'],
      ['wheel', 'Steering wheel', 'Turn a wheel with your thumb · pedals'],
      ['tilt', 'Tilt (gyro)', 'Turn the phone to steer · thumbs on the pedals'],
      ['thumbs', 'Two thumbs', 'Left / right buttons · gear lever and brake'],
    ];
    const help = {
      drag: 'Put your left thumb anywhere on the left side and slide it. The further you slide, the more you steer. Right thumb: hold GAS, slide onto BRAKE, or up onto DRIFT (keeps the gas on), without lifting.',
      wheel: 'Turn the wheel with your left thumb, round its rim or anywhere on the left side. It springs back when you let go. Right thumb: hold GAS, slide onto BRAKE, or up onto DRIFT.',
      tilt: 'Turn the phone like a steering wheel. Left thumb: BRAKE. Right thumb: hold GAS, slide up onto DRIFT.',
      thumbs: 'Hold the left side to turn left, the right side to turn right. Push the lever up to D once and the car drives itself: you only steer. BRAKE drops the lever back to N; keep holding it at a stop to reverse. Pull the lever down to R to back up. DRIFT is the handbrake.',
    }[t.steer];
    const pedalLayout = t.steer !== 'thumbs';
    return `
      <div class="field"><span class="label">Control layout</span>
        <div class="layout-cards">${layouts.map(([id, name, sub]) => `<button type="button" class="layout-card ${t.steer === id ? 'active' : ''}" data-touch="steer" data-val="${id}" aria-pressed="${t.steer === id}">${this._layoutIcon(id)}<b>${name}</b><span>${sub}</span></button>`).join('')}</div>
        <div class="meta" style="margin-top:8px">${help}</div></div>
      ${t.steer !== 'thumbs' ? `<div class="field"><span class="label">Steering sensitivity: <b id="tsens">${Math.round(t.sens * 100)}%</b></span><input type="range" aria-label="Steering sensitivity" min="0.6" max="1.6" step="0.1" value="${t.sens}" data-trange="sens"></div>` : ''}
      ${pedalLayout ? `<div class="field"><span class="label">Accelerator</span><div class="chips">${pick('autoGas', false, 'Hold GAS')}${pick('autoGas', true, 'Automatic')}</div>
        ${t.autoGas ? '<div class="meta" style="margin-top:6px">The car accelerates by itself; your right thumb only brakes and drifts.</div>' : ''}</div>` : ''}
      <div class="field"><span class="label">Control size: <b id="tsize">${Math.round(t.size * 100)}%</b></span><input type="range" aria-label="Control size" min="0.8" max="1.3" step="0.05" value="${t.size}" data-trange="size"></div>
      <div class="field"><span class="label">Position</span>
        <div class="row" style="gap:8px;flex-wrap:wrap"><button type="button" class="small" data-tmove>✥ Move controls</button>${t.pos ? '<button type="button" class="small ghost" data-tposreset>Reset positions</button>' : ''}</div>
        <div class="meta" style="margin-top:6px">${t.steer === 'thumbs' ? 'Drag the gear lever and the brake / drift buttons wherever you like.' : 'Drag the steering and the pedals wherever your thumbs rest, either side of the screen.'}</div></div>
      ${pedalLayout ? `<div class="field"><span class="label">Sides</span><div class="chips">${pick('swap', false, t.steer === 'tilt' ? 'Brake left · pedals right' : 'Steer left · pedals right')}${pick('swap', true, t.steer === 'tilt' ? 'Brake right · pedals left' : 'Steer right · pedals left')}</div></div>` : ''}
      <div class="field"><span class="label">Full screen</span><div class="chips">${pick('fullscreen', true, 'When I start driving')}${pick('fullscreen', false, 'Off')}</div>
        ${this.app.fullscreenSupported() ? '' : '<div class="meta" style="margin-top:6px">iPhone browsers can’t go full screen from a page: tap Share → “Add to Home Screen” and start Turbo Tour from there.</div>'}</div>
      ${navigator.vibrate ? `<div class="field"><span class="label">Vibration</span><div class="chips">${pick('haptics', true, 'On')}${pick('haptics', false, 'Off')}</div></div>` : ''}`;
  },

  _bindTouchFields(rerender) {
    const app = this.app, s = app.profile.settings;
    const set = (k, v) => { s.touch = { ...TOUCH_DEFAULTS, ...(s.touch || {}), [k]: v }; app.input.setTouchPrefs(s.touch); app.save(); };
    this.on('[data-touch]', 'click', async (e, el) => {
      const k = el.dataset.touch, raw = el.dataset.val;
      const v = raw === 'true' ? true : raw === 'false' ? false : raw;
      if (k === 'steer' && v === 'tilt' && !(await requestTiltPermission())) { this.toast('Motion sensors are not available, so tilt steering is off'); return; }
      if (k === 'fullscreen' && v === true) app.enterFullscreen();
      set(k, v); rerender();
    });
    this.on('[data-tposreset]', 'click', () => { set('pos', null); rerender(); });
    this.on('[data-tmove]', 'click', () => {
      if (app._portraitMQ && app._portraitMQ.matches) { this.toast('Turn your phone sideways first: the controls are laid out for landscape.'); return; }
      this.hide();
      app.input.editLayout({
        onChange: (p) => { s.touch = { ...TOUCH_DEFAULTS, ...(s.touch || {}), pos: p.pos, swap: p.swap }; app.save(); },
        onDone: () => rerender(),
      });
    });
    this.on('[data-trange]', 'input', (e, el) => {
      const k = el.dataset.trange, v = parseFloat(el.value);
      set(k, v);
      const out = document.getElementById(k === 'sens' ? 'tsens' : 'tsize'); if (out) out.textContent = Math.round(v * 100) + '%';
    });
  },

  /** Live gamepad readout on the settings screen; stops itself when the panel goes away. */
  _startPadDiag() {
    clearInterval(this._padDiagTimer);
    let last = '';
    const render = () => {
      const box = document.getElementById('pad-diag');
      if (!box) { clearInterval(this._padDiagTimer); return; }
      if (!box.closest('details').open) return;
      const d = gamepadDiagnostics();
      const pads = d.pads.filter(Boolean);
      let html = `<div class="meta">Gamepad API: <b>${d.supported ? 'available' : 'NOT available'}</b> · secure context: <b>${d.secure ? 'yes' : 'no'}</b> · page focused: <b>${d.focused ? 'yes' : 'no'}</b> · slots: ${d.pads.length}</div>`;
      if (!pads.length) {
        html += `<div style="margin-top:8px">No controller reported by the browser.</div>
          <div class="meta" style="margin-top:6px">Browsers hide controllers until you press a button on them while this tab is focused. Click anywhere on this page, then press A / X or a trigger. If nothing appears after that, the browser itself doesn't see the controller: check it works in another app, try a different USB port or cable, or a different browser.</div>`;
      } else {
        for (const p of pads) {
          const pressed = p.buttons.map((b, i) => b ? `B${i}${b === 1 ? '' : ':' + b}` : null).filter(Boolean).join(' ') || '—';
          html += `<div style="margin-top:8px"><b>#${p.index + 1}</b> ${esc(p.id)}<br><span class="meta">mapping: ${esc(p.mapping || 'none')} · connected: ${p.connected}</span><br>axes: <code>${p.axes.join(' ')}</code><br>pressed: <code>${pressed}</code></div>`;
        }
        html += `<div class="meta" style="margin-top:6px">Move the sticks and press buttons: the values above should change. Steering uses axis 0; gas is B7 (right trigger) or B0; brake is B6 or B2.</div>`;
      }
      if (d.error) html += `<div class="meta">error: ${esc(d.error)}</div>`;
      if (html !== last) { last = html; box.innerHTML = html; }
    };
    render();
    this._padDiagTimer = setInterval(render, 200);
  },
};
