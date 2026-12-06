// Crib's offline cache, generated per build: vite.config.ts fills in VERSION, SHELL and LAZY.
// Everything is cached at install, so a second visit needs no network. Build files are
// content-hashed, so a cached copy is never stale.
const VERSION = '__VERSION__'
const SHELL = __SHELL__
const LAZY = __LAZY__
const CACHE = `crib-${VERSION}`
const SCOPE = new URL(self.registration.scope)

// No skipWaiting: an open tab keeps the worker (and the cache) its chunks came from, so a lazy
// import after a redeploy never asks the server for a file name that no longer exists.
// The shell must cache or the worker does not install; a lazy chunk that fails is fetched on use.
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) =>
  c.addAll(SHELL).then(() => Promise.allSettled(LAZY.map((u) => c.add(u)))))))
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('crib-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()),
))

const put = (key, res) => { if (res.ok) { const copy = res.clone(); void caches.open(CACHE).then((c) => c.put(key, copy)) } return res }

self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return
  // project data from the crib server is live: never answer it from a cache
  if (/^(api|data)\//.test(url.pathname.slice(SCOPE.pathname.length))) return
  if (req.mode === 'navigate') {
    // the page: fresh when online (picks up a new deploy), the cached shell when offline
    e.respondWith(fetch(req).then((r) => put(SCOPE.href, r)).catch(() => caches.match(SCOPE.href, { ignoreVary: true })))
    return
  }
  // ignoreVary: a module script asks with an Origin header the install-time request did not have
  e.respondWith(caches.match(req, { ignoreVary: true }).then((hit) => hit ?? fetch(req).then((r) => put(req, r))))
})
