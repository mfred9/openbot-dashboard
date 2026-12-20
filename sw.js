// Service worker v1.5: shell offline, API nunca em cache.
const CACHE = 'dashboard-scrum-v1.5';
const SHELL = ['/', '/index.html', '/styles.css', '/app.js' , '/manifest.webmanifest', '/card-search.js', '/review-text.js'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // API autenticada: sempre rede, nunca cache.
  if (url.pathname.startsWith('/api/')) return;
  if (event.request.method !== 'GET') return;
  // Navegação: rede primeiro (atualizações sem ficar preso a cache antiga),
  // shell em cache só como fallback offline.
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('/index.html', copy));
          return res;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }
  // Estáticos do shell: cache primeiro, rede atualiza em fundo.
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const network = fetch(event.request).then((res) => {
        if (res.ok && url.origin === self.location.origin) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(event.request, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
