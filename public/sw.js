// Lie-Down Work Mode — push service worker (v0.5.0).
//
// Tiny by design: receive a push, draw a notification, route a tap back into the PWA.
// No offline cache, no fetch interception. Web Push on iOS only fires for a registered
// service worker that the page has already subscribed to via pushManager.subscribe(),
// after the site is added to the Home Screen — see the registration call in index.html.

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  // Payload is a JSON object emitted by src/push.mjs:
  //   { title, body, tag, url, sessionId }
  // A missing payload still fires a generic notification — that path matters for the
  // smoke test where the push service drops a payload-less wake-up.
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { try { data = { body: event.data.text() }; } catch {} }
  const title = data.title || 'Lie-Down Work Mode';
  const opts = {
    body: data.body || 'A session needs your attention',
    tag: data.tag || 'liedown',
    // renotify lets a *new* prompt for the same session bump the existing card; a
    // poll-driven duplicate (same fingerprint) is already squelched server-side.
    renotify: true,
    requireInteraction: false,
    badge: '/icon.svg',
    icon:  '/icon.svg',
    data: { url: data.url || '/', sessionId: data.sessionId || null },
  };
  event.waitUntil(self.registration.showNotification(title, opts));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Prefer focusing an existing tab over opening a new one — opening from a notif on
    // iOS will already focus the PWA window; on Android Chrome that has to be done by us.
    for (const c of all) {
      try { await c.focus(); return; } catch {}
    }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});
