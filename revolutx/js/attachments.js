import { esc, icon } from "./icons.js";
import { art } from "./studio-tools.js";
import { openViewer } from "./viewer.js";

const limit = 6 * 1024 * 1024,
  textLimit = 48000;
const ext = (name) => name.split(".").pop().toLowerCase();
const types = {
  pdf: "application/pdf",
  mp3: "audio/mpeg",
  m4a: "audio/m4a",
  aac: "audio/aac",
  aif: "audio/aiff",
  aiff: "audio/aiff",
  flac: "audio/flac",
  wav: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  mp4: "video/mp4",
  webm: "video/webm",
};
// Phone recorders and clipboard items sometimes have no file extension.
const mediaTypes = new Map(Object.values(types).map((type) => [type, type]));
for (const [type, canonical] of Object.entries({
  "audio/webm": "audio/webm",
  "audio/mp4": "audio/m4a",
  "audio/x-m4a": "audio/m4a",
  "audio/x-wav": "audio/wav",
  "audio/mp3": "audio/mpeg",
  "audio/x-flac": "audio/flac",
  "audio/opus": "audio/ogg",
}))
  mediaTypes.set(type, canonical);
const office = /^(docx|xlsx|pptx|odt|odp|ods)$/;
export const entries = (file) =>
  Array.isArray(file?.items) ? file.items : file ? [file] : [];
export const label = (file) =>
  entries(file)
    .map((x) => x.name)
    .join(", ");
const err = (message) => {
  throw new Error(message);
};
async function readBounded(stream, max) {
  const reader = stream.getReader(),
    parts = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if ((size += value.length) > max)
        err("Documento grande demais. Exporte as páginas necessárias em PDF.");
      parts.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return new Blob(parts);
}

// Read only the named XML parts of a local Office document. Never fetch links,
// run macros or inflate unrelated media. Enforce limits on actual output.
async function documentText(file) {
  const data = new Uint8Array(await file.arrayBuffer()),
    v = new DataView(data.buffer);
  const u16 = (p) => v.getUint16(p, true),
    u32 = (p) => v.getUint32(p, true);
  let end = data.length - 22;
  while (end >= 0 && end >= data.length - 65557 && u32(end) !== 0x06054b50)
    end--;
  if (end < 0 || u32(end) !== 0x06054b50 || u16(end + 10) > 4096)
    err("Arquivo protegido ou incompatível. Tente um PDF.");
  let p = u32(end + 16),
    parts = [],
    budget = 8 * 1024 * 1024;
  const decoder = new TextDecoder();
  for (let i = 0; i < u16(end + 10); i++) {
    if (u32(p) !== 0x02014b50) err("Documento inválido.");
    const name = decoder.decode(data.subarray(p + 46, p + 46 + u16(p + 28)));
    if (
      /^(word\/document|xl\/(sharedStrings|worksheets\/sheet\d+)|ppt\/slides\/slide\d+|content)\.xml$/.test(
        name,
      )
    ) {
      const start = u32(p + 42),
        at = start + 30 + u16(start + 26) + u16(start + 28);
      if (
        u32(start) !== 0x04034b50 ||
        at + u32(p + 20) > data.length ||
        u16(p + 8) & 1 ||
        parts.length >= 150
      )
        err("Exporte o documento em PDF antes de anexar.");
      parts.push({
        name,
        method: u16(p + 10),
        bytes: new Blob([data.subarray(at, at + u32(p + 20))]),
      });
    }
    p += 46 + u16(p + 28) + u16(p + 30) + u16(p + 32);
  }
  let result = "",
    shared = [];
  for (const { name, method, bytes } of parts.sort((a, b) =>
    a.name.localeCompare(b.name, "en", { numeric: true }),
  )) {
    if (method !== 0 && method !== 8)
      err("Compressão não suportada. Envie um PDF.");
    const raw =
      method === 8
        ? await readBounded(
            bytes.stream().pipeThrough(new DecompressionStream("deflate-raw")),
            budget,
          )
        : bytes;
    if ((budget -= raw.size) < 0)
      err("Documento extenso demais. Envie um PDF.");
    const xml = await raw.text();
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) err("Documento incompatível.");
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    if (doc.querySelector("parsererror"))
      err("Não consegui abrir este documento. Tente um PDF.");
    const nodes = (el, tag) => Array.from(el.getElementsByTagNameNS("*", tag));
    if (name === "xl/sharedStrings.xml") {
      shared = nodes(doc, "si").map((n) => n.textContent);
      continue;
    }
    if (name.includes("worksheets/")) {
      result += "\n" + name.split("/").pop().split(".")[0] + "\n";
      for (const cell of nodes(doc, "c")) {
        const value =
          cell.getAttribute("t") === "s"
            ? shared[Number(cell.textContent)]
            : cell.textContent;
        result += (cell.getAttribute("r") || "") + ": " + (value || "") + "\n";
        if (result.length > textLimit)
          err("Planilha muito extensa. Exporte um trecho em CSV.");
      }
    } else
      result +=
        nodes(doc, "p")
          .map((n) => n.textContent)
          .join("\n") + "\n";
  }
  if (!result.trim())
    err("O documento não contém texto legível. Envie uma foto ou PDF.");
  return result.trim();
}
async function photo(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      if (/^(heic|heif)$/.test(ext(file.name)))
        return file.slice(0, file.size, "image/heic");
      err("Não consegui abrir a foto. Tente JPG, PNG ou WebP.");
    }
    const scale = Math.min(
      1,
      2048 / Math.max(img.naturalWidth, img.naturalHeight),
    );
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.naturalWidth * scale));
    c.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((resolve) =>
      c.toBlob(resolve, "image/jpeg", 0.91),
    );
    c.width = c.height = 0;
    if (!blob) err("Não consegui preparar a foto.");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}
