// Keeps the app itself available offline: files of this site are fetched from the network when possible
// and from the last saved copy otherwise. Requests to GitHub are never touched.
const CACHE = 'blocknotes-v1'
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin) return
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)) }
        return r
      })
      .catch(() => caches.match(e.request, { ignoreSearch: url.pathname.endsWith('/') }).then((r) => r ?? Response.error())),
  )
})
