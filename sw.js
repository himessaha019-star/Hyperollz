const shellCache = 'hyperol-shell-v1'
const assetCache = 'hyperol-assets-v1'
const iconCache = 'hyperol-icons-v1'
const appIconPath = '/hyperol-logo.png'

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(iconCache)
    await cache.add(appIconPath)
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter((key) => key.startsWith('hyperol-') && key !== shellCache && key !== assetCache && key !== iconCache).map((key) => caches.delete(key)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return

  if (url.pathname === appIconPath) {
    event.respondWith((async () => {
      const cache = await caches.open(iconCache)
      const cached = await cache.match(appIconPath)
      if (cached) return cached
      const response = await fetch(request)
      if (response.ok) await cache.put(appIconPath, response.clone())
      return response
    })())
    return
  }

  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith((async () => {
      const cache = await caches.open(assetCache)
      const cached = await cache.match(request)
      if (cached) return cached
      const response = await fetch(request)
      if (response.ok) await cache.put(request, response.clone())
      return response
    })())
    return
  }

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(shellCache)
      try {
        const response = await fetch(request)
        if (response.ok) {
          await cache.put(request, response.clone())
          if (url.pathname === '/') await cache.put('/', response.clone())
        }
        return response
      } catch {
        return await cache.match(request) || await cache.match('/') || new Response('Hyperol is unavailable offline. Open it while connected once to save the app shell.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        })
      }
    })())
  }
})
