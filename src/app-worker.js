const cacheName = 'miu-queue-offline-__BUILD_REVISION__';
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(async cache => {
    await cache.add(new Request('/offline.html', { cache: 'reload' }));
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
  if (event.request.mode !== 'navigate' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(fetch(event.request).catch(() => caches.match('/offline.html')));
});
