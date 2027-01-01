// The outside of buildings, drawn per pixel: walls with windows set back into them, the rooms
// behind the glass, and shop fronts you can look into. Everything is measured in metres, so a
// window is a window's size on every building. buildings.js makes the shapes these go on, already
// in world space (the view into a room is worked out from the vertex positions).
import * as THREE from 'three';
import { groundDetail } from './textures.js';

/** Kinds of wall, and the size of one window bay and one floor on each (metres). */
export const WALL = { stone: 0, brick: 1, ribbon: 2, glass: 3, piers: 4, shed: 5, plain: 6 };
export const BAY = [[3.1, 3.4], [3.0, 3.3], [3.2, 3.6], [1.6, 3.7], [2.5, 3.6], [6, 4.4], [4, 4]];
/** Kinds of shop front. */
export const FRONT = { shop: 0, cafe: 1, lobby: 2, shutter: 3 };

const VERT = /* glsl */`
attribute vec4 aBld;
varying vec2 vWall;       // metres along the wall and up it
varying vec3 vInto;       // from the eye to here: along the wall, up, and into the building
flat varying vec4 vBld;
`;
const VERT_MAIN = /* glsl */`
  vWall = uv; vBld = aBld;
  { vec3 e = position - cameraPosition; vInto = vec3(dot(e, vec3(normal.z, 0.0, -normal.x)), e.y, -dot(e, normal)); }
`;

const HEAD = /* glsl */`
varying vec2 vWall;
varying vec3 vInto;
flat varying vec4 vBld;
uniform vec3 uLight;      // share of rooms lit, how bright a lit room is, how bright an unlit one looks
uniform sampler2D uDetail;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// how much of this pixel (w wide) lies between a and b in a pattern that repeats every 1; far away it settles on the average
float span(float x, float a, float b, float w) { return mix(clamp((min(x + w * 0.5, b) - max(x - w * 0.5, a)) / w, 0.0, 1.0), b - a, smoothstep(0.5, 1.1, w)); }
// how much of this pixel lies between a and b
float band(float x, float a, float b, float w) { return clamp((min(x + w * 0.5, b) - max(x - w * 0.5, a)) / w, 0.0, 1.0); }
// where a look into a box-shaped room ends: xyz the spot, w which side (0 side wall, 1 floor or ceiling, 2 back wall)
vec4 lookInto(vec2 at, vec3 size, vec3 eye) {
  vec3 t = (step(0.0, eye) * size - vec3(at, 0.0)) / (eye + vec3(1e-4) * sign(eye + 1e-6));
  float n = min(t.x, min(t.y, t.z));
  return vec4(vec3(at, 0.0) + eye * n, n == t.z ? 2.0 : n == t.y ? 1.0 : 0.0);
}
`;

