/* GariFix service worker: always tries the network first so updates show straight away,
   and falls back to the saved copy when the phone is offline. */
const CACHE = 'garifix-v4';
const CORE = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  const u = new URL(req.url);
  if (req.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  e.respondWith(
    (req.mode === 'navigate' || /\.(html|json|webmanifest)$|\/$/.test(u.pathname) ? fetch(req.url, { cache: 'no-store', credentials: 'same-origin' }) : fetch(req)).then(res => {
      if (res.redirected && req.mode === 'navigate') return Response.redirect(res.url, 302);
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then(r => r || caches.match('./index.html')))
  );
});

/* Job alerts: show a phone notification even when GariFix is closed. */
self.addEventListener('push', e => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch (_) { m = { title: 'GariFix', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(m.title || 'GariFix', {
    body: m.body || '', icon: '/icon-192.png', badge: '/icon-192.png', tag: m.tag || undefined, renotify: !!m.tag,
    vibrate: m.alarm ? [400, 150, 400, 150, 400, 150, 800] : [200, 100, 200], requireInteraction: !!m.alarm, silent: false, data: { job: m.job || null }
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const job = e.notification.data && e.notification.data.job;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    for (const c of cs) { if (new URL(c.url).origin === location.origin && 'focus' in c) { c.postMessage({ t: 'openJob', job }); return c.focus(); } }
    return self.clients.openWindow('/' + (job ? '?job=' + encodeURIComponent(job) : ''));
  }));
});
