/* Hisobçi: asosiy fayllar oldindan keshlanadi, network-first, Supabase keshlanmaydi */
const CACHE = 'hisobchi-v12';
const SUPABASE = 'xrtrnswvsgqogchiomcq.supabase.co';
const INDEX_URL = new URL('./index.html', self.location.href).href;
const ROOT_URL = new URL('./', self.location.href).href;
const PRECACHE = [
  ROOT_URL, INDEX_URL,
  './manifest.webmanifest', './manifest-dark.webmanifest', './manifest-light.webmanifest',
  './app.css', './app.js', './loader.js', './welcome.js', './supabase.js',
  './BaticaSans-Regular.woff2',
  './hisobchi.svg', './hisobchi-kunduz.svg', './Tungi.png',
  './apple-touch-icon.png', './apple-touch-icon-light.png',
  './icon-192.png', './icon-512.png', './icon-maskable-512.png',
  './icon-light-192.png', './icon-light-512.png', './icon-maskable-light-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE)
      .then(function (c) { return c.addAll(PRECACHE); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin || url.hostname === SUPABASE) return;

  e.respondWith(
    fetch(req).then(function (res) {
      if (res.ok && res.type === 'basic') {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(req).then(function (hit) {
        return hit || (req.mode === 'navigate' ? caches.match(INDEX_URL) : null);
      });
    })
  );
});
