const CACHE_VERSION = 'v3';
const APP_CACHE_PREFIX = 'mmaps-app-';
const APP_CACHE = APP_CACHE_PREFIX + CACHE_VERSION;
const SHARE_CACHE = 'shared-files';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './style/style.css',
  './js/app.js'
];
const APP_SHELL_URLS = new Set(APP_SHELL.map(path => new URL(path, self.registration.scope).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(APP_CACHE).then(cache => cache.addAll(APP_SHELL)));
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
  if (!APP_SHELL_URLS.has(cacheKey.href)) {
    event.respondWith(fetch(req));
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(APP_CACHE);
    const cached = await cache.match(cacheKey);
    const downlink = self.navigator.connection && self.navigator.connection.downlink;
    if (Number.isFinite(downlink) && downlink < 1 && cached) return cached;
    let response;
    try {
      response = await fetch(req);
    } catch (err) {
      if (cached) return cached;
      throw err;
    }
    if (response.ok) {
      try {
        await cache.put(cacheKey, response.clone());
      } catch (err) {
        console.warn('Gagal memperbarui cache app shell:', err);
      }
    }
    return response;
  })());
});
