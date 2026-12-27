/* Keeps the whole app, map included, on the phone so it works with no signal. */
const V = 'lwh-6';                            // change this on every deploy, or phones keep the old version
const FILES = ['./', 'index.html', 'app.css', 'map.css', 'app.js', 'map.js', 'engine.js', 'worker.js', 'recorder.js', 'stats.js', 'store.js', 'voice.js', 'cloud.js', 'vendor/pico/svoxpico.js', 'vendor/pico/svoxpico.wasm', 'vendor/pico/en-US_ta.bin', 'vendor/pico/en-US_lh0_sg.bin', 'manifest.webmanifest', 'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css', 'vendor/fonts.css', 'vendor/fonts/overpass-latin-wght-normal.woff2', 'vendor/fonts/overpass-latin-wght-italic.woff2', 'data/roads.json', 'data/map.json', 'data/segments.json', 'icons/icon-192.png'];
addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => caches.has('lwh-1')).then(old => old && skipWaiting())));   // the first release had no Update button, so replace it straight away
addEventListener('message', e => { if (e.data === 'now') skipWaiting(); });   // he tapped Update
addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V).map(x => caches.delete(x)))).then(() => clients.claim())));
addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // one complete version at a time: a new deploy installs in the background and takes over next launch
  e.respondWith(caches.open(V).then(c => c.match(e.request, { ignoreSearch: true })).then(hit => hit || fetch(e.request)));
});
