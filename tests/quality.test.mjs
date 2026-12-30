import test from 'node:test';
import assert from 'node:assert/strict';
import { Governor, guessLevel } from '../src/quality.js';
import { substeps, STEP } from '../src/step.js';

const run = (g, ms, seconds, target = 1 / 60) => { const out = []; for (let t = 0; t < seconds; t += ms / 1000) { const r = g.frame(ms / 1000, target); if (r !== null) out.push(r); } return out; };

test('a steady 60 fps changes nothing, and neither does one long frame', () => {
  const g = new Governor();
  assert.deepEqual(run(g, 16.7, 20), []);
  for (let i = 0; i < 200; i++) assert.equal(g.frame(i % 50 === 0 ? 0.09 : 0.0167), null);
});
test('a slow graphics card gets fewer pixels until it keeps up, then settles', () => {
  const g = new Governor();
  const cost = () => 5 + 22 * g.scale * g.scale;     // ms: 27 at full size
  let changes = 0;
  for (let t = 0; t < 180;) { const ms = Math.max(16.7, cost()); if (g.frame(ms / 1000) !== null) changes++; t += ms / 1000; }
  assert.ok(g.scale < 0.95 && g.scale >= 0.5);
  assert.ok(cost() < 22, `settled at ${cost().toFixed(1)} ms`);
  assert.ok(changes < 16, `${changes} changes in 3 minutes`);
});
test('when fewer pixels do not help, the picture goes back to full size', () => {
  const g = new Governor();
  run(g, 30, 8);
  assert.equal(g.scale, 1);
});
test('first guess at a quality level', () => {
  assert.equal(guessLevel({ gpu: 'ANGLE (NVIDIA GeForce RTX 3060)' }), 'high');
  assert.equal(guessLevel({ gpu: 'Google SwiftShader' }), 'low');
  assert.equal(guessLevel({ gpu: 'Intel(R) UHD Graphics' }), 'medium');
  assert.equal(guessLevel({ gpu: 'Mali-G52', cores: 8, memory: 4, touch: true, minSide: 390 }), 'low');
  assert.equal(guessLevel({ gpu: 'Apple GPU', cores: 6, touch: true, minSide: 390 }), 'medium');
});
test('physics steps stay close to 1/120 s at any frame rate', () => {
  for (const fps of [30, 48, 60, 75, 90, 120, 144]) { const dt = 1 / fps, s = dt / substeps(dt); assert.ok(s <= STEP * 1.34 && s >= STEP * 0.66, `${fps} fps: ${s}`); }
});
