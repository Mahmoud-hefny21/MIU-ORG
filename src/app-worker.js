const cacheName = 'miu-queue-offline-__BUILD_REVISION__';
const offlineAssets = ['/offline.html', '/brand/miu-logo-color.webp', '/brand/miu-logo-white.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(async cache => {
    await Promise.all(offlineAssets.map(url => cache.add(new Request(url, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  }));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(async keys => {
    await Promise.all(keys.filter(key => key.startsWith('miu-queue-offline-') && key !== cacheName).map(key => caches.delete(key)));
    await self.clients.claim();
  }));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (offlineAssets.includes(url.pathname)) {
    event.respondWith(fetch(event.request).catch(() => caches.match(url.pathname)));
    return;
  }
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request, { cache: 'no-cache' }).catch(() => caches.match('/offline.html')));
});
