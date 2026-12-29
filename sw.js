// Keeps the app on this device, so it opens at once and without internet. FILES and the version are written by tools/make_web.py.
const VERSION = 'cdb702ae0a8b', FILES = ["./", "LICENSES.txt", "app.js", "art.js", "average.bin", "core.js", "icon-180.png", "icon-192.png", "icon-512.png", "kernel.wasm", "manifest.webmanifest", "privacy.html", "search.js", "store.js", "style.css", "texts-de.json", "texts-en.json", "texts-es.json", "texts-fr.json", "texts-it.json", "texts-pt-BR.json", "worker.js"], APP = 'app-' + VERSION, MODEL = 'model-e5-small-46'

self.addEventListener('install', e => e.waitUntil((async () => { const c = await caches.open(APP); await c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))); await self.skipWaiting() })()))
// Other apps on the same address keep their files.
self.addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (/^(app|model)-/.test(k) && k !== APP && k !== MODEL) await caches.delete(k); await self.clients.claim() })()))

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== location.origin) return
  // The search keeps the language model by itself, after it has checked that it is complete.
  if (u.pathname.endsWith('/encoder.bin')) return
  e.respondWith((async () => {
    const c = await caches.open(APP), hit = await c.match(e.request, { ignoreSearch: true }) ?? (e.request.mode === 'navigate' && u.pathname.replace(/index\.html$/, '') === new URL('./', location).pathname ? await c.match('./') : null)
    return hit ?? fetch(e.request)
  })())
})
