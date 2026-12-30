// Moving around the menus without a mouse: arrow keys, and any gamepad.
//
// Focus moves to the nearest control in the direction pressed, so it works for every screen's
// layout without each screen describing it. Gamepad: D-pad or left stick moves, A presses,
// B goes back, the bumpers change tab (or car, in a garage).
import { connectedPads } from './input.js';

const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), summary, [tabindex="0"]';
const BACK = '[data-back], [data-close], [data-cancel], .about-back';
const REPEAT_FIRST = 420, REPEAT = 130;   // ms before a held direction repeats, and between repeats

const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };

/** Something that identifies a control across a re-render: its data attributes, or its name. */
export function controlKey(el) {
  if (!el || !el.dataset) return null;
  const d = Object.entries(el.dataset).map(([k, v]) => `${k}=${v}`).sort().join('&');
  return d ? `${el.tagName}?${d}` : null;
}

export class MenuNav {
  constructor(app) {
    this.app = app;
    this.held = {};
    this.mode = 'pointer';      // 'pointer' | 'keys': whether to show where the focus is as screens open
    addEventListener('keydown', (e) => this._key(e));
    addEventListener('pointerdown', () => { this.mode = 'pointer'; document.body.classList.remove('key-nav'); }, true);
  }

  /** The topmost open menu, or null while driving. */
  layer() {
    const dlg = document.querySelector('dialog[open]');
    if (dlg) return dlg;
    if (this.app.ui.aboutOpen) return document.getElementById('about');
    const s = document.getElementById('screen');
    return s.classList.contains('empty') || this.app.ui.mapOpen ? null : s;
  }

  _keysMode() { this.mode = 'keys'; document.body.classList.add('key-nav'); }

  controls(root) { return [...root.querySelectorAll(FOCUSABLE)].filter(visible); }

  /** Focus a screen's main control: the one marked data-focus, else its primary button. */
  focusFirst(root = this.layer()) {
    if (!root) return;
    const all = this.controls(root);
    const el = all.find((x) => x.hasAttribute('data-focus')) || all.find((x) => x.classList.contains('primary')) || all[0];
    if (el) el.focus({ preventScroll: true });
  }

