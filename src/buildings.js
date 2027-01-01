// The shapes of city buildings: a street floor of shop fronts (set back between pillars, with
// sign boards, awnings and hanging signs), the floors above, towers that step back from the
// street, cornices, balconies and what stands on the roofs. Used by the island's city and by
// the circuits that run through one. Everything goes into a few big meshes, one per material.
import * as THREE from 'three';
import { mulberry32 } from './world.js';
import { addDetail } from './ground.js';
import { WALL, BAY, FRONT, CAFES, SIGNS, facadeMaterials, shopPaint, signUV, iconUV } from './facade.js';

/** Height of the street floor: shops, and the entrance hall of a tower. */
const SHOP_FLOOR = 4.6, TOWER_FLOOR = 6.2;
/** How far the glass stands back, and the sign boards forward, of the wall above. */
const SET_BACK = 0.38, PROUD = 0.12, BOARD = 0.95;
const COLORS = {
  stone: [0xcfc4b0, 0xbab0a0, 0xd9cdb8, 0xc2ad8c, 0xa9a59c, 0xd2b9a0], brick: [0x96543e, 0x84473a, 0xa86f4f, 0x7a5345, 0x9c7a5c, 0x6d4a40],
  ribbon: [0xc4c1b9, 0xadb1b5, 0xd0c7b6, 0x9aa0a4], glass: [0x555c63, 0x7a8086, 0x3a4046, 0x8d8a84], piers: [0xbdb29f, 0x98948e, 0xcabb9f, 0x8a8072], shed: [0x9fabb3, 0x7f9486, 0xb39a76, 0xa7aeb8],
};
const NEON = [0xff2d95, 0x00e5ff, 0xb46bff, 0xff8a00, 0x39ff88];
const ROOF = new THREE.Color(0x6c6b69), PLANT = new THREE.Color(0xa4a7aa), DARK = new THREE.Color(0x26282b), STEP = new THREE.Color(0x8b8780), WHITE = new THREE.Color(0xe9e5dc);
const MAX_BOARD = 6.4;     // the longest sign board (metres): its lettering is that wide

/** Corners of one mesh, filled quad by quad. */
class Layer {
  constructor(...extra) { this.pos = []; this.nor = []; this.idx = []; this.extra = Object.fromEntries(extra.map((k) => [k, []])); }
  geometry() {
    const g = new THREE.BufferGeometry(), size = { uv: 2, color: 3, aBld: 4 };
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    for (const k in this.extra) g.setAttribute(k, new THREE.Float32BufferAttribute(this.extra[k], size[k]));
    return g.setIndex(this.idx);
  }
}

/** The materials every building shares. `night`: lit rooms, glowing signs, neon and light on the pavement. */
export function buildingMaterials(night = false, detail = true) {
  const m = facadeMaterials(night, detail);
  m.trim = addDetail(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9 }), { mix: [0, 0.6, 0.4], amount: 0.35 });
  if (night) {
    m.neon = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    m.glow = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  }
  return m;
}

/** Builds any number of buildings into one mesh per material. */
export class Buildings {
  /** @param o { night, detail } `detail`: balconies, hanging signs and roof machines too */
  constructor({ night = false, detail = true } = {}) {
    Object.assign(this, { night, detail, layers: { walls: new Layer('uv', 'color', 'aBld'), fronts: new Layer('uv', 'color', 'aBld'), trim: new Layer('color'), signs: new Layer('uv'), ...(night && { neon: new Layer('color'), glow: new Layer('color') }) } });
  }

  /** The finished meshes (none for a material nothing used). */
  meshes(materials) {
    return Object.entries(this.layers).filter(([, l]) => l.idx.length).map(([k, l]) => { const m = new THREE.Mesh(l.geometry(), materials[k]); m.receiveShadow = k !== 'glow' && k !== 'neon'; return m; });
  }

