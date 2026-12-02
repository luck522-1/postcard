const version = 'polaroid-2026-12-02-duplex-4'
const paths = ["assets/index-duplex-5096b009.js","assets/index-BZOwHzFu.css","assets/polaroid.css","assets/hand-a.woff2","assets/hand-b.woff2","assets/polaroid.js","icon-192.png","icon-512.png","icon-maskable-512.png","index.html","manifest.webmanifest"]
const scope = self.registration.scope
const prefix = 'postcards:' + scope + ':'
const cacheName = prefix + version
const urls = new Set(paths.map(path => new URL(path, scope).href))

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName)
    await cache.addAll([...urls].map(url => new Request(url, { cache: 'reload' })))
  })())
})

self.addEventListener('message', event => {
  if (event.data === 'SKIP_WAITING') event.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  const root = new URL(scope)
  const isAppPage = request.mode === 'navigate' && url.origin === root.origin
    && (url.pathname === root.pathname || url.pathname === root.pathname + 'index.html')
  if (!isAppPage && !urls.has(request.url)) return
  const key = isAppPage ? new URL('index.html', scope).href : request.url
  event.respondWith((async () => {
    const cache = await caches.open(cacheName)
    return (await cache.match(key)) || fetch(request)
  })())
})