const WALLS = /* glsl */`
  vec3 wEmit = vec3(0.0); float wGlass = 0.0, wRough = 0.88, wRib = 0.0; vec2 wTilt = vec2(0.0);
  {
    vec3 wall = diffuseColor.rgb, eye = normalize(vInto);
    float seed = vBld.x * 977.0, kind = vBld.y;
    vec2 bay = vBld.zw, u = vWall / bay, w = fwidth(u) + 1e-4, cell = floor(u), p = u - cell, mw = fwidth(vWall) + 1e-4;
    float far = smoothstep(0.25, 0.8, max(w.x, w.y));
    vec4 stain = texture2D(uDetail, vec2(vWall.x * 0.03 + vBld.x * 7.0, vWall.y * 0.012));
    // the opening of a window in its bay, and how deep it sits
    vec4 o = vec4(0.25, 0.26, 0.75, 0.82); float deep = 0.28, rooms = 1.0, tint = 0.30;
    if (kind > 0.5) o = vec4(0.23, 0.24, 0.77, 0.80);
    if (kind > 1.5) { o = vec4(0.0, 0.30, 1.0, 0.84); deep = 0.16; rooms = 2.0; tint = 0.36; }
    if (kind > 2.5) { o = vec4(0.03, 0.29, 0.97, 0.975); deep = 0.05; rooms = 3.0; tint = 0.46; }
    if (kind > 3.5) { o = vec4(0.22, 0.30, 0.78, 0.96); deep = 0.42; rooms = 1.0; tint = 0.34; }
    float r1 = hash(cell + seed), r2 = hash(cell + seed + 17.3), r3 = hash(cell + seed + 41.9);

    if (kind < 4.5) {
      // ---- what the walls between the windows are made of
      if (kind > 0.5 && kind < 1.5) {          // brick
        vec2 b = vec2(vWall.x * 4.2, vWall.y * 12.0), bw = fwidth(b) + 1e-4; b.x += 0.5 * mod(floor(b.y), 2.0);
        float near = 1.0 - smoothstep(0.4, 1.0, bw.y);
        wall *= 0.92 + 0.16 * mix(0.5, hash(floor(b)), near);
        wall = mix(wall, vec3(0.62, 0.58, 0.53), 0.45 * near * max(span(fract(b.x), 0.0, 0.05, bw.x), span(fract(b.y), 0.0, 0.14, bw.y)));
      } else if (kind < 0.5) wall *= 1.0 - 0.16 * (1.0 - far) * max(span(p.y, 0.0, 0.012, w.y), span(fract(u.x + 0.5), 0.0, 0.01, w.x));     // stone slabs
      else if (kind < 2.5) wall *= 1.0 - 0.30 * (1.0 - far) * max(span(p.x, 0.0, 0.012, w.x), span(p.y, 0.0, 0.014, w.y));          // panels
      vec2 opening = vec2(kind > 1.5 && kind < 2.5 ? 1.0 : span(p.x, o.x, o.z, w.x), span(p.y, o.y, o.w, w.y));
      if (kind < 1.5) {                         // a sill below and a lintel above
        float across = span(p.x, o.x - 0.05, o.z + 0.05, w.x);
        vec3 stone = kind > 0.5 ? vec3(0.66, 0.62, 0.55) : wall * 1.25;
        wall = mix(wall, stone, across * (span(p.y, o.y - 0.045, o.y, w.y) + span(p.y, o.w, o.w + 0.06, w.y) * step(0.5, kind)));
        wall *= 1.0 - 0.35 * across * span(p.y, o.y - 0.09, o.y - 0.045, w.y);     // and the sill's shadow
      }
      if (kind > 2.5 && kind < 3.5) wall = mix(wall, wall * 0.55 + vec3(0.02, 0.035, 0.045), span(p.x, o.x, o.z, w.x) * span(p.y, 0.02, o.y - 0.01, w.y));   // dark glass over the floors
      if (kind > 3.5) wall = mix(wall, wall * 0.42, span(p.x, o.x, o.z, w.x) * (1.0 - span(p.y, o.y, o.w, w.y)));       // metal between the piers
      // ---- looking at an angle, part of the opening is its own side, top or sill
      vec2 back = p + eye.xy / max(eye.z, 0.22) * deep / bay;
      if (kind > 1.5 && kind < 2.5) back.x = p.x;
      float front = opening.x * opening.y, seen = span(back.x, o.x, o.z, w.x) * span(back.y, o.y, o.w, w.y);
      if (kind > 1.5 && kind < 2.5) seen = span(back.y, o.y, o.w, w.y);
      seen = mix(seen, 1.0, far);
      float side = back.y > o.w ? 0.38 : back.y < o.y ? 1.06 : 0.62;
      wall = mix(wall, wall * side, front * (1.0 - seen));
      // ---- frames
      vec2 q = clamp(back, 0.0, 1.0);
      float fw = 0.055 / bay.x, mid = 0.5 * (o.x + o.z), bars = kind < 1.5 ? span(q.x, mid - fw * 0.5, mid + fw * 0.5, w.x) + span(q.y, 0.60, 0.60 + 0.06 / bay.y, w.y) : kind < 2.5 ? span(fract(q.x * 2.0), 0.0, 2.0 * fw, w.x * 2.0) : 0.0;
      if (kind < 1.5) bars += 1.0 - span(q.x, o.x + fw, o.z - fw, w.x) / max(0.01, span(q.x, o.x, o.z, w.x));
      bars = clamp(bars, 0.0, 1.0) * (1.0 - 0.6 * far);
      wall = mix(wall, kind < 1.5 && vBld.x > 0.4 ? vec3(0.62, 0.61, 0.57) : vec3(0.07, 0.075, 0.08), front * seen * bars);
      wGlass = front * seen * (1.0 - bars);
      // ---- the room behind
      float rx = floor(cell.x / rooms), homes = step(kind, 1.5) + step(3.5, kind) * step(0.5, fract(vBld.x * 13.0));
      vec2 at = vec2((u.x - rx * rooms) * bay.x, q.y * bay.y); vec3 size = vec3(rooms * bay.x, bay.y, 4.5);
      float a = hash(vec2(rx, cell.y) + seed + 3.7), b = hash(vec2(rx, cell.y) + seed + 29.1), floorOn = step(hash(vec2(cell.y, seed + 5.1)), uLight.x);
      float lit = mix(step(a, mix(0.05, 0.78, floorOn)), step(a, uLight.x * 0.9), homes);
      vec3 paint = mix(vec3(0.66, 0.60, 0.52), vec3(0.50, 0.56, 0.60), b), room = vec3(0.42, 0.40, 0.36);
      #ifdef ROOMS
      vec4 hit = lookInto(clamp(at, vec2(0.02), size.xy - 0.02), size, eye);
      vec3 inside = hit.w > 1.5 ? paint * (1.0 - 0.45 * step(hit.y, 1.0 + b) * step(0.35, fract(hit.x * 0.31 + a * 5.0))) : hit.w > 0.5 ? (eye.y > 0.0 ? vec3(0.78) : vec3(0.30, 0.26, 0.22)) : paint * 0.75;
      float lamp = length(hit.xyz - vec3(size.x * 0.5, size.y - 0.3, 1.9));
      inside *= 0.30 + 1.1 / (1.0 + 0.45 * lamp * lamp);
      if (hit.w > 0.5 && hit.w < 1.5 && eye.y > 0.0) inside += 1.5 * step(abs(hit.z - 1.9), homes > 0.5 ? 0.22 : 0.12) * step(abs(hit.x - size.x * 0.5), homes > 0.5 ? 0.22 : size.x * 0.32);
      room = mix(inside, room, far);
      #endif
      vec3 tone = mix(vec3(1.0, 0.93, 0.82), mix(vec3(1.0, 0.70, 0.40), vec3(1.0, 0.84, 0.62), b), homes);
      // ---- a blind pulled part of the way down
      float drop = mix(o.w, o.y, r1 * 0.85), blind = step(0.62, r3) * smoothstep(drop - w.y, drop + w.y, q.y) * (1.0 - far);
      room = mix(room, vec3(0.30, 0.27, 0.23), blind);
      wEmit = wGlass * room * tone * mix(uLight.z, uLight.y * (0.55 + 0.6 * r2), lit);
      if (uLight.x > 0.0) wEmit = mix(wEmit, wGlass * tone * vec3(0.42, 0.40, 0.36) * uLight.y * uLight.x * 0.62, far * 0.85);
      // ---- the glass itself: tinted a little differently on every building
      vec3 glass = mix(vec3(0.80, 0.92, 1.0), mix(vec3(0.82, 1.0, 0.94), vec3(1.0, 0.92, 0.82), step(0.5, fract(vBld.x * 5.0))), step(0.45, fract(vBld.x * 3.0))) * tint;
      glass *= 1.0 - 0.5 * (1.0 - far) * smoothstep(o.w - 0.10, o.w, q.y);        // shade under the lintel
      wall *= 0.80 + stain.a * 0.38;
      diffuseColor.rgb = mix(wall, mix(glass, vec3(0.24, 0.23, 0.215), blind * 0.5), wGlass);
      wTilt = (vec2(r1, r3) - 0.5) * 0.035 * wGlass * (1.0 - far);                 // no two panes sit quite the same
      wRough = mix(wRough, 0.06, wGlass); wGlass *= 1.0 - 0.35 * blind;
    } else if (kind < 5.5) {          // a shed: ribbed metal, loading doors and a strip of windows
      float base = step(cell.y, 0.5), door = base * step(0.5, fract(cell.x * 0.5 + 0.25)), ribs = fwidth(vWall.x * 3.0), slat = fract(vWall.y * 2.6);
      wRib = sin(vWall.x * 18.85) * (1.0 - smoothstep(0.3, 0.8, ribs));
      wall *= 1.0 - 0.10 * (0.5 - 0.5 * cos(vWall.x * 18.85 + 1.0)) * (1.0 - smoothstep(0.3, 0.8, ribs));
      float dx = span(p.x, 0.16, 0.84, w.x), dy = span(p.y, 0.0, 0.82, w.y);
      wall = mix(wall, vec3(0.80, 0.62, 0.16), door * span(p.x, 0.13, 0.87, w.x) * span(p.y, 0.0, 0.86, w.y));
      wall = mix(wall, vec3(0.30, 0.33, 0.36) * (0.86 + 0.28 * mix(slat, 0.5, smoothstep(0.3, 0.9, fwidth(vWall.y * 2.6)))), door * dx * dy);
      wRib *= 1.0 - door * dx * dy;
      wGlass = (1.0 - door) * span(p.x, 0.12, 0.88, w.x) * span(p.y, 0.62, 0.80, w.y) * (1.0 - span(fract(p.x * 4.0), 0.0, 0.06, w.x * 4.0));
      wRough = mix(0.55, 0.08, wGlass);
      wEmit = vec3(0.9, 0.95, 1.0) * wGlass * uLight.y * 0.5 * mix(step(r2, uLight.x), uLight.x, far);
      wall *= (0.78 + stain.a * 0.42) * (0.72 + 0.28 * smoothstep(0.0, 2.2, vWall.y));
      diffuseColor.rgb = mix(wall, vec3(0.20, 0.24, 0.27), wGlass);
    } else diffuseColor.rgb = wall * (0.76 + stain.a * 0.44) * (0.74 + 0.26 * smoothstep(0.0, 2.0, vWall.y));
  }`;

