// Service worker: guarda la app y el catálogo en el móvil para usarlos sin conexión.
// - La app (HTML, JS, CSS) y el catálogo se guardan al instalar.
// - Con conexión se pide siempre la versión nueva; sin conexión se usa la guardada.
const CACHE = "gb-catalogo-v4";
const BASE = new URL("./", self.location).pathname;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const core = [BASE, BASE + "catalog.enc", BASE + "manifest.json", BASE + "icon-192.png", BASE + "icon-512.png"];
    await cache.addAll(core);
    // Guarda también los archivos JS/CSS que usa la página
    const html = await (await cache.match(BASE)).text();
    const assets = [...html.matchAll(/(?:src|href)="([^"]+\/assets\/[^"]+)"/g)].map((m) => m[1]);
    await cache.addAll(assets);
    self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    // borra solo cachés viejas de la app; las imágenes ("gb-img-…") se conservan
    for (const k of await caches.keys()) if (k !== CACHE && !k.startsWith("gb-img")) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;

  // Archivos con nombre único (assets/xxx-hash.js): primero lo guardado
  if (url.pathname.includes("/assets/")) {
    event.respondWith((async () => {
      const hit = await caches.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
      return res;
    })());
    return;
  }

  // Página y catálogo: primero la red (para tener lo último), si falla lo guardado
  event.respondWith((async () => {
    const key = req.mode === "navigate" ? BASE : req;
    try {
      const res = await fetch(req);
      if (res.ok) (await caches.open(CACHE)).put(key, res.clone());
      return res;
    } catch {
      const hit = await caches.match(key, { ignoreSearch: true });
      return hit || Response.error();
    }
  })());
});
