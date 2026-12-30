import {temporary,temporaryId} from "./temporary.js";
import { generatedImageType, lettering } from "./visual.js";
import { artRecord, mountArt, referenceFile } from "./lettering.js";
import { mediaRequest, lookupNews } from "./hosting.js";
import { esc, icon } from "./icons.js";
import {
  searchModes,
  requestSignal,
  routeSearch,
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
    '<p class="help">A pesquisa automática consulta fontes externas sobre temas atuais ou acadêmicos e pode incluir termos da pergunta anterior. Desative a pesquisa ao tratar de informações privadas.</p><div class="option-list">' +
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
            auto: "Seleciona as fontes de acordo com o assunto.",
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
  return '<form id="source-form" class="lookup"><label for="lookup-q">Pesquisar nas fontes</label><input id="lookup-q" name="query" maxlength="300" required placeholder="Ex.: lógica de primeira ordem"><label for="lookup-mode">Tipo de consulta</label><select name="mode" id="lookup-mode"><option value="academic">Literatura acadêmica</option><option value="web">Web e notícias</option><option value="github">Repositórios públicos do GitHub</option><option value="stackoverflow">Stack Overflow</option><option value="math">Mathematics Stack Exchange</option></select><button class="primary">Pesquisar</button><small class="help">Evite incluir dados pessoais. Para pesquisar em comunidades, use palavras do título da pergunta, de preferência em inglês.</small></form><section id="lookup-results" aria-live="polite"></section>';
}
const directories = [
  ["SEP", "https://plato.stanford.edu/search/searcher.py?query="],
  ["PhilPapers", "https://philpapers.org/s/"],
  ["arXiv", "https://arxiv.org/search/?searchtype=all&query="],
  ["Crossref", "https://search.crossref.org/?q="],
  ["OpenAlex", "https://openalex.org/works?search="],
  ["Semantic Scholar", "https://www.semanticscholar.org/search?q="],
  ["PubMed", "https://pubmed.ncbi.nlm.nih.gov/?term="],
  ["Open Library", "https://openlibrary.org/search?q="],
  ["GitHub", "https://github.com/search?type=repositories&q="],
  ["Stack Overflow", "https://stackoverflow.com/search?q="],
  ["Math Stack Exchange", "https://math.stackexchange.com/search?q="],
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
  const direct = {math:"Math Stack Exchange",stackoverflow:"Stack Overflow",github:"GitHub"}[fields.get("mode")];
  const target = directories.find(([name])=>name===direct);
  const links = (skip) =>
    '<h3>Pesquisar diretamente em outra base</h3><div class="external-sources">' +
    directories.filter(([name])=>!skip || name!==direct)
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
  region.innerHTML = '<p class="researching">Pesquisando fontes…</p>' + links(false);
  let sources = [];
  try {
    const mode = fields.get("mode");
    sources = uniqueSources(
      await lookupNews(
        q,
        requestSignal(14000, controller.signal),
        mode,
      ).catch(() => []),
      5,
    );
    if (
      !sources.length &&
      !controller.signal.aborted &&
      ["web", "academic"].includes(mode) &&
      !window.RxAndroid &&
      routeSearch(q, mode) !== "off"
    )
      sources = await publicSearch(
        q,
        mode,
        requestSignal(8500, controller.signal),
      );
  } catch {}
  if (controller.signal.aborted || !region.isConnected) return;
  region.innerHTML =
    (sources.length
      ? sourceList(sources).replace("<details ", "<details open ")
      : target
        ? '<p>Nenhum resultado encontrado. Tente consultar a fonte diretamente.</p><a class="primary" rel="noopener noreferrer" target="_blank" href="'+esc(target[1]+encodeURIComponent(q))+'">Pesquisar em '+target[0]+'</a>'
        : "<p>Nenhum resultado encontrado. Tente outra busca ou consulte uma das fontes abaixo.</p>") +
    links(!sources.length);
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
export async function art(scope, id, action, value) {
  if(temporaryId(scope))return temporary.asset(scope,id,action,value);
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
export async function makeArt(
  prompt,
  id,
  scope,
  signal,
  context = "",
  payload = [],
  previous = "",
) {
  if (await art(scope, id, "get")) return;
  const prior = previous ? artRecord(await art(scope, previous, "get")) : null;
  if (previous && !prior)
    throw Error(
      "A imagem anterior não está neste aparelho. Anexe a foto para editar. A cota foi preservada.",
    );
  const references = [];
  if (prior) references.push(await referenceFile(prior.base));
  for (const file of payload)
    references.push(
      await referenceFile("data:" + file.mimeType + ";base64," + file.data),
    );
  const layer =
    lettering(prompt) ||
    (/\bsem (?:texto|letras)\b/i.test(prompt) ? null : prior?.layer);
  const data = await mediaRequest(
    "image",
    prompt,
    id,
    signal,
    references.length ? "" : context,
    { references, overlay: Boolean(layer), temporary:temporaryId(scope) },
  );
  const type = generatedImageType(data.image);
  if (!type) throw Error("O servidor não retornou uma imagem válida.");
  if (references.length && data.referencesUsed !== references.length)
    throw Error(
      "O servidor não confirmou as referências. Atualize o aplicativo.",
    );
  const base = "data:image/" + type + ";base64," + data.image;
  await art(scope, id, "put", layer && data.overlay ? { base, layer } : base);
}
export async function loadArt(scope, attach) {
  for (const el of document.querySelectorAll("[data-art]")) {
    if (el.querySelector("img")) continue;
    const id = el.dataset.art;
    const record = artRecord(await art(scope, id, "get").catch(() => null));
    if (!el.isConnected || !record || el.querySelector("img")) continue;
    await mountArt(
      el,
      record,
      async (value) => {
        if (!el.isConnected) throw Error();
        await art(scope, id, "put", value);
      },
      attach,
    );
  }
}
let recorderSession = null;
export function closeVoice() {
  const current = recorderSession;
  if (!current) return;
  recorderSession = null;
  current.discard = true;
  current.stop?.();
}
export function stopVoice() {
  recorderSession?.stop?.();
}

// Some mobile recorders label AAC/Opus inconsistently. Where decoding is
// available, send one standard mono 16 kHz WAV, otherwise keep native bytes.
export async function prepareVoice(blob) {
  if (!blob?.size)
    throw Error("Não recebi áudio. Grave novamente após o microfone abrir.");
  const Offline =
    window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Offline) return blob;
  let buffer;
  try {
    buffer = await new Offline(1, 1, 16000).decodeAudioData(
      await blob.arrayBuffer(),
    );
  } catch {
    return blob;
  }
  if (!buffer || buffer.duration > 93) return blob;
  const samples = buffer.length,
    pcm = buffer.numberOfChannels === 1 ? buffer.getChannelData(0) : new Float32Array(samples);
  if (buffer.numberOfChannels > 1) {
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const source = buffer.getChannelData(ch);
      for (let i = 0; i < samples; i++)
        pcm[i] += source[i] / buffer.numberOfChannels;
    }
  }
  return voiceWav(pcm, buffer.sampleRate);
}
function voiceWav(pcm, rate) {
  if (pcm.length < rate * .33) throw Error("A gravação foi muito curta. Fale após aparecer Gravando.");
  const samples = pcm.length;
  let peak = 0,
    voiced = 0;
  for (let i = 0; i < samples; i++) {
    const amplitude = Math.abs(pcm[i]);
    if (amplitude > peak) peak = amplitude;
    if (amplitude > 0.002) voiced++;
  }
  if (peak < 0.003 || voiced < 40)
    throw Error(
      "Não captei sua voz. Aproxime o microfone ou confira o fone conectado.",
    );
  const gain = Math.min(6, 0.93 / peak);
  const wav = new ArrayBuffer(44 + samples * 2),
    view = new DataView(wav);
  const str = (n, s) => {
    for (let i = 0; i < s.length; i++) view.setUint8(n + i, s.charCodeAt(i));
  };
  const u16 = (n, v) => view.setUint16(n, v, true),
    u32 = (n, v) => view.setUint32(n, v, true);
  str(0, "RIFF");
  u32(4, wav.byteLength - 8);
  str(8, "WAVEfmt ");
  u32(16, 16);
  u16(20, 1);
  u16(22, 1);
  u32(24, rate);
  u32(28, 2 * rate);
  u16(32, 2);
  u16(34, 16);
  str(36, "data");
  u32(40, 2 * samples);
  for (let i = 0; i < samples; i++)
    view.setInt16(44 + i * 2, Math.round(pcm[i] * gain * 32767), true);
  return new Blob([wav], { type: "audio/wav" });
}
const micUnavailable = "Não foi possível iniciar o microfone. Confira o acesso ao microfone e pause outras gravações.";
const retryable = error => ["NotReadableError", "AbortError", "TrackStartError",
  "OverconstrainedError", "NotFoundError"].includes(error?.name);
