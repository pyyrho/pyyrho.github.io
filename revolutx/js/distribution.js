// One public Android release track. The descriptor supplies no arbitrary links.
const host = "https://pyyrho.github.io/revolutx/";
export const buildCode = 12007;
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
const mirror = "https://raw.githubusercontent.com/pyyrho/pyyrho.github.io/main/revolutx/";
export const backupUrl = version => mirror + "downloads/" + androidName(version);
async function readRelease() {
  try {
    return await releaseFrom(host);
  } catch {
    return releaseFrom(mirror);
  }
}
async function releaseFrom(origin) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7500);
  try {
    const response = await fetch(
      origin + "android-release.json?check=" + Date.now(),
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

// Keep the user on the visible page while the file is being transferred.
// Only a verified Blob can reach the Save link. Never follow a URL from JSON.
export async function fetchPackage(info, signal, report = () => {}) {
  const version = info.version;
  if (!/^[1-9]\d{0,3}\.\d{1,3}(?:\.\d{1,3})?$/.test(version) ||
      !Number.isSafeInteger(info.bytes) || info.bytes < 10000 || info.bytes > 32000000 ||
      !/^[0-9a-f]{64}$/.test(info.digest)) throw Error("metadata");
  if (!globalThis.crypto?.subtle) throw Error("crypto");
  for (const [i,url] of [androidUrl(version), backupUrl(version)].entries()) {
    if (signal.aborted) throw Error("cancel");
    const controller = new AbortController();
    const stop = () => controller.abort();
    signal.addEventListener("abort", stop, {once:true});
    let timeout = setTimeout(stop, 12000);
    const limit = setTimeout(stop, 75000);
    let reader;
    try {
      report(i, 0);
      const response = await fetch(url, {
        credentials:"omit", redirect:"error", cache:"no-store",
        referrerPolicy:"no-referrer", signal:controller.signal,
      });
      if (!response.ok || !response.body ||
          Number(response.headers.get("content-length")) > info.bytes)
        throw Error("response");
      const file = new Uint8Array(info.bytes);
      let offset = 0;
      reader = response.body.getReader();
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        const next = offset + part.value.length;
        if (next > file.length) throw Error("size");
        file.set(part.value, offset);
        offset = next;
        clearTimeout(timeout);
        timeout = setTimeout(stop, 12000);
        report(i, offset);
      }
      if (offset !== file.length) throw Error("size");
      const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", file));
      if (Array.from(hash, n => n.toString(16).padStart(2,"0")).join("") !== info.digest)
        throw Error("digest");
      if (controller.signal.aborted || signal.aborted) throw Error("cancel");
      return new Blob([file], {type:"application/vnd.android.package-archive"});
    } catch (error) {
      controller.abort();
      if (reader) void reader.cancel().catch(()=>{});
      if (signal.aborted || i === 1) throw error;
    } finally {
      clearTimeout(timeout); clearTimeout(limit);
      signal.removeEventListener("abort", stop);
    }
  }
}

export function packageControls() {
  return '<section class="rx-download"><button type="button" class="primary" data-transfer>Baixar e verificar APK</button>'+
    '<a hidden class="primary" data-save>Salvar APK</a>'+
    '<progress hidden value="0" max="100" aria-label="Progresso do download"></progress>'+
    '<p class="help" role="status" data-status></p></section>';
}
export function mountPackage(root, info) {
  const start = root.querySelector("[data-transfer]");
  const save = root.querySelector("[data-save]");
  const progress = root.querySelector("progress");
  const status = root.querySelector("[data-status]");
  let current, objectUrl, disposed = false;
  function cleanup() {
    if (disposed) return;
    disposed=true;
    current?.abort();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    window.removeEventListener("pagehide", leave);
    dialog?.removeEventListener("close",cleanup);
  }
  const dialog = root.closest("dialog");
  function leave(e){ if(!e.persisted) cleanup(); }
  dialog?.addEventListener("close",cleanup,{once:true});
  window.addEventListener("pagehide",leave);
  start.onclick = async () => {
    if (current) { current.abort(); return; }
    const request = current = new AbortController();
    start.textContent = "Cancelar";
    progress.hidden = false;
    progress.value = 0;
    let previous = "";
    try {
      const blob = await fetchPackage(info,request.signal,(i,size) => {
        if(!root.isConnected) { request.abort();return; }
        const pc = Math.floor(100*size/info.bytes);
        if (previous === i+"-"+pc) return;
        previous=i+"-"+pc;
        progress.value=pc;
        status.textContent = pc===100 ? "Conferindo o arquivo…" :
          (i ? "Baixando pela segunda conexão" : "Baixando") + " · " + pc + "%";
      });
      if(disposed||!root.isConnected||request.signal.aborted)return;
      objectUrl = URL.createObjectURL(blob);
      save.download = androidName(info.version);
      save.href = objectUrl;
      save.textContent = "Salvar " + save.download;
      save.hidden = false;
      start.hidden = true;
      status.textContent = "Arquivo verificado. Toque em Salvar para guardá-lo em Downloads.";
      save.focus({preventScroll:true});
    } catch (error) {
      status.textContent=request.signal.aborted ? "Download cancelado." :
        ["size","digest","metadata"].includes(error.message) ?
        "O arquivo não passou na verificação. Nada foi salvo. Tente de novo em alguns minutos." :
        "Não foi possível baixar e verificar. Confira a conexão ou tente em outro navegador.";
      start.textContent = "Tentar novamente";
    } finally {
      current = null;
      progress.hidden = true;
    }
  };
  save.onclick=()=>{
    status.textContent="Procure "+save.download+" em Downloads. Abra o arquivo e toque em Atualizar ou Instalar.";
  };
  return cleanup;
}
