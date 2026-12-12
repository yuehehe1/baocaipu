const CACHE_NAME = 'pos-offline-v45';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.pathname.startsWith('/api/')) return;

  if (url.origin === self.location.origin) {
    // 本地缓存秒开（彻底消除等 GitHub 响应的白屏）+ 后台静默更新缓存
    event.respondWith(
      caches.match(req, { ignoreSearch: true }).then((cached) => {
        const fetchAndUpdate = fetch(req).then((networkRes) => {
          if (networkRes && networkRes.status === 200) {
            const copy = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return networkRes;
        }).catch(() => cached || caches.match('./index.html'));

        if (cached) {
          event.waitUntil(fetchAndUpdate);
          return cached;
        }
        return fetchAndUpdate;
      })
    );
  }
});