async function openMic(cancelled) {
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: { ideal: 1 }, autoGainControl: { ideal: true },
        echoCancellation: { ideal: true }, noiseSuppression: { ideal: true } },
    });
  } catch (error) {
    // Some Android audio routes reject processing constraints or need a
    // moment to release a previous recording. Never retry a permission denial.
    if (!retryable(error)) throw error;
    await new Promise(resolve => setTimeout(resolve, 260));
    if (cancelled() || document.hidden) throw error;
    return navigator.mediaDevices.getUserMedia({ audio: true });
  }
}
function nativeVoice(session, status, onLevel, deliver, fail) {
  const parts = [];
  let bytes = 0, limit;
  const recorder = window.RxAndroid.recordVoice((state, data) => {
    if (session.discard || recorderSession !== session) return;
    try {
      if (state === "start") {
        limit = setTimeout(() => fail(micUnavailable), 98000);
        status("Gravando… Toque em Concluir quando terminar.", true);
      } else if (state === "level") {
        onLevel?.(Math.min(1, Number(data) / 6500));
      } else if (state === "pcm") {
        const raw = atob(data);
        bytes += raw.length;
        if (bytes > 90 * 32000 || raw.length % 2) throw Error(micUnavailable);
        const block = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) block[i] = raw.charCodeAt(i);
        parts.push(block);
      } else if (state === "done") {
        clearTimeout(limit);
        const pcm = new Float32Array(bytes / 2);
        let offset = 0;
        for (const part of parts) {
          const view = new DataView(part.buffer);
          for (let i = 0; i < part.length; i += 2)
            pcm[offset++] = view.getInt16(i, true) / 32768;
        }
        void deliver(voiceWav(pcm, 16000));
      } else fail(state === "cancel" ? "" : micUnavailable);
    } catch (error) { fail(error.message); }
  });
  session.cancel = () => { clearTimeout(limit); recorder.cancel(); };
  session.stop = () => session.discard ? session.cancel() : recorder.finish();
}

