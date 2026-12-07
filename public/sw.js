// Self-destroying service worker.
//
// This app does not use a service worker, but some browsers still run an old
// one (registered by an earlier build) that serves a stale cached copy of the
// site. Browsers periodically re-download /sw.js to check for updates; this
// version takes over, clears every cache, unregisters itself and reloads open
// tabs so they get the live site. Safe to keep: it does nothing for browsers
// that never had a service worker.
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
    await self.registration.unregister();
    const tabs = await self.clients.matchAll({ type: 'window' });
    tabs.forEach((tab) => tab.navigate(tab.url));
  })());
});
