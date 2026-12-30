// The race set-up screen (Quick Race, Split Screen, Time Trial): tracks on the left, the race
// and the cars on the right, Start always in view.
import { TRACKS, getTrack } from './tracks.js';
import { CARS, PLAYER_COLORS, PAINT_NAMES, getCar, effectiveStats } from './data.js';
import { trackSvg, trackLength } from './trackart.js';
import { fmtTime } from './format.js';
import { NAME_MAX, defaultSetup } from './save.js';
import { esc } from './dom.js';
import { hex, chip, tabs } from './widgets.js';

export const MODE_TITLES = { quick: 'Quick Race', split: 'Split Screen', timetrial: 'Time Trial' };
const KINDS = [['real', 'Real-world'], ['original', 'Original'], ['stage', 'Stages']];
const KIND_NOTES = {
  real: 'Layouts inspired by famous circuits, with their elevation changes.',
  original: 'Fictional circuits designed for this game.',
  stage: 'Long one-way runs from start to finish, no laps.',
};
const LEVELS = [['Easy', 'Club-level opponents.'], ['Medium', 'Quick, consistent drivers.'], ['Hard', 'Elite pace, no mistakes.'],
  ['Dynamic', 'Reads your pace as you drive and races around you: a couple just ahead, most just behind.']];
const ARCADE = { engine: 2, tires: 2, brakes: 2, aero: 2 };

