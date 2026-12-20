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
  const weight = v => String(v).split(".").reduce((n,x,i)=>n+Number(x)*1000**(2-i),0);
  const fresh = typeof active === "string" && /^\d+\.\d+(?:\.\d+)?$/.test(active) && weight(active) > weight(release);
  if(fresh)window.dispatchEvent(new CustomEvent("rx-release-ready",{detail:{version:active}}));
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
  void register().then(async reg => {
    await inspect();
    if(navigator.serviceWorker.controller && !reg.installing && navigator.onLine) await reg.update();
  }).catch(()=>{});
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - lastCheck > 120000) {
      lastCheck = Date.now();
      void checkUpdate();
    }
  });
}
