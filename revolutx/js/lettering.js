// Captions are local layers. Preserve an untouched base and always export
// from it, including after repeated edits. No image upload on caption changes.
import { openViewer } from "./viewer.js";
const blank = () => ({
  text: "",
  color: "#ffffff",
  size: 8,
  position: "top",
  align: "center",
  shade: true,
});
const valid = /^data:image\/(jpeg|webp|png);base64,/;
export function artRecord(item) {
  const base = typeof item === "string" ? item : item?.base;
  return typeof base === "string" && valid.test(base)
    ? { base, layer: item?.layer || null }
    : null;
}
async function source(data) {
  if (!valid.test(data)) throw Error("Referência inválida.");
  const image = new Image();
  image.src = data;
  await image.decode();
  return image;
}
export async function referenceFile(data) {
  const img = await source(data);
  const scale = Math.min(
    1,
    496 / Math.max(img.naturalHeight, img.naturalWidth),
  );
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.naturalWidth * scale));
  c.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = c.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const value = c.toDataURL("image/jpeg", 0.92).split(",")[1];
  if (!value || value.length > 480000)
    throw Error("Não consegui reduzir a foto. Tente uma imagem menor.");
  return { mimeType: "image/jpeg", data: value };
}
function wrap(ctx, text, max) {
  const lines = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/)) {
      const trial = line ? line + " " + word : word;
      if (ctx.measureText(trial).width <= max) {
        line = trial;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      for (const char of word) {
        if (line && ctx.measureText(line + char).width > max) {
          lines.push(line);
          line = "";
        }
        line += char;
      }
    }
    lines.push(line);
  }
  return lines;
}
export function compose(image, layer) {
  if (!layer?.text?.trim()) return image.src;
  const c = document.createElement("canvas");
  const w = (c.width = image.naturalWidth),
    h = (c.height = image.naturalHeight);
  const ctx = c.getContext("2d");
  ctx.drawImage(image, 0, 0);
  const pad = Math.min(w, h) * 0.07;
  let size = Math.max(6, (Math.min(w, h) * layer.size) / 100),
    lines;
  for (; ; size *= 0.92) {
    ctx.font = "750 " + size + "px Manrope, sans-serif";
    lines = wrap(ctx, layer.text.trim(), w - pad * 2);
    if (lines.length * size * 1.22 < h - pad * 2 || size < 3) break;
  }
  const step = size * 1.22,
    height = step * lines.length;
  const y =
    layer.position === "bottom"
      ? h - height - pad
      : layer.position === "middle"
        ? (h - height) / 2
        : pad;
  const x =
    layer.align === "left" ? pad : layer.align === "right" ? w - pad : w / 2;
  if (layer.shade) {
    const luma = [1, 3, 5].reduce(
      (v, a, i) =>
        v +
        parseInt(layer.color.slice(a, a + 2), 16) * [0.2126, 0.7152, 0.0722][i],
      0,
    );
    const ink = luma > 148 ? "0,0,0" : "255,255,255";
    const fade = Math.max(pad * 2.5, height * 0.58);
    const grad = ctx.createLinearGradient(0, y - fade, 0, y + height + fade);
    for (const [at, opacity] of [
      [0, 0],
      [fade / (height + 2 * fade), 0.7],
      [1 - fade / (height + 2 * fade), 0.7],
      [1, 0],
    ])
      grad.addColorStop(at, "rgba(" + ink + "," + opacity + ")");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.fillStyle = layer.color;
  ctx.textAlign = layer.align;
  ctx.textBaseline = "middle";
  lines.forEach((v, i) =>
    ctx.fillText(v, x, y + (i + 0.5) * step, w - 2 * pad),
  );
  return c.toDataURL("image/png");
}
export async function mountArt(el, record, persist, attach) {
  const { base } = record;
  const preview = document.createElement("button");
  preview.type = "button";
  preview.className = "open-art";
  preview.setAttribute("aria-label", "Abrir e ampliar imagem");
  const img = new Image();
  img.alt = "Imagem criada pelo Revolutx";
  preview.append(img);
  const bar = document.createElement("div");
  bar.className = "art-actions";
  const link = document.createElement("a");
  link.className = "outline";
  link.textContent = "Baixar imagem";
  bar.append(link);
  if (attach) {
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "outline";
    edit.textContent = "Usar como referência";
    edit.onclick = () => attach(img.src);
    bar.append(edit);
  }
  const editor = document.createElement("details");
  editor.className = "art-type";
  editor.innerHTML = `<summary>Editar texto na arte</summary>
  <label>Texto<textarea maxlength="260" rows="3" placeholder="Escreva aqui ou deixe vazio para remover"></textarea></label>
  <div class="art-options">
  <label>Posição<select name="position"><option value="top">Topo</option><option value="middle">Meio</option><option value="bottom">Rodapé</option></select></label>
  <label>Alinhamento<select name="align"><option value="left">Esquerda</option><option value="center">Centro</option><option value="right">Direita</option></select></label>
  <label>Cor<input type="color" name="color"></label>
  <label>Tamanho<input type="range" name="size" min="3" max="18"></label>
  </div>
  <label class="art-shade"><input type="checkbox" name="shade">Contraste de fundo</label>
  <div class="art-actions"><button class="primary" type="button">Salvar texto</button><button type="button" class="outline">Cancelar</button></div>
  <small role="status">Edição local, sem usar a cota. O original fica guardado neste aparelho.</small>`;
  const get = (key) =>
    editor.querySelector(key === "text" ? "textarea" : "[name=" + key + "]");
  const setLayer = (layer) => {
    for (const [key, value] of Object.entries({ ...blank(), ...layer }))
      get(key)[key === "shade" ? "checked" : "value"] = value;
  };
  const current = () => ({
    text: get("text").value,
    color: get("color").value,
    position: get("position").value,
    align: get("align").value,
    size: Number(get("size").value),
    shade: get("shade").checked,
  });
  const display = (url, text) => {
    img.src = url;
    img.alt = text ? "Arte com texto. " + text : "Imagem criada pelo Revolutx";
    link.href = url;
    link.download = "Revolutx." + valid.exec(url)[1].replace("jpeg", "jpg");
  };
  preview.onclick = () => openViewer(img.src, link.download);
  let saved = record.layer,
    original;
  setLayer(saved);
  display(base, "");
  el.replaceChildren(preview, bar, editor);
  const paint = async () => {
    original ??= await source(base);
    if (!el.isConnected) return;
    const layer = current();
    display(compose(original, layer), layer.text);
  };
  const inform = (msg) => (editor.querySelector("small").textContent = msg);
  const update = () =>
    paint().catch(() => inform("Não consegui preparar a imagem."));
  let frame = 0;
  editor.oninput = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(update);
  };
  editor.ontoggle = () => {
    if (!editor.open) {
      setLayer(saved);
      void update();
    }
  };
  editor.querySelector(".outline").onclick = () => {
    editor.open = false;
  };
  const save = editor.querySelector(".primary");
  save.onclick = async () => {
    save.disabled = true;
    try {
      await paint();
      const layer = current();
      await persist({ base, layer: layer.text.trim() ? layer : null });
      saved = layer;
      inform(
        "Texto salvo neste aparelho. Você pode editar novamente sem usar a cota.",
      );
      editor.open = false;
    } catch {
      inform("Não consegui salvar. Confira o espaço neste aparelho.");
    } finally {
      save.disabled = false;
    }
  };
  if (saved) await update();
}