export const setupScreens = {
  raceSetup(mode) {
    const app = this.app, p = app.profile;
    const st = app.setup = app.setup || p.setup || defaultSetup();
    st.players[0].control = p.settings.p1Control || 'wasd';
    st.players[1].control = p.settings.p2Control || 'arrows';
    st.mode = mode;
    const nPlayers = mode === 'split' ? 2 : 1;
    let kind = getTrack(st.trackId).kind;

    const trackCard = (t) => {
      const best = this._bestTime(t.id);
      return `<button type="button" class="track-card ${t.id === st.trackId ? 'active' : ''}" data-track="${t.id}" aria-pressed="${t.id === st.trackId}">
        ${trackSvg(t)}<b>${esc(t.name)}</b><span>${trackLength(t)} · <span title="Difficulty ${t.difficulty} of 4" aria-label="difficulty ${t.difficulty} of 4">${'★'.repeat(t.difficulty)}<i>${'★'.repeat(4 - t.difficulty)}</i></span></span>
        <span class="best">${best ? fmtTime(best) : 'No time yet'}</span></button>`;
    };
    const carCard = (pl, i) => {
      const car = getCar(pl.carId);
      return `<div class="card">
        ${nPlayers > 1 ? `<h4>Player ${i + 1}</h4>` : ''}
        <div class="pick-car">
          <button type="button" class="small gx-arrow" data-carstep="${i}:-1" aria-label="Previous car">‹</button>
          <select data-car="${i}" aria-label="Car">${CARS.map((c) => `<option value="${c.id}" ${c.id === car.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
          <button type="button" class="small gx-arrow" data-carstep="${i}:1" aria-label="Next car">›</button>
        </div>
        ${this._statBars(effectiveStats(car, ARCADE))}
        <div class="chips paint-row" role="group" aria-label="Colour">${PLAYER_COLORS.map((c, ci) => `<button type="button" class="swatch ${pl.colorIndex === ci ? 'active' : ''}" data-color="${i}:${ci}" style="background:${hex(c)}" title="${PAINT_NAMES[ci]}" aria-label="${PAINT_NAMES[ci]}" aria-pressed="${pl.colorIndex === ci}"></button>`).join('')}</div>
        ${nPlayers > 1 ? `<div class="field"><label for="name-${i}">Name</label><input id="name-${i}" type="text" maxlength="${NAME_MAX}" autocomplete="off" value="${esc(pl.name)}" data-name="${i}"></div>` : ''}
        <div class="field"><span class="label">Controls</span>${this._controlChips(pl.control, `data-control="${i}"`, i)}</div>
      </div>`;
    };

    const render = () => {
      const tr = getTrack(st.trackId);
      this.show(`
        <div class="panel setup">
          <div class="row between"><h2>${MODE_TITLES[mode]}</h2><span class="meta">All cars unlocked, no rewards</span><button type="button" class="small ghost" data-back>← Back</button></div>
          <div class="setup-cols">
            <div class="setup-tracks">
              <div class="row between nowrap">${tabs('Track type', KINDS.map(([id, name]) => [id, name]), kind, 'kind')}
                <button type="button" class="small ghost" data-random>Random</button></div>
              <p class="meta">${KIND_NOTES[kind]}</p>
              <div class="track-grid" data-scroll="${kind}">${TRACKS.filter((t) => t.kind === kind).map(trackCard).join('')}</div>
            </div>
            <div class="setup-side" data-scroll="side">
              <div class="setup-track"><h3>${esc(tr.name)}</h3><p>${esc(tr.desc)}</p></div>
              ${tr.open ? '' : `<div class="field"><label for="f-laps">Laps <b id="lapsv">${st.laps}</b></label><input id="f-laps" type="range" min="1" max="10" value="${st.laps}" data-field="laps"></div>`}
              ${mode === 'timetrial' ? `<div class="field"><span class="label">Your best here</span>${this._bestLapLine(tr.id)}<div class="meta">Your best lap is replayed as a ghost car. Beat it to record a new one.</div></div>` : `
              <div class="field"><label for="f-ai">Opponents <b id="aiv">${st.aiCount}</b></label><input id="f-ai" type="range" min="0" max="11" value="${st.aiCount}" data-field="aiCount"></div>
              <div class="field"><span class="label">Difficulty</span><div class="chips">${LEVELS.map(([d], i) => chip(d, st.difficulty === i, `data-diff="${i}"`)).join('')}</div>
                <div class="meta">${LEVELS[st.difficulty][1]}</div></div>`}
              ${st.players.slice(0, nPlayers).map(carCard).join('')}
            </div>
          </div>
          <div class="row end setup-go"><span class="meta">${esc(tr.name)} · ${tr.open ? 'one run' : `<span id="lapsum">${st.laps}</span> lap${st.laps === 1 ? '' : 's'}`} · ${esc(getCar(st.players[0].carId).name)}</span>
            <button type="button" class="primary" data-start data-focus>Start race</button></div>
        </div>`, { title: MODE_TITLES[mode], key: 'setup' });
      const act = this.el.querySelector('.track-card.active');
      if (act) act.scrollIntoView({ block: 'nearest' });
      this.on('[data-back]', 'click', () => this.mainMenu());
      this.on('[data-kind]', 'click', (e, el) => { kind = el.dataset.kind; render(); });
      this.on('[data-random]', 'click', () => {
        const others = TRACKS.filter((t) => t.id !== st.trackId);
        const t = others[Math.floor(Math.random() * others.length)];
        st.trackId = t.id; kind = t.kind; render();
      });
      this.on('[data-track]', 'click', (e, el) => { st.trackId = el.dataset.track; render(); });
      this.on('[data-track]', 'dblclick', () => this._startSetup(mode));
      this.on('[data-field]', 'input', (e, el) => {
        st[el.dataset.field] = parseInt(el.value, 10);
        document.getElementById(el.dataset.field === 'laps' ? 'lapsv' : 'aiv').textContent = el.value;
      });
      this.on('[data-field]', 'change', render);
      this.on('[data-diff]', 'click', (e, el) => { st.difficulty = parseInt(el.dataset.diff, 10); render(); });
      this.on('[data-name]', 'input', (e, el) => { st.players[+el.dataset.name].name = el.value.trim() || `Player ${+el.dataset.name + 1}`; });
      const pickCar = (i, id) => { st.players[i].carId = id; st.players[i].colorIndex = getCar(id).paint; render(); };   // each car comes in its factory colour
      this.on('[data-car]', 'change', (e, el) => pickCar(+el.dataset.car, el.value));
      this.on('[data-carstep]', 'click', (e, el) => {
        const [i, d] = el.dataset.carstep.split(':').map(Number), at = CARS.findIndex((c) => c.id === st.players[i].carId);
        pickCar(i, CARS[(at + d + CARS.length) % CARS.length].id);
      });
      this.on('[data-control]', 'click', (e, el) => {
        const i = +el.dataset.control, id = el.dataset.id;
        const other = st.players[1 - i];
        if (other && other.control === id && nPlayers > 1) { other.control = st.players[i].control; p.settings[i === 0 ? 'p2Control' : 'p1Control'] = other.control; } // swap
        st.players[i].control = id;
        p.settings[i === 0 ? 'p1Control' : 'p2Control'] = id; app.save();
        render();
      });
      this.on('[data-color]', 'click', (e, el) => { const [i, ci] = el.dataset.color.split(':').map(Number); st.players[i].colorIndex = ci; render(); });
      this.on('[data-start]', 'click', () => this._startSetup(mode));
      this.rerender = render;
    };
    render();
  },

  /** Start, and remember the choices for next time. */
  _startSetup(mode) {
    const { mode: _, ...keep } = this.app.setup;
    this.app.profile.setup = JSON.parse(JSON.stringify(keep));
    this.app.save();
    return this.app.startQuickRace(mode);
  },

  /** The best time on a track in any car, or null. */
  _bestTime(trackId) {
    let best = null;
    for (const [k, t] of Object.entries(this.app.profile.bestLaps)) if (k.startsWith(trackId + ':') && (best === null || t < best)) best = t;
    return best;
  },

  _bestLapLine(trackId) {
    const entries = Object.entries(this.app.profile.bestLaps).filter(([k]) => k.startsWith(trackId + ':')).sort((a, b) => a[1] - b[1]).slice(0, 3);
    if (!entries.length) return '<div class="meta">No time set yet</div>';
    return entries.map(([k, t]) => `<div>${esc(getCar(k.split(':')[1]).name)}: <b>${fmtTime(t)}</b></div>`).join('');
  },
};
