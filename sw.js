const scope = self.registration.scope;
const prefix = 'jogua:' + new URL(scope).pathname + ':';
const release = 'v1.0.0-rc6';
const cacheName = prefix + release;
const files = [
  'assets/css/app.css',
  'assets/css/compras.css',
  'assets/css/tokens.css',
  'assets/css/theme.css',
  'assets/fonts/GoogleSans.md',
  'assets/fonts/OFL-GoogleSans.txt',
  'assets/fonts/google-sans-latin-ext-variable.woff2',
  'assets/fonts/google-sans-latin-variable.woff2',
  'assets/img/bolsa.png',
  'assets/img/icon-192.png',
  'assets/img/icon-512.png',
  'assets/img/icons.svg',
  'assets/plantilla-ejemplo.json',
  'index.html',
  'manifest.webmanifest',
  'pages/catalogo.html',
  'pages/comparador.html',
  'pages/descuentos.html',
  'pages/estadisticas.html',
  'pages/historial.html',
  'pages/lista.html',
  'pages/mas.html',
  'pages/topes.html',
  'src/data/backup.js',
  'src/data/catalog.js',
  'src/data/database.js',
  'src/data/defaults.js',
  'src/data/import-template.js',
  'src/data/insights.js',
  'src/data/limits.js',
  'src/data/preferences.js',
  'src/data/purchases.js',
  'src/data/refunds.js',
  'src/data/shopping.js',
  'src/domain/backup.js',
  'src/domain/compare-worker.js',
  'src/domain/insights.js',
  'src/domain/limits.js',
  'src/domain/preferences.js',
  'src/domain/pricing.js',
  'src/domain/purchase.js',
  'src/domain/receipts.js',
  'src/domain/template.js',
  'src/domain/text.js',
  'src/ui/analytics.js',
  'src/ui/app.js',
  'src/ui/benefits.js',
  'src/ui/catalog.js',
  'src/ui/checkout.js',
  'src/ui/common.js',
  'src/ui/dialogs.js',
  'src/ui/compare.js',
  'src/ui/history.js',
  'src/ui/home.js',
  'src/ui/import.js',
  'src/ui/inputs.js',
  'src/ui/limits.js',
  'src/ui/list-groups.js',
  'src/ui/list.js',
  'src/ui/new-list.js',
  'src/ui/settings.js',
  'src/ui/theme-init.js',
  'src/ui/updates.js'
];
const assets = new Set(files.map(path => new URL(path,scope).href));
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll([...assets].map(href => new Request(href,{ cache:'reload' })));
  })());
});
// Only an explicit request from the sole open app window can activate a waiting version.
self.addEventListener('message',event => {
  if (event.data?.type !== 'JOGUA_APPLY_UPDATE' || !event.ports[0] || !event.source?.url?.startsWith(scope)) return;
  event.waitUntil((async () => {
    const clients = (await self.clients.matchAll({type:'window',includeUncontrolled:true})).filter(client => client.url.startsWith(scope));
    if (clients.length !== 1 || clients[0].id !== event.source.id) {
      event.ports[0].postMessage({ok:false,reason:'other-windows'}); return;
    }
    event.ports[0].postMessage({ok:true});
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const key = new URL(request.url);
  key.search = ''; key.hash = '';
  if (key.href === scope) key.pathname += 'index.html';
  if (!assets.has(key.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(key.href);
    if (request.mode === 'navigate') {
      try {
        const response = await fetch(request);
        if (response.ok && (await response.clone().text()).includes('name="jogua-release" content="' + release + '"')) return response;
        if (!cached) return response;
      } catch (error) { if (!cached) throw error; }
    }
    return cached ?? fetch(request);
  })());
});
