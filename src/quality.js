// Graphics quality: what each level draws, a first guess for a new device, and the governor
// that trades resolution for frame rate while you drive.

export const LEVELS = ['low', 'medium', 'high'];
/** ratio: most device pixels per CSS pixel; shadow: shadow-map size (0 = no shadows). */
export const TIERS = {
  low: { name: 'Low', ratio: 1, shadow: 0 },
  medium: { name: 'Medium', ratio: 1.5, shadow: 1024 },
  high: { name: 'High', ratio: 2, shadow: 2048 },
};

/**
 * A level for a device we have not measured yet. Pure: pass what the browser reports.
 * @param {object} d { gpu: string, cores, memory (GB), touch: boolean, minSide: screen's short side in CSS px }
 */
export function guessLevel({ gpu = '', cores = 4, memory = 8, touch = false, minSide = 1080 } = {}) {
  const g = gpu.toLowerCase();
  if (/swiftshader|llvmpipe|software|basic render/.test(g)) return 'low';
  if (/nvidia|geforce|rtx|radeon (rx|pro)|arc\b|apple m\d/.test(g)) return 'high';
  if (cores <= 2 || memory <= 2) return 'low';
  const phone = touch && minSide < 600;
  if (phone) return /apple gpu/.test(g) || (cores >= 8 && memory >= 6) ? 'medium' : 'low';
  if (/intel/.test(g) || cores <= 4 || memory <= 4) return 'medium';
  return 'high';
}

/** The GPU's name, where the browser gives one. */
export function gpuName(gl) {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
  } catch (e) { return ''; }
}

/**
 * Dynamic resolution. Feed it every frame's time; it returns a new render scale when one is
 * wanted, else null.
 *
 * It looks at the median of about 40 frames, so a single hitch changes nothing. Too slow:
 * down a step. Smooth for a while: up a step, and if that step turns out too slow, the next
 * try waits twice as long, so it settles instead of hunting. If a lower resolution did not
 * make frames any faster the graphics card is not what is slow, so it goes back up and stops.
 */
export class Governor {
  constructor({ min = 0.5, step = 0.12, window = 40 } = {}) {
    this.min = min; this.step = step; this.window = window;
    this.reset();
  }

  reset() { this.scale = 1; this.times = []; this.good = 0; this.wait = 6; this.before = 0; this.tried = 0; this.locked = 0; this.raised = false; }

  /** @param {number} dt seconds since the last frame @param {number} target seconds a frame should take */
  frame(dt, target = 1 / 60) {
    if (!(dt > 0) || dt > 0.5) return null;      // a tab switch or a load, not a slow frame
    this.times.push(dt);
    if (this.times.length < this.window) return null;
    const sorted = this.times.slice().sort((a, b) => a - b), median = sorted[sorted.length >> 1];
    const span = this.times.reduce((a, b) => a + b, 0);
    this.times.length = 0;
    if (this.locked > 0) { this.locked -= span; return null; }
    if (median > target * 1.2) {
      if (this.raised) { this.wait = Math.min(120, this.wait * 2); this.raised = false; }
      this.good = 0;
      if (this.before && median > this.before * 0.95) {
        // the last step down did not help
        if (++this.tried >= 2) { this.locked = 30; this.tried = 0; this.before = 0; return this._to(1); }
      } else this.tried = 0;
      this.before = median;
      return this._to(this.scale - this.step);
    }
    this.before = 0; this.tried = 0;
    this.good += span;
    if (median < target * 1.08 && this.scale < 1 && this.good >= this.wait) { this.good = 0; this.raised = true; return this._to(this.scale + this.step); }
    if (this.raised && this.good > 4) this.raised = false;
    return null;
  }

  _to(s) {
    const v = +Math.min(1, Math.max(this.min, s)).toFixed(2);
    if (v === this.scale) return null;
    this.scale = v;
    return v;
  }
}
