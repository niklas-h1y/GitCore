const CACHE_VERSION = "gitcore-pwa-v1";
const APP_SHELL = ["./", "./index.html", "./styles.css", "./app.js", "./pwa.js", "./manifest.webmanifest", "./icon.svg"];
const scopeUrl = new URL(self.registration.scope);
const localUrl = (path) => new URL(path, scopeUrl).href;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_VERSION);
    await Promise.all(APP_SHELL.map(async (path) => {
      try { await cache.add(new Request(localUrl(path), { cache: "reload" })); }
      catch (error) { console.warn("[PWA] Could not precache", path, error); }
    }));
    self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith("gitcore-pwa-") && key !== CACHE_VERSION).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  // Never cache Supabase, GitHub REST API, CDN, or other cross-origin requests.
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(scopeUrl.pathname)) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(CACHE_VERSION);
          cache.put(localUrl("./index.html"), response.clone());
        }
        return response;
      } catch {
        return (await caches.match(localUrl("./index.html"))) || (await caches.match(localUrl("./")));
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_VERSION);
    const cached = await cache.match(request);
    const refresh = fetch(request).then((response) => {
      if (response.ok && response.type === "basic") cache.put(request, response.clone());
      return response;
    });
    if (cached) {
      event.waitUntil(refresh.catch(() => {}));
      return cached;
    }
    try { return await refresh; }
    catch { return new Response("This resource is unavailable offline.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } }); }
  })());
});
