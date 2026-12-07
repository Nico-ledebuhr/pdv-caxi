const VERSAO = '1.0.6';
const CACHE = 'pdv-caxi-v' + VERSAO;
const ARQUIVOS = ['./', 'index.html', 'style.css?v=' + VERSAO, 'app.js?v=' + VERSAO, 'apps-script.gs', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.all(ARQUIVOS.map((u) => fetch(u, { cache: 'no-store' }).then((r) => (r.ok ? c.put(u, r) : null)))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Com internet: sempre busca a versão mais nova (sem o cache de 10 min do navegador).
// Sem internet: usa a cópia guardada.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(url.href, { cache: 'no-store' })
      .then((r) => {
        if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copia)); }
        return r;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match(e.request, { ignoreSearch: true }))
        .then((r) => r || (e.request.mode === 'navigate' ? caches.match('index.html') : undefined)))
  );
});
