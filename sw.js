const version = 'polaroid-2026-12-04-profile-card-1'
const paths = ["assets/index-duplex-cda71e57.js?v=20261204-mobile-stable","assets/gallery-drag.js","assets/index-BZOwHzFu.css","assets/polaroid.css?v=20261204-mobile-stable","assets/hand-a.woff2","assets/hand-b.woff2","assets/polaroid.js?v=20261204-native-keyboard","assets/friends.css?v=20261204-profile-card","assets/friends.js?v=20261204-profile-card","assets/chat-live.js?v=20261204-chat-profile","assets/chat-api.js?v=20261204-chat-profile","icon-192.png","icon-512.png","icon-maskable-512.png","index.html","manifest.webmanifest"]
const scope = self.registration.scope
const prefix = 'postcards:' + scope + ':'
const cacheName = prefix + version
const urls = new Set(paths.map(path => new URL(path, scope).href))

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName)
    // 带哈希的文件和字体、图标不会变：从旧缓存直接复制，更新时只下载真正变了的几个小文件，弱网也能很快装好
    const old = (await caches.keys()).filter(key => key.startsWith(prefix) && key !== cacheName)
    const fixed = /\/(index-[^/]+|hand-[ab]\.woff2|icon-[^/]+\.png)$/
    await Promise.all([...urls].map(async url => {
      if (fixed.test(url)) {
        for (const key of old) {
          const hit = await (await caches.open(key)).match(url)
          if (hit) return cache.put(url, hit)
        }
      }
      // 生僻字字体较大，网不好时先跳过，之后用到时再存
      const optional = url.endsWith('/hand-b.woff2')
      try {
        const res = await fetch(new Request(url, { cache: 'reload' }))
        if (!res.ok) throw new Error('precache ' + url + ' ' + res.status)
        await cache.put(url, res)
      } catch (error) {
        if (!optional) throw error
      }
    }))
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
    const hit = await cache.match(key)
    if (hit) return hit
    const res = await fetch(request)
    if (res.ok && !isAppPage) event.waitUntil(cache.put(key, res.clone()).catch(() => {}))
    return res
  })())
})