  /** dir: 'left' | 'right' | 'up' | 'down' */
  move(dir) {
    const root = this.layer();
    if (!root) return false;
    this._keysMode();
    const cur = document.activeElement;
    if (!cur || cur === document.body || !root.contains(cur) || !cur.matches(FOCUSABLE)) { this.focusFirst(root); return true; }
    const c = cur.getBoundingClientRect();
    const horiz = dir === 'left' || dir === 'right', sign = dir === 'left' || dir === 'up' ? -1 : 1;
    let best = null, bd = Infinity;
    for (const el of this.controls(root)) {
      if (el === cur) continue;
      const r = el.getBoundingClientRect();
      // how far on in that direction (edge to edge), and how far off to the side
      const ahead = horiz ? (sign > 0 ? r.left - c.right : c.left - r.right) : (sign > 0 ? r.top - c.bottom : c.top - r.bottom);
      if (ahead < -Math.min(horiz ? c.width : c.height, horiz ? r.width : r.height) * 0.5) continue;
      const centre = horiz ? (r.left + r.right - c.left - c.right) / 2 * sign : (r.top + r.bottom - c.top - c.bottom) / 2 * sign;
      if (centre <= 1) continue;
      const off = horiz ? Math.max(0, r.top - c.bottom, c.top - r.bottom) : Math.max(0, r.left - c.right, c.left - r.right);
      const mid = horiz ? Math.abs((r.top + r.bottom - c.top - c.bottom) / 2) : Math.abs((r.left + r.right - c.left - c.right) / 2);
      const d = Math.max(0, ahead) + off * 3 + mid * 0.2;
      if (d < bd) { bd = d; best = el; }
    }
    if (best) { best.focus(); best.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    return true;
  }

  back() {
    const root = this.layer();
    const b = root && [...root.querySelectorAll(BACK)].find(visible);
    if (b) { b.click(); return true; }
    return false;
  }

  /** Previous / next tab, or car in a garage. */
  tab(d) {
    const root = this.layer();
    if (!root) return;
    const step = root.querySelector(`[data-step="${d}"]`);
    if (step) { step.click(); return; }
    const tabs = [...root.querySelectorAll('[role=tab]')];
    if (!tabs.length) return;
    const i = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
    tabs[(i + d + tabs.length) % tabs.length].click();
  }

  _key(e) {
    const root = this.layer();
    if (!root || e.defaultPrevented && !e.code.startsWith('Arrow') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (this.app.ui.capturing) return;       // waiting for a key to bind
    const t = e.target, field = t && (t.tagName === 'INPUT' || t.tagName === 'SELECT');
    const dir = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[e.code];
    if (dir) {
      const range = field && t.type === 'range', text = field && t.type === 'text';
      if ((range || text) && (dir === 'left' || dir === 'right')) return;     // moves the slider or the caret
      if (field && t.tagName === 'SELECT') return;
      if (root.classList.contains('garage3d') && (dir === 'left' || dir === 'right')) return;   // changes car
      e.preventDefault();
      this.move(dir);
      return;
    }
    if (e.code === 'Tab') this._keysMode();
    // Escape in a menu that is not over a running game goes back a screen
    if (e.code === 'Escape' && !this.app.live && !this.app.ui.aboutOpen && root.tagName !== 'DIALOG') { if (this.back()) e.preventDefault(); }
  }

  /** Gamepads, once a frame. */
  poll(now) {
    if (!this.layer()) { this.wasOpen = false; return; }
    const st = { left: false, right: false, up: false, down: false, a: false, b: false, lb: false, rb: false };
    for (const { index } of connectedPads()) {
      const gp = this.app.input.gamepad(index);
      if (!gp) continue;
      const on = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed), x = gp.axes[0] || 0, y = gp.axes[1] || 0;
      st.left ||= on(14) || x < -0.6; st.right ||= on(15) || x > 0.6;
      st.up ||= on(12) || y < -0.6; st.down ||= on(13) || y > 0.6;
      st.a ||= on(0); st.b ||= on(1); st.lb ||= on(4); st.rb ||= on(5);
    }
    // a button still held from driving must be let go before it means anything here
    if (!this.wasOpen) { this.wasOpen = true; for (const k of Object.keys(st)) this.held[k] = st[k] ? { at: Infinity } : null; return; }
    for (const [k, down] of Object.entries(st)) {
      const h = this.held[k];
      if (!down) { this.held[k] = null; continue; }
      const dirKey = k.length > 2;
      if (h && (!dirKey || now < h.at)) continue;
      this.held[k] = { at: now + (h ? REPEAT : REPEAT_FIRST) };
      if (dirKey) this._padDir(k);
      else if (k === 'a') this._press();
      else if (k === 'b') { this._keysMode(); if (!this.back() && this.app.live) this.app.escape(); }
      else this.tab(k === 'lb' ? -1 : 1);
    }
  }

  _padDir(dir) {
    const el = document.activeElement;
    // a slider or a list under the focus: left and right change it
    if (el && (dir === 'left' || dir === 'right') && this.layer()?.contains(el)) {
      const d = dir === 'left' ? -1 : 1;
      if (el.tagName === 'INPUT' && el.type === 'range') { if (d < 0) el.stepDown(); else el.stepUp(); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return; }
      if (el.tagName === 'SELECT') { el.selectedIndex = Math.max(0, Math.min(el.options.length - 1, el.selectedIndex + d)); el.dispatchEvent(new Event('change', { bubbles: true })); return; }
    }
    this.move(dir);
  }

  _press() {
    const root = this.layer(), el = document.activeElement;
    this._keysMode();
    if (el && root.contains(el) && el.matches(FOCUSABLE)) el.click(); else this.focusFirst(root);
  }
}
