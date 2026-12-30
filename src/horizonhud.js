// Free Roam HUD: speed, radar minimap with its compass bezel, waypoint, event prompt,
// live drift/speed-zone score, XP, and popups/toasts for skills and discoveries.
import { levelForXp, CITY } from './worlddef.js';
import { esc, setText, setClass, setFill } from './dom.js';
import { speedNum, speedUnit } from './format.js';
import { crewOf, cssColor, drawEmblem, YOU } from './takeover.js';
import { keyLabel } from './input.js';
import { terrainLayer, MAP_EXTENT, ROAD_STYLE, ROUTE_COLOR, MARKER_COLORS, stampMarker, drawPin, drawPlayerArrow, drawPropFootprints } from './worldmap.js';

const RADAR_NEAR = 320, RADAR_FAR = 680;   // metres shown top to bottom, standing still → flat out
const RADAR_KINDS = ['dirt', 'lane', 'street', 'road', 'highway'];
const RADAR_ROAD_W = { highway: 20, road: 14, street: 13, lane: 10, dirt: 9 };
const LAYER_MARGIN = 150;    // metres the pre-drawn ground layer reaches past the radar, so it lasts a few seconds of driving

const TURN_GLYPH = { left: '↰', right: '↱', ahead: '↑', back: '↶', arrive: '◎' };

export class HorizonHUD {
  constructor(hz) {
    this.hz = hz;
    this.layer = document.getElementById('hud-layer');
    this.center = document.getElementById('hud-center');
    this.divider = document.getElementById('hud-divider');
    this.el = document.getElementById('hud-0');
    this.other = document.getElementById('hud-1');
    this.live = null;
    this.msgTimer = 0;
    this.regionTimer = 0;
    this.show();
  }

  show() {
    this.layer.classList.remove('hidden');
    this.other.classList.add('hidden');
    this.divider.className = 'hidden';
    this.el.className = 'hud hz';
    this.el['_c_has-prompt'] = this.el['_c_has-zone'] = undefined;   // setClass remembers; the line above forgot
    this.el.classList.remove('hidden');
    this.el.innerHTML = `
      <div class="hz-top-left">
        <div class="hz-mode">TURBO TOUR</div>
        <div class="hz-region">—</div>
        <div class="hz-road"></div>
        <div class="hz-turf"><canvas width="44" height="44"></canvas><div><b></b><span class="bar"><i></i></span></div></div>
      </div>
      <div class="hz-top-right">
        <div class="hz-level">LEVEL <b>1</b></div>
        <div class="hz-xpbar"><i></i></div>
        <div class="hz-xptext">0 / 1,500 XP</div>
        <div class="hz-wallet"><span>WALLET</span><b class="hz-money">0 cr</b><i class="hz-gain"></i></div>
      </div>
      <div class="bottom-right hz-br">
        <div class="speed"><b>0</b><small>${speedUnit()}</small></div>
        <div class="gear-bar"><i></i></div>
      </div>
      <div class="hz-radarbox"><canvas class="hz-radar"></canvas><div class="hz-radarcap"><b class="hz-capregion"></b><span class="hz-capturf"></span><span class="hz-caproad"></span></div></div>
      <div class="hz-waypoint hidden"><span class="turn"></span><div><div class="instr"></div><div class="info"><b></b> · <span class="name"></span></div></div></div>
      <div class="hz-prompt hidden"></div>
      <div class="hz-guide hidden"><div><b></b><span></span></div><button type="button" class="small ghost">Skip tour</button></div>
      <div class="hz-job hidden" role="status"><canvas width="72" height="72"></canvas><div class="body"><b></b><span class="text"></span><span class="bar"><i></i></span></div><div class="val"></div></div>
      <div class="hz-live hidden"><div class="label"></div><div class="score"></div></div>
      <div class="msg"><span class="main"></span><span class="sub"></span></div>
      <div class="hz-toasts"></div>
      <button class="hz-mapbtn">MAP</button>
      <div class="hz-hint"><kbd>M</kbd> map · <kbd>${esc(keyLabel(this.hz.input.schemes.wasd.reset[0]))}</kbd> back to the road · <kbd>C</kbd> camera · <kbd>Esc</kbd> pause</div>`;
    // Touch and mouse: tapping the prompt starts the event, the MAP button opens the map.
    this.el.querySelector('.hz-prompt').addEventListener('click', () => { if (this.hz.prompt && this.hz.promptCooldown <= 0) this.hz.acceptPrompt(); });
    this.el.querySelector('.hz-mapbtn').addEventListener('click', () => { this.hz.requestMap = true; });
    this.el.querySelector('.hz-guide button').addEventListener('click', () => this.hz.skipGuide());
    this.promptHtml = null; this.turn = null; this.turfWho = this.jobWho = null; this.quiet = undefined; this.sizeIn = 0; this.size = null;   // new elements: nothing written to them yet
    const q = (s) => this.el.querySelector(s);
    this.q = {
      region: q('.hz-region'), road: q('.hz-road'), capRegion: q('.hz-capregion'), capRoad: q('.hz-caproad'), level: q('.hz-level b'), xp: q('.hz-xpbar i'), money: q('.hz-money'),
      speed: q('.speed b'), bar: q('.gear-bar i'), radar: q('.hz-radar'), wp: q('.hz-waypoint'), wpTurn: q('.hz-waypoint .turn'), wpInstr: q('.hz-waypoint .instr'), wpDist: q('.hz-waypoint .info b'), wpName: q('.hz-waypoint .name'),
      prompt: q('.hz-prompt'), live: q('.hz-live'), liveLabel: q('.hz-live .label'), liveScore: q('.hz-live .score'),
      msg: q('.msg'), msgMain: q('.msg .main'), msgSub: q('.msg .sub'), toasts: q('.hz-toasts'),
      turf: q('.hz-turf'), turfIcon: q('.hz-turf canvas'), turfText: q('.hz-turf b'), turfBar: q('.hz-turf i'), capTurf: q('.hz-capturf'),
      job: q('.hz-job'), jobIcon: q('.hz-job canvas'), jobTitle: q('.hz-job b'), jobText: q('.hz-job .text'), jobBar: q('.hz-job .bar'), jobFill: q('.hz-job .bar i'), jobVal: q('.hz-job .val'),
      topRight: q('.hz-top-right'), xptext: q('.hz-xptext'), guide: q('.hz-guide'), guideTitle: q('.hz-guide b'), guideText: q('.hz-guide span'), gain: q('.hz-gain'),
    };
    this.regionTimer = 0;
  }

