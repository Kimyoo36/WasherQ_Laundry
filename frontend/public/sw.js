/* WasherQ Laundry — service worker.
   Strategy:
   - Navigations (index.html): network-first, cached fallback when offline.
   - /assets/* (content-hashed): cache-first, immutable.
   - /api/*: network only, never cached (live status + auth).
   - Django /admin/ and /static/: never touched by this worker.
   After a deploy the fresh index.html immediately wins, so hashed asset
   references stay valid — no manual cache-version bumping needed. */

const CACHE = 'ukm-laundry-v3';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(['/manifest.webmanifest', '/icons/icon-192.png']))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin/')
      || url.pathname.startsWith('/static/') || url.pathname.startsWith('/media/')) return;

  // SPA navigation: network-first, offline fallback to cached shell
  if (event.request.mode === 'navigate' || event.request.destination === 'document') {
    event.respondWith(
      fetch(event.request).then((resp) => {
        const copy = resp.clone();
        caches.open(CACHE).then((c) => c.put('/index.html', copy));
        return resp;
      }).catch(() => caches.match('/index.html').then((c) => c ||
        new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } })))
    );
    return;
  }

  // hashed build assets: cache-first
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(event.request).then((cached) => cached || fetch(event.request).then((resp) => {
        const copy = resp.clone();
        caches.open(CACHE).then((c) => c.put(event.request, copy));
        return resp;
      }))
    );
    return;
  }

  // everything else (icons, manifest, poster): stale-while-revalidate
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const fresh = fetch(event.request).then((resp) => {
        if (resp.ok) {
          const copy = resp.clone();
          caches.open(CACHE).then((c) => c.put(event.request, copy));
        }
        return resp;
      }).catch(() => cached);
      return cached || fresh;
    })
  );
});

/* Web push (Firebase Cloud Messaging delivers via this handler in production) */
self.addEventListener('push', (event) => {
  let data = { title: 'WasherQ Laundry' };
  if (event.data) {
    try { data = event.data.json(); }
    catch { try { data.body = event.data.text(); } catch { /* empty payload */ } }
  }
  event.waitUntil(self.registration.showNotification(data.title || 'WasherQ Laundry', {
    body: data.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: data.tag,
    data: { url: data.url || '/student/status' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then((list) => {
      const url = event.notification.data?.url || '/student/status';
      for (const client of list) {
        if (client.url.includes(url) && 'focus' in client) return client.focus();
      }
      return self.clients.openWindow(url);
    })
  );
});
