// The loading screen: the page's first one, and again whenever a race or the island is built.

const TIPS = [
  'Hold drift into a corner and steer into the slide to keep it going.',
  'Every bonus board you smash is worth 250 XP. There are 40.',
  'Passing traffic close at speed earns XP.',
  'Press C to change the camera.',
  'Each car keeps its own paint and upgrades.',
  'Time Trial replays your best lap as a ghost.',
  'Speed traps count the speed as you pass under the gantry, so build up early.',
  'The purple line on the radar is the fastest road to your waypoint.',
];

/** Give the browser a chance to paint. Resolves even in a hidden tab, where frames don't run. */
export function paint() {
  return new Promise((resolve) => {
    let done = false;
    const go = () => { if (!done) { done = true; resolve(); } };
    requestAnimationFrame(() => setTimeout(go));
    setTimeout(go, 80);
  });
}

export class Loading {
  constructor() {
    this.el = document.getElementById('loading');
    this.sub = this.el.querySelector('.sub');
    this.bar = this.el.querySelector('.bar');
    this.tip = this.el.querySelector('.tip');
    this.fill = this.bar.querySelector('i');
    this.tipAt = Math.floor(Math.random() * TIPS.length);
    this.painted = 0;
    this.tick = this.tick.bind(this);
  }

  show(label) {
    clearTimeout(this.timer);
    this.el.classList.remove('hidden', 'out');
    this.tip.textContent = `Tip: ${TIPS[this.tipAt++ % TIPS.length]}`;
    this.set(label, 0);
  }

  set(label, f) {
    if (label) this.sub.textContent = label;
    this.bar.classList.toggle('known', f !== undefined);
    if (f !== undefined) {
      this.fill.style.transform = `scaleX(${Math.max(0.02, Math.min(1, f))})`;
      this.bar.setAttribute('aria-valuenow', String(Math.round(f * 100)));
    }
  }

  /** Report progress; waits for a paint, but not more often than the screen can show one. */
  async tick(label, f) {
    this.set(label, f);
    if (performance.now() - this.painted < 50 && f < 1) return;
    await paint();
    this.painted = performance.now();
  }

  hide() {
    this.el.classList.add('out');
    this.timer = setTimeout(() => this.el.classList.add('hidden'), 350);
  }
}
