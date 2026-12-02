/* 电话订餐收银系统 - 离线缓存引擎 (Cache-First + 后台静默更新) */
var CACHE_NAME = 'pos-offline-v1';
var CORE_ASSETS = ['./', './index.html'];
var OPTIONAL_ASSETS = ['./manifest.json', './icon-192.png', './icon-512.png'];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return Promise.all(
        CORE_ASSETS.map(function (url) {
          return fetch(new Request(url, { cache: 'reload' }))
            .then(function (resp) {
              if (resp && resp.ok) {
                return cache.put(url, resp);
              }
            })
            .catch(function () {
              return cache.add(url).catch(function () {});
            });
        })
      ).then(function () {
        return Promise.all(
          OPTIONAL_ASSETS.map(function (url) {
            return cache.add(url).catch(function () {});
          })
        );
      });
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (k) {
          if (k !== CACHE_NAME) {
            return caches.delete(k);
          }
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

function fetchWithTimeout(request, timeoutMs) {
  if (typeof AbortController === 'undefined') {
    return fetch(request);
  }
  var ctrl = new AbortController();
  var timer = setTimeout(function () {
    try { ctrl.abort(); } catch (e) {}
  }, timeoutMs || 5000);
  return fetch(request, { signal: ctrl.signal }).then(function (resp) {
    clearTimeout(timer);
    return resp;
  }, function (err) {
    clearTimeout(timer);
    throw err;
  });
}

function backgroundRefresh(cache, request, isNavigate) {
  return fetchWithTimeout(new Request(request.url, { cache: 'no-cache' }), 5000)
    .then(function (resp) {
      if (!resp || !resp.ok || resp.type === 'opaque') return;
      if (isNavigate) {
        var ct = (resp.headers.get('content-type') || '').toLowerCase();
        if (ct.indexOf('text/html') === -1) return;
        return Promise.all([
          cache.put('./', resp.clone()),
          cache.put('./index.html', resp.clone())
        ]);
      }
      return cache.put(request, resp.clone());
    })
    .catch(function () {
      /* 离线或海外域名超时时静默忽略，完全不影响已秒开的缓存页面 */
    });
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (!req || req.method !== 'GET') return;

  var url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }
  if (url.origin !== self.location.origin) return;

  var isNavigate = req.mode === 'navigate' ||
    (req.headers.get('accept') || '').indexOf('text/html') !== -1;

  if (isNavigate) {
    /* 页面入口：严格 Cache-First，断网或域名被拦截时 10ms 内秒开 */
    event.respondWith(
      caches.open(CACHE_NAME).then(function (cache) {
        return cache.match(req, { ignoreSearch: true }).then(function (hit) {
          if (hit) return hit;
          return cache.match('./index.html').then(function (hit2) {
            if (hit2) return hit2;
            return cache.match('./');
          });
        }).then(function (cached) {
          if (cached) {
            event.waitUntil(backgroundRefresh(cache, req, true));
            return cached;
          }
          return fetchWithTimeout(req, 8000).then(function (netResp) {
            if (netResp && netResp.ok) {
              cache.put('./', netResp.clone());
              cache.put('./index.html', netResp.clone());
            }
            return netResp;
          });
        });
      })
    );
    return;
  }

  /* 静态资源（manifest、图标等）：Cache-First + 后台更新 */
  event.respondWith(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.match(req, { ignoreSearch: true }).then(function (cached) {
        if (cached) {
          event.waitUntil(backgroundRefresh(cache, req, false));
          return cached;
        }
        return fetchWithTimeout(req, 6000).then(function (netResp) {
          if (netResp && netResp.ok) {
            cache.put(req, netResp.clone());
          }
          return netResp;
        }).catch(function () {
          return new Response('', { status: 504 });
        });
      });
    })
  );
});

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
