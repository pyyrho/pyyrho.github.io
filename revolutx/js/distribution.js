// One public Android release track. The descriptor supplies no arbitrary links.
const host = "https://pyyrho.github.io/revolutx/";
export const buildCode = 12005;
export function platform(nav) {
  const ua = nav.userAgent || "";
  const os = nav.userAgentData?.platform || nav.platform || "";
  if (/iP(ad|hone|od)/i.test(ua) || (/Mac/i.test(os) && nav.maxTouchPoints > 1))
    return "ios";
  if (/Android/i.test(os + " " + ua)) return "android";
  if (/Mac/i.test(os) && /Safari/.test(ua) && !/(Chrome|Edg|OPR)\//.test(ua))
    return "mac";
  return "desktop";
}
export const androidName = (version) => "Revolutx-" + version + ".apk";
export const androidUrl = (version) =>
  host + "downloads/" + androidName(version);
export function validateRelease(data) {
  if (
    data?.applicationId !== "app.revolutx.android" ||
    typeof data.versionName !== "string" ||
    !/^[1-9]\d{0,3}\.\d{1,3}(?:\.\d{1,3})?$/.test(data.versionName) ||
    !Number.isSafeInteger(data.versionCode) ||
    data.versionCode < 1 ||
    data.versionCode > 2100000000 ||
    !Number.isInteger(data.minSdk) ||
    data.minSdk < 26 ||
    !Number.isSafeInteger(data.bytes) ||
    data.bytes < 10000 ||
    data.bytes > 150000000 ||
    typeof data.sha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(data.sha256)
  )
    throw Error("Versão inválida");
  return {
    version: data.versionName,
    code: data.versionCode,
    minSdk: data.minSdk,
    bytes: data.bytes,
    digest: data.sha256,
  };
}

let pending;
export function androidRelease() {
  if (!pending)
    pending = readRelease().finally(() => {
      pending = null;
    });
  return pending;
}
async function readRelease() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(
      host + "android-release.json?check=" + Date.now(),
      {
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "error",
        signal: controller.signal,
      },
    );
    if (!response.ok || Number(response.headers.get("content-length")) > 4096)
      throw Error("Não foi possível conferir o APK.");
    const body = await response.text();
    if (body.length > 4096) throw Error("Versão inválida");
    const item = validateRelease(JSON.parse(body));
    if (window.RxAndroid)
      document.documentElement.toggleAttribute(
        "data-new-release",
        item.code > buildCode,
      );
    if (window.RxAndroid && item.code > buildCode)
      window.dispatchEvent(new CustomEvent("rx-release-ready",{detail:item}));
    return item;
  } finally {
    clearTimeout(timer);
  }
}
export function watchAndroidRelease() {
  let last = 0;
  function check() {
    if (document.hidden || !navigator.onLine || Date.now() - last < 120000)
      return;
    last = Date.now();
    void androidRelease().catch(() => {
      last = 0;
    });
  }
  document.addEventListener("visibilitychange", check);
  window.addEventListener("online", check);
  window.addEventListener("pageshow", check);
  setTimeout(check, 300);
}