const FRONTS = /* glsl */`
  vec3 wEmit = vec3(0.0); float wGlass = 0.0, wRough = 0.6, wRib = 0.0; vec2 wTilt = vec2(0.0);
  {
    vec3 paint = diffuseColor.rgb, eye = normalize(vInto);
    float s = vBld.x * 977.0, kind = vBld.y, W = vBld.z, H = vBld.w, x = vWall.x, y = vWall.y, a = hash(vec2(s, 1.3)), b = hash(vec2(s, 7.9)), c = hash(vec2(s, 15.1));
    vec2 w = fwidth(vWall) + 1e-4; float far = smoothstep(0.10, 0.5, max(w.x, w.y));
    vec3 frame = kind > 1.5 ? vec3(0.10, 0.105, 0.11) : paint * 0.55;
    if (kind > 2.5) {            // closed: a roller shutter
      float slat = fract(y * 7.0);
      vec3 metal = vec3(0.36, 0.37, 0.38) * mix(0.72 + 0.5 * slat, 0.97, smoothstep(0.3, 0.9, w.y * 7.0));
      diffuseColor.rgb = mix(frame, metal, band(x, 0.15, W - 0.15, w.x)) * (0.65 + 0.35 * smoothstep(0.0, 1.0, y)); wRough = 0.5;
    } else {
      float lobby = step(1.5, kind), dw = mix(1.05, 2.1, lobby), dx = lobby > 0.5 ? (W - dw) * 0.5 : a < 0.5 ? 0.25 : W - 0.25 - dw;
      float door = band(x, dx, dx + dw, w.x), low = mix(0.50, 0.08, lobby);
      float top = H - 0.10, over = mix(2.55, 3.1, lobby);
      float pane = band(x, 0.16, W - 0.16, w.x) * mix(band(y, low, top, w.y), band(y, 0.14, top, w.y), door);
      // bars: an upright every 1.5 m or so, one across over the doors, and round the door
      float n = max(1.0, floor((W - 0.3) / 1.6)), ux = (x - 0.15) / (W - 0.3) * n;
      float bars = span(fract(ux + 0.5), 0.5 - 0.03 * n / W, 0.5 + 0.03 * n / W, w.x * n / W) * (1.0 - door) + band(y, over, over + 0.07, w.y) + band(x, dx - 0.07, dx, w.x) + band(x, dx + dw, dx + dw + 0.07, w.x);
      bars += door * step(y, over) * (lobby > 0.5 ? band(x, dx + dw * 0.5 - 0.03, dx + dw * 0.5 + 0.03, w.x) : 0.0);
      wGlass = pane * (1.0 - clamp(bars, 0.0, 1.0));
      // ---- inside
      vec3 size = vec3(W, H, mix(kind > 0.5 ? 7.0 : 5.0, 9.0, lobby));
      vec4 hit = lookInto(vec2(x, y), size, eye);
      vec3 tone = mix(mix(vec3(0.82, 0.78, 0.70), vec3(0.62, 0.70, 0.74), step(0.5, b)), vec3(0.72, 0.52, 0.34), step(0.5, kind) * (1.0 - lobby));
      if (lobby > 0.5) tone = vec3(0.74, 0.69, 0.60);
      vec3 room;
      if (hit.w > 0.5 && hit.w < 1.5) {
        room = eye.y > 0.0 ? vec3(0.80) : mix(vec3(0.42, 0.33, 0.24), vec3(0.55, 0.54, 0.52), step(0.45, c)) * (0.86 + 0.14 * mod(floor(hit.x * 1.6) + floor(hit.z * 1.6), 2.0));
        if (eye.y > 0.0) room += 2.2 * step(abs(fract(hit.x * 0.5) - 0.5), 0.12) * step(0.35, fract(hit.z * 0.55));       // lights in rows
      } else {
        float along = hit.w > 1.5 ? hit.x : hit.z;
        room = tone * (hit.w > 1.5 ? 1.0 : 0.8);
        if (kind < 0.5) {          // shelves of goods round the walls
          vec2 g = vec2(along * 3.2, hit.y * 1.75), gc = floor(g), gp = fract(g);
          float stock = hash(gc + s), size2 = 0.45 + 0.5 * hash(gc + s + 9.0);
          vec3 goods = vec3(0.40, 0.38, 0.35) * (0.6 + 0.8 * hash(gc + s + 4.0)) + 0.10 * cos(6.283 * (vec3(0.0, 0.33, 0.67) + hash(floor(gc * vec2(0.34, 1.0)) + s * 1.7)));
          float shelf = step(0.35, hit.y) * step(hit.y, 2.75);
          room = mix(room, mix(tone * 0.42, goods, step(gp.y, size2) * step(0.12, gp.x) * step(stock, 0.86)), shelf);
          room = mix(room, vec3(0.85), shelf * step(0.92, gp.y));
        } else if (kind < 1.5) {          // a counter, and bottles on two shelves over it
          room = mix(room, vec3(0.30, 0.18, 0.10), step(hit.y, 1.15));
          vec2 g = vec2(along * 7.0, (hit.y - 1.55) * 1.8), gp = fract(g); float r = hash(floor(g) + s), bar = step(1.55, hit.y) * step(hit.y, 2.65) * step(abs(fract(along * 0.3) - 0.5), 0.38);
          room = mix(room, mix(tone * 0.5, vec3(0.42, 0.20, 0.07) + vec3(0.1, 0.25, 0.1) * r, step(abs(gp.x - 0.5), 0.26) * step(gp.y, 0.45 + 0.4 * r)), bar * (1.0 - 0.5 * step(0.94, gp.y)));
        } else room = mix(room, vec3(0.20, 0.16, 0.13), step(hit.y, 1.1) * step(abs(hit.x - W * 0.5), 1.4) * step(1.5, hit.w)) * (0.9 + 0.1 * step(0.03, fract(along * 0.5)));   // reception desk
      }
      room *= 0.55 + 0.45 * hit.y / H; room *= 1.0 - 0.5 * hit.z / size.z;
      // ---- on show in the window, half a metre behind the glass: dummies, boxes, or tables and chairs
      float td = 0.55 / max(eye.z, 0.15); vec2 f = vec2(x, y) + eye.xy * td;
      if (lobby < 0.5 && f.x > 0.1 && f.x < W - 0.1 && abs(f.x - dx - dw * 0.5) > dw * 0.62) {
        float gx = f.x * 1.15, gi = floor(gx), px = (fract(gx) - 0.5) / 1.15, r = hash(vec2(gi, s + 2.0)), fy = f.y - 0.55; vec3 cloth = vec3(0.38, 0.35, 0.33) * (0.5 + r) + 0.12 * cos(6.283 * (vec3(0.0, 0.33, 0.67) + r * 3.0 + c));
        float on = 0.0;
        if (kind > 0.5) { on = step(abs(fy - 0.28), 0.03) * step(abs(px), 0.36) + step(abs(px), 0.03) * step(fy, 0.28); cloth = vec3(0.22, 0.14, 0.09); }
        else if (b < 0.45) { float h = fy / 1.55, half_ = h < 0.45 ? 0.11 : h < 0.82 ? 0.13 + 0.06 * smoothstep(0.45, 0.8, h) : 0.0; on = step(0.0, fy) * step(abs(px), half_) + step(length(vec2(px, fy - 1.42)), 0.10); cloth *= h < 0.45 ? 0.6 : 1.0; }
        else on = step(0.0, fy) * step(fy, 0.25 + 0.75 * r) * step(abs(px), 0.18 + 0.14 * fract(r * 7.0));
        room = mix(room, cloth * (0.7 + 0.5 * r), clamp(on, 0.0, 1.0) * step(0.15, r));
        room = mix(room, paint * 0.7, step(f.y, 0.55));
      }
      room = mix(room, tone * 0.62, far * 0.7);
      float open = mix(1.0, step(0.12, a), 1.0 - lobby);          // somebody has gone home
      wEmit = room * wGlass * mix(uLight.z * 2.6, uLight.y * (0.8 + 0.35 * c), step(0.001, uLight.x) * open) * mix(vec3(1.0, 0.86, 0.68), vec3(1.0, 0.95, 0.88), step(0.4, b));
      // ---- everything that is not glass
      vec3 solid = mix(frame, paint, band(y, 0.06, low - 0.07, w.y) * (1.0 - door) * band(mod(x, W / n), 0.14, W / n - 0.14, w.x) * (1.0 - lobby));
      solid = mix(solid, vec3(0.7, 0.66, 0.55), door * band(y, 1.0, 1.3, w.y) * band(x, dx + 0.10, dx + 0.15, w.x));          // the handle
      diffuseColor.rgb = mix(solid * (0.7 + 0.3 * smoothstep(0.0, 0.8, y)), vec3(0.15, 0.17, 0.18), wGlass);
      wRough = mix(0.55, 0.05, wGlass); wGlass *= 0.7;
    }
  }`;

