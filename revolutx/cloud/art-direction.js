import { fold } from "./features.js";
import { lettering } from "../js/visual.js";
import { ServiceError } from "./billing.js";
import { validateFiles } from "./uploads.js";

// Only browser-reencoded JPEGs. Read the SOF marker without decoding
// user-controlled pixels in the Worker. Bound both the bytes and dimensions.
function frameOf(data) {
  if (data.length > 480000) return;
  const bin = atob(data);
  if (!bin.startsWith("\xff\xd8\xff") || !bin.endsWith("\xff\xd9")) return;
  const byte = (i) => bin.charCodeAt(i);
  const word = (i) => byte(i) * 256 + byte(i + 1);
  for (let i = 2, n = 0; i + 9 < bin.length && n++ < 128;) {
    if (byte(i++) !== 255) return;
    const tag = byte(i++),
      len = word(i);
    if (len < 2 || i + len > bin.length || tag === 218) return;
    if ([192, 193, 194].includes(tag)) {
      const w = word(i + 5),
        h = word(i + 3);
      if (len >= 8 && w > 0 && h > 0 && w < 512 && h < 512) return [w, h];
      return;
    }
    i += len;
  }
}
export function prepareReferences(files, env) {
  if (files === undefined) return [];
  if (!Array.isArray(files) || files.length > 4)
    throw new ServiceError(
      400,
      "invalid",
      "Use até quatro fotos de referência.",
    );
  if (files.length && env.DISABLE_FLUX2 === "1" && !googleImages(env))
    throw new ServiceError(
      503,
      "reference",
      "Edição de imagens indisponível. A cota foi preservada.",
    );
  return validateFiles(files).map((file) => {
    const dimensions = file.mimeType === "image/jpeg" && frameOf(file.data);
    if (!dimensions)
      throw new ServiceError(
        400,
        "invalid",
        "Não consegui abrir a referência. Selecione outra foto.",
      );
    return { ...file, dimensions };
  });
}
const shapes = [
  [/\b(?:9\s*[:x/]\s*16|vertical|stories|story|reels)\b/, [432, 768]],
  [
    /\b(?:16\s*[:x/]\s*9|horizontal|widescreen|thumbnail|miniatura)\b/,
    [768, 432],
  ],
  [/\b(?:1\s*[:x/]\s*1|quadrad[ao]|square)\b/, [512, 512]],
  [/\b4\s*[:x/]\s*5\b/, [512, 640]],
  [/\b5\s*[:x/]\s*4\b/, [640, 512]],
  [/\b3\s*[:x/]\s*2\b/, [768, 512]],
  [/\b2\s*[:x/]\s*3\b/, [512, 768]],
  [/\b4\s*[:x/]\s*3\b/, [640, 480]],
  [/\b3\s*[:x/]\s*4\b/, [480, 640]],
];
export function artPlan(prompt, refs = [], overlay = false) {
  const q = fold(prompt);
  const numerical = shapes.find(([r]) =>
    r.test(q.match(/\b\d{1,2}\s*[:x/]\s*\d{1,2}\b/)?.[0] || ""),
  );
  let size = (numerical || shapes.find(([r]) => r.test(q)))?.[1];
  if (!size && refs.length) {
    const [w, h] = refs[0].dimensions;
    const scale = Math.min(768 / Math.max(w, h), Math.sqrt(390000 / (w * h)));
    size = [w, h].map((x) => Math.max(256, Math.round((x * scale) / 16) * 16));
  }
  if (!size && /\bbanner\b/.test(q)) size = [768, 432];
  if (!size && /\b(?:poster|cartaz|flyer|convite)\b/.test(q)) size = [512, 640];
  if (
    !size &&
    (overlay ||
      q.length > 130 ||
      /\b(?:anuncio|esquerda|direita|slogan|logotipo|legenda|ilustracao|logo|retrato)\b/.test(
        q,
      ))
  )
    size = [512, 512];
  const layer = overlay ? lettering(prompt) : null;
  let raw = prompt;
  if (layer) {
    const lines = layer.text.split("\n");
    raw = raw.replace(/["“«]([^"”»\n]{1,180})["”»]/gu, (match, line) =>
      lines.includes(line) ? "" : match,
    );
  }
  const rules = [
    refs.length
      ? "Edit using the supplied images. Keep subject identity, relative scale, geometry, layout and every detail not targeted by the request. Reference indices start at 0."
      : "",
    overlay
      ? "Produce the artwork without any lettering, numbers or placeholder text. Allow clean negative space at the " +
        (layer?.position || "top") +
        " for a separate text layer."
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  return { size, raw, rules };
}
export function faithfulBrief(value, raw) {
  const mustKeep =
    raw.match(/["“«][^"”»\n]+["”»]|#[a-f0-9]{6}\b|\b\d+(?:[.,]\d+)?%?/gi) || [];
  const normalized = fold(value),
    source = fold(raw);
  const numbers = new Set(normalized.match(/\b\d+(?:[.,]\d+)?%?/g) || []);
  if (
    !mustKeep.every((item) =>
      /^\d/.test(item)
        ? numbers.has(item)
        : value.includes(item.replace(/^["“«]|["”»]$/g, "")),
    )
  )
    return false;
  // Catch common omissions even if a translator returns a plausible brief.
  for (const [term, translated] of [
    [/\besquerda\b/, /\bleft\b/],
    [/\bdireita\b/, /\bright\b/],
    [/\bd(?:uas|ois)\b/, /\b(?:two|pair|2)\b/],
    [/\btres\b/, /\b(?:three|3)\b/],
    [/\bquatro\b/, /\b(?:four|4)\b/],
    [/\bvermelh[ao]s?\b/, /\b(?:red|crimson|scarlet)\b/],
    [/\baz(?:ul|uis)\b/, /\b(?:blue|indigo|navy|azure)\b/],
    [/\bverdes?\b/, /\b(?:green|emerald)\b/],
    [/\bsem\b/, /\b(?:no|without|exclude|avoid|free|absent|empty)\b/],
  ])
    if (term.test(source) && !translated.test(normalized)) return false;
  return true;
}

// Explicit server-only opt-in. A normal Gemini chat key is never used
// for this potentially billable image endpoint.
export function googleImages(env) {
  return env.IMAGE_PROVIDER === "google" && !!env.GEMINI_IMAGE_API_KEY?.trim();
}
export async function googleRender(env, brief, refs, size, opts) {
  const ratios = [
    "1:1",
    "9:16",
    "16:9",
    "4:5",
    "5:4",
    "3:2",
    "2:3",
    "4:3",
    "3:4",
  ];
  const ratio = ([w, h]) => w / h,
    target = ratio(size || [1, 1]);
  const distance = (r) => Math.abs(Math.log(ratio(r.split(":")) / target));
  const response = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/interactions",
    {
      method: "POST",
      redirect: "manual",
      signal: opts.signal,
      headers: {
        "Content-Type": "application/json",
        "Api-Revision": "2026-05-20",
        "x-goog-api-key": env.GEMINI_IMAGE_API_KEY.trim(),
      },
      body: JSON.stringify({
        model: "gemini-nano-banana-3",
        store: false,
        input: [
          ...refs.map(({ data }) => ({
            type: "image",
            data,
            mime_type: "image/jpeg",
          })),
          { type: "text", text: "Produce a single finished image. " + brief },
        ],
        response_format: {
          type: "image",
          mime_type: "image/jpeg",
          aspect_ratio: ratios.sort((a, b) => distance(a) - distance(b))[0],
          image_size: "1K",
        },
      }),
    },
  );
  if (!response.ok) throw Error("image");
  const data = await response.json();
  if (data.status !== "completed") throw Error("image");
  const block = data.steps
    ?.filter((s) => s.type === "model_output")
    .flatMap((s) => s.content || [])
    .find((c) => c.type === "image" && c.data);
  return { image: block?.data };
}
