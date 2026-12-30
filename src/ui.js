import { getTrack } from './tracks.js';
import { CARS, SERIES, UPGRADES, PLAYER_COLORS, PAINT_NAMES, PAINT_COST, getCar, getSeries, effectiveStats } from './data.js';
import { connectedPads } from './input.js';
import { seriesState, seriesLock, standings, canBuyUpgrade, paintOf, setPaint } from './career.js';
import { levelForXp, REGIONS } from './worlddef.js';
import { YOU, BOSS_PRIZE, cssColor, drawEmblem, seriesGrid, turfRows } from './takeover.js';
import { fmtTime, ordinal as ORD } from './format.js';
import { esc } from './dom.js';
import { hex, money, dot } from './widgets.js';
import { controlKey } from './menunav.js';
import { setupScreens, MODE_TITLES } from './setup.js';
import { settingsScreens } from './settings.js';

let WorldMap;    // comes with the open world's code: loaded by the time there is a world to show
export const loadMap = () => import('./worldmap.js').then((m) => { WorldMap = m.WorldMap; });

// Browser-tab titles. The main menu keeps the full SEO title from index.html; other screens get
// "<label> – Turbo Tour" via UI.show(html, { title }) and, while driving, from the race mode (UI.hide).
const SEO_TITLE = document.title;
const RACE_TITLES = { quick: 'Quick Race', split: 'Split Screen', timetrial: 'Time Trial', career: 'Championship', horizon: 'Free Roam Event' };

export class UI {
  constructor(app) {
    this.app = app;
    this.el = document.getElementById('screen');
    this.rerender = null; // re-render function for screens that show a controls chooser
    this.subBack = null;  // where Esc goes from a screen opened over the pause menu
    this.capturing = false; // Settings is waiting for a key to bind
    this.el.tabIndex = -1;
    this.toasts = document.createElement('div');
    this.toasts.id = 'toasts';
    this.toasts.setAttribute('role', 'status');
    document.body.appendChild(this.toasts);
    // one listener for every button's click sound (the map makes its own)
    this.el.addEventListener('click', (e) => { if (!this.mapOpen && e.target.closest('button')) app.audio.click(); });
    window.addEventListener('controls-changed', (e) => {
      const pads = e.detail || [];
      if (this._padCount !== undefined && pads.length !== this._padCount) {
        this.toast(pads.length > this._padCount ? `${pads[pads.length - 1].name} connected` : 'Gamepad disconnected');
      }
      this._padCount = pads.length;
      if (this.rerender && !this.capturing && !this.el.classList.contains('empty')) this.rerender();
    });
    this.initAbout();
  }

  /** Set the browser-tab title: '' restores the SEO title (main menu). */
  setTitle(label) {
    this._title = label;
    document.title = label ? `${label} – Turbo Tour` : SEO_TITLE;
  }

  /** Title while a race or the open world is running (no menu on screen). */
  _liveTitle() {
    const app = this.app;
    if (app.race) return RACE_TITLES[app.raceCtx && app.raceCtx.mode] || 'Race';
    if (app.horizon) return 'Free Roam';
    return this._title;
  }

