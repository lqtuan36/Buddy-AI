const APP_SHELL_CACHE = 'buddy-v26-shell-v2';
const MANIFEST_CACHE = 'buddy-v26-manifest-v2';

const PRECACHE_URLS = ['/', '/index.html', '/manifest.webmanifest', '/icon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_SHELL_CACHE).then((cache) => cache.addAll(PRECACHE_URLS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== APP_SHELL_CACHE && key !== MANIFEST_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Manifest: network-first (bypassing HTTP cache) so manifest updates revalidate immediately, fallback to latest cached manifest offline
  if (url.pathname === '/audio/audio-manifest.json') {
    event.respondWith(
      fetch(new Request('/audio/audio-manifest.json', { cache: 'no-store' }))
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(MANIFEST_CACHE).then((cache) => cache.put('/audio/audio-manifest.json', copy));
          }
          return response;
        })
        .catch(() => caches.match('/audio/audio-manifest.json'))
    );
    return;
  }

  // IMPORTANT: Never cache /audio/clips/* or /audio/podcasts/* in Service Worker cache.
  // Binary audio assets are cached exclusively in IndexedDB + RAM to prevent duplicate storage.
  if (url.pathname.startsWith('/audio/')) {
    return;
  }

  // Navigation requests: network-first, fallback to cached app shell offline
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(APP_SHELL_CACHE).then((cache) => cache.put('/index.html', copy));
          }
          return response;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  // Static app shell & storybook image assets: stale-while-revalidate
  if (/\.(js|css|svg|png|jpg|jpeg|webp|ico|woff2|webmanifest)$/i.test(url.pathname)) {
    event.respondWith(
      caches.open(APP_SHELL_CACHE).then((cache) =>
        cache.match(request).then((cached) => {
          const networkFetch = fetch(request)
            .then((response) => {
              if (response.ok) {
                cache.put(request, response.clone());
              }
              return response;
            })
            .catch(() => cached);
          return cached || networkFetch;
        })
      )
    );
  }
});
