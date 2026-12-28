// Nur aktiv, wenn der Offline-Modus in der App eingeschaltet wurde.
const LAGER = 'ltb-regal-1';
const DATEIEN = ['./', 'index.html', 'style.css?v=1', 'app.js?v=1', 'katalog.json', 'manifest.webmanifest', 'icon-180.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(LAGER).then(c => c.addAll(DATEIEN))); });
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== LAGER) await caches.delete(k);
  await self.clients.claim();
})()));
// Erst Netz (immer aktuell), sonst Lager. Nach 4 Sekunden ohne Antwort wird das Lager verwendet.
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(LAGER);
    const alt = await c.match(r, { ignoreSearch: r.mode === 'navigate' });
    const netz = fetch(r).then(a => { if (a.ok) c.put(r, a.clone()); return a; });
    if (!alt) return netz;
    return Promise.race([netz.catch(() => alt), new Promise(f => setTimeout(() => f(alt), 4000))]);
  })());
});
