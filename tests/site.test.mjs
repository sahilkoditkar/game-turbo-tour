// The parts of the site that have to agree with each other.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (f) => readFileSync(`${root}/${f}`, 'utf8');
const src = readdirSync(`${root}/src`).filter((f) => f.endsWith('.js'));
const sha = (s, enc = 'base64') => createHash('sha256').update(s).digest(enc);

test('every page has a content security policy that allows its import map and no other inline script', () => {
  for (const page of ['index.html', 'showroom.html', '404.html']) {
    const html = read(page), csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html);
    assert.ok(csp, page); assert.match(csp[1], /default-src 'none'/); assert.ok(!/script-src[^;]*unsafe/.test(csp[1]));
    for (const m of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
      if (/src=/.test(m[1]) || /ld\+json/.test(m[1])) continue;
      assert.ok(csp[1].includes(`'sha256-${sha(m[2])}'`), `${page}: the policy needs 'sha256-${sha(m[2])}'`);
    }
    assert.ok(!/\son\w+="/.test(html), `${page}: inline event handler`);
  }
});

test('Three.js is the published r170 file', () => {
  assert.equal(sha(readFileSync(`${root}/vendor/three.module.min.js`), 'hex'), '08fd7545d13d2c7fb65ab691530a802dafefd638596501854f267d0fb13c39e7');
});

test('index.html preloads exactly what the menu imports', () => {
  const need = new Set();
  (function walk(f) {
    if (need.has(f)) return;
    need.add(f);
    if (f.startsWith('vendor')) return;
    for (const m of read(f).matchAll(/^(?:import|export)[^;]*?from '([^']+)'/gm)) walk(m[1] === 'three' ? 'vendor/three.module.min.js' : posix.join(posix.dirname(f), m[1]));
  })('src/main.js');
  const has = [...read('index.html').matchAll(/rel="modulepreload" href="\.\/([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(has.sort(), [...need].sort());
});

test('the service worker keeps every file the game can ask for', () => {
  const sw = read('sw.js'), listed = new Set([...sw.matchAll(/'([a-z0-9]+)'/g)].map((m) => `${m[1]}.js`));
  for (const f of src) assert.ok(listed.has(f), `sw.js does not list ${f}`);
  for (const [, f] of sw.matchAll(/'((?:vendor|assets)\/[^']+|[\w.-]+\.(?:css|html|webmanifest))'/g)) assert.ok(existsSync(`${root}/${f}`), f);
});

test('no blocking dialogs, no eval, no requests to other sites in the code', () => {
  for (const f of src) {
    const s = read(`src/${f}`);
    assert.ok(!/[^.\w](alert|confirm|prompt)\(/.test(s.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '')), `${f}: alert/confirm/prompt`);
    assert.ok(!/\beval\(|new Function\(/.test(s), f);
    assert.ok(!/['"`]https?:\/\//.test(s), `${f}: outside address`);
  }
});
