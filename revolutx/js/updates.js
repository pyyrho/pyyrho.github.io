export const release = document.querySelector(
  'meta[name="rx-release"]',
).content;
let registration,
  lastCheck = 0;
function register() {
  if (!registration)
    registration = navigator.serviceWorker
      .register("./sw.js", { scope: "./", updateViaCache: "none" })
      .catch((e) => {
        registration = null;
        throw e;
      });
  return registration;
}
function version(worker) {
  return new Promise((resolve) => {
    if (!worker) return resolve("");
    const { port1, port2 } = new MessageChannel();
    const timer = setTimeout(() => {
      port1.close();
      resolve("");
    }, 1500);
    port1.onmessage = (e) => {
      clearTimeout(timer);
      port1.close();
      resolve(e.data);
    };
    worker.postMessage("rx-version", [port2]);
  });
}
async function inspect() {
  const active = await version(navigator.serviceWorker.controller);
  const fresh = !!active && active !== release;
  document.documentElement.toggleAttribute("data-new-release", fresh);
  return fresh ? "ready" : active ? "current" : "unknown";
}
export async function checkUpdate() {
  if (!("serviceWorker" in navigator) || !navigator.onLine) return "unknown";
  try {
    const reg = await register();
    await reg.update();
    const next = reg.installing || reg.waiting;
    if (next)
      await new Promise((resolve) => {
        const finish = () => {
          clearTimeout(timer);
          next.removeEventListener("statechange", test);
          resolve();
        };
        const test = () => {
          if (["activated", "redundant"].includes(next.state)) finish();
        };
        const timer = setTimeout(finish, 20000);
        next.addEventListener("statechange", test);
        test();
      });
    if (next && next.state !== "activated") return "unknown";
    return await inspect();
  } catch {
    return "unknown";
  }
}
export function installUpdates() {
  if (window.RxAndroid || !("serviceWorker" in navigator)) return;
  lastCheck = Date.now();
  navigator.serviceWorker.addEventListener("controllerchange", inspect);
  void register()
    .then(inspect)
    .catch(() => {});
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - lastCheck > 600000) {
      lastCheck = Date.now();
      void checkUpdate();
    }
  });
}
