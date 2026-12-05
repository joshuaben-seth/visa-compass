const worker = self as unknown as ServiceWorkerGlobalScope;
const version = 'visa-compass-shell-BUILD_ID';
declare const __ASSET_PATHS__: string[];
const shell = __ASSET_PATHS__;

worker.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(version)
      .then((cache) => cache.addAll(shell))
      .then(() => worker.skipWaiting()),
  );
});
worker.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('visa-compass-shell-') && key !== version)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => worker.clients.claim()),
  );
});
worker.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== 'GET' ||
    url.origin !== worker.location.origin ||
    !shell.includes(url.pathname)
  )
    return;
  event.respondWith(
    fetch(event.request).catch(
      async () => (await caches.match(url.pathname)) || Response.error(),
    ),
  );
});
