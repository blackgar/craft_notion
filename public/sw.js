// Keeps the app itself available offline: files of this site are fetched from the network when possible
// and from the last saved copy otherwise. Requests to GitHub are never touched.
const CACHE = 'craftnotion-v1'
self.addEventListener('install', () => self.skipWaiting())
// Copies saved under an earlier name are dropped so an old page is never served in place of the current one.
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
))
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