async function prepare(file) {
  const name = file.name.replace(/[\\/\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "").trim().slice(0,180) || "anexo",
    kind = ext(file.name),
    mimeHint = mediaTypes.get(file.type.split(";")[0].toLowerCase());
  if (!file.size) err("O arquivo está vazio.");
  const image =
    (/^image\//.test(file.type) ||
      /^(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/.test(kind)) &&
    kind !== "svg" &&
    file.type !== "image/svg+xml";
  if (file.size > (image ? 20 * 1024 * 1024 : limit))
    err(
      image
        ? "Selecione fotos de até 20 MB."
        : "Cada envio aceita até 6 MB de arquivos.",
    );
  let blob = file,
    text = "",
    local = false;
  if (image) blob = await photo(file);
  else if (Object.hasOwn(types, kind) || mimeHint) {
    blob = file.slice(0, file.size, mimeHint || types[kind]);
    if (
      blob.type === "application/pdf" &&
      !((await blob.slice(0, 5).text()) === "%PDF-")
    )
      err("O PDF parece inválido. Tente exportá-lo novamente.");
  } else if (office.test(kind)) {
    try {
      text = await documentText(file);
    } catch (e) {
      throw Error(
        e.name === "Error"
          ? e.message
          : "Não consegui abrir este documento. Envie uma versão em PDF.",
      );
    }
  } else {
    const bytes = new Uint8Array(await file.arrayBuffer());
    try {
      const encoding =
        bytes[0] === 255 && bytes[1] === 254
          ? "utf-16le"
          : bytes[0] === 254 && bytes[1] === 255
            ? "utf-16be"
            : "utf-8";
      text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
      if (/[\x00-\x08\x0e-\x1f]/.test(text) || !text.trim()) throw Error();
    } catch {
      local = true;
      text = "";
    }
  }
  if (text.length > textLimit)
    err("O texto passa de 48 mil caracteres. Envie um trecho ou um PDF.");
  const mime = text || local ? "" : blob.type;
  return {
    id: crypto.randomUUID(),
    name,
    bytes: blob.size,
    mime,
    text,
    local,
    blob,
  };
}
export async function addFiles(current, files) {
  if (entries(current).length + files.length > 4)
    err("Você pode anexar até 4 arquivos por mensagem.");
  const items = [...entries(current)];
  for (const f of files) {
    const item = await prepare(f);
    items.push(item);
    if (items.reduce((s, i) => s + (i.bytes || 0), 0) > limit)
      err("O conjunto de anexos passou de 6 MB. Envie em partes.");
    if (items.reduce((s, i) => s + (i.text?.length || 0), 0) > textLimit)
      err("Envie até 48 mil caracteres de texto por vez.");
  }
  return { items, name: label({ items }) };
}
const isPhoto = (i) => i.mime === "image/jpeg";
const fileKey = (id) => "file/" + id;
export async function persistFiles(scope, file) {
  if (!file?.items) return file;
  const items = [];
  for (const { blob, ...info } of file.items) {
    if (blob) await art(scope, fileKey(info.id), "put", blob);
    items.push(info);
  }
  return { name: file.name, items };
}
export async function eraseFiles(scope, file) {
  for (const item of entries(file))
    if (item.id) await art(scope, fileKey(item.id), "delete");
}
function asData(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
async function binary(scope, info) {
  const b = info.blob || (await art(scope, fileKey(info.id), "get"));
  if (!(b instanceof Blob))
    err(
      "Este anexo está em outro dispositivo. Anexe o arquivo novamente aqui.",
    );
  return b;
}
export async function inlineFiles(scope, file) {
  const result = [];
  for (const item of entries(file)) {
    if (!item.mime) continue;
    const blob = await binary(scope, item);
    result.push({
      mimeType: item.mime,
      data: (await asData(blob)).split(",")[1],
    });
  }
  return result;
}
export function attachmentText(file, active) {
  return (
    "\n\nAnexos da mensagem" +
    entries(file)
      .map((item) => {
        const type = item.local
          ? "Só o nome está disponível. Não invente o conteúdo."
          : item.text
            ? "Texto do arquivo"
            : active
              ? "Arquivo incluído nesta mensagem"
              : "Arquivo de uma mensagem anterior, somente nome";
        return (
          "\n\n" +
          type +
          " (" +
          item.name +
          ")" +
          (item.text ? "\n" + item.text : "")
        );
      })
      .join("")
  );
}
export function fileList(file, editing = false) {
  return entries(file)
    .map(
      (item, i) =>
        '<span class="attachment-card"><button type="button" class="attachment-open" data-act="open-file" data-id="' +
        i +
        '"' +
        (item.id && isPhoto(item) ? ' data-photo="' + esc(item.id) + '"' : "") +
        ">" +
        icon(isPhoto(item) ? "image" : "file", 20) +
        "<span>" +
        esc(item.name) +
        "<small>" +
        (item.local
          ? "Somente neste aparelho"
          : item.text
            ? "Texto"
            : isPhoto(item)
              ? "Foto"
              : item.mime?.startsWith("audio/")
                ? "Áudio"
                : item.mime?.startsWith("video/")
                  ? "Vídeo"
                  : item.mime === "application/pdf"
                    ? "PDF"
                    : esc(ext(item.name).toUpperCase())) +
        "</small></span></button>" +
        (editing
          ? '<button type="button" data-act="unfile" data-id="' +
            i +
            '" aria-label="Remover ' +
            esc(item.name) +
            '">' +
            icon("close", 16) +
            "</button>"
          : "") +
        "</span>",
    )
    .join("");
}
export async function showFile(scope, item) {
  if (!item) return;
  if (isPhoto(item)) return openViewer(await asData(await binary(scope, item)));
  if (item.text) return openViewer("", item.name, item.text);
  const blob = await binary(scope, item);
  const url = URL.createObjectURL(
    new Blob([blob], { type: "application/octet-stream" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = item.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export async function thumbnails(scope, draft, root=document) {
  for (const el of root.querySelectorAll("button[data-photo]")) {
    if (el.querySelector("img")) continue;
    const id = el.dataset.photo;
    try {
      const b = await binary(
        scope,
        entries(draft).find((i) => i.id === id) || { id },
      );
      const url = URL.createObjectURL(b),
        img = new Image();
      img.alt = "";
      img.onload = img.onerror = () => URL.revokeObjectURL(url);
      img.src = url;
      if (el.isConnected && el.dataset.photo === id)
        el.querySelector("svg")?.replaceWith(img);
    } catch {}
  }
}