/** One of the two materials (`walls` or `fronts`) with its lights set: `night` for lit rooms; `detail`: a view into the rooms upstairs too. */
function facadeMaterial(kind, night, detail) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 });
  const light = night ? new THREE.Vector3(0.34, kind === 'walls' ? 0.95 : 1.5, 0.012) : new THREE.Vector3(0, 0, 0.16);
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uLight: { value: light }, uDetail: { value: groundDetail() } });
    sh.vertexShader = VERT + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>' + VERT_MAIN);
    sh.fragmentShader = HEAD + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>' + (kind === 'walls' ? WALLS : FRONTS))
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = wRough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  metalnessFactor = wGlass * 0.85;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  { vec3 along = dFdx(vViewPosition) * dFdy(vWall.y) - dFdy(vViewPosition) * dFdx(vWall.y);      // direction across the wall
    normal = normalize(normal + normalize(along + vec3(1e-6)) * (wTilt.x + wRib * 0.28) + vec3(0.0, wTilt.y, 0.0)); }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += wEmit;');
  };
  if (detail) mat.defines = { ...mat.defines, ROOMS: '' };
  mat.customProgramCacheKey = () => 'facade-' + kind;
  return mat;
}

// ------------------------------------------------------------------ Signs
/** [name, background, lettering, font] of the shops; cafés and bars first. */
const SHOPS = [
  ['GEARBOX CAFÉ', '#2b211b', '#f2c879', '700 40px Georgia, serif'], ['Golden Crust', '#f3e3c3', '#8a3d1c', 'italic 700 46px Georgia, serif'], ['NOODLE HOUSE', '#b3261e', '#ffe9c2', '900 40px Arial'],
  ['PIZZA PRONTO', '#1e6b3c', '#ffffff', '900 42px Arial'], ['sushi bar', '#14181c', '#ff6b57', '700 46px "Trebuchet MS", Arial'], ['THE PIT STOP', '#1d3557', '#f1faee', '700 40px Georgia, serif'],
  ['BURGER GARAGE', '#ffb703', '#3a1c00', '900 40px Arial'], ['Tea & Torque', '#dfe9e1', '#2b5d4a', 'italic 700 44px Georgia, serif'],
  ['CORNER BOOKS', '#22343c', '#e9dcc0', '700 42px Georgia, serif'], ['FLOWERS', '#f6eef2', '#b03a6f', 'italic 700 48px Georgia, serif'], ['PHARMACY', '#ffffff', '#17884a', '900 44px Arial'], ['VINYL & CO', '#15151a', '#f7c948', '900 44px Arial'],
  ['SNEAKER LAB', '#f4f4f2', '#111111', 'italic 900 44px Arial'], ['CITY BIKES', '#0e6ba8', '#ffffff', '900 44px Arial'], ['OPTICIAN', '#e8eef2', '#21485f', '700 42px "Trebuchet MS", Arial'], ['BARBER', '#7a1f2b', '#fff3dc', '700 48px Georgia, serif'],
  ['ARCADE', '#24114d', '#39f3ff', '900 50px Arial'], ['TYRE KINGS', '#1b1b1d', '#ff5a1f', 'italic 900 44px Arial'], ['LAUNDRY', '#d8eef8', '#1d6fa5', '900 44px Arial'], ['PET CORNER', '#fbe8d3', '#3f7d4f', '700 42px "Trebuchet MS", Arial'],
  ['TOY BOX', '#e63946', '#fff1a8', '900 48px Arial'], ['HARDWARE', '#2f3e46', '#f4a261', '900 42px Arial'], ['DENIM & SONS', '#26324a', '#e7d8b8', '700 42px Georgia, serif'], ['TURBO MART', '#ff5a1f', '#ffffff', 'italic 900 46px Arial'],
];
export const CAFES = 8, SIGNS = SHOPS.length;
export const shopPaint = (i) => SHOPS[i][1];
const ICON_BG = ['#3a2418', '#7a1f2b', '#24114d', '#17884a', '#ff5a1f', '#22343c', '#b03a6f', '#1d3557'];
/** What is painted on the hanging signs: a cup, a note, a cross, a star, a tyre, a slice of pizza, a flower, a book (in a square of side 2 round 0, 0). */
const ICONS = [
  (c) => { c.fillRect(-0.55, -0.35, 0.85, 0.75); c.beginPath(); c.arc(0.34, 0, 0.22, -1.6, 1.6); c.stroke(); c.fillRect(-0.7, 0.5, 1.15, 0.12); },
  (c) => { c.beginPath(); c.arc(-0.35, 0.42, 0.24, 0, 7); c.arc(0.42, 0.28, 0.24, 0, 7); c.fill(); c.fillRect(-0.21, -0.55, 0.12, 0.95); c.fillRect(0.56, -0.68, 0.12, 0.95); c.fillRect(-0.21, -0.68, 0.89, 0.22); },
  (c) => { c.fillRect(-0.2, -0.65, 0.4, 1.3); c.fillRect(-0.65, -0.2, 1.3, 0.4); },
  (c) => { c.beginPath(); for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5 - Math.PI / 2, r = k % 2 ? 0.3 : 0.75; c.lineTo(Math.cos(a) * r, Math.sin(a) * r); } c.fill(); },
  (c) => { c.lineWidth = 0.3; c.beginPath(); c.arc(0, 0, 0.55, 0, 7); c.stroke(); c.beginPath(); c.arc(0, 0, 0.16, 0, 7); c.fill(); },
  (c) => { c.beginPath(); c.moveTo(-0.6, -0.5); c.lineTo(0.6, -0.5); c.lineTo(0, 0.7); c.fill(); },
  (c) => { for (let k = 0; k < 6; k++) { c.beginPath(); c.arc(Math.cos(k * 1.047) * 0.4, Math.sin(k * 1.047) * 0.4, 0.24, 0, 7); c.fill(); } },
  (c) => { c.fillRect(-0.68, -0.45, 0.62, 0.9); c.fillRect(0.06, -0.45, 0.62, 0.9); },
];
/** Where a shop's sign (0..SIGNS-1) and a hanging sign (0..7) sit in the picture: [u0, v0, u1, v1]. */
export const signUV = (i) => { const x = (i % 2) * 0.5, y = 1 - Math.floor(i / 2) / 16; return [x + 0.002, y - 1 / 16 + 0.002, x + 0.498, y - 0.002]; };
export const iconUV = (i) => { const x = (i % 8) / 8; return [x + 0.004, 0.129, x + 0.121, 0.246]; };