  hide() { this.layer.classList.add('hidden'); }
  layout() { /* single viewport */ }

  popup(main, sub = '', secs = 2.6) {
    this.q.msgMain.textContent = main; this.q.msgSub.textContent = sub;
    this.q.msg.classList.add('show');
    this.msgTimer = secs;
  }

  /** Who runs the region you are in and how much of it is yours; said out loud as you cross into it. */
  _turf(reg) {
    const q = this.q, turf = this.hz.turf, crew = crewOf(reg.id), mine = turf.owns(reg.id), pct = turf.percent(reg.id), who = mine ? YOU : crew;
    const line = mine ? 'Your ground' : pct >= 100 ? `${crew.boss} is waiting for you` : `${crew.name} · ${pct}% yours`;
    setText(q.turfText, line); setText(q.capTurf, mine ? 'yours' : `${pct}%`); setFill(q.turfBar, pct / 100);
    if (this.turfWho !== who) {
      this.turfWho = who;
      q.turf.style.setProperty('--crew', cssColor(who.color)); q.capTurf.style.color = cssColor(who.color);
      paintEmblem(q.turfIcon, who);
    }
    // on the second look in a row, so driving along a border does not repeat it
    if (reg.id === this.regionSeen && reg.id !== this.regionSaid) {
      const first = this.regionSaid === undefined;
      this.regionSaid = reg.id;
      if (!first && this.msgTimer <= 0 && !this.hz.street.card) this.popup(reg.name, mine ? 'Your ground' : pct >= 100 ? line : `${crew.name} run this · ${pct}% yours`);
    }
    this.regionSeen = reg.id;
  }

  /** The card for what is going on: a duel, a chase, a cash drop, and how it ended. */
  _job(c) {
    const q = this.q;
    setClass(q.job, 'hidden', !c);
    if (!c) return;
    if (this.jobWho !== c.crew) { this.jobWho = c.crew; q.job.style.setProperty('--crew', cssColor(c.crew.color)); paintEmblem(q.jobIcon, c.crew); }
    setText(q.jobTitle, c.title); setText(q.jobText, c.text); setText(q.jobVal, c.value);
    setClass(q.jobBar, 'hidden', c.bar === null);
    if (c.bar !== null) setFill(q.jobFill, c.bar);
    setClass(q.job, 'hot', c.hot); setClass(q.job, 'good', c.good);
  }

