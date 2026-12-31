const APP_CACHE = 'zirnegar-app-v11';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/fonts/Vazirmatn-Regular.woff2',
  '/fonts/Vazirmatn-Medium.woff2',
  '/fonts/Vazirmatn-Bold.woff2',
  '/fonts/Vazirmatn-ExtraBold.woff2',
  '/fonts/Lalezar-Regular.woff2',
  '/fonts/Sahel-Bold.woff2',
  '/fonts/BalooBhaijaan2-Bold.woff2',
  '/fonts/NotoNaskhArabic-Bold.woff2',
  '/fonts/Kufam-Bold.woff2',
  '/fonts/Amiri-Bold.woff2',
  '/wasm/tinyasr.wasm',
  '/wasm/tinyasr-relaxed.wasm',
  '/wasm/tinyasr-mt.wasm',
  '/wasm/tinyasr-mt-relaxed.wasm',
  '/wasm-translate/tinytranslate.wasm',
  '/wasm-translate/tinytranslate-relaxed.wasm',
  '/wasm-translate/tinytranslate-mt.wasm',
  '/wasm-translate/tinytranslate-mt-relaxed.wasm',
];

function withIsolation(response) {
  const headers = new Headers(response.headers);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(APP_CACHE)
      .then((cache) => Promise.allSettled(STATIC_ASSETS.map((u) => cache.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('zirnegar-app-') && k !== APP_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  if (url.origin === self.location.origin && url.pathname === '/share-target' && req.method === 'POST') {
    event.respondWith(
      (async () => {
        try {
          const form = await req.formData();
          const files = form.getAll('media').filter((f) => f && typeof f !== 'string');
          const shareCache = await caches.open('zirnegar-share-v1');
          const meta = [];
          for (let i = 0; i < files.length; i++) {
            const f = files[i];
            const key = `/__shared_media/${Date.now()}_${i}`;
            await shareCache.put(key, new Response(f, { headers: { 'Content-Type': f.type || 'application/octet-stream' } }));
            meta.push({ key, name: f.name || `shared_${i}`, type: f.type || '' });
          }
          await shareCache.put('/__shared_meta', new Response(JSON.stringify(meta), { headers: { 'Content-Type': 'application/json' } }));
        } catch {
          // ignore
        }
        return Response.redirect('/?shared=1', 303);
      })()
    );
    return;
  }

  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/models/') || url.pathname.startsWith('/translate-models/') || url.pathname.startsWith('/cdn-models/')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(APP_CACHE).then((c) => c.put('/index.html', copy));
          return withIsolation(res);
        })
        .catch(async () => {
          const cached = (await caches.match('/index.html')) || (await caches.match('/'));
          return cached ? withIsolation(cached) : new Response('Offline', { status: 503 });
        })
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return withIsolation(cached);
      return fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(APP_CACHE).then((c) => c.put(req, copy));
        }
        return withIsolation(res);
      });
    })
  );
});
