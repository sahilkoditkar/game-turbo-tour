// The same driving must give the same result on a 30 Hz phone and a 144 Hz monitor.
import test from 'node:test';
import assert from 'node:assert/strict';
import './dom-stub.mjs';
const { Track } = await import('../src/track.js');
const { Car } = await import('../src/car.js');
const { getTrack } = await import('../src/tracks.js');
const { getCar, effectiveStats } = await import('../src/data.js');
const { substeps } = await import('../src/step.js');

const track = new Track(getTrack('sunrise'), 'low');

/** Follow the road for a while, steering at a point ahead and lifting off when the car points well away from it. */
function drive(fps, seconds = 20) {
  const c = getCar('hornet');
  const car = new Car({ stats: effectiveStats(c), shape: c.shape, color: 0xffffff, isPlayer: false, quality: 'low' });
  const s = track.samples[0], n = track.samples.length, dt = 1 / fps;
  car.trackIdx = 0;
  car.place(s.p.x, s.p.z, Math.atan2(s.t.x, s.t.z), s.p.y);
  let gone = 0;
  for (let i = 0; i < Math.round(seconds * fps); i++) {
    const at = car.trackIdx, a = track.samples[(at + 6 + Math.round(car.speed * 0.5)) % n].p;
    let d = Math.atan2(a.x - car.pos.x, a.z - car.pos.z) - car.heading;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    Object.assign(car.input, { throttle: Math.abs(d) > 0.3 ? 0 : 1, brake: 0, steer: Math.max(-1, Math.min(1, -d * 2.5)), handbrake: false });
    const steps = substeps(dt);
    for (let k = 0; k < steps; k++) car.update(dt / steps, { track, live: true });
    gone += ((car.trackIdx - at + n * 1.5) % n) - n / 2;
  }
  return { metres: gone * track.spacing, speed: car.speed };
}

test('the same driver gets equally far at 15, 30, 60, 90 and 144 fps', () => {
  const ref = drive(120);
  assert.ok(ref.metres > 600, `only ${ref.metres.toFixed(0)} m in 20 s`);
  for (const fps of [15, 30, 60, 90, 144]) {
    const r = drive(fps);
    assert.ok(Math.abs(r.metres / ref.metres - 1) < 0.02, `${fps} fps: ${r.metres.toFixed(0)} m against ${ref.metres.toFixed(0)}`);
  }
});
