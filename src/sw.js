// Application shell cache. __VERSION__ and __PRECACHE__ are filled in at build time (vite.config.ts).
const CACHE = 'sync-lab-shell-__VERSION__';
const PRECACHE = __PRECACHE__;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // 'reload' skips the HTTP cache: a new version must not be assembled from stale files.
      .then((cache) => cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('sync-lab-shell-') && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

// A new version waits until the person accepts it, so a page never loses the files it runs on.
self.addEventListener('message', (event) => {
  if (event.data === 'activate') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // Data is never cached here: the list lives in IndexedDB, and the API must answer for itself.
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  const key = request.mode === 'navigate' ? '/index.html' : request;
  event.respondWith(
    caches
      .open(CACHE)
      // Vary is ignored: module scripts are requested with an Origin header the precache lacks.
      .then((cache) => cache.match(key, { ignoreVary: true }))
      .then((cached) => cached ?? fetch(request)),
  );
});
