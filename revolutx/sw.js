const CACHE = "revolutx-studio-shell-v9";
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
  "./art/emblem-studio.webp",
  "./art/emblem.svg",
  "./profile.css",
  "./google-access.html",
  "./js/google-access.js",
  "./js/profile.js",
  "./js/profile-options.js",
  "./js/preferences.js",
  "./js/intro.js",
  "./js/hosting.js",
  "./js/service-config.js",
  "./js/plan-catalog.js",
  "./js/plans.js",
  "./plans.css",
  "./js/research.js",
  "./js/studio-tools.js",

  "./js/rich-text.js",
  "./vendor/markdown-it.min.js",
  "./intro.css",
  "./preferences.css",
  "./icon.svg?v=2",
  "./icon-192.png?v=2",
  "./icon-512.png?v=2",
  "./art/writing.webp",
  "./art/code.webp",
  "./art/analysis.webp",
  "./js/app.js",
  "./js/icons.js",
  "./js/catalog.js",
  "./js/store.js",
  "./js/engine.js",
  "./js/chat-memory.js",
  "./js/reveal.js",
  "./js/regions.js",
  "./js/native-ui.js",
  "./chat.css",
];
self.addEventListener("install", (event) =>
  event.waitUntil(
    caches
      .open(key)
      .then((cache) =>
        cache.addAll(
          files.map((file) => new Request(file, { cache: "reload" })),
        ),
      )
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
    url.pathname.startsWith("/api/") ||
    url.origin !== self.location.origin ||
    !url.pathname.startsWith(prefix)
  )
    return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(key);
      if (
        req.mode === "navigate" &&
        (url.pathname === prefix || url.pathname === prefix + "index.html")
      ) {
        const shell = await cache.match(
          new URL("./index.html", self.location.href),
        );
        if (shell) return shell;
      }
      if (
        files.some(
          (file) => new URL(file, self.location.href).href === url.href,
        )
      ) {
        const shellAsset = await cache.match(req);
        if (shellAsset) return shellAsset;
      }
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