  // ------------------------------------------------------------ About
  /**
   * The static <section id="about"> in index.html (crawlable, readable without JavaScript) is hidden
   * by main.js on start-up and shown as an overlay from the main menu's "About Turbo Tour" button.
   */
  initAbout() {
    const about = this.aboutEl = document.getElementById('about');
    if (!about) return;
    about.classList.add('hidden');
    const panel = about.querySelector('.about-panel');
    const back = document.createElement('button');
    back.type = 'button'; back.className = 'small ghost about-back'; back.textContent = '← Back';
    const done = document.createElement('div');
    done.className = 'row end about-done';
    done.innerHTML = '<button type="button" class="primary">Back to the menu</button>';
    panel.prepend(back);
    panel.append(done);
    for (const b of [back, done.firstElementChild]) b.addEventListener('click', () => { this.app.audio.click(); this.closeAbout(); });
    about.addEventListener('click', (e) => { if (e.target === about) this.closeAbout(); });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.aboutOpen) { e.preventDefault(); this.closeAbout(); } });
  }

  openAbout() {
    if (!this.aboutEl) return;
    this.aboutOpen = true;
    this.aboutEl.classList.remove('hidden');
    this.aboutEl.scrollTop = 0;
    document.title = 'About – Turbo Tour';
    const back = this.aboutEl.querySelector('.about-back');
    this._aboutFrom = document.activeElement;
    if (back) back.focus({ preventScroll: true });
  }

  closeAbout() {
    if (!this.aboutEl || !this.aboutOpen) return;
    this.aboutOpen = false;
    this.aboutEl.classList.add('hidden');
    if (this._aboutFrom && this._aboutFrom.isConnected) this._aboutFrom.focus({ preventScroll: true });
    this.setTitle(this._title);
  }

  /** Remove listeners the last screen added outside its own DOM (e.g. the garage's arrow keys). */
  _cleanupScreen() { if (this._screenCleanup) { const f = this._screenCleanup; this._screenCleanup = null; f(); } }

  hide() {
    if (this.worldMap) { this.worldMap.dispose(); this.worldMap = null; }
    this._cleanupScreen();
    this.el.innerHTML = ''; this.el.className = 'screen empty'; this.rerender = this.subBack = this._key = null; this.mapOpen = false;
    if (document.activeElement === this.el) this.el.blur();
    this.closeAbout();
    // the caller usually starts or resumes a race / the world right after hiding the menu
    queueMicrotask(() => { if (this.el.classList.contains('empty')) this.setTitle(this._liveTitle()); });
  }

  /**
   * Put a screen up. `key`: screens that redraw themselves on every choice pass the same key each
   * time, and keep the keyboard focus and every scroll position across the redraw.
   */
  show(html, { transparent = false, title, cls = '', key = null } = {}) {
    if (this.worldMap) { this.worldMap.dispose(); this.worldMap = null; }
    this._cleanupScreen();
    if (title !== undefined) this.setTitle(title);
    const same = key !== null && key === this._key, active = document.activeElement;
    const focus = same && this.el.contains(active) ? controlKey(active) || (active.id && `#${active.id}`) : null;
    const scrolls = same ? [...this.el.querySelectorAll('[data-scroll], .panel, .gx-side')].map((e) => [e.dataset.scroll || e.classList[0], e.scrollTop, e.scrollLeft]) : [];
    const open = same ? [...this.el.querySelectorAll('details[open]')].map((e) => e.className) : [];
    this._key = key; this.subBack = null;
    this.el.className = 'screen' + (transparent ? ' transparent' : '') + (cls ? ' ' + cls : '') + (same ? ' same' : '');
    this.el.setAttribute('aria-label', title || 'Main menu');
    this.el.innerHTML = html;
    if (same) {
      for (const e of this.el.querySelectorAll('details')) if (open.includes(e.className)) e.open = true;
      for (const e of this.el.querySelectorAll('[data-scroll], .panel, .gx-side')) {
        const was = scrolls.find(([k]) => k === (e.dataset.scroll || e.classList[0]));
        if (was) { e.scrollTop = was[1]; e.scrollLeft = was[2]; }
      }
      const el = focus && (focus[0] === '#' ? document.getElementById(focus.slice(1)) : [...this.el.querySelectorAll('button, input, select')].find((e) => controlKey(e) === focus));
      if (el) el.focus({ preventScroll: true });
    } else {
      this.el.scrollTop = 0;
      if (this.app.nav && this.app.nav.mode === 'keys') this.app.nav.focusFirst(this.el); else this.el.focus({ preventScroll: true });
    }
  }

  on(selector, event, fn) {
    this.el.querySelectorAll(selector).forEach(el => el.addEventListener(event, (e) => fn(e, el)));
  }

  toast(msg, ms = 2200) {
    const t = document.createElement('div');
    t.className = 'toast'; t.textContent = msg;
    for (const old of this.toasts.children) if (old.textContent === msg) old.remove();
    this.toasts.appendChild(t);
    while (this.toasts.children.length > 3) this.toasts.firstChild.remove();
    setTimeout(() => t.remove(), ms);
  }

  /**
   * Ask in a dialog. Resolves true / false, or with `input` the text typed (null if cancelled).
   * @param {object} o { title, text, yes, no, danger, input }
   */
  ask({ title, text = '', yes = 'OK', no = 'Cancel', danger = false, input = false }) {
    return new Promise((resolve) => {
      const from = document.activeElement, d = document.createElement('dialog');
      d.className = 'ask';
      d.innerHTML = `<form method="dialog"><h2 id="ask-title">${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}${input ? '<textarea rows="6" spellcheck="false" aria-labelledby="ask-title"></textarea>' : ''}
        <div class="row end"><button value="no" data-cancel ${danger ? 'data-focus' : ''}>${esc(no)}</button><button value="yes" class="${danger ? 'danger' : 'primary'}">${esc(yes)}</button></div></form>`;
      d.setAttribute('aria-labelledby', 'ask-title');
      // the game behind must not see these keys (Esc would also close the screen underneath)
      d.addEventListener('keydown', (e) => { this.app.nav._key(e); e.stopPropagation(); });
      d.addEventListener('close', () => {
        const ok = d.returnValue === 'yes', v = input ? (ok ? d.querySelector('textarea').value : null) : ok;
        d.remove();
        if (from && from.isConnected) from.focus({ preventScroll: true });
        resolve(v);
      });
      document.body.appendChild(d);
      d.showModal();
      (d.querySelector('textarea') || d.querySelector(danger ? '[data-cancel]' : '[value=yes]')).focus();
    });
  }

  /** The game has stopped for good: say why, and offer a way out. */
  crash({ title, text, detail }) {
    if (document.getElementById('crash')) return;
    document.getElementById('loading')?.classList.add('hidden');
    const el = document.createElement('div');
    el.id = 'crash';
    el.setAttribute('role', 'alertdialog');
    el.innerHTML = `<div class="panel narrow"><h2>${esc(title)}</h2><p>${esc(text)}</p>
      ${detail ? `<details><summary>Details for a bug report</summary><pre>${esc(String((detail && detail.stack) || detail).slice(0, 1500))}</pre></details>` : ''}
      <div class="row end"><button type="button" class="primary">Reload the game</button></div></div>`;
    el.querySelector('button').addEventListener('click', () => location.reload());
    document.body.appendChild(el);
    el.querySelector('button').focus();
  }

  // ------------------------------------------------------------ Main menu
  mainMenu() {
    const app = this.app, p = app.profile, hz = p.horizon || {};
    this.rerender = null;
    // Split screen needs a screen two players can share: not offered on a phone (each half would be
    // a ~375 px strip with the HUD over the car). Tablets and computers keep it.
    const phone = app.input.isTouchDevice && Math.min(screen.width, screen.height) < 500;
    const started = !!(hz.pos || hz.xp || p.stats.races);
    const splitHint = app.input.isTouchDevice && !connectedPads().length ? 'Needs gamepads or a keyboard' : 'Two players, one screen';
    this.show(`
      <div class="mm">
        <div class="mm-head">
          <h1 class="logo">TURBO <span>TOUR</span></h1>
          ${started ? this._walletBar() : '<p class="mm-lead">Six crews run this island. Race them, take their ground, beat their bosses, keep their cars.</p>'}
        </div>
        <nav class="menu" aria-label="Main menu">
          <button type="button" class="primary big" data-start data-focus><span>${started ? 'Continue' : 'Play'}<small>${started ? 'Back to the island' : 'Open-world career'}</small></span></button>
          ${started ? '<button type="button" data-go="career">Career <span class="hint">The Takeover, your car, championships</span></button>' : ''}
          <div class="menu-label">Arcade <span>all cars unlocked, no rewards</span></div>
          <button type="button" data-go="quick">Quick Race <span class="hint">You against the AI</span></button>
          ${phone ? '' : `<button type="button" data-go="split">Split Screen <span class="hint">${splitHint}</span></button>`}
          <button type="button" data-go="timetrial">Time Trial <span class="hint">Chase your own ghost</span></button>
        </nav>
        <div class="mm-foot">
          <button type="button" class="small ghost" data-go="settings">Settings</button>
          <a class="button small ghost" href="./showroom.html">Showroom</a>
          <button type="button" class="small ghost" data-go="about">About</button>
        </div>
      </div>
      <div class="mm-car"><span>Your car</span><b>${esc(getCar(p.selected).name)}</b></div>`, { title: '', cls: 'mainmenu' });
    this.on('[data-start]', 'click', () => app.startHorizon());
    this.on('[data-go]', 'click', (e, el) => {
      const go = el.dataset.go;
      if (go === 'career') this.horizonIntro();
      else if (go === 'settings') this.settings();
      else if (go === 'about') this.openAbout();
      else this.raceSetup(go);
    });
  }

  /** One wallet for the whole game: credits, level, cars, championship titles. */
  _walletBar() {
    const p = this.app.profile;
    const lv = levelForXp((p.horizon || {}).xp || 0).level;
    const titles = SERIES.filter(s => (p.series[s.id] || {}).finalRank === 1).length;
    return `<div class="wallet-bar">
      <div><span>Wallet</span><b class="money">${money(p.money)}</b></div>
      <div><span>Level</span><b>${lv}</b></div>
      <div><span>Cars</span><b>${p.cars.length}<small>/${CARS.length}</small></b></div>
      <div><span>Titles</span><b>${titles}<small>/${SERIES.length}</small></b></div>
    </div>`;
  }

  /** @param s stats to show @param ref stats to compare with (the car you drive now): marked on each bar */
  _statBars(s, ref = null) {
    const rows = [['Top speed', 'maxSpeed', 95], ['Acceleration', 'accel', 32], ['Grip', 'grip', 12.5], ['Braking', 'brake', 62]];
    return `<div class="stats">${rows.map(([n, k, top]) => {
      const v = Math.round(s[k] / top * 100), r = ref && Math.round(ref[k] / top * 100), d = ref ? v - r : 0;
      return `<div class="stat-row"><span>${n}</span><span>${d ? `<em class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : '−'}${Math.abs(d)}</em> ` : ''}${v}</span></div><div class="stat-bar"><i style="width:${Math.min(100, v)}%"></i>${d ? `<u style="left:${Math.min(100, r)}%"></u>` : ''}</div>`;
    }).join('')}</div>`;
  }

  // ------------------------------------------------------------ Championship (opened at its venue in the world)
  seriesPanel(id, { onClose, onRace }) {
    const app = this.app, p = app.profile;
    const s = getSeries(id), st = seriesState(p, id), lock = seriesLock(p, s);
    const car = getCar(p.selected);
    const rows = standings(p, id);
    const myRank = rows.findIndex(r => r.isPlayer) + 1;
    const next = !lock && !st.complete ? s.events[st.event] : null;
    const badge = lock ? '<span class="badge locked">Locked</span>'
      : st.complete ? `<span class="badge ${st.finalRank === 1 ? 'gold' : 'done'}">${st.finalRank === 1 ? 'Champion' : 'Finished ' + ORD(st.finalRank)}</span>`
      : st.event > 0 ? `<span class="badge">Round ${st.event + 1}/${s.events.length}${myRank ? ' · ' + ORD(myRank) + ' in standings' : ''}</span>` : '<span class="badge">Not started</span>';
    const rankNeed = s.requires ? `finish ${s.requireRank === 1 ? '1st' : 'top ' + s.requireRank} in ${getSeries(s.requires).name}` : '';
    const needs = [rankNeed, (s.level || 1) > 1 ? `reach level ${s.level}` : ''].filter(Boolean);
    const myLevel = levelForXp((p.horizon || {}).xp || 0).level;
    this.rerender = null;
    this.show(`
      <div class="panel">
        <div class="row between"><div><div class="meta eyebrow">Championship</div><h2 style="margin:2px 0 0">${s.name} ${badge}</h2></div>
          <div class="gx-wallet"><div class="money">${money(p.money)}</div><div class="meta">your wallet</div></div></div>
        <p>${s.desc}</p>
        <div class="meta">${s.aiCount} opponents · ${s.events.length} rounds · prize up to ${money(s.prize[0])} a race · title bonus ${money(s.bonus)}${needs.length ? ` · needs: ${needs.join(' and ')}` : ''}</div>
        ${lock ? `<div class="notice" style="margin-top:12px">To enter: ${[lock.rank ? rankNeed : '', lock.level ? `reach level ${s.level} (you are level ${myLevel})` : ''].filter(Boolean).join(' and ')}. Earn XP from events, skills, bonus boards and discoveries around the island.</div>` : ''}
        <div class="grid-2" style="margin-top:14px">
          <div class="card"><h4>Rounds</h4>
            ${s.events.map((e, i) => {
              const res = (st.results || []).find(r => r.event === i);
              const state = res ? `<b>${ORD(res.position)}</b>` : i === st.event && !st.complete ? '<span class="badge gold">next</span>' : '<span class="meta">–</span>';
              return `<div class="row between round-row"><span>${i + 1}. ${getTrack(e.track).name} <span class="meta">· ${e.laps} laps</span></span>${state}</div>`;
            }).join('')}
          </div>
          <div class="card"><h4>Standings</h4>${st.event > 0 ? this._standingsTable(id, 8) : '<div class="meta">No rounds raced yet.</div>'}</div>
        </div>
        ${this._bossTiles(s)}
        <div class="meta" style="margin-top:12px">Driving: <b>${car.name}</b> · change car or upgrade at the Home Garage (pause → Go to garage)</div>
        <div class="row end" style="margin-top:16px">
          <button type="button" class="ghost" data-close>Close <kbd>Esc</kbd></button>
          ${st.complete ? '<button type="button" data-restart>Replay series</button>' : ''}
          ${next ? `<button type="button" class="primary" data-race style="min-width:240px">Race round ${st.event + 1}: ${getTrack(next.track).name}</button>` : ''}
        </div>
      </div>`, { title: s.name });
    this.on('[data-close]', 'click', () => onClose());
    this.on('[data-race]', 'click', () => onRace());
    this.on('[data-restart]', 'click', async () => {
      if (await this.ask({ title: 'Replay this series?', text: 'It starts again from round 1 with new standings. Your credits and cars are kept.', yes: 'Replay it' })) { app.restartSeries(id); this.seriesPanel(id, { onClose, onRace }); }
    });
  }

  _standingsTable(seriesId, limit = 12) {
    const rows = standings(this.app.profile, seriesId).slice(0, limit), crews = new Map(seriesGrid(getSeries(seriesId)).map((d) => [d.name, d.crew]));
    return `<table style="margin-top:12px"><tr><th>#</th><th>Driver</th><th class="num">Points</th></tr>
      ${rows.map((r, i) => `<tr class="${r.isPlayer ? 'you' : ''}"><td>${i + 1}</td><td>${esc(r.name)}${!r.isPlayer && crews.get(r.name) ? ` <span class="meta">· ${crews.get(r.name).name}</span>` : ''}</td><td class="num">${r.points}</td></tr>`).join('')}</table>`;
  }

  // ------------------------------------------------------------ Garage
  /**
   * A garage in the world, drawn over its 3D room (opts.stage, a GarageStage): the car on a
   * turntable, a side panel and a strip of cars along the bottom. opts.mode:
   *  'dealer' (Turbo Motors: every car, pick a colour, buy; a new car is the one you drive away in),
   *  'hq'     (the Home Garage: your own cars only: switch car, paint, upgrades; no buying),
   *  'tuning' (upgrades for the car you came in).
   * opts.onClose drives away.
   */
  garage(opts = {}) {
    const app = this.app, p = app.profile, stage = opts.stage;
    const mode = opts.mode || 'hq';
    this.rerender = null;
    const eyebrow = { hq: 'Garage', dealer: 'Dealership', tuning: 'Tuning shop' }[mode];
    const elsewhere = {
      hq: 'New cars are sold at Turbo Motors in Turbo City. Tuning shops do upgrades too.',
      dealer: 'Paint, switch cars and upgrade at the Home Garage · upgrades at any tuning shop.',
      tuning: 'Switch cars and paint at the Home Garage · buy new cars at Turbo Motors.',
    }[mode];
    // what the strip offers: the dealer every car, the Home Garage the ones you own, a tuning shop the one you came in
    const listFor = () => mode === 'dealer' ? CARS : mode === 'hq' ? CARS.filter(c => p.cars.includes(c.id)) : [getCar(p.selected)];
    const st = { carId: p.selected, preview: {} };
    // st.preview: a colour tried on the turntable (dealer: the one you'll buy in; Home Garage: not paid for until you respray)
    const paintFor = (c) => st.preview[c.id] ?? (p.cars.includes(c.id) ? paintOf(p, c.id) : c.paint);
    const pips = (lvl, max) => `<span class="gx-pips">${Array.from({ length: max }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</span>`;
    const chips = (active, attr) => `<div class="chips gx-paint">${PLAYER_COLORS.map((c, ci) => `<button type="button" class="swatch ${active === ci ? 'active' : ''}" ${attr}="${ci}" style="background:${hex(c)}" title="${PAINT_NAMES[ci]}" aria-label="${PAINT_NAMES[ci]}" aria-pressed="${active === ci}"></button>`).join('')}</div>`;
    const upgrades = (car) => {
      const lv = p.upgrades[car.id] || {};
      return `<h3>Upgrades</h3><div class="gx-ups">${UPGRADES.map(u => {
        const lvl = lv[u.id] || 0, r = canBuyUpgrade(p, car.id, u.id);
        return `<div class="gx-up"><div><b>${u.name}</b> ${pips(lvl, u.maxLevel)}<div class="meta">${u.desc}</div></div>
          ${r.reason === 'MAX' ? '<span class="badge gold">MAX</span>' : `<button type="button" class="small primary" data-up="${u.id}" ${r.ok ? '' : 'disabled'}>${money(r.cost)}</button>`}</div>`;
      }).join('')}</div>`;
    };

    const render = () => {
      const list = listFor();
      if (!list.some(c => c.id === st.carId)) st.carId = list[0].id;
      const car = getCar(st.carId), sel = getCar(p.selected);
      const owned = p.cars.includes(car.id), driving = car.id === p.selected;
      const paint = paintFor(car);
      if (stage) stage.show(car.shape, PLAYER_COLORS[paint]);
      const badge = driving ? '<span class="badge gold">Driving</span>' : owned ? '<span class="badge done">Owned</span>' : `<span class="badge">${money(car.price)}</span>`;
      let section = '';
      if (mode === 'dealer') {
        section = owned
          ? `<div class="gx-note">${driving ? 'You are driving this one.' : 'In your garage. Switch to it at the Home Garage.'}</div>`
          : `<h3>Colour · <span class="gx-pname">${PAINT_NAMES[paint]}</span></h3>${chips(paint, 'data-preview')}
             <button type="button" class="primary gx-buy" data-buy="${car.id}" ${p.money < car.price ? 'disabled' : ''}>Buy · ${money(car.price)}</button>
             ${p.money < car.price ? `<div class="gx-note">You need ${money(car.price - p.money)} more. Win events and championships to earn it.</div>` : ''}`;
      } else if (mode === 'hq') {
        const trying = paint !== paintOf(p, car.id);
        section = `${driving ? '' : `<button type="button" class="primary gx-buy" data-select="${car.id}">Drive this one</button>`}
          <h3>Paint · <span class="gx-pname">${PAINT_NAMES[paint]}</span>${trying ? '<span class="gx-cost">preview</span>' : `<span class="gx-cost">respray ${money(PAINT_COST)}</span>`}</h3>${chips(paint, 'data-paint')}
          ${trying ? `<div class="gx-respray">
              <button type="button" class="primary" data-respray ${p.money < PAINT_COST ? 'disabled' : ''}>Respray · ${money(PAINT_COST)}</button>
              <button type="button" class="ghost" data-unpaint>Cancel</button></div>
            <div class="gx-note">${p.money < PAINT_COST ? `You need ${money(PAINT_COST - p.money)} more for a respray.` : `Now ${PAINT_NAMES[paintOf(p, car.id)]}. Pick a colour to try it, then respray to keep it.`}</div>` : ''}
          ${upgrades(car)}`;
      } else {
        section = upgrades(car);
      }
      const strip = list.length > 1 ? `<div class="gx-strip">
          <button type="button" class="small gx-arrow" data-step="-1" aria-label="Previous car">‹</button>
          <div class="gx-cars">${list.map(c => {
            const own = p.cars.includes(c.id);
            const sub = c.id === p.selected ? 'Driving' : own ? 'Owned' : money(c.price);
            return `<button type="button" class="gx-car ${c.id === car.id ? 'on' : ''}" data-car="${c.id}"><b>${c.name}</b><span>${sub}</span></button>`;
          }).join('')}</div>
          <button type="button" class="small gx-arrow" data-step="1" aria-label="Next car">›</button></div>` : '';
      this.show(`
        <div class="gx gx-${mode}">
          <div class="gx-top">
            <div><div class="meta eyebrow">${eyebrow}</div><h2>${opts.name || 'Home Garage'}</h2></div>
            <div class="gx-wallet"><div class="money">${money(p.money)}</div><div class="meta">your wallet</div></div>
          </div>
          <div class="gx-side">
            <div class="row between gx-head"><h1>${car.name}</h1>${badge}</div>
            <div class="gx-info"><p class="gx-desc">${car.desc}</p>
            ${this._statBars(effectiveStats(car, p.upgrades[car.id] || {}), driving ? null : effectiveStats(sel, p.upgrades[sel.id] || {}))}
            ${driving ? '' : `<div class="meta">Compared with your ${sel.name}</div>`}</div>
            <div class="gx-act">${section}</div>
            <div class="meta gx-else">${elsewhere}</div>
          </div>
          <div class="gx-bottom">
            ${strip}
            <div class="gx-actions"><span class="meta gx-hint">Drag to turn the car · scroll to zoom${list.length > 1 ? ' · <kbd>←</kbd> <kbd>→</kbd> change car' : ''}</span>
              <button type="button" class="primary" data-back>Drive away in the ${sel.name} <kbd>Esc</kbd></button></div>
          </div>
        </div>`, { title: eyebrow, transparent: true, cls: 'garage3d', key: 'garage' });
      const on = this.el.querySelector('.gx-car.on');
      if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      this._frameGarageCar(stage);
      // changing car at the Home Garage drops any colour you were only trying (nothing was paid)
      const goTo = (id) => { if (mode === 'hq') st.preview = {}; st.carId = id; render(); };
      const step = (d) => { const i = list.findIndex(c => c.id === st.carId); goTo(list[(i + d + list.length) % list.length].id); };
      const keys = (e) => {
        if (e.code === 'ArrowLeft' || e.code === 'KeyA') step(-1);
        else if (e.code === 'ArrowRight' || e.code === 'KeyD') step(1);
      };
      const reframe = () => this._frameGarageCar(stage);
      if (list.length > 1) addEventListener('keydown', keys);
      addEventListener('resize', reframe);
      this._screenCleanup = () => { removeEventListener('keydown', keys); removeEventListener('resize', reframe); };
      this.on('[data-back]', 'click', () => (opts.onClose ? opts.onClose() : this.mainMenu()));
      this.on('[data-car]', 'click', (e, el) => goTo(el.dataset.car));
      this.on('[data-step]', 'click', (e, el) => step(+el.dataset.step));
      this.on('[data-preview]', 'click', (e, el) => { st.preview[car.id] = +el.dataset.preview; render(); });
      this.on('[data-paint]', 'click', (e, el) => {   // try a colour: free, only on the turntable
        const ci = +el.dataset.paint;
        if (ci === paintOf(p, car.id)) delete st.preview[car.id]; else st.preview[car.id] = ci;
        render();
      });
      this.on('[data-unpaint]', 'click', () => { delete st.preview[car.id]; render(); });
      this.on('[data-respray]', 'click', () => {
        if (!setPaint(p, car.id, paint)) { this.toast(`A respray costs ${money(PAINT_COST)}`); return; }
        delete st.preview[car.id];
        this.toast(`Resprayed ${PAINT_NAMES[paint]} · −${money(PAINT_COST)}`);
        if (car.id === p.selected) app._refreshIdleCars();
        render();
      });
      this.on('[data-select]', 'click', (e, el) => { p.selected = el.dataset.select; app.save(); app._refreshIdleCars(); render(); });
      this.on('[data-buy]', 'click', () => {
        if (app.buyCar(car.id, paint)) this.toast(`Bought the ${car.name}! It's the one you'll drive away in.`);
        render();
      });
      this.on('[data-up]', 'click', (e, el) => { if (app.buyUpgrade(car.id, el.dataset.up)) this.toast('Upgrade installed'); render(); });
    };
    render();
  }

  /** Tell the garage's 3D room which part of the screen the menus cover, so the car is framed in the rest. */
  _frameGarageCar(stage) {
    if (!stage) return;
    const side = this.el.querySelector('.gx-side'), bottom = this.el.querySelector('.gx-bottom');
    if (!side) return;
    const r = side.getBoundingClientRect(), b = bottom ? bottom.getBoundingClientRect() : { top: innerHeight };
    // same breakpoint as the .gx layout in style.css: side panel on the left, or a sheet along the bottom
    const narrow = matchMedia('(max-width: 900px), (max-height: 520px) and (max-width: 1100px)').matches;
    if (!narrow) stage.setInset(r.right, innerHeight - b.top);
    else stage.setInset(0, innerHeight - Math.min(r.top, b.top));
  }

  // ------------------------------------------------------------ Pause
  /** Touch-control settings over a paused race: from the pause menu, or the first time someone
   * drives on a touch screen (firstRun) so they pick a layout before starting. */
  touchSettings(opts = {}) {
    const first = !!opts.firstRun;
    this.show(`
      <div class="panel">
        <div class="row between"><h2>${first ? 'Choose your controls' : 'Touch controls'}</h2>${first ? '' : '<button type="button" class="small ghost" data-back>← Back</button>'}</div>
        ${first ? '<div class="meta" style="margin:-4px 0 10px">You can change this any time from the pause menu.</div>' : ''}
        ${this._touchFields()}
        <div class="row end" style="margin-top:14px"><button type="button" class="primary" data-resume data-drive style="min-width:200px">${first ? 'Start driving' : 'Resume'}</button></div>
      </div>`, { title: 'Touch controls', key: 'touch' });
    this.subBack = first ? null : () => this.pause();
    this.on('[data-back]', 'click', () => this.pause());
    this.on('[data-resume]', 'click', () => this.app.togglePause());
    this._bindTouchFields(() => this.touchSettings(opts));
  }

  pause() {
    const app = this.app;
    const inEvent = !!(app.race && app.horizon), roaming = !!(app.horizon && !app.race);
    this.show(`
      <div class="panel narrow">
        <h2>Paused</h2>
        <div class="menu pause-menu">
          <button type="button" class="primary" data-resume data-focus>Resume</button>
          ${roaming ? '<button type="button" data-map>Map <span class="hint">Waypoints, fast travel, progress</span></button><button type="button" data-garage>Go to garage <span class="hint">Cars, upgrades and paint at the Home Garage</span></button>' : '<button type="button" data-restart>Restart race</button>'}
          ${app.input.touchVisible ? '<button type="button" data-touchset>Touch controls <span class="hint">Slide, wheel, tilt or two thumbs</span></button>' : ''}
          <button type="button" data-settings>Settings</button>
          ${inEvent ? '<button type="button" data-quit>Back to the island <span class="hint">No result, no reward</span></button>' : roaming ? '<button type="button" data-quit-roam>Quit to menu <span class="hint">Your place is saved</span></button>' : '<button type="button" data-quit>Quit to menu</button>'}
        </div>
      </div>`, { title: 'Paused' });
    this.on('[data-resume]', 'click', () => app.togglePause());
    this.on('[data-touchset]', 'click', () => this.touchSettings());
    this.on('[data-settings]', 'click', () => this.settings());
    this.on('[data-restart]', 'click', () => app.restartRace());
    this.on('[data-map]', 'click', () => { this.horizonMap(true); });
    this.on('[data-garage]', 'click', () => app.goToGarage());
    this.on('[data-quit]', 'click', () => app.quitRace());
    this.on('[data-quit-roam]', 'click', () => app.quitHorizon());
  }

  // ------------------------------------------------------------ Free Roam
  horizonIntro() {
    const app = this.app, p = app.profile;
    const car = getCar(p.selected), hz = p.horizon || {}, xp = hz.xp || 0;
    const lv = levelForXp(xp);
    this.rerender = null;
    this.show(`
      <div class="panel">
        <div class="row between"><h2>Career</h2><button type="button" class="small ghost" data-back>← Back</button></div>
        ${this._walletBar()}
        ${this._turfTiles(hz, 'The Takeover')}
        <div class="grid-2">
          <div class="card">
            <h4>${esc(car.name)}</h4>
            <div class="meta">${esc(car.desc)}</div>
            ${this._statBars(effectiveStats(car, p.upgrades[car.id] || {}))}
            <div class="meta">Turbo Motors in Turbo City sells cars. The Home Garage switches, paints and upgrades them.</div>
          </div>
          <div class="card">
            <h4>Championships</h4>
            ${SERIES.map(s => {
              const st = seriesState(p, s.id), lock = seriesLock(p, s);
              const tag = lock ? `<span class="badge locked">${lock.level ? 'Level ' + s.level : 'Locked'}</span>`
                : st.complete ? `<span class="badge ${st.finalRank === 1 ? 'gold' : 'done'}">${st.finalRank === 1 ? 'Champion' : ORD(st.finalRank)}</span>`
                : st.event > 0 ? `<span class="badge">Round ${st.event + 1} of ${s.events.length}</span>` : '<span class="badge done">Open</span>';
              return `<div class="row between round-row">${s.name}${tag}</div>`;
            }).join('')}
            <div class="meta" style="margin-top:10px">Level ${lv.level} · ${Math.round(xp).toLocaleString()} XP · ${(hz.discovered || []).length} places found · ${((hz.stats || {}).distance || 0).toFixed(1)} km driven · ${p.stats.wins} win${p.stats.wins === 1 ? '' : 's'}</div>
          </div>
        </div>
        <div class="row end" style="margin-top:18px">
          ${hz.pos ? '<button type="button" data-fresh>Start at the Home Garage</button>' : ''}
          <button type="button" class="primary" data-start data-focus>Continue</button>
        </div>
      </div>`, { title: 'Career' });
    this.on('[data-back]', 'click', () => this.mainMenu());
    this.on('[data-fresh]', 'click', () => { p.horizon.pos = null; app.save(); app.startHorizon(); });
    this.on('[data-start]', 'click', () => app.startHorizon());
  }

  /** Fill the emblem canvases of the screen about to be shown. */
  _drawEmblems() {
    queueMicrotask(() => this.el.querySelectorAll('canvas[data-emblem]').forEach((c) => {
      const x = c.getContext('2d'), r = c.width / 2; x.clearRect(0, 0, r * 2, r * 2);
      drawEmblem(x, c.dataset.emblem, r, r, r * 0.72, '#12151c');
    }));
  }

  /** The crew bosses on a championship's grid. */
  _bossTiles(series) {
    this._drawEmblems();
    const turf = this.app.profile.horizon.turf, bosses = seriesGrid(series).map((d) => d.crew).filter(Boolean);
    return `<div class="card turf" style="margin-top:14px"><h4>Crew bosses on the grid</h4>
      <div class="turf-grid">${bosses.map((c) => `<div class="turf-tile" style="--crew:${cssColor(c.color)}">
        <i><canvas width="64" height="64" data-emblem="${c.id}"></canvas></i>
        <div><b>${c.boss}</b><span>${c.name} · ${esc(getCar(c.bossCar).name)}</span><span>${turf[c.region].won ? 'You beat them on the island' : `Runs ${REGIONS.find((r) => r.id === c.region).name}`}</span></div></div>`).join('')}</div></div>`;
  }

  /** The six regions, who runs each and how much of it is yours. */
  _turfTiles(hz, title) {
    const rows = turfRows(hz, REGIONS), mine = rows.filter((r) => r.won).length;
    this._drawEmblems();
    return `<div class="card turf"><div class="row between"><h4>${title}</h4><span class="meta">${mine} of ${rows.length} regions yours</span></div>
      <div class="turf-grid">${rows.map((r) => `<div class="turf-tile" style="--crew:${cssColor(r.color)}">
        <i><canvas width="64" height="64" data-emblem="${r.won ? YOU.id : r.crew.id}"></canvas></i>
        <div><b>${r.region}</b><span>${r.won ? 'Yours' : r.bossOut ? `${r.crew.boss} is out: beat them` : `${r.crew.name} · ${r.pct}% yours`}</span><u><s style="width:${r.pct}%"></s></u></div></div>`).join('')}</div></div>`;
  }

  /** A boss is beaten: the region, the money and the keys to their car. */
  takeoverPanel(crew, prize, turf, { onClose }) {
    const region = REGIONS.find((r) => r.id === crew.region).name, car = getCar(crew.bossCar), all = turf.complete;
    this.rerender = null;
    this.show(`
      <div class="panel takeover" style="--crew:${cssColor(crew.color)}">
        <div class="meta eyebrow">${all ? 'The whole island' : 'Region taken'}</div>
        <h1>${all ? 'The island is yours' : `${region} is yours`}</h1>
        <p class="quote">“${crew.beaten}” <span>${crew.boss}, ${crew.name}</span></p>
        <div class="grid-2">
          <div class="card"><div class="meta">${prize.won ? 'Keys to' : `You already have the ${esc(car.name)}, so`}</div><h2>${prize.won ? esc(car.name) : `+${money(prize.cash)}`}</h2><div class="meta">${prize.won ? 'It is waiting in your Home Garage.' : 'Its price in cash, into your wallet.'}</div></div>
          <div class="card"><div class="meta">Prize money</div><h2 class="money">+${money(BOSS_PRIZE)}</h2><div class="meta">Your banners are going up along the roads.</div></div>
        </div>
        ${this._turfTiles({ turf: turf.state }, 'The Takeover')}
        ${all ? '<p>All six crews are beaten. They will still try you on the road, so keep your eyes open.</p>' : ''}
        <div class="row end" style="margin-top:16px"><button type="button" class="primary" data-close data-focus>Keep driving</button></div>
      </div>`, { title: `${region} is yours` });
    this.on('[data-close]', 'click', () => onClose());
  }

  /** Full-screen world map: pan/zoom, GPS waypoints, fast travel and progress. */
  horizonMap(fromPause = false) {
    const app = this.app, hz = app.horizon;
    if (!hz) return;
    if (this.worldMap) this.worldMap.dispose();
    this.rerender = null;
    this.show('', { transparent: true, title: 'Map' });
    this.mapOpen = true;
    this.el.classList.add('fullbleed');
    this.worldMap = new WorldMap(this.el, {
      hz, app, fromPause,
      onClose: () => { this.worldMap = null; if (fromPause) { this.mapOpen = false; this.el.classList.remove('fullbleed'); this.pause(); } else app.closeMap(); },
    });
  }

  // ------------------------------------------------------------ Results
  results(results, ctx) {
    const app = this.app;
    const winner = results[0];
    const top3 = results.slice(0, 3);
    const players = results.filter(r => r.isPlayer);
    const heading = ctx.mode === 'timetrial' ? 'Time Trial Complete'
      : players.length === 1 ? `${ORD(players[0].rank)} place`
      : `${esc(players.sort((a, b) => a.rank - b.rank)[0].name)} wins the duel!`;
    const bestOverall = Math.min(...results.filter(r => r.bestLap).map(r => r.bestLap));
    let careerHtml = '';
    if (ctx.career) {
      const c = ctx.career;
      careerHtml = `<div class="card" style="margin-top:14px">
        <h4>Championship update</h4>
        <div class="row" style="gap:24px">
          <div><div class="meta">Points earned</div><div style="font-size:24px;font-weight:800">+${c.pointsEarned}</div></div>
          <div><div class="meta">Prize money → wallet</div><div class="money" style="font-size:24px">+${money(c.money)}</div></div>
          ${c.championBonus ? `<div><div class="meta">Title bonus → wallet</div><div class="money" style="font-size:24px">+${money(c.championBonus)}</div></div>` : ''}
        </div>
        ${c.seriesComplete ? `<div class="notice" style="margin-top:10px">Series complete — you finished <b>${ORD(c.finalRank)}</b> overall.${c.unlocked ? ` <b>${c.unlocked.name}</b> unlocked!` : ''}</div>` : ''}
        ${this._standingsTable(ctx.seriesId, 6)}
      </div>`;
    }
    const rewardHtml = ctx.horizonReward ? `<div class="notice" style="margin-top:12px">Reward: <b class="money">+${money(ctx.horizonReward.credits)} → wallet</b> · <b>+${ctx.horizonReward.xp} XP</b>${ctx.horizonReward.to > ctx.horizonReward.from ? ` · ${esc(ctx.horizonReward.region)} <b>${ctx.horizonReward.from} → ${ctx.horizonReward.to}% yours</b>` : ''}</div>` : '';
    this.show(`
      <div class="panel">
        <h1>${heading}</h1>
        <div class="tagline">${ctx.trackName} · ${ctx.stage ? 'point-to-point stage' : `${ctx.laps} lap${ctx.laps === 1 ? '' : 's'}`}${ctx.dynamic ? ' · dynamic AI' : ''}</div>
        ${ctx.mode !== 'timetrial' ? `<div class="podium">${top3.map(r => `<div class="step p${r.rank}"><div class="n">${r.rank}</div><div class="who">${dot(r.color)}${esc(r.name)}</div></div>`).join('')}</div>` : ''}
        <table>
          <tr><th>#</th><th>Driver</th><th class="num">Time</th><th class="num">${ctx.stage ? 'Stage time' : 'Best lap'}</th></tr>
          ${results.map(r => `<tr class="${r.isPlayer ? 'you' : ''}"><td>${r.rank}</td><td>${dot(r.color)}${esc(r.name)}</td>
            <td class="num">${r.finished ? (r.rank === 1 || !winner.finished ? fmtTime(r.time) : '+' + (r.time - winner.time).toFixed(3)) : (r.stagePct !== null && r.stagePct !== undefined ? `${r.stagePct}% of stage` : `${r.laps}/${ctx.laps} laps`)}</td>
            <td class="num" style="${r.bestLap === bestOverall ? 'color:var(--accent-2);font-weight:700' : ''}">${fmtTime(r.bestLap)}</td></tr>`).join('')}
        </table>
        ${ctx.newBest ? `<div class="notice" style="margin-top:12px">New personal best ${ctx.stage ? 'stage time' : 'lap'}: <b>${fmtTime(ctx.newBest)}</b>${ctx.ghostSaved ? ' · saved as your ghost' : ''}</div>` : ''}
        ${rewardHtml}
        ${careerHtml}
        <div class="row end" style="margin-top:18px">
          ${MODE_TITLES[ctx.mode] ? '<button type="button" data-setup>Change race</button>' : ''}
          ${ctx.mode !== 'career' ? '<button type="button" data-retry>Race again</button>' : ''}
          <button type="button" class="primary" data-continue data-focus>${ctx.mode === 'horizon' || (ctx.mode === 'career' && app.horizon) ? 'Back to the island' : ctx.mode === 'career' ? 'Continue' : 'Main menu'}</button>
        </div>
      </div>`, { title: 'Results' });
    this.on('[data-retry]', 'click', () => app.restartRace());
    this.on('[data-setup]', 'click', () => { app.leaveRace('menu'); this.raceSetup(ctx.mode); });
    this.on('[data-continue]', 'click', () => app.leaveRace(ctx.mode === 'career' ? 'career' : ctx.mode === 'horizon' ? 'horizon' : 'menu'));
  }
}

Object.assign(UI.prototype, setupScreens, settingsScreens);
