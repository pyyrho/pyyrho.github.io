const CACHE = "revolutx-studio-shell-v1";
const prefix = new URL("./", self.location.href).pathname;
const key = CACHE + "@" + prefix;
const files = [
  "./",
  "./index.html",
  "./style.css",
  "./icon.svg",
  "./icon-192.png",
  "./icon-512.png",
  "./manifest.webmanifest",
  "./fonts/manrope.woff2",
  "./art/nucleus.webp",
  "./art/writing.webp",
  "./art/code.webp",
  "./art/analysis.webp",
  "./js/app.js",
  "./js/icons.js",
  "./js/catalog.js",
  "./js/store.js",
  "./js/engine.js",
  "./js/local-model.js",
];
self.addEventListener("install", (event) =>
  event.waitUntil(
    caches
      .open(key)
      .then((cache) => cache.addAll(files))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter(
              (n) =>
                n.startsWith("revolutx-studio-shell-") &&
                n.endsWith("@" + prefix) &&
                n !== key,
            )
            .map((n) => caches.delete(n)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener("fetch", (event) => {
  const req = event.request,
    url = new URL(req.url);
  if (
    req.method !== "GET" ||
    url.origin !== self.location.origin ||
    !url.pathname.startsWith(prefix)
  )
    return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(key);
      try {
        const res = await fetch(req);
        if (res.ok) await cache.put(req, res.clone());
        return res;
      } catch {
        const item = await cache.match(req);
        if (item) return item;
        if (req.mode === "navigate")
          return (
            (await cache.match(new URL("./index.html", self.location.href))) ||
            Response.error()
          );
        return Response.error();
      }
    })(),
  );
});
