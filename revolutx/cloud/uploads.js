import { ServiceError } from "./billing.js";

// Inline data goes only to the answering model, never to search or sync.
export const chatLimit = 410000 + 8 * 1024 * 1024;
const signatures = {
  "image/jpeg": (s) => s.startsWith("\xff\xd8\xff"),
  "image/png": (s) => s.startsWith("\x89PNG\r\n\x1a\n"),
  "image/webp": (s) => s.startsWith("RIFF") && s.slice(8, 12) === "WEBP",
  "image/heic": (s) => /^....ftyp(heic|heix|hevc|hevx|mif1|msf1)/s.test(s),
  "application/pdf": (s) => s.startsWith("%PDF-"),
  "audio/wav": (s) => s.startsWith("RIFF") && s.slice(8, 12) === "WAVE",
  "audio/m4a": (s) => s.slice(4, 8) === "ftyp",
  "audio/aac": (s) =>
    s.startsWith("ID3") ||
    (s.charCodeAt(0) === 255 && (s.charCodeAt(1) & 246) === 240),
  "audio/aiff": (s) =>
    s.startsWith("FORM") && ["AIFF", "AIFC"].includes(s.slice(8, 12)),
  "audio/webm": (s) => s.startsWith("\x1a\x45\xdf\xa3"),
  "audio/mpeg": (s) =>
    s.startsWith("ID3") ||
    (s.charCodeAt(0) === 255 && (s.charCodeAt(1) & 224) === 224),
  "audio/ogg": (s) => s.startsWith("OggS"),
  "audio/flac": (s) => s.startsWith("fLaC"),
  "video/mp4": (s) => s.slice(4, 8) === "ftyp",
  "video/webm": (s) => s.startsWith("\x1a\x45\xdf\xa3"),
};
export async function validAudio(type, blob) {
  const key =
    {
      "audio/x-wav": "audio/wav",
      "audio/mp3": "audio/mpeg",
      "audio/mp4": "audio/m4a",
      "audio/x-m4a": "audio/m4a",
      "audio/x-flac": "audio/flac",
    }[type] || type;
  if (
    blob.size < 12 ||
    !key.startsWith("audio/") ||
    !Object.hasOwn(signatures, key)
  )
    return false;
  return signatures[key](
    String.fromCharCode(
      ...new Uint8Array(await blob.slice(0, 32).arrayBuffer()),
    ),
  );
}
export function validateFiles(files) {
  const invalid = () => {
    throw new ServiceError(
      400,
      "invalid_file",
      "Confira o formato dos anexos. Envie até 4 arquivos com 6 MB no total.",
    );
  };
  if (!Array.isArray(files) || files.length > 4) invalid();
  let size = 0;
  return files.map((file) => {
    const { data, mimeType } = file || {};
    if (
      typeof mimeType !== "string" ||
      !Object.hasOwn(signatures, mimeType) ||
      typeof data !== "string" ||
      data.length < 12 ||
      data.length % 4 ||
      data.length > 8388608 ||
      /[^A-Za-z0-9+/]/.test(data.replace(/={1,2}$/, ""))
    )
      invalid();
    // Each part has its own base64 padding. Enforce the limit in actual bytes.
    const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
    size += (data.length / 4) * 3 - padding;
    if (size > 6 * 1024 * 1024) invalid();
    if (!signatures[mimeType](atob(data.slice(0, 48)))) invalid();
    return { mimeType, data };
  });
}