export async function startVoice(onBlob, status, onLevel) {
  closeVoice();
  const session = { discard: false };
  recorderSession = session;
  let stream,
    ctx,
    meter,
    timer,
    rec,
    stopped = false;
  function cleanup() {
    clearTimeout(timer);
    clearInterval(meter);
    stream?.getTracks().forEach((t) => t.stop());
    if (ctx && ctx.state !== "closed") void ctx.close().catch(() => {});
    ctx = null;
  }
  function fail(message) {
    cleanup();
    if (recorderSession !== session) return;
    recorderSession = null;
    session.discard = true;
    session.cancel?.();
    status(message);
  }
  async function deliver(file) {
    if (session.discard || recorderSession !== session) return;
    try { await onBlob(file); } catch (e) { fail(e.message); }
    if (recorderSession === session) recorderSession = null;
  }
  try {
    const Audio = window.AudioContext || window.webkitAudioContext;
    session.stop = () => {
      if (stopped) return;
      stopped = true;
      if (rec?.state === "recording") rec.stop();
      cleanup();
    };
    try {
      stream = await openMic(() => session.discard || stopped);
    } catch (error) {
      if (session.discard || stopped) return;
      if (retryable(error) && window.RxAndroid?.ready && window.RxAndroid.recordVoice && !document.hidden)
        return nativeVoice(session, status, onLevel, deliver, fail);
      throw error;
    }
    if (session.discard || stopped) {
      cleanup();
      return;
    }
    if (Audio && onLevel)
      try {
        ctx = new Audio();
        void ctx.resume().catch(() => {});
      } catch {}
    const types = [
      "audio/webm;codecs=opus",
      "audio/mp4",
      "audio/ogg;codecs=opus",
    ];
    for (const type of types) {
      if (!MediaRecorder.isTypeSupported?.(type)) continue;
      try {
        rec = new MediaRecorder(stream, {
          mimeType: type,
          audioBitsPerSecond: 96000,
        });
        break;
      } catch {}
    }
    rec ??= new MediaRecorder(stream);
    const chunks = [];
    rec.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    rec.onerror = () =>
      fail(
        "O microfone foi interrompido. Reconecte o fone ou tente outra vez.",
      );
    rec.onstop = async () => {
      cleanup();
      if (session.discard) return;
      try {
        const type = (rec.mimeType || chunks[0]?.type || "audio/webm")
          .split(";")[0]
          .toLowerCase();
        const file = await prepareVoice(new Blob(chunks, { type }));
        await deliver(file);
      } catch (error) {
        fail(error.message);
      }
    };
    rec.start();
    timer = setTimeout(session.stop, 90000);
    status("Gravando… Toque em Concluir quando terminar.", true);
    if (ctx && onLevel)
      try {
        const node = ctx.createAnalyser(),
          source = ctx.createMediaStreamSource(stream);
        node.fftSize = 1024;
        source.connect(node);
        const arr = new Uint8Array(node.fftSize);
        meter = setInterval(() => {
          if (ctx?.state !== "running") return;
          node.getByteTimeDomainData(arr);
          let sum = 0;
          for (let i = 0; i < arr.length; i++) sum += (arr[i] - 128) ** 2;
          onLevel(Math.min(1, Math.sqrt(sum / arr.length) / 13));
        }, 65);
      } catch {}
  } catch (error) {
    fail(
      error.name === "NotAllowedError"
        ? window.RxAndroid
          ? "Libere o microfone em Ajustes → Notificações → Permissões do Android → Gerenciar."
          : "Permita o microfone nas configurações do navegador e do aparelho."
        : retryable(error)
          ? micUnavailable
          : "Microfone indisponível. Confira o dispositivo ou escolha um arquivo de áudio.",
    );
  }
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
  images = null;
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
  images = null;
}
