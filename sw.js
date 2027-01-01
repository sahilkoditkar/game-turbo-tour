// Offline play. Registered by src/main.js after the page has loaded.
//
// Code is network-first: online you always run the newest version, every file of it, and the
// saved copy is for when there is no network (or it takes longer than WAIT). Three.js and the
// images never change under the same name, so they come from the saved copy.
const CACHE = 'turbo-tour-1';
const WAIT = 4000;
const FIXED = ['vendor/three.module.min.js', 'assets/favicon.svg', 'assets/favicon-32.png', 'assets/favicon-192.png', 'assets/apple-touch-icon.png'];
const CODE = [
  './', 'style.css', 'showroom.html', 'site.webmanifest',
  ...['ai', 'audio', 'batcher', 'bridges', 'buildings', 'car', 'cardesigns', 'career', 'carkit', 'carmodels', 'clouds', 'coachwork', 'crash', 'data', 'dom', 'facade', 'flags', 'format', 'fx', 'garage3d', 'grid', 'ground',
    'horizon', 'horizonhud', 'hud', 'input', 'lighthouse', 'loading', 'look', 'main', 'menunav', 'nature', 'post', 'props', 'quality', 'race', 'rival', 'rivers', 'save', 'scenekit', 'scenery',
    'settings', 'setup', 'showroom', 'sky', 'step', 'streetlife', 'studio', 'surface', 'takeover', 'textures', 'track', 'trackart', 'tracks', 'traffic', 'ui', 'water', 'wheels', 'widgets', 'world', 'worlddef', 'worldmap',
  ].map((m) => `src/${m}.js`),
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([...FIXED, ...CODE])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('turbo-tour-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const save = async (key, res) => { if (res.ok && res.type === 'basic') await (await caches.open(CACHE)).put(key, res.clone()); return res; };

self.addEventListener('fetch', (e) => {
  const { request } = e, url = new URL(request.url), scope = new URL(self.registration.scope);
  if (request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const key = url.origin + url.pathname, path = url.pathname.slice(scope.pathname.length);
  if (/^(vendor|assets)\//.test(path)) { e.respondWith(caches.match(key).then((hit) => hit || fetch(request).then((r) => save(key, r)))); return; }
  const fresh = fetch(request).then((r) => save(key, r));
  e.waitUntil(fresh.catch(() => {}));
  e.respondWith((async () => {
    const hit = await caches.match(key);
    if (!hit) return fresh;
    const slow = new Promise((resolve) => setTimeout(resolve, WAIT, hit));
    return Promise.race([fresh.catch(() => hit), slow]);
  })());
});
