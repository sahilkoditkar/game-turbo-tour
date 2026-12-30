// Race HUD, one panel per player: position, lap, times and the gap to your best lap; the
// running order with gaps in seconds; the circuit map; speed.
import { fmtTime, fmtDelta, ordinal, speedNum, speedUnit } from './format.js';
import { esc, setText, setClass, setFill } from './dom.js';

const MAP = 220;      // the circuit map is laid out in a square this many units across
const ROWS = 5;

export class HUD {
  constructor(nPlayers, track, cars, config) {
    this.layer = document.getElementById('hud-layer');
    this.center = document.getElementById('hud-center');
    this.divider = document.getElementById('hud-divider');
    this.track = track; this.cars = cars; this.config = config;
    this.panels = [];
    this.layer.classList.remove('hidden');
    for (let i = 0; i < 2; i++) {
      const el = document.getElementById(`hud-${i}`);
      el.innerHTML = '';
      el.classList.toggle('hidden', i >= nPlayers);
      if (i >= nPlayers) continue;
      const row = '<div class="hidden"><span class="n"></span><span class="who"></span><span class="gap"></span></div>';
      el.innerHTML = `
        <div class="top-left">
          <div class="name">${esc(config.players[i].name)}</div>
          <div class="pos"><b>-</b>${cars.length > 1 ? `<span class="of">/ ${cars.length}</span>` : ''}</div>
          <div class="lap">${track.open ? 'STAGE <b></b><span></span>' : `LAP <b>1</b><span>/${config.laps}</span>`}</div>
          <div class="time now"><span>TIME</span> <b>0:00.000</b> <i class="delta"></i></div>
          <div class="time best"><span>BEST</span> <b>--:--.---</b></div>
        </div>
        <div class="standings">${cars.length > 1 ? row.repeat(ROWS + 1) : ''}</div>
        <div class="bottom-right">
          <div class="speed"><b>0</b><small>${speedUnit()}</small></div>
          <div class="gear-bar"><i></i></div>
        </div>
        <canvas class="minimap" aria-hidden="true"></canvas>
        <div class="msg" role="status"><span class="main"></span><span class="sub"></span></div>
        <div class="wrong hidden">⚠ WRONG WAY</div>`;
      const q = (sel) => el.querySelector(sel);
      this.panels.push({
        el, pos: q('.pos b'), lap: q('.lap b'), lapSpan: q('.lap span'), lapTime: q('.time.now b'), delta: q('.delta'), best: q('.time.best b'),
        speed: q('.speed b'), bar: q('.gear-bar i'), map: q('.minimap'), msg: q('.msg'), msgMain: q('.msg .main'), msgSub: q('.msg .sub'),
        wrong: q('.wrong'), standings: q('.standings'), msgTimer: 0,
        rows: [...el.querySelectorAll('.standings > div')].map((r) => ({ el: r, n: r.children[0], who: r.children[1], gap: r.children[2] })),
      });
      if (cars.length <= 1) q('.standings').classList.add('hidden');
    }
    this.slowTimer = 0;
    this._prepMinimap();
  }

  layout(n, vertical) {
    const [a, b] = this.panels.map(p => p.el);
    for (const el of [a, b]) if (el) el.className = 'hud';
    if (n === 2) {
      a.classList.add(vertical ? 'half-left' : 'half-top');
      b.classList.add(vertical ? 'half-right' : 'half-bottom');
      this.divider.className = vertical ? 'vertical' : 'horizontal';
    } else this.divider.className = 'hidden';
    this.mapSize = 0;    // the maps may have a new size: draw their backgrounds again
  }

  _prepMinimap() {
    const b = this.track.bounds;
    const pad = 16;
    const w = b.maxX - b.minX, h = b.maxZ - b.minZ;
    const scale = (MAP - pad * 2) / Math.max(w, h);
    this.mapScale = scale;
    this.mapOff = { x: pad + (MAP - pad * 2 - w * scale) / 2 - b.minX * scale, z: pad + (MAP - pad * 2 - h * scale) / 2 - b.minZ * scale };
    this.mapPath = new Path2D();
    this.track.samples.forEach((s, i) => {
      const x = s.p.x * scale + this.mapOff.x, y = s.p.z * scale + this.mapOff.z;
      if (i === 0) this.mapPath.moveTo(x, y); else this.mapPath.lineTo(x, y);
    });
    if (!this.track.open) this.mapPath.closePath();
    this.colors = new Map(this.cars.map((c) => [c, '#' + c.color.toString(16).padStart(6, '0')]));
  }

