const CACHE_NAME = "kalap-shell-v2.4.2";
const CORE_SHELL = ["./", "./index.html", "./manifest.webmanifest"];
const OPTIONAL_ASSETS = ["./icons/kalap-192.png", "./icons/kalap-512.png", "./icons/kalap-icon.svg"];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(async cache => {
    await cache.addAll(CORE_SHELL);
    // Ikon boleh berasal dari repository Hosting yang sudah ada. Kegagalan
    // satu aset opsional tidak boleh menggagalkan aktivasi shell aplikasi.
    await Promise.all(OPTIONAL_ASSETS.map(asset => cache.add(asset).catch(() => null)));
  }).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key.startsWith("kalap-shell-") && key !== CACHE_NAME).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(fetch(request).then(response => {
    if (response && response.ok) {
      const copy = response.clone();
      caches.open(CACHE_NAME).then(cache => cache.put(request, copy)).catch(() => {});
    }
    return response;
  }).catch(() => caches.match(request).then(cached => cached || caches.match("./index.html"))));
});
