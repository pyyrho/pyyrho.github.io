import { mediaRequest } from "./hosting.js";
import { esc, icon } from "./icons.js";
import {
  searchModes,
  publicSearch,
  searchQuery,
  uniqueSources,
} from "./research.js";
export function sourceList(sources) {
  const rows = uniqueSources(sources || [], 10);
  if (!rows.length) return "";
  return (
    '<details class="source-list"><summary>' +
    icon("library", 16) +
    "Fontes consultadas (" +
    rows.length +
    ")</summary><ol>" +
    rows
      .map(
        (r) =>
          '<li><a href="' +
          esc(r.url) +
          '" target="_blank" rel="noopener noreferrer">' +
          esc(r.title) +
          "</a><small>" +
          esc(
            [
              r.kind,
              r.via,
              r.date
                ? "Publicado: " + r.date
                : "Data de publicação não informada",
              "Consulta: " + r.checkedAt,
            ]
              .filter(Boolean)
              .join(" · "),
          ) +
          "</small>" +
          (r.excerpt
            ? '<p class="source-excerpt">' +
              esc(r.excerpt.slice(0, 240)) +
              (r.excerpt.length > 240 ? "…" : "") +
              "</p>"
            : "") +
          "</li>",
      )
      .join("") +
    "</ol></details>"
  );
}
export function searchSettings(current) {
  return (
    '<p class="help">Na nuvem, a pesquisa automática consulta fontes para perguntas atuais ou acadêmicas. Só os termos da pergunta são enviados aos serviços de busca.</p><div class="option-list">' +
    Object.entries(searchModes)
      .map(
        ([k, v]) =>
          '<button class="option ' +
          (k === current ? "selected" : "") +
          '" data-act="search-mode" data-id="' +
          k +
          '" aria-pressed="' +
          (k === current) +
          '">' +
          icon(k === "academic" ? "library" : "globe") +
          "<span><strong>" +
          v +
          "</strong><small>" +
          {
            auto: "Escolhe pelo assunto da pergunta.",
            academic: "Prioriza literatura e índices especializados.",
            web: "Busca fatos, versões e notícias.",
            community: "Busca experiências publicadas no Reddit.",
            off: "Responde sem consultar a internet.",
          }[k] +
          "</small></span></button>",
      )
      .join("") +
    "</div>"
  );
}
export function researchPage() {
  return '<form id="source-form" class="lookup"><label for="lookup-q">Pesquisar nas fontes</label><input id="lookup-q" name="query" maxlength="300" required placeholder="Ex.: lógica de primeira ordem"><label for="lookup-mode">Tipo de consulta</label><select name="mode" id="lookup-mode"><option value="academic">Literatura acadêmica</option><option value="web">Web e notícias</option></select><button class="primary">Pesquisar</button></form><section id="lookup-results" aria-live="polite"></section>';
}
const directories = [
  ["SEP", "https://plato.stanford.edu/search/searcher.py?query="],
  ["PhilPapers", "https://philpapers.org/s/"],
  ["arXiv", "https://arxiv.org/search/?searchtype=all&query="],
  ["Reddit", "https://www.reddit.com/search/?q="],
  ["Google", "https://www.google.com/search?q="],
];
let pendingLookup;
export async function lookup(form) {
  pendingLookup?.abort();
  const controller = new AbortController();
  pendingLookup = controller;
  const fields = new FormData(form),
    q = searchQuery(fields.get("query") || ""),
    region = document.querySelector("#lookup-results");
  if (!region) return;
  if (!q) {
    region.textContent =
      "Digite somente o assunto da pesquisa, sem credenciais ou dados privados.";
    return;
  }
  const links =
    '<h3>Pesquisar diretamente em outra base</h3><div class="external-sources">' +
    directories
      .map(
        ([n, u]) =>
          '<a class="outline" rel="noopener noreferrer" target="_blank" href="' +
          esc(u + encodeURIComponent(q)) +
          '">' +
          n +
          "</a>",
      )
      .join("") +
    "</div>";
  region.innerHTML = '<p class="researching">Pesquisando fontes…</p>' + links;
  let sources = [];
  try {
    sources = await publicSearch(
      q,
      fields.get("mode"),
      AbortSignal.any([controller.signal, AbortSignal.timeout(8500)]),
    );
  } catch {}
  if (controller.signal.aborted || !region.isConnected) return;
  region.innerHTML =
    (sources.length
      ? sourceList(sources).replace("<details ", "<details open ")
      : "<p>O índice público não retornou resultados agora. Você pode continuar a mesma busca em uma das bases abaixo.</p>") +
    links;
}
export function imageMarkup(m) {
  return m.imageId
    ? '<div class="generated-art" data-art="' +
        esc(m.imageId) +
        '"><small>Imagem guardada no aparelho em que foi criada.</small></div>'
    : "";
}
let images;
function artDatabase() {
  return (images ??= new Promise((resolve, reject) => {
    const r = indexedDB.open("revolutx-images", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("art");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }));
}
async function art(scope, id, action, value) {
  const db = await artDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
        "art",
        action === "get" ? "readonly" : "readwrite",
      ),
      s = tx.objectStore("art"),
      key = scope + "/" + id;
    const r =
      action === "put"
        ? s.put(value, key)
        : action === "delete"
          ? s.delete(key)
          : s.get(key);
    tx.oncomplete = () => resolve(r.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
export const eraseArt = (scope, id) => art(scope, id, "delete");
export async function makeArt(prompt, id, scope, signal) {
  const prior = await art(scope, id, "get");
  if (prior) return;
  const data = await mediaRequest("image", prompt, id, signal);
  if (
    typeof data.image !== "string" ||
    data.image.length > 1600000 ||
    !data.image.startsWith("/9j/")
  )
    throw Error("O servidor não retornou uma imagem válida.");
  await art(scope, id, "put", "data:image/jpeg;base64," + data.image);
}
export async function loadArt(scope) {
  for (const el of document.querySelectorAll("[data-art]")) {
    if (el.querySelector("img")) continue;
    const image = await art(scope, el.dataset.art, "get").catch(() => null);
    if (!el.isConnected || !image?.startsWith("data:image/jpeg;base64,"))
      continue;
    const img = document.createElement("img");
    img.alt = "Imagem criada pelo Revolutx";
    img.loading = "lazy";
    img.src = image;
    const a = document.createElement("a");
    a.href = image;
    a.download = "Revolutx.jpg";
    a.className = "outline";
    a.textContent = "Baixar imagem";
    el.replaceChildren(img, a);
  }
}
let recorderSession = null;
export function closeVoice() {
  if (recorderSession) {
    recorderSession.discard = true;
    recorderSession.stop?.();
    recorderSession = null;
  }
}
export async function startVoice(onBlob, status) {
  closeVoice();
  const session = { discard: false };
  recorderSession = session;
  let stream, timer;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (session.discard) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    const type = [
      "audio/webm;codecs=opus",
      "audio/mp4",
      "audio/ogg;codecs=opus",
    ].find((x) => MediaRecorder.isTypeSupported(x));
    const rec = new MediaRecorder(
        stream,
        type ? { mimeType: type } : undefined,
      ),
      chunks = [];
    let size = 0;
    session.stop = () => {
      clearTimeout(timer);
      if (rec.state !== "inactive") rec.stop();
      stream.getTracks().forEach((t) => t.stop());
    };
    rec.ondataavailable = (e) => {
      size += e.data.size;
      chunks.push(e.data);
      if (size > 6 * 1024 * 1024) session.stop();
    };
    rec.onerror = () => {
      session.discard = true;
      session.stop();
      status("Falha no microfone. Você pode escolher um arquivo.");
    };
    rec.onstop = () => {
      clearTimeout(timer);
      stream.getTracks().forEach((t) => t.stop());
      if (recorderSession === session) recorderSession = null;
      if (!session.discard)
        onBlob(
          new Blob(chunks, {
            type: (
              rec.mimeType ||
              chunks[0]?.type ||
              type ||
              "audio/webm"
            ).split(";")[0],
          }),
        );
    };
    rec.start(500);
    timer = setTimeout(session.stop, 90000);
    status("Gravando… Toque em Concluir quando terminar.", true);
  } catch {
    stream?.getTracks().forEach((t) => t.stop());
    if (recorderSession === session) recorderSession = null;
    status(
      "O microfone está indisponível. Confira a permissão do navegador ou escolha um arquivo.",
    );
  }
}
export function stopVoice() {
  recorderSession?.stop?.();
}
export function speechAvailable() {
  return Boolean(window.speechSynthesis && window.SpeechSynthesisUtterance);
}
export function readAloud(text) {
  if (!speechAvailable()) return;
  if (speechSynthesis.speaking) {
    speechSynthesis.cancel();
    return;
  }
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = "pt-BR";
  speechSynthesis.speak(utter);
}
export const recordingAvailable = () =>
  Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);

export async function eraseAccountImages(id) {
  if (!/^[a-f0-9]{64}$/.test(id)) return;
  const db = await artDatabase(),
    prefix = "user-" + id + "/";
  await new Promise((resolve, reject) => {
    const tx = db.transaction("art", "readwrite");
    tx.objectStore("art").delete(IDBKeyRange.bound(prefix, prefix + "\uffff"));
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
  db.close();
}

export async function copyAccountImages(from, to) {
  if (![from, to].every((id) => /^[a-f0-9]{64}$/.test(id)) || from === to)
    return;
  const db = await artDatabase(),
    prefix = "user-" + from + "/";
  await new Promise((resolve, reject) => {
    const tx = db.transaction("art", "readwrite"),
      store = tx.objectStore("art");
    const rows = store.openCursor(IDBKeyRange.bound(prefix, prefix + "\uffff"));
    rows.onsuccess = () => {
      const row = rows.result;
      if (!row) return;
      const next = "user-" + to + "/" + row.key.slice(prefix.length);
      const prior = store.get(next);
      prior.onsuccess = () => {
        if (prior.result === undefined) store.put(row.value, next);
        row.delete();
        row.continue();
      };
    };
    tx.oncomplete = resolve;
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
  db.close();
}
