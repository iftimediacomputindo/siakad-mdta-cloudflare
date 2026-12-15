const CACHE_NAME = 'siakad-mdta-static-' + '__APP_VERSION__';
const APP_SHELL = ['__APP_SHELL__'];
const VERSIONED_ASSET = /^\/assets\/[a-z0-9-]+\.[a-f0-9]{16}\.(?:css|js|woff2)$/;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith('siakad-mdta-') && key !== CACHE_NAME).map((key) => caches.delete(key)));
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable().catch(() => {});
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate' && ['/', '/index.html'].includes(url.pathname)) {
    event.respondWith((async () => {
      try {
        return (await event.preloadResponse) || await fetch(request);
      } catch {
        return (await (await caches.open(CACHE_NAME)).match('/index.html')) || Response.error();
      }
    })());
    return;
  }

  if (!VERSIONED_ASSET.test(url.pathname) && !APP_SHELL.includes(url.pathname)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = VERSIONED_ASSET.test(url.pathname) && await cache.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (VERSIONED_ASSET.test(url.pathname) && response.ok && response.type === 'basic') {
        await cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    } catch {
      return (await cache.match(request)) || Response.error();
    }
  })());
});
