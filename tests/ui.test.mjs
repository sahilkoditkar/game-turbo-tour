import test from 'node:test';
import assert from 'node:assert/strict';
import { esc } from '../src/dom.js';
import { fmtTime, fmtDelta, ordinal, setUnits, fmtSpeed } from '../src/format.js';
import { chip, tabs } from '../src/widgets.js';
import { trackShape } from '../src/trackart.js';
import { TRACKS } from '../src/tracks.js';

test('text is escaped for elements and attributes', () => {
  assert.equal(esc(`<b a="1" b='2'>&\``), '&lt;b a=&quot;1&quot; b=&#39;2&#39;&gt;&amp;&#96;');
  assert.equal(esc(null), ''); assert.equal(esc(0), '0');
  const html = chip('"><script>', true, 'data-x="1"', { title: '" onclick="x', badge: '<i>' });
  assert.ok(!/<script|<i>|" onclick/.test(html), html);
  assert.ok(!/<b>/.test(tabs('<b>', [['a', '<b>']], 'a', 'tab')));
});
test('numbers as shown', () => {
  assert.equal(fmtTime(83.4567), '1:23.456'); assert.equal(fmtTime(null), '--:--.---'); assert.equal(fmtTime(Infinity), '--:--.---');
  assert.equal(fmtDelta(-0.1054), '-0.105'); assert.equal(fmtDelta(0.3), '+0.300');
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st', '111th']);
  setUnits('mph'); assert.equal(fmtSpeed(100), '62 mph'); setUnits('kmh'); assert.equal(fmtSpeed(100), '100 km/h');
});
test('every track has an outline that fits its box', () => {
  for (const t of TRACKS) {
    const s = trackShape(t);
    assert.ok(s.km > 0.5 && s.km < 15, `${t.id}: ${s.km} km`); assert.ok(!/NaN/.test(s.d));
    assert.ok(s.start[0] >= 0 && s.start[0] <= 100 && s.start[1] >= 0 && s.start[1] <= 62, t.id);
  }
});
