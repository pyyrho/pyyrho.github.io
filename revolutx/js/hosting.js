import { workerOrigin, publicGoogleClient } from "./service-config.js";
import { outgoingSearch, requestSignal } from "./research.js";
import { plans } from "./plan-catalog.js";
const local = ["localhost", "127.0.0.1", "[::1]"].includes(
  globalThis.location?.hostname,
);
let backend = local ? location.origin : workerOrigin,
  ready = false,
  billing = false,
  billingApex = false;
export let privateChatReady = false;
let mail = false, loginMail = false;
export const hasLoginMail = () => loginMail;
let catalogReady = false;
let projectReplyReady = false;
export const canRecoverReply = () =>
  projectReplyReady && !!savedSession()?.token;
export async function recoverProjectReply(id) {
  if (!canRecoverReply()) return { state: "unavailable" };
  return (
    await api("project-reply", {
      method: "POST",
      body: { id },
      signal: requestSignal(10000),
    })
  ).json();
}
export let batchSync = false;
export const hasRecoveryMail = () => mail;
let features = {},
  googleId = publicGoogleClient;
export const googleClient = () => googleId;
const sealedKey = "rx-android-session-v1";
let unlocked = null,
  generation = 0;
export function clearSession() {
  ++generation;
  unlocked = null;
  localStorage.removeItem("rx-pending-google");
  localStorage.removeItem(sealedKey);
  localStorage.removeItem("rx-native-account");
}
export async function restoreSession() {
  if (!window.RxAndroid?.unseal) return;
  const payload = localStorage.getItem(sealedKey);
  const ticket = generation;
  try {
    if (payload) {
      const json = await window.RxAndroid.unseal(payload);
      const record = JSON.parse(json);
      if (!record.token || !record.user?.uuid) throw Error();
      if (ticket === generation) unlocked = record;
    } else {
      const previous = JSON.parse(
        localStorage.getItem("rx-native-account") || "null",
      );
      if (previous?.token && previous.user) void saveSession(previous);
    }
  } catch {
    if (ticket === generation) {
      clearSession();
      window.RxAndroid.send("notice", {
        message: "Entre novamente para reabrir sua sessão protegida.",
      });
    }
  }
}
export function savedSession() {
  if (window.RxAndroid?.unseal) return unlocked;
  try {
    return JSON.parse(localStorage.getItem("rx-native-account"));
  } catch {
    return null;
  }
}
export async function enter(action, credentials, onCode) {
  const result = await (
    await api("auth/" + action, { method: "POST", body: credentials })
  ).json();
  await saveSession(result);
  if (result.code) onCode?.(result.code);
  return result.user;
}
export async function saveSession({ token, user }) {
  const raw = JSON.stringify({ token, user });
  if (!window.RxAndroid?.seal) {
    localStorage.setItem("rx-native-account", raw);
    return;
  }
  unlocked = { token, user };
  const ticket = ++generation;
  localStorage.removeItem(sealedKey);
  try {
    const sealed = await window.RxAndroid.seal(raw);
    if (generation === ticket) localStorage.setItem(sealedKey, sealed);
  } catch {
    if (generation === ticket)
      window.RxAndroid.send("notice", {
        message:
          "Sua sessão ficará ativa apenas enquanto o app estiver aberto.",
      });
  } finally {
    if (generation === ticket) localStorage.removeItem("rx-native-account");
  }
}
export async function securityRequest(action, fields = {}) {
  return (
    await api("security", { method: "POST", body: { ...fields, action } })
  ).json();
}
export async function manageKeys(action, fields = {}) {
  return (await api("passkeys", { method: "POST", body: { ...fields, action } })).json();
}
export async function resetRequest(action, fields) {
  return (await api("auth/" + action, { method: "POST", body: fields })).json();
}
export async function testStripe(action, tier) {
  const result = await (
    await api("sandbox", { method: "POST", body: { action, tier } })
  ).json();
  if (action === "status") return result;
  const dest = new URL(result.url);
  if (
    dest.protocol !== "https:" ||
    dest.username ||
    dest.password ||
    dest.host !==
      (action === "checkout" ? "checkout.stripe.com" : "billing.stripe.com")
  )
    throw Error("Não foi possível confirmar o endereço de teste.");
  return dest.href;
}
export async function leave() {
  try {
    await api("auth/logout", {
      method: "POST",
      signal: requestSignal(3500),
    });
  } finally {
    clearSession();
  }
}
export async function releaseAlerts(body){
  return (await api("release-alerts",{method:"POST",body,signal:requestSignal(9000)})).json();
}
export async function syncData(body) {
  return (await api("sync", { method: "POST", body })).json();
}
export async function videoRequest(body) {
  return (await api("video", { method: "POST", body })).json();
}

