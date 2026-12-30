/* Correm los — service worker (installable app). Safe by design:
 *  - only same-origin GET requests are looked at; everything else goes straight to the network;
 *  - page loads (navigation) always go to the network and are never stored; only when the network fails is the
 *    offline page shown (it holds no user data);
 *  - only hashed build files (/assets/, /static/, /_next/static/) and the app icons (/pwa/) are cached;
 *  - /api, auth, SSO, uploads, downloads and anything else are never intercepted or stored.
 * The version changes with every release of this file, so old caches are deleted on activate. */
const VERSION = 'los-__PWA_VERSION__';
const CACHE = 'correm-los-static-' + VERSION;
const OFFLINE = '/offline.html';
const STATIC = /^\/(assets|static|_next\/static|pwa)\//;
const NEVER = /^\/(api|auth|sso|open|suite|oauth|login|logout|callback|files?|downloads?|uploads?|media|export|socket\.io|ws)(\/|$)/i;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([OFFLINE, '/pwa/icon-192.png'])).catch(() => undefined));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('correm-los-static-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => { if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || NEVER.test(url.pathname)) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match(OFFLINE).then((r) => r || Response.error())));
    return;
  }
  if (!STATIC.test(url.pathname) || url.search) return;
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
    if (res.ok && res.type === 'basic' && !/no-store|private/i.test(res.headers.get('cache-control') || '')) {
      const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy));
    }
    return res;
  })));
});