  toast(text) {
    const t = document.createElement('div');
    t.className = 'hz-toast'; t.textContent = text;
    this.q.toasts.appendChild(t);
    while (this.q.toasts.children.length > 4) this.q.toasts.firstChild.remove();
    setTimeout(() => t.classList.add('out'), 1800);
    setTimeout(() => t.remove(), 2300);
  }

  update(dt) {
    const hz = this.hz, car = hz.car, W = hz.world;
    const q = this.q;
    setText(q.speed, speedNum(car.speed * 3.6));
    setFill(q.bar, car.speed / car.stats.maxSpeed);

    this.regionTimer -= dt;
    if (this.regionTimer <= 0) {
      this.regionTimer = 0.5;
      const reg = W.regionAt(car.pos.x, car.pos.z);
      setText(q.region, reg.name); setText(q.capRegion, reg.name);
      this._turf(reg);
      const s = W.samples[car.trackIdx];
      const onRoad = Math.abs(W.lateral(car.pos, car.trackIdx)) < s.hw + 3;
      const roadName = onRoad ? W.roadOf(car.trackIdx).name : (car.offroad ? 'off-road' : '');
      setText(q.road, roadName); setText(q.capRoad, roadName);
      const lv = levelForXp(hz.prog.xp);
      setText(q.level, lv.level);
      setFill(q.xp, lv.into / lv.need);
      setText(q.xptext, `${Math.round(lv.into).toLocaleString()} / ${lv.need.toLocaleString()} XP to level ${lv.level + 1}`);
      setText(q.money, `${Math.round(hz.profile.money).toLocaleString()} cr`);
      // the guide banner
      const g = hz.guideText();
      setClass(q.guide, 'hidden', !g);
      if (g) { setText(q.guideTitle, g.title); setText(q.guideText, g.text); }
    }
    // a "+N cr" pop beside the wallet whenever money comes in
    const money = Math.round(hz.profile.money);
    if (this.lastMoney !== undefined && money > this.lastMoney) {
      q.gain.textContent = `+${(money - this.lastMoney).toLocaleString()} cr → wallet`;
      q.gain.classList.remove('pop'); void q.gain.offsetWidth; q.gain.classList.add('pop');
      setText(q.money, `${money.toLocaleString()} cr`);
    }
    this.lastMoney = money;

    // Level and wallet step back while you drive and come forward when they change, when you slow
    // down or at a marker: at speed the road gets the attention.
    const xp = Math.round(hz.prog.xp);
    if (xp !== this.lastXp || money !== this.lastMoneyShown || car.speed < 8 || hz.prompt) this.quietIn = 4;
    this.lastXp = xp; this.lastMoneyShown = money;
    this.quietIn = (this.quietIn ?? 4) - dt;
    const quiet = this.quietIn <= 0;
    if (quiet !== this.quiet) { this.quiet = quiet; q.topRight.classList.toggle('quiet', quiet); }

    // Waypoint: turn-by-turn from the GPS route
    if (hz.waypoint) {
      const fmt = (d) => d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d / 10) * 10} m`;
      const g = hz.routeGuide();
      const total = hz.route ? hz.route.length : Math.hypot(hz.waypoint.x - car.pos.x, hz.waypoint.z - car.pos.z);
      setClass(q.wp, 'hidden', false);
      const turn = g ? g.turn : 'ahead';
      if (this.turn !== turn) { this.turn = turn; q.wpTurn.className = `turn t-${turn}`; setText(q.wpTurn, TURN_GLYPH[turn]); }
      setText(q.wpInstr, g ? (g.dist > 0 && turn !== 'back' ? `${g.text} · ${fmt(g.dist)}` : g.text) : 'Head to the waypoint');
      setText(q.wpDist, fmt(total));
      setText(q.wpName, hz.waypoint.kind === 'custom' ? 'Waypoint' : hz.waypoint.name);
    } else setClass(q.wp, 'hidden', true);

    // Prompt at an event ring, a championship venue or a garage pad
    if (hz.prompt) {
      const e = hz.prompt;
      setClass(q.prompt, 'hidden', false);
      // on a touch screen the prompt itself is the button
      const touch = document.body.classList.contains('touch-ui');
      const key = touch ? '<kbd class="tap">Tap</kbd>' : '<kbd>Enter</kbd>';
      let html;
      if (e.kind === 'street') html = e.boss ? `${key} ${e.again ? 'Race' : 'Take on'} <b>${esc(e.name)}</b>${e.again ? ' again' : ` for ${esc(hz.regionName(e.crew.region))}`}`
        : e.traffic ? `${key} Challenge the <b>${esc(e.name)}</b> car` : `${key} Race <b>${esc(e.name)}</b>`;
      else if (e.kind === 'garage') html = e.type === 'dealer' ? `${key} Browse cars at <b>${esc(e.name)}</b> · buy and drive away`
        : e.type === 'tuning' ? `${key} Upgrade your car at <b>${esc(e.name)}</b>`
        : `${key} Open the garage at <b>${esc(e.name)}</b> · switch car, paint, upgrade`;
      else if (e.kind === 'series') {
        const st = hz.seriesStatus(e.series);
        html = st.locked ? `Locked: <b>${esc(e.name)}</b> · ${esc(st.text.replace('Locked: ', ''))} <span class="meta">(${touch ? 'tap' : 'Enter'} for details)</span>`
          : `${key} <b>${esc(e.name)}</b> · ${esc(st.text)}${st.next ? ` · next: ${esc(st.nextName || '')}` : ''}`;
      } else html = `${key} Start <b>${esc(e.name)}</b> · ${e.track.kind === 'stage' ? 'point-to-point stage' : `${e.laps} laps`} · ${e.ai} rivals${hz.prog.events[e.id] ? ` · best P${esc(hz.prog.events[e.id])}` : ''}`;
      if (this.promptHtml !== html) { this.promptHtml = html; q.prompt.innerHTML = html; }
    } else setClass(q.prompt, 'hidden', true);
    setClass(this.el, 'has-prompt', hz.prompt);
    setClass(this.el, 'has-zone', this.live || this.msgTimer > 0 || hz.street.card);
    this._job(hz.street.card);

    // Live zone score
    setClass(q.live, 'hidden', !this.live);
    if (this.live) { setText(q.liveLabel, this.live.label); setText(q.liveScore, this.live.value); }

    if (this.msgTimer > 0) { this.msgTimer -= dt; if (this.msgTimer <= 0) q.msg.classList.remove('show'); }

    this._drawRadar(car, dt);
  }

  /**
   * The ground, buildings and roads around the player, drawn north-up once into an offscreen
   * canvas and then only turned and moved each frame. It is drawn again when the car nears its
   * edge or the zoom has changed by a few per cent: every few seconds instead of every frame,
   * which was the most expensive thing the open world did on the main thread.
   */
  _groundLayer(car, sc, reach, dpr) {
    const L = this.ground || (this.ground = { canvas: document.createElement('canvas'), x: 1e9, z: 1e9, sc: 0, dpr: 0, half: 0 });
    const slack = L.half - reach;
    const fits = L.dpr === dpr && Math.abs(car.pos.x - L.x) < slack && Math.abs(car.pos.z - L.z) < slack && sc / L.sc < 1.12 && sc / L.sc > 0.88;
    if (fits) return L;
    const W = this.hz.world;
    // look ahead: centre the layer a little in front of the car
    const ahead = Math.min(LAYER_MARGIN * 0.6, car.speed * 1.5);
    const X = car.pos.x + Math.sin(car.heading) * ahead, Z = car.pos.z + Math.cos(car.heading) * ahead;
    const half = reach * 1.12 + LAYER_MARGIN, px = Math.min(1600, Math.ceil(half * 2 * sc * dpr));
    if (L.canvas.width !== px) L.canvas.width = L.canvas.height = px;
    const ctx = L.canvas.getContext('2d');
    const k = px / (half * 2);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = 'rgb(38,104,168)'; ctx.fillRect(0, 0, px, px);
    ctx.setTransform(k, 0, 0, k, px / 2 - X * k, px / 2 - Z * k);
    ctx.drawImage(this.terrain, -MAP_EXTENT, -MAP_EXTENT, MAP_EXTENT * 2, MAP_EXTENT * 2);
    if (Math.abs(X - CITY.cx) < 700 + half && Math.abs(Z - CITY.cz) < 700 + half) {
      ctx.fillStyle = '#a9adb8';
      for (const b of W.buildings) {
        if (Math.abs(b.x - X) > half || Math.abs(b.z - Z) > half) continue;
        ctx.save(); ctx.translate(b.x, b.z); ctx.rotate(-b.rot);
        ctx.fillRect(-b.hw, -b.hd, b.w, b.d);
        ctx.restore();
      }
    }
    drawPropFootprints(ctx, W.props, { x0: X - half, z0: Z - half, x1: X + half, z1: Z + half }, sc);
    // roads from the grid cells in reach, one path per class
    const cell = W.cell, paths = {};
    const x0 = Math.floor((X - half) / cell), x1 = Math.floor((X + half) / cell), z0 = Math.floor((Z - half) / cell), z1 = Math.floor((Z + half) / cell);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const list = W.grid.list(cx, cz);
      for (let n = 0; n < list.length; n++) {
        const i = list[n], s = W.samples[i];
        if (s.li % 2) continue;
        const road = W.roads[s.road], j = W.roadWrap(road, i + 2);
        if (j < 0) continue;
        const path = paths[road.kind] || (paths[road.kind] = new Path2D()), q = W.samples[j].p;
        path.moveTo(s.p.x, s.p.z); path.lineTo(q.x, q.z);
      }
    }
    ctx.lineCap = 'round';
    for (const casing of [true, false]) for (const kind of RADAR_KINDS) {
      if (!paths[kind]) continue;
      const st = ROAD_STYLE[kind];
      const wpx = Math.max(st.min * 1.2, RADAR_ROAD_W[kind] * sc);
      ctx.lineWidth = (casing ? wpx + 2.4 : wpx) / sc;
      ctx.strokeStyle = casing ? st.casing : st.fill;
      ctx.stroke(paths[kind]);
    }
    Object.assign(L, { x: X, z: Z, sc, dpr, half });
    return L;
  }

  /** The GPS route near the car as one path, made again when the route or the area changes. */
  _routePath(car, reach) {
    const idx = this.hz.routeIdx;
    if (!idx || idx.length < 2) return null;
    const P = this.routeCache || (this.routeCache = {});
    if (P.idx === idx && Math.abs(P.x - car.pos.x) < 60 && Math.abs(P.z - car.pos.z) < 60 && P.reach >= reach) return P.path;
    const S = this.hz.world.samples, lim = reach * 1.3 + 60, path = new Path2D();
    let pen = false;
    for (let n = 0; n < idx.length; n++) {
      const p = S[idx[n]].p;
      if (Math.abs(p.x - car.pos.x) > lim || Math.abs(p.z - car.pos.z) > lim) { pen = false; continue; }
      if (pen) path.lineTo(p.x, p.z); else { path.moveTo(p.x, p.z); pen = true; }
    }
    P.idx = idx; P.x = car.pos.x; P.z = car.pos.z; P.reach = reach * 1.15; P.path = path;
    return path;
  }

  /** GTA-style radar: heading-up terrain, roads by class, the GPS route, and markers clamped to the edge. */
  _drawRadar(car, dt = 1 / 60) {
    const c = this.q.radar, hz = this.hz, W = hz.world;
    // reading the canvas's size forces a layout: only every half second
    this.sizeIn = (this.sizeIn ?? 0) - dt;
    if (this.sizeIn <= 0) {
      this.sizeIn = 0.5;
      const d = Math.min(window.devicePixelRatio || 1, 2), w = c.clientWidth || 210, h = c.clientHeight || 210;
      if (!this.size || this.size.d !== d || this.size.w !== w || this.size.h !== h) { this.size = { d, w, h }; c.width = Math.round(w * d); c.height = Math.round(h * d); }
    }
    const { d: dpr, w: cw, h: ch } = this.size;
    const ctx = c.getContext('2d');
    if (!this.terrain) this.terrain = terrainLayer(W);
    // zoom out with speed so there is time to read the junction coming up
    const span0 = this.radarSpan || RADAR_NEAR, want = RADAR_NEAR + (RADAR_FAR - RADAR_NEAR) * Math.min(1, car.speed / 55);
    this.radarSpan = span0 + (want - span0) * (1 - Math.exp(-dt * 2.45));
    const sc = ch / this.radarSpan;
    // round radar: the car sits well below the middle, so about twice as much road shows ahead
    // as behind (1.38 R ahead, 0.62 R behind)
    const R = Math.min(cw, ch) / 2 - 1;
    this._ring = { ox: cw / 2, oy: ch / 2, R };
    const cx = cw / 2, cy = ch / 2 + R * 0.38;
    const th = car.heading + Math.PI, cos = Math.cos(th), sin = Math.sin(th);
    const toR = (x, z) => { const dx = x - car.pos.x, dz = z - car.pos.z; return { x: cx + (dx * cos - dz * sin) * sc, y: cy + (dx * sin + dz * cos) * sc }; };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    ctx.save();
    ctx.beginPath(); ctx.arc(cw / 2, ch / 2, R, 0, Math.PI * 2); ctx.clip();
    // world layer
    const reach = R * 1.4 / sc;      // the furthest the ring is from the car
    const L = this._groundLayer(car, sc, reach, dpr);
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(th); ctx.scale(sc, sc); ctx.translate(-car.pos.x, -car.pos.z);
    ctx.drawImage(L.canvas, L.x - L.half, L.z - L.half, L.half * 2, L.half * 2);
    const route = this._routePath(car, reach);
    if (route) {
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(30,8,48,0.7)'; ctx.lineWidth = 8.5 / sc; ctx.stroke(route);
      ctx.strokeStyle = ROUTE_COLOR; ctx.lineWidth = 5.5 / sc; ctx.stroke(route);
    }
    ctx.restore();

    // markers (screen space so icons stay upright)
    const inset = 12;
    const inside = (p, m = 0) => Math.hypot(p.x - cw / 2, p.y - ch / 2) < R - m;
    for (const b of W.boards) {
      if (!hz.boardMeshes.has(b.id)) continue;
      if (Math.abs(b.x - car.pos.x) > reach || Math.abs(b.z - car.pos.z) > reach) continue;
      const p = toR(b.x, b.z);
      if (inside(p, 4)) stampMarker(ctx, p.x, p.y, b, {}, 5, dpr);
    }
    for (const t of hz.traffic.cars) {
      const p = toR(t.pos.x, t.pos.z);
      if (!inside(p)) continue;
      ctx.fillStyle = t.crew ? cssColor(t.crew.color) : 'rgba(255,255,255,0.95)'; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(p.x, p.y, 2.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    for (const m of [...W.markers, ...hz.street.bosses()]) {
      if (Math.abs(m.x - car.pos.x) > this.radarSpan * 1.6 || Math.abs(m.z - car.pos.z) > this.radarSpan * 1.6) continue;
      const p = toR(m.x, m.z);
      const done = m.kind === 'event' ? !!hz.prog.events[m.id] : false;
      if (inside(p, 6)) stampMarker(ctx, p.x, p.y, m, { done, locked: m.kind !== 'boss' && !hz.prog.discovered.includes(m.id) }, 7.5, dpr);
      else if (m.kind === 'event' || m.kind === 'series' || m.kind === 'garage' || m.kind === 'boss') {
        // nearby events peek in at the edge, like the games' radar blips
        const d = Math.hypot(m.x - car.pos.x, m.z - car.pos.z);
        if (d < this.radarSpan * 1.6) { const e = this._edge(cx, cy, p, inset); ctx.globalAlpha = 0.75; stampMarker(ctx, e.x, e.y, m, {}, 5.5, dpr); ctx.globalAlpha = 1; }
      }
    }
    // crew drivers in their colours, at the rim when they are further off
    for (const r of hz.street.rivals) {
      if (r.parked || r.leaving > 3) continue;
      let p = toR(r.car.pos.x, r.car.pos.z);
      if (!inside(p, 8)) p = this._edge(cx, cy, p, inset);
      ctx.fillStyle = cssColor(r.crew.color); ctx.strokeStyle = '#10131a'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    // waypoint: pin, or clamped to the edge with its distance
    if (hz.waypoint) {
      const wp = hz.waypoint, p = toR(wp.x, wp.z);
      if (inside(p, 8)) drawPin(ctx, p.x, p.y, 6, MARKER_COLORS.custom);
      else {
        const e = this._edge(cx, cy, p, inset + 2);
        ctx.fillStyle = MARKER_COLORS.custom; ctx.strokeStyle = '#2a2000'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(e.x, e.y, 6.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#2a2000'; ctx.beginPath(); ctx.arc(e.x, e.y, 2.4, 0, Math.PI * 2); ctx.fill();
      }
    }
    drawPlayerArrow(ctx, cx, cy, 0, 8);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cw / 2, ch / 2, R, 0, Math.PI * 2); ctx.stroke();
    this._drawBezel(ctx, car, toR, cx, cy, cw, ch);
  }

  /** The compass, built into the radar like the open-world games do it: N / E / S / W ride the ring
   * as the radar turns, and a heading readout ("NW 315°") sits on the rim as a tab at the top. A rim letter that
   * would sit under the readout is left out: the readout already says it. */
  _drawBezel(ctx, car, toR, cx, cy, cw, ch) {
    const small = ch < 150;
    const r = small ? 6.5 : 8;
    const font = (px) => `900 ${px}px Segoe UI, Arial`;
    // compass bearing: 0° north (-z), 90° east (+x)
    const bearing = ((180 - car.heading * 180 / Math.PI) % 360 + 360) % 360;
    const card = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(bearing / 45) % 8];
    const label = `${card} ${String(Math.round(bearing) % 360).padStart(3, '0')}°`;
    ctx.font = font(small ? 9 : 11);
    const tw = ctx.measureText(label).width + (small ? 12 : 16), th = small ? 15 : 19;
    const tx = cw / 2 - tw / 2, ty = 0;   // a tab sitting on the rim
    const D = 10000;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const [l, dx, dz] of [['N', 0, -D], ['E', D, 0], ['S', 0, D], ['W', -D, 0]]) {
      const e = this._edge(cx, cy, toR(car.pos.x + dx, car.pos.z + dz), r + 3);
      if (e.y < ty + th + r && Math.abs(e.x - cw / 2) < tw / 2 + r) continue;
      ctx.fillStyle = l === 'N' ? 'rgba(10,14,22,0.9)' : 'rgba(10,14,22,0.7)';
      ctx.beginPath(); ctx.arc(e.x, e.y, l === 'N' ? r : r - 1, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = l === 'N' ? '#ff5a1f' : 'rgba(255,255,255,0.9)';
      ctx.font = font(l === 'N' ? (small ? 9 : 10) : (small ? 8 : 9));
      ctx.fillText(l, e.x, e.y + 0.5);
    }
    // heading readout on the top edge, with a notch pointing down the way you face
    ctx.fillStyle = 'rgba(10,14,22,0.85)';
    ctx.beginPath(); ctx.roundRect(tx, ty, tw, th, th / 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(cw / 2 - 4, ty + th); ctx.lineTo(cw / 2 + 4, ty + th); ctx.lineTo(cw / 2, ty + th + 4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = card === 'N' ? '#ff5a1f' : '#fff';
    ctx.font = font(small ? 9 : 11);
    ctx.fillText(label, cw / 2, ty + th / 2 + 0.5);
  }

  /** Where the ray from the car (cx, cy) toward p meets the radar's ring (inset by m), or p itself
   * if it is inside. Markers out of range and the compass letters sit on that ring. */
  _edge(cx, cy, p, m) {
    const { ox, oy, R } = this._ring, r = R - m;
    const dx = p.x - cx, dy = p.y - cy, fx = cx - ox, fy = cy - oy;
    const a = dx * dx + dy * dy;
    if (a < 1e-9) return { x: cx, y: cy };
    const b = 2 * (fx * dx + fy * dy), c = fx * fx + fy * fy - r * r;
    const t = Math.min(1, (-b + Math.sqrt(Math.max(0, b * b - 4 * a * c))) / (2 * a));
    return { x: cx + dx * t, y: cy + dy * t };
  }

  dispose() {
    this.layer.classList.add('hidden');
    this.center.innerHTML = '';
    this.el.innerHTML = '';
  }
}

/** An emblem on a small round badge in its crew's colour. */
function paintEmblem(canvas, who) {
  const x = canvas.getContext('2d'), r = canvas.width / 2;
  x.clearRect(0, 0, r * 2, r * 2);
  x.fillStyle = cssColor(who.color); x.beginPath(); x.arc(r, r, r, 0, 7); x.fill();
  drawEmblem(x, who.id, r, r, r * 0.6, '#12151c');
}
