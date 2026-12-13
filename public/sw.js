const CACHE = 'hapanel-v3'
const scope = new URL(self.registration.scope)
const files = new Set(['', 'index.html', 'manifest.json', 'icon-192.svg', 'icon-512.svg', 'apartment-blueprint.png'])

async function serve(request) {
  const cache = await caches.open(CACHE)
  try {
    const response = await fetch(request, { cache: 'no-store' })
    if (response.ok) {
      await cache.put(request, response.clone()).catch(() => {})
    }
    return response
  } catch {
    return (await cache.match(request)) || Response.error()
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) =>
    Promise.all(keys.filter((key) => /^hapanel-v\d+$/.test(key) && key !== CACHE).map((key) => caches.delete(key)))
  ).then(() => self.clients.claim()))
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || request.headers.has('Authorization') ||
    url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return
  const path = url.pathname.slice(scope.pathname.length)
  if (files.has(path) || path.startsWith('assets/')) event.respondWith(serve(request))
})
