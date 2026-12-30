// Small DOM helpers: escaping for anything put in an HTML string, and setters that skip the
// write when nothing changed (the HUD runs them every frame, and an unchanged write still
// costs a style or layout pass).

const MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };

/**
 * Escape text for an HTML string, in element content or a quoted attribute. Use it on every
 * value that is not a literal in this code: player names, gamepad names, anything read back
 * from a save or an imported file.
 */
export function esc(v) { return String(v ?? '').replace(/[&<>"'`]/g, (c) => MAP[c]); }

/** el.textContent = v, only when it changed. */
export function setText(el, v) { if (el._t !== v) { el._t = v; el.textContent = v; } }

/** Toggle a class, only when it changed. */
export function setClass(el, cls, on) {
  const k = `_c_${cls}`;
  on = !!on;
  if (el[k] !== on) { el[k] = on; el.classList.toggle(cls, on); }
}

/** Fill a bar to `f` (0..1) with a transform, so it never triggers layout; in steps of 0.5 %. */
export function setFill(el, f) {
  const v = Math.round(Math.max(0, Math.min(1, f || 0)) * 200) / 200;
  if (el._f !== v) { el._f = v; el.style.transform = `scaleX(${v})`; }
}
