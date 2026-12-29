const CACHE = 'despensa-viva-pwa-v2-1-6';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './receipt.js?v=2020', './recipes.js?v=2106', './images/recipes/entrecot-ajo.webp', './images/recipes/ternera-champinones.webp', './images/recipes/pollo-plancha-calabacin.webp', './images/recipes/chuletas-judias.webp', './images/recipes/lomo-champinones.webp', './images/recipes/burger-sin-pan.webp', './images/recipes/albondigas-keto.webp', './images/recipes/calabacines-rellenos.webp', './images/recipes/revuelto-keto.webp', './images/recipes/pollo-caprese.webp', './images/recipes/gambas-ajillo.webp', './images/recipes/berenjena-gratinada.webp', './images/recipes/ensalada-keto-pollo.webp', './images/recipes/pavo-plancha-champinones.webp'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('despensa-viva-pwa-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then(response => {
      if (response.ok) { const copy = response.clone(); event.waitUntil(caches.open(CACHE).then(cache => cache.put('./index.html', copy))); }
      return response;
    }).catch(() => caches.match('./index.html')));
    return;
  }
  event.respondWith(caches.match(request).then(hit => hit || fetch(request)));
});