  // ---- drawing: a building's own frame has x to the right along its street side, z towards the street
  /** A flat piece from corner a, with sides u and v (as seen from outside: u to the right, v up). c: a colour, or one per corner. */
  _quad(layer, a, u, v, uv, c, bld) {
    const L = this.layers[layer], n = L.pos.length / 3, { cos, sin, x, y, z } = this.at, E = L.extra;
    const nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0], k = 1 / (Math.hypot(nx, ny, nz) || 1);
    for (let i = 0; i < 4; i++) {
      const s = i === 1 || i === 2 ? 1 : 0, t = i > 1 ? 1 : 0, px = a[0] + u[0] * s + v[0] * t, pz = a[2] + u[2] * s + v[2] * t;
      L.pos.push(x + px * cos + pz * sin, y + a[1] + u[1] * s + v[1] * t, z - px * sin + pz * cos);
      L.nor.push((nx * cos + nz * sin) * k, ny * k, (-nx * sin + nz * cos) * k);
      if (E.uv) E.uv.push(s ? uv[2] : uv[0], t ? uv[3] : uv[1]);
      if (E.color) { const q = Array.isArray(c) ? c[i] : c; E.color.push(q.r, q.g, q.b); }
      if (E.aBld) E.aBld.push(...bld);
    }
    L.idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }

  /** One of the four sides (0 street, 1 right, 2 back, 3 left) of a block: a point `along` it from its left end, `out` from its wall. */
  _side(t, f) {
    const n = [[0, 1], [1, 0], [0, -1], [-1, 0]][f], r = [n[1], -n[0]], len = f % 2 ? t.d : t.w, half = (f % 2 ? t.w : t.d) / 2;
    return { len, n: [n[0], 0, n[1]], r: [r[0], 0, r[1]], p: (along, y, out) => [t.ox + n[0] * (half + out) + r[0] * (along - len / 2), y, t.oz + n[1] * (half + out) + r[1] * (along - len / 2)] };
  }

  /** A flat piece on a side: from a0 to a1 along it, y0 to y1 up it. */
  _panel(layer, S, a0, a1, y0, y1, out, uv, c, bld) { this._quad(layer, S.p(a0, y0, out), S.r.map((q) => q * (a1 - a0)), [0, y1 - y0, 0], uv, c, bld); }

  /** A box on a side. `faces`: f front, t top, b underneath, e both ends, k back. */
  _bar(S, a0, a1, y0, y1, o0, o1, c, faces = 'fte', layer = 'trim') {
    const along = (k) => S.r.map((q) => q * k), out = (k) => S.n.map((q) => q * k), up = [0, y1 - y0, 0], w = a1 - a0, d = o1 - o0;
    if (faces.includes('f')) this._quad(layer, S.p(a0, y0, o1), along(w), up, null, c);
    if (faces.includes('t')) this._quad(layer, S.p(a0, y1, o1), along(w), out(-d), null, c);
    if (faces.includes('b')) this._quad(layer, S.p(a0, y0, o0), along(w), out(d), null, c);
    if (faces.includes('e')) { this._quad(layer, S.p(a0, y0, o0), out(d), up, null, c); this._quad(layer, S.p(a1, y0, o1), out(-d), up, null, c); }
    if (faces.includes('k')) this._quad(layer, S.p(a1, y0, o0), along(-w), up, null, c);
  }

  /** A box standing on a roof, by its middle. */
  _block(x, z, w, d, y0, y1, c) { const t = { w, d, ox: x, oz: z }; for (let f = 0; f < 4; f++) { const S = this._side(t, f); this._panel('trim', S, 0, S.len, y0, y1, 0, null, c); } this._flat(t, y1, c); }
  _flat(t, y, c) { this._quad('trim', [t.ox - t.w / 2, y, t.oz + t.d / 2], [t.w, 0, 0], [0, 0, -t.d], null, c); }

  /**
   * Add a building. b: { x, y, z (the ground at its door), rot (its street side faces (sin rot, cos rot)), w, d, h, seed (0..1),
   * style: stone | brick | ribbon | glass | piers | shed, tower: steps back above the first floors,
   * fronts: which sides have shops (bit 0 street, 1 right, 2 back, 3 left) }
   */
  add(b) {
    const rand = mulberry32(Math.floor(b.seed * 1e6) + 1), pick = (a) => a[Math.floor(rand() * a.length)];
    this.at = { x: b.x, y: b.y, z: b.z, cos: Math.cos(b.rot), sin: Math.sin(b.rot) };
    const shed = b.style === 'shed', fronts = shed ? 0 : b.fronts ?? 0, base = !fronts ? 0 : b.tower ? TOWER_FLOOR : SHOP_FLOOR, kind = WALL[b.style], fh = (b.h - base) / Math.max(1, Math.round((b.h - base) / BAY[kind][1]));
    const color = new THREE.Color(pick(COLORS[b.style])).multiplyScalar((0.9 + rand() * 0.2) * (this.night ? 0.5 : 1)), edge = color.clone().lerp(WHITE, this.night ? 0.05 : b.style === 'brick' ? 0.45 : 0.2), pillar = rand() < 0.5 ? edge : color.clone().lerp(DARK, 0.75);
    if (b.style === 'glass') edge.copy(color).multiplyScalar(0.8);
    const whole = { w: b.w, d: b.d, ox: 0, oz: 0 }, sides = [0, 1, 2, 3].map((f) => this._side(whole, f));
    for (const S of sides) this._panel('trim', S, 0, S.len, -1.8, 0, 0, null, STEP);       // down into the ground, for where it slopes

    // ---- the street floor
    if (base) sides.forEach((S, f) => {
      if (fronts >> f & 1) this._shops(S, base, { rand, pillar, lobby: b.tower && f === 0 });
      else this._panel('walls', S, 0, S.len, 0, base, 0, [0, 0, S.len, base], color, [rand(), WALL.plain, 4, 4]);
      if (fronts >> f & 1) this._bar(S, -0.22, S.len + 0.22, base, base + 0.3, -0.1, 0.22, edge, 'ftbe');
    });

    // ---- the floors above
    const tiers = [], inset = (t, front, side) => ({ w: t.w - 2 * side, d: t.d - front - side, ox: t.ox, oz: t.oz + (side - front) / 2 });
    if (b.tower) {
      const low = base + (2 + Math.floor(rand() * 3)) * fh, t = inset(whole, 2.5 + rand() * 2, 1.5 + rand() * 2), crown = b.h > 75 ? b.h - Math.round(b.h * 0.14 / fh) * fh : b.h;
      tiers.push([whole, base, low], [t, low, crown]);
      if (crown < b.h) tiers.push([inset(t, 1.8, 1.8), crown, b.h]);
    } else tiers.push([whole, base, b.h]);
    tiers.forEach(([t, y0, y1], i) => {
      const last = i === tiers.length - 1, up = last ? (shed ? 0.5 : 1.0) : 0.6, lip = b.style === 'glass' || shed ? 0.08 : 0.3;
      for (let f = 0; f < 4; f++) {
        const S = this._side(t, f);
        this._panel('walls', S, 0, S.len, y0, y1, 0, [0, 0, S.len, y1 - y0], color, [(b.seed + f * 0.137 + i * 0.31) % 1, kind, S.len / Math.max(1, Math.round(S.len / BAY[kind][0])), fh]);
        this._bar(S, -lip, S.len + lip, y1 - 0.35, y1 + up, -0.35, lip, edge, this.detail ? 'ftbek' : 'ftb');
        if (kind < 2 && !i && y1 - y0 > 3 * fh) this._bar(S, 0, S.len, y0 + fh - 0.1, y0 + fh + 0.08, 0, 0.1, edge, 'ftb');
      }
      this._flat(t, y1 + 0.05, ROOF);
      if (last) this._roof(t, y1 + 0.05, b, rand);
      if (this.night && last && rand() < 0.3) { const c = new THREE.Color(pick(NEON)).multiplyScalar(1.5); for (let f = 0; f < 4; f++) { const S = this._side(t, f); this._bar(S, -lip - 0.1, S.len + lip + 0.1, y1 + up - 0.2, y1 + up, lip, lip + 0.12, c, 'ftb', 'neon'); } }
    });
    if (this.detail && kind < 2 && !b.tower && fronts && rand() < 0.45) this._balconies(sides[0], base, b.h, fh, edge);
    if (this.night && fronts && rand() < 0.35) this._tallSign(sides[0], base, rand, pick);
  }

  /** A row of shops along one side. */
  _shops(S, h, { rand, pillar, lobby }) {
    const n = Math.max(1, Math.round(S.len / (5.2 + rand() * 1.5))), w = S.len / n, y1 = h - BOARD, P = 0.24;
    this._bar(S, 0, S.len, -1.8, 0.02, -SET_BACK, 0, STEP, 't');
    for (let i = 0; i <= n; i++) { const a = Math.min(S.len - 2 * P, Math.max(0, i * w - P)); this._bar(S, a, a + 2 * P, 0, y1, -SET_BACK, PROUD - 0.05, pillar, 'fe'); }
    this._bar(S, -PROUD, S.len + PROUD, y1, h, -SET_BACK, PROUD, pillar, 'fbe');
    for (let i = 0; i < n; i++) {
      const hall = lobby && i === n >> 1, r = rand(), cafe = r < 0.34, shut = !hall && r > (this.night ? 0.86 : 0.94), sign = cafe ? Math.floor(rand() * CAFES) : CAFES + Math.floor(rand() * (SIGNS - CAFES));
      const a0 = i * w + P, a1 = (i + 1) * w - P, mid = (a0 + a1) / 2, paint = new THREE.Color(shopPaint(sign)), stripe = paint.clone().lerp(DARK, 0.15);
      this._panel('fronts', S, a0, a1, 0, y1, -SET_BACK, [0, 0, a1 - a0, y1], hall ? pillar : paint, [rand(), hall ? FRONT.lobby : shut ? FRONT.shutter : cafe ? FRONT.cafe : FRONT.shop, a1 - a0, y1]);
      if (this.night && !shut) { const c = new THREE.Color(1, 0.72, 0.42).multiplyScalar(0.16), o = new THREE.Color(0, 0, 0); this._quad('glow', S.p(a0 - 1, 0.05, 4.5), S.r.map((q) => q * (a1 - a0 + 2)), S.n.map((q) => -q * 4.9), null, [o, o, c, c]); }
      if (hall) {         // a canopy over the doors
        const half = Math.min(2.6, (a1 - a0) / 2);
        this._bar(S, mid - half, mid + half, y1 - 0.9, y1 - 0.62, 0, 2.4, DARK, 'ftbe');
        if (this.night) this._bar(S, mid - half + 0.2, mid + half - 0.2, y1 - 0.94, y1 - 0.9, 0.3, 2.2, new THREE.Color(1.5, 1.25, 0.95), 'b', 'neon');
        continue;
      }
      const half = Math.min(MAX_BOARD, a1 - a0 - 0.2) / 2, [u0, v0, u1, v1] = signUV(sign), cut = (1 - half * 2 / MAX_BOARD) * 0.12;
      this._bar(S, mid - half - 0.05, mid + half + 0.05, y1 + 0.1, h - 0.1, PROUD, PROUD + 0.07, stripe, 'tbe');
      this._panel('signs', S, mid - half, mid + half, y1 + 0.1, h - 0.1, PROUD + 0.07, [u0 + cut * 0.5, v0, u1 - cut * 0.5, v1]);
      if (!shut && rand() < 0.5) this._awning(S, a0 + 0.05, a1 - 0.05, y1 - 0.02, stripe, rand);
      if (this.detail && rand() < 0.28) {      // a sign hanging out over the pavement
        const at = a1 - 0.1, y = h + 0.45, uv = iconUV(Math.floor(rand() * 8)), size = 0.85;
        this._bar(S, at - 0.03, at + 0.03, y + size, y + size + 0.06, 0, 1.05, DARK, 'ftbe');
        this._quad('signs', S.p(at - 0.05, y, 0.15), S.n.map((q) => q * size), [0, size, 0], uv); this._quad('signs', S.p(at + 0.05, y, 0.15 + size), S.n.map((q) => -q * size), [0, size, 0], uv);
      }
    }
  }

  /** A sloping cloth roof over a shop front, striped or plain. */
  _awning(S, a0, a1, y, cloth, rand) {
    const out = 1.35, drop = 0.62, hem = 0.24, light = rand() < 0.3 ? cloth : WHITE, n = light === cloth ? 1 : this.detail ? Math.max(4, Math.round((a1 - a0) / 0.62)) : 5, w = (a1 - a0) / n, slope = S.n.map((q) => -q * (out - 0.1)); slope[1] = drop;
    for (let i = 0; i < n; i++) {
      const c = i % 2 ? light : cloth, a = a0 + i * w, along = S.r.map((q) => q * w);
      this._quad('trim', S.p(a, y - drop, out), along, slope, null, c);
      this._quad('trim', S.p(a, y - drop - hem, out), along, [0, hem, 0], null, c);
    }
    const under = cloth.clone().multiplyScalar(0.35), back = S.n.map((q) => q * (out - 0.1)); back[1] = -drop;
    this._quad('trim', S.p(a0, y, 0.1), S.r.map((q) => q * (a1 - a0)), back, null, under);
  }

  /** Balconies on every other bay of the street side. */
  _balconies(S, base, top, fh, edge) {
    const n = Math.max(1, Math.round(S.len / 3.05)), w = S.len / n, rail = edge.clone().lerp(DARK, 0.62);
    for (let y = base + fh; y < top - 1; y += fh) for (let i = n % 2 ? 0 : 1; i < n; i += 2) {
      const m = (i + 0.5) * w, a0 = m - 1.15, a1 = m + 1.15;
      if (a0 < 0.1 || a1 > S.len - 0.1) continue;
      this._bar(S, a0, a1, y + 0.02, y + 0.17, 0, 1.15, edge, 'ftbe');
      this._bar(S, a0, a1, y + 0.17, y + 1.1, 1.06, 1.12, rail, 'fk'); this._bar(S, a0, a0 + 0.05, y + 0.17, y + 1.1, 0, 1.1, rail, 'e'); this._bar(S, a1 - 0.05, a1, y + 0.17, y + 1.1, 0, 1.1, rail, 'e');
    }
  }

  /** By night: a tall lit sign up one corner of the street side. */
  _tallSign(S, base, rand, pick) {
    const a = rand() < 0.5 ? 0.6 : S.len - 0.6, y = base + 1.2, h = 5 + rand() * 4, c = new THREE.Color(pick(NEON)).multiplyScalar(1.5), uv = iconUV(Math.floor(rand() * 8));
    this._bar(S, a - 0.14, a + 0.14, y, y + h, 0.25, 1.35, DARK, 'ftbe');
    this._bar(S, a - 0.17, a + 0.17, y, y + h, 1.35, 1.43, c, 'fe', 'neon');
    for (let k = 0; k * 1.25 + 1.1 < h; k++) { this._quad('signs', S.p(a - 0.15, y + h - 1.15 - k * 1.25, 0.3), S.n, [0, 1, 0], uv); this._quad('signs', S.p(a + 0.15, y + h - 1.15 - k * 1.25, 1.3), S.n.map((q) => -q), [0, 1, 0], uv); }
  }

  /** Stairs, machines, a water tank or a mast. */
  _roof(t, y, b, rand) {
    const spot = (w, d) => [t.ox + (rand() - 0.5) * (t.w - w - 2), t.oz + (rand() - 0.5) * (t.d - d - 2)];
    if (b.style !== 'shed') { const w = 3 + rand() * 2, d = 3 + rand() * 2, [x, z] = spot(w, d); this._block(x, z, w, d, y, y + 2.8, ROOF.clone().multiplyScalar(1.15)); }
    if (b.tower && b.h > 70) this._block(t.ox, t.oz, 0.3, 0.3, y, y + 8 + rand() * 12, PLANT);
    if (!this.detail) return;
    for (let i = 0, n = 2 + Math.floor(rand() * 3); i < n; i++) { const w = 1.6 + rand() * 1.4, [x, z] = spot(w, 1.5); this._block(x, z, w, 1.5, y, y + 1.1, PLANT); }
    if (b.style === 'brick' && rand() < 0.5) { const [x, z] = spot(3, 3), c = new THREE.Color(0x6b4a34); for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) this._block(x + i, z + j, 0.15, 0.15, y, y + 2, DARK); this._block(x, z, 2.6, 2.6, y + 2, y + 4.6, c); }
  }
}