/** All the signs in one picture: shop names in two columns, hanging signs below. */
function signTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 1024;
  const ctx = c.getContext('2d'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  SHOPS.forEach(([name, bg, fg, font], i) => {
    const x = (i % 2) * 512, y = Math.floor(i / 2) * 64;
    ctx.fillStyle = bg; ctx.fillRect(x, y, 512, 64);
    ctx.globalAlpha = 0.35; ctx.strokeStyle = fg; ctx.lineWidth = 2; ctx.strokeRect(x + 6, y + 6, 500, 52); ctx.globalAlpha = 1;
    ctx.fillStyle = fg; ctx.font = font; ctx.fillText(name, x + 256, y + 34, 470);
  });
  ICONS.forEach((draw, i) => {
    ctx.fillStyle = ICON_BG[i]; ctx.fillRect(i * 128, 768, 128, 128);
    ctx.save(); ctx.translate(i * 128 + 64, 832); ctx.scale(50, 50);
    ctx.fillStyle = ctx.strokeStyle = '#f6ead0'; ctx.lineWidth = 0.08; ctx.strokeRect(-1.1, -1.1, 2.2, 2.2); ctx.lineWidth = 0.14; draw(ctx); ctx.restore();
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/** The materials of a city: walls, shop fronts and signs, by day or by night. */
export function facadeMaterials(night = false, detail = true) {
  const map = signTexture();
  const signs = new THREE.MeshStandardMaterial({ map, roughness: 0.55, ...(night && { emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 1.15 }) });
  return { walls: facadeMaterial('walls', night, detail), fronts: facadeMaterial('fronts', night, detail), signs };
}