export const toolReady = (key) => ready && features[key] === true;
export const hasHostedEngine = () => ready;
export const hasPlanBackend = () => Boolean(backend);
export const hasBilling = (tier = "prisma") =>
  tier === "apex" ? billingApex : billing;
export async function lookupNews(query, signal, mode = "web") {
  if (!backend || (mode !== "web" && !catalogReady)) return [];
  const response = await fetch(backend + "/api/lookup", {
    method: "POST",
    credentials: "omit",
    redirect: "error",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, mode }),
  });
  if (!response.ok) return [];
  const { sources, mode: returned } = await response.json();
  if ((returned ?? "web") !== mode) return [];
  return Array.isArray(sources) ? sources : [];
}
export async function discoverWorker() {
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(
    globalThis.location?.hostname,
  );
  const address =
    (local ? location.origin : workerOrigin) ||
    (location.hostname.endsWith(".workers.dev") ? location.origin : "");
  if (!address) return;
  try {
    const url = new URL(address);
    if (
      (url.protocol !== "https:" &&
        !(local && url.origin === location.origin)) ||
      url.username ||
      url.password
    )
      return;
    const res = await fetch(url.origin + "/api/status", {
      cache: "no-store",
      redirect: "error",
      signal: requestSignal(15000),
    });
    if (!res.ok) return;
    const status = await res.json();
    if ([3, 4].includes(status.version) && status.service === "revolutx-ai") {
      privateChatReady = status.temporaryChat === true;
      googleId = status.googleClientId || "";
      features = status.tools || {};
      catalogReady = Number(status.researchVersion) >= 6;
      projectReplyReady = status.projectReply === true;
      backend = url.origin;
      ready = status.ready === true;
      mail = status.recoveryEmail === true;
      loginMail = status.emailLogin === true;
      batchSync = status.securityVersion >= 2;
      billing = status.billing === true;
      billingApex = status.billingApex === true;
    }
  } catch {}
}
async function api(path, { method = "GET", body, blob, mediaId, signal, temporary } = {}) {
  if (!backend)
    throw new Error("O serviço de planos está indisponível neste momento.");
  // Only logout needs an existing session on the authentication routes.
  const token = path.startsWith("auth/") && path!=="auth/logout" ? null : savedSession()?.token;
  const response = await fetch(backend + "/api/" + path, {
    method,
    body: blob || (body ? JSON.stringify(body) : undefined),
    redirect: "error",
    cache: "no-store",
    signal: signal || requestSignal(25000),
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(temporary ? {"X-RX-Temporary":"1"} : {}),
      ...(mediaId ? { "X-Request-Id": mediaId } : {}),
      ...(blob
        ? { "Content-Type": blob.type, "X-Audio-Language": audioLanguage() }
        : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
  });
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}));
    if (
      response.status === 401 &&
      problem.code === "login" &&
      token &&
      !path.startsWith("auth/") &&
      token === savedSession()?.token
    ) {
      clearSession();
      window.dispatchEvent(new Event("rx-session-ended"));
    }
    throw Object.assign(
      new Error(problem.error || "O servidor não conseguiu concluir o pedido."),
      { code: problem.code, usage: problem.usage },
    );
  }
  return response;
}
export async function profileRequest(fields) {
  return (
    await api("profile", fields ? { method: "POST", body: fields } : {})
  ).json();
}
export async function selectOwnerPlan(tier) {
  return (await api("owner-plan", { method: "POST", body: { tier } })).json();
}
export async function accountInfo() {
  return (await api("account")).json();
}
export async function billingLink(action, tier) {
  if (!["checkout", "portal"].includes(action))
    throw new Error("Operação inválida.");
  const { url } = await (
    await api(action, {
      method: "POST",
      body: action === "checkout" ? { tier } : undefined,
    })
  ).json();
  const destination = new URL(url);
  if (
    destination.protocol !== "https:" ||
    !["checkout.stripe.com", "billing.stripe.com"].includes(
      destination.hostname,
    ) ||
    destination.username ||
    destination.password
  )
    throw new Error("O endereço de pagamento não pôde ser confirmado.");
  return destination.href;
}
export function audioLanguage() {
  try {
    return localStorage.getItem("rx-audio-language") === "auto" ? "auto" : "pt";
  } catch {
    return "pt";
  }
}
export async function mediaRequest(
  kind,
  value,
  id,
  signal,
  context = "",
  options = {},
) {
  if (!toolReady(kind))
    throw new Error("Esta ferramenta está indisponível no momento.");
  const opts =
    kind === "audio"
      ? { blob: value }
      : {
          body: {
            prompt: value,
            context,
            ...(options.references?.length
              ? { references: options.references }
              : {}),
            ...(options.overlay ? { overlay: true } : {}),
          },
        };
  try {
    const res = await api(kind, {
      ...opts,
      temporary: options.temporary,
      mediaId: id,
      method: "POST",
      signal: signal || requestSignal(100000),
    });
    return await res.json();
  } catch (e) {
    if (kind === "audio" && e instanceof TypeError)
      throw Error(
        "A conexão caiu durante a transcrição. Confira a internet ou use o ditado pelo navegador.",
      );
    if (kind === "audio" && e.name === "TimeoutError")
      throw Error("A transcrição demorou demais. Tente um áudio mais curto.");
    throw e;
  }
}
export async function hostedReply(
  messages,
  onText,
  signal,
  onModel,
  id,
  options = {},
  onProgress = () => {},
) {
  const response = await api("chat", {
    temporary:options.temporary,
    method: "POST",
    body: {
      messages,
      ...(options.creation ? { creation: true } : {}),
      ...(typeof options.memoryEnabled === "boolean"
        ? { memoryEnabled: options.memoryEnabled }
        : {}),
      ...(options.files?.length ? { files: options.files } : {}),
      id,
      format: options.format,
      effort: options.effort,
      tone: options.tone,
      search: options.temporary ? "off" : outgoingSearch(messages, options.search, options.files),
    },
    signal,
  });
  const tier = response.headers.get("X-Revolutx-Plan");
  onModel(plans[tier]?.name || "RevolutX", tier);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += value || "";
      const lines = buffer.split("\n");
      buffer = lines.pop();
      if (done && buffer) lines.push(buffer);
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") return;
        if (!data) continue;
        const event = JSON.parse(data);
        if (event.status) options.onStage?.(event);
        if (event.status === "searching") onProgress("Pesquisando fontes…");
        if (event.status === "reading") onProgress("Conferindo os resultados…");
        if (Array.isArray(event.sources)) options.onSources?.(event.sources);
        if (event.error) throw new Error(event.error);
        if (event.usage) options.onUsage?.(event.usage);
        if (event.response) onText(event.response);
      }
      if (done)
        throw new Error(
          "A conexão caiu. Tente recuperar a resposta no histórico.",
        );
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
