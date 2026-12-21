const CACHE_VERSION = 'v11';
const APP_CACHE_PREFIX = 'mmaps-app-';
const APP_CACHE = APP_CACHE_PREFIX + CACHE_VERSION;
const SHARE_CACHE = 'shared-files';
// File besar disimpan terpisah agar tidak diunduh ulang tiap CACHE_VERSION naik.
// Naikkan angkanya hanya bila file GDAL diganti.
const HEAVY_CACHE = 'mmaps-heavy-v1';
const NETWORK_TIMEOUT_MS = 3000;
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './style/style.css',
  './js/app.js',
  './js/extras.js',
  './js/geopdf.js',
  './js/kml.js',
  './js/shapes.js',
  './js/coords.js',
  './js/kml-worker.js',
  './libs/leaflet/leaflet.css',
  './libs/leaflet/leaflet.js',
  './libs/leaflet-rotate/leaflet-rotate-src.js',
  './libs/jszip/jszip.min.js',
  './libs/pdfjs/pdf.min.js',
  './libs/pdfjs/pdf.worker.min.js',
  './libs/proj4/proj4.js',
  './libs/pako/pako.min.js',
  './libs/gdal3/gdal3.js',
  './img/icon.png',
  './img/logo.png',
  './img/load_logo.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];
// Selalu coba versi terbaru dulu; file lain diambil dari cache.
const NETWORK_FIRST = new Set(['./', './index.html', './manifest.webmanifest', './style/style.css', './js/app.js', './js/extras.js', './js/geopdf.js', './js/kml.js', './js/shapes.js', './js/coords.js', './js/kml-worker.js']
  .map(path => new URL(path, self.registration.scope).href));
const HEAVY_FILES = [
  './libs/gdal3/gdal3WebAssembly.wasm',
  './libs/gdal3/gdal3WebAssembly.data'
].map(path => new URL(path, self.registration.scope).href);
const APP_SHELL_URLS = new Set(APP_SHELL.map(path => new URL(path, self.registration.scope).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(APP_CACHE).then(cache => cache.addAll(APP_SHELL.map(path => new Request(path, { cache: 'reload' })))));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys
        .filter(key => key.startsWith(APP_CACHE_PREFIX) && key !== APP_CACHE)
        .map(key => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

async function cacheHeavyFiles() {
  const cache = await caches.open(HEAVY_CACHE);
  for (const url of HEAVY_FILES) {
    if (await cache.match(url)) continue;
    await cache.add(url);
  }
}

self.addEventListener('message', event => {
  if (!event.data || event.data.type !== 'CACHE_HEAVY') return;
  event.waitUntil(cacheHeavyFiles().then(
    () => event.source.postMessage({ type: 'OFFLINE_READY' }),
    err => {
      console.warn('Gagal menyimpan file GDAL:', err);
      event.source.postMessage({ type: 'OFFLINE_FAILED' });
    }
  ));
});

self.addEventListener('fetch', event => {
  const req = event.request;
  const url = new URL(req.url);

  if (req.method === 'POST' && url.origin === self.location.origin && url.pathname.endsWith('/share-target')) {
    event.respondWith((async () => {
      try {
        const form = await req.formData();
        const file = form.get('file');
        if (!file || typeof file.arrayBuffer !== 'function') {
          return Response.redirect(new URL('./?shared=1&shareError=missing', url), 303);
        }
        const cache = await caches.open(SHARE_CACHE);
        await cache.put(
          new URL('shared-file', self.registration.scope),
          new Response(file, {
            headers: {
              'X-Filename': encodeURIComponent(file.name || ''),
              'Content-Type': file.type || 'application/octet-stream'
            }
          })
        );
      } catch (err) {
        console.error('Gagal menyimpan file dari Share Target:', err);
        return Response.redirect(new URL('./?shared=1&shareError=save', url), 303);
      }
      return Response.redirect(new URL('./?shared=1', url), 303);
    })());
    return;
  }

  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  const cacheKey = new URL(url.href);
  cacheKey.search = '';
  cacheKey.hash = '';
  if (HEAVY_FILES.includes(cacheKey.href)) {
    event.respondWith(cacheFirst(HEAVY_CACHE, cacheKey.href, req));
  } else if (NETWORK_FIRST.has(cacheKey.href)) {
    event.respondWith(networkFirst(cacheKey.href, req));
  } else if (APP_SHELL_URLS.has(cacheKey.href)) {
    event.respondWith(cacheFirst(APP_CACHE, cacheKey.href, req));
  }
});

async function cacheFirst(cacheName, key, req) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(key);
  if (cached) return cached;
  const response = await fetch(req);
  if (response.ok) cache.put(key, response.clone()).catch(err => console.warn(err));
  return response;
}

// Sinyal lemah di lapangan: jangan menunggu jaringan lebih dari beberapa detik.
async function networkFirst(key, req) {
  const cache = await caches.open(APP_CACHE);
  const cached = await cache.match(key);
  const network = fetch(req).then(async response => {
    if (!response.ok) return cached || response;
    await cache.put(key, response.clone()).catch(err => console.warn(err));
    return response;
  });
  if (!cached) return network;
  const timeout = new Promise(resolve => setTimeout(() => resolve(cached), NETWORK_TIMEOUT_MS));
  return Promise.race([network.catch(() => cached), timeout]);
}
