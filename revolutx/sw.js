// Precache a consistent release. Never replace a running document or clear
// account data. A new controller serves the next navigation immediately.
const release = "13.11";
const base = new URL("./", self.location.href);
const key = "revolutx-studio-shell-v" + release + "-access1@" + base.pathname;
const page = (path) => new URL(path, base);
const optional = [
  "vendor/pptxgen.js",
  "vendor/skulpt.min.js",
  "vendor/skulpt-stdlib.js",
  "art/emblem-studio.webp",
  "icon.svg",
  "icon-192.png",
  "icon-512.png",
  "art/emblem.svg",
  "art/notification-badge.png",
  "art/writing.webp",
  "art/code.webp",
  "art/analysis.webp",
  ...["workshop","manager","extract","mods","github","terminal"].map(id => "art/guides/"+id+".svg"),
  "fonts/manrope.woff2",
  "fonts/inter.woff2",
  "google-access.html",
  "privacidade.html",
  "termos.html",
  "excluir-conta.html",
  "legal.css",
  "js/google-access.js",
  "manifest.webmanifest",
];
const core = [
  "index.html",
  "style.css",
  "projects.css",
  "workspace.css",
  "computer.css",
  "interactions.css",
  "studio.css",
  "visuals.css",
  "companion-rig.css",
  "preferences.css",
  "chat.css",
  "plans.css",
  "profile.css",
  "intro.css",
  "vendor/markdown-it.min.js",
  "vendor/katex/katex.min.js",
  "vendor/katex/katex.min.css",
  ..."AMS-Regular Caligraphic-Bold Caligraphic-Regular Fraktur-Bold Fraktur-Regular Main-Bold Main-BoldItalic Main-Italic Main-Regular Math-BoldItalic Math-Italic SansSerif-Bold SansSerif-Italic SansSerif-Regular Script-Regular Size1-Regular Size2-Regular Size3-Regular Size4-Regular Typewriter-Regular"
    .split(" ")
    .map((face) => "vendor/katex/fonts/KaTeX_" + face + ".woff2"),
  ..."app catalog answer-visuals navigation thread-title adaptive visual-kit plots response-tools explore land computer terminal pets project-intent release-banner workspace file-editor project-progress gestures projects creative lab workbench project-files project-sandbox zip account-security attachments viewer lettering visual activity chat-memory engine evidence greeting hosting icons intro math mobile temporary passkeys native-ui plan-catalog plans plan-art preferences profile profile-options regions research response-options reveal rich-text sources sculpture service-config store studio-tools distribution updates"
    .split(" ")
    .map((name) => "js/" + name + ".js"),
];
// Mascot finishes are cached only when first displayed. Other accounts
// and the launch screen never need to load unused finishes.
const companionSheets = new Set(["silver","caramel","mint","sky","violet","rose","bronze","graphite"]
  .flatMap(name => ["","-rig"]
    .map(id => "art/companions/"+name+id+".webp")));
const known = new Set([...core, ...optional]);
async function precache() {
  const cache = await caches.open(key);
  async function put(path) {
    // Both hosts serve the directory URL. The Worker redirects index.html,
    // which would otherwise fail the entire offline installation.
    const uri = page(path === "index.html" ? "./" : path);
    uri.searchParams.set("rx", release);
    const html = path.endsWith(".html") && path !== "index.html";
    let response = await fetch(uri, {
      cache: "no-store",
      redirect: html ? "manual" : "error",
    });
    if (html && response.type === "opaqueredirect") {
      // Try only the corresponding same-origin path, never a redirect target.
      uri.pathname = uri.pathname.slice(0, -5);
      response = await fetch(uri, { cache: "no-store", redirect: "error" });
    }
    const type = response.headers.get("Content-Type") || "";
    if (!response.ok || (type.includes("text/html") && !path.endsWith(".html")))
      throw Error(path);
    if (
      path === "index.html" &&
      !(await response.clone().text()).includes(
        'name="rx-release" content="' + release + '"',
      )
    )
      throw Error("Inconsistent release");
    await cache.put(page(path), response);
  }
  await put("index.html");
  // A missing decorative asset can't prevent a security or interface update.
  const queue = core.slice(1);
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (queue.length) await put(queue.shift());
    }),
  );
  await Promise.allSettled(optional.map(put));
  await self.skipWaiting();
}
self.addEventListener("install", (event) => event.waitUntil(precache()));
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      await self.clients.claim();
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(
            (name) =>
              name.startsWith("revolutx-studio-shell-") &&
              name.endsWith("@" + base.pathname) &&
              name !== key,
          )
          .map((name) => caches.delete(name)),
      );
    })(),
  ),
);
self.addEventListener("message", (event) => {
  if (event.data === "rx-version") event.ports[0]?.postMessage(release);
});
self.addEventListener("fetch", (event) => {
  const request = event.request,
    url = new URL(request.url);
  if (
    request.method !== "GET" ||
    url.origin !== base.origin ||
    !url.pathname.startsWith(base.pathname) ||
    request.headers.has("Authorization")
  )
    return;
  let path = url.pathname.slice(base.pathname.length) || "index.html";
  if (known.has(path + ".html")) path += ".html";
  if (companionSheets.has(path) && url.searchParams.get("rx") === release) {
    event.respondWith((async () => {
      const cached = await caches.match(page(path), {cacheName:key}).catch(()=>null);
      if(cached)return cached;
      const response = await fetch(request);
      if(response.ok && response.headers.get("content-type")?.startsWith("image/webp")){
        const copy=response.clone();
        try { await (await caches.open(key)).put(page(path),copy); } catch {}
      }
      return response;
    })());
    return;
  }
  if (!known.has(path)) return;
  // An earlier tab can finish loading its own revision without mixing modules.
  if (url.searchParams.has("rx") && url.searchParams.get("rx") !== release)
    return;
  event.respondWith(
    (async () => {
      const cached = await caches.match(page(path), { cacheName: key });
      return cached || fetch(request);
    })(),
  );
});

self.addEventListener("push",event=>{
  // The server sends only a version signal. Never render network input.
  event.waitUntil(self.registration.showNotification("RevolutX · Atualização disponível",{
    body:"Há uma nova versão. Abra o RevolutX para conferir.",
    icon:page("icon-192.png").href, tag:"rx-update",renotify:false,data:{release:true}
  }));
});
self.addEventListener("notificationclick", (event) => {
  const thread = event.notification.data?.thread;
  event.notification.close();
  if (event.notification.data?.release === true) {
    event.waitUntil((async()=>{
      const windows=await self.clients.matchAll({type:"window",includeUncontrolled:true});
      const current=windows.find(c=>new URL(c.url).pathname===base.pathname);
      if(!current)return self.clients.openWindow(base.href);
      await current.focus();
      current.postMessage({type:"rx-update"});
    })());
    return;
  }
  if (!/^[a-f0-9-]{36}$/i.test(thread)) return;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const target = page("#chat/" + thread);
      const client =
        windows.find((c) => c.url === target.href) ||
        windows.find((c) => {
          const u = new URL(c.url);
          return (
            u.origin === base.origin &&
            [base.pathname, page("index.html").pathname].includes(u.pathname)
          );
        });
      if (!client) return self.clients.openWindow(target.href);
      await client.focus();
      client.postMessage({ type: "rx-open-reply", thread });
    })(),
  );
});
