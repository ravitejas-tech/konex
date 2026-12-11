const SHELL = 'konex-shell-v2'
const ASSETS = 'konex-assets-v1'

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL)
      .then((cache) => cache.addAll(['/', '/site.webmanifest', '/icon-192.png', '/konex-logo.png', '/favicon-32.png']))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== SHELL && key !== ASSETS).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

async function pruneOldBuild(html) {
  const current = new Set(html.match(/\/assets\/[^"'\s>]+/g) ?? [])
  if (current.size === 0) return
  const cache = await caches.open(ASSETS)
  const keys = await cache.keys()
  if (keys.some((request) => current.has(new URL(request.url).pathname))) return
  await Promise.all(keys.map((request) => cache.delete(request)))
}

async function navigate(request) {
  try {
    const response = await fetch(request)
    if (response.ok && (response.headers.get('content-type') ?? '').includes('text/html')) {
      const copy = response.clone()
      const html = await copy.clone().text()
      const shell = await caches.open(SHELL)
      await shell.put('/', copy)
      await pruneOldBuild(html)
    }
    return response
  } catch {
    return (await caches.match('/')) ?? Response.error()
  }
}

async function asset(request) {
  const cached = await caches.match(request)
  if (cached) return cached
  const response = await fetch(request)
  if (response.ok) {
    const cache = await caches.open(ASSETS)
    await cache.put(request, response.clone())
  }
  return response
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/oauth/')) return
  if (request.mode === 'navigate') {
    event.respondWith(navigate(request))
  } else if (url.pathname.startsWith('/assets/')) {
    event.respondWith(asset(request))
  }
})