  /** The circuit itself never changes: drawn once at the canvas's real size, then copied. */
  _mapBase(canvas) {
    // reading the canvas's size forces a layout: only four times a second, or when the views change
    if (this.mapSize && !this.mapCheck) return;
    this.mapCheck = false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = Math.max(40, Math.round((canvas.clientWidth || 150) * dpr));
    if (this.mapSize === px) return;
    this.mapSize = px;
    for (const p of this.panels) p.map.width = p.map.height = px;
    const c = this.mapBase = document.createElement('canvas'); c.width = c.height = px;
    const ctx = c.getContext('2d');
    ctx.scale(px / MAP, px / MAP);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 12; ctx.stroke(this.mapPath);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 6.5; ctx.stroke(this.mapPath);
    const mark = (s, color) => { ctx.fillStyle = color; ctx.fillRect(s.p.x * this.mapScale + this.mapOff.x - 4, s.p.z * this.mapScale + this.mapOff.z - 4, 8, 8); };
    mark(this.track.samples[this.track.startIdx || 0], '#ff5a1f');
    if (this.track.open) mark(this.track.samples[this.track.finishIdx], '#3ddc84');
  }

  _drawMinimap(p, me) {
    this._mapBase(p.map);
    const ctx = p.map.getContext('2d'), px = this.mapSize, k = px / MAP;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, px, px);
    ctx.drawImage(this.mapBase, 0, 0);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    const dot = (c, r) => {
      ctx.beginPath();
      ctx.arc(c.pos.x * this.mapScale + this.mapOff.x, c.pos.z * this.mapScale + this.mapOff.z, r, 0, Math.PI * 2);
      ctx.fillStyle = this.colors.get(c); ctx.fill();
    };
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1.5;
    for (const c of this.cars) if (c !== me) { dot(c, c.isPlayer ? 6 : 4.5); ctx.stroke(); }
    dot(me, 7.5);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.stroke();
  }

  showCountdown(text, go = false) {
    this.center.innerHTML = `<div class="count ${go ? 'go' : ''}">${esc(text)}</div>`;
    clearTimeout(this._cdTimer);
    this._cdTimer = setTimeout(() => { this.center.innerHTML = ''; }, go ? 900 : 1000);
  }

  flash(playerIndex, main, sub = '') {
    const p = this.panels[playerIndex];
    if (!p) return;
    setText(p.msgMain, main); setText(p.msgSub, sub);
    setClass(p.msg, 'show', true);
    p.msgTimer = 2.2;
  }

  update(race, dt) {
    this.slowTimer -= dt;
    const slow = this.slowTimer <= 0;     // the running order: readable, not flickering
    if (slow) { this.slowTimer = 0.25; this.mapCheck = true; }
    for (let i = 0; i < race.players.length; i++) {
      const p = this.panels[i], car = race.players[i];
      if (!p) continue;
      setText(p.pos, ordinal(car.rank));
      if (race.track.open) {
        const remain = Math.max(0, (race.track.finishIdx - car.trackIdx) * race.track.spacing / 1000);
        setText(p.lap, car.finished ? 'DONE' : `${remain.toFixed(1)} km`);
        setText(p.lapSpan, car.finished ? '' : ' to go');
      } else setText(p.lap, Math.min(race.config.laps, Math.max(1, car.lap)));
      setText(p.lapTime, race.state === 'countdown' ? '0:00.000' : fmtTime(car.finished ? car.finishTime : Math.max(0, race.time - car.lapStart)));
      setText(p.best, fmtTime(car.bestLap));
      setText(p.speed, speedNum(car.speed * 3.6));
      setFill(p.bar, car.speed / car.stats.maxSpeed);
      setClass(p.wrong, 'hidden', !car.wrongWay);
      if (p.msgTimer > 0) { p.msgTimer -= dt; if (p.msgTimer <= 0) setClass(p.msg, 'show', false); }
      this._drawMinimap(p, car);
      if (slow) {
        const d = car.delta;
        setText(p.delta, d === null || d === undefined ? '' : fmtDelta(d, 2));
        setClass(p.delta, 'up', d > 0); setClass(p.delta, 'down', d < 0);
        this._standings(p, race, car);
      }
    }
  }

  /** The leader, then the cars around you, with the gap to you in seconds. */
  _standings(p, race, me) {
    if (!p.rows.length) return;
    const list = race.ranking || race.cars, n = list.length;
    const mine = list.indexOf(me);
    let from = Math.max(1, Math.min(mine - 2, n - (ROWS - 1)));
    const show = [list[0]];
    for (let k = from; k < n && show.length < ROWS; k++) show.push(list[k]);
    p.rows.forEach((r, k) => {
      const c = show[k];
      setClass(r.el, 'hidden', !c);
      if (!c) return;
      setClass(r.el, 'me', c === me);
      setText(r.n, c.rank); setText(r.who, c.name);
      setText(r.gap, race.state === 'countdown' ? '' : c === me ? (c.finished ? 'done' : '') : gapText(race.gapTime(c, me)));
    });
  }

  dispose() {
    this.layer.classList.add('hidden');
    this.center.innerHTML = '';
    for (const p of this.panels) p.el.innerHTML = '';
  }
}

/** Positive: that car is ahead of you by so many seconds. */
function gapText(t) {
  if (!Number.isFinite(t)) return '';
  const a = Math.abs(t);
  return `${t > 0 ? '−' : '+'}${a >= 60 ? '60' : a.toFixed(1)}`;
}
