import { icon } from "./icons.js";

// Use a separate top-layer dialog. Browser Back dismisses only the preview.
export function openViewer(src, name = "Revolutx.jpg", text = "") {
  if (document.querySelector(".rx-view")) return;
  const box = document.createElement("dialog");
  box.className = "rx-view";
  box.id = "rx-preview";
  box.setAttribute("aria-label", src ? "Visualizar imagem" : "Ler anexo");
  const control = (action, label, glyph) =>
    '<button type="button" data-view="' +
    action +
    '" title="' +
    label +
    '" aria-label="' +
    label +
    '">' +
    glyph +
    "</button>";
  box.innerHTML =
    "<header>" +
    control("close", "Fechar", icon("close", 22)) +
    '<strong></strong><a aria-label="Baixar" title="Baixar">' +
    icon("install", 21) +
    "</a></header>" +
    (src
      ? '<div class="rx-stage"><img alt="Imagem ampliada" draggable="false"></div><footer>' +
        control("less", "Diminuir", "−") +
        control("reset", "Restaurar tamanho", "100%") +
        control("more", "Ampliar", "+") +
        "</footer>"
      : "<pre></pre>");
  box.querySelector("strong").textContent = src ? "Imagem" : name;
  const a = box.querySelector("a");
  a.href =
    src ||
    URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  a.download = src ? name : name + ".txt";
  const marker = crypto.randomUUID();
  const events = new AbortController(),
    opts = { signal: events.signal };
  const close = () => {
    if (!box.open) return;
    box.close();
    events.abort();
    box.remove();
    if (!src) URL.revokeObjectURL(a.href);
    if (history.state?.rxPreview === marker) history.back();
  };
  document.body.append(box);
  box.showModal();
  try {
    history.pushState({ rxPreview: marker }, "", location.href);
  } catch {}
  window.addEventListener("popstate", close, opts);
  box.addEventListener("cancel", (e) => {
    e.preventDefault();
    close();
  });
  box.querySelector('[data-view="close"]').onclick = close;
  box.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  });
  if (!src) {
    box.querySelector("pre").textContent = text;
    return;
  }
  const img = box.querySelector("img"),
    pad = box.querySelector(".rx-stage"),
    get = (key) => box.querySelector('[data-view="' + key + '"]');
  let zoom = 1,
    x = 0,
    y = 0,
    gesture,
    lastTap;
  const pointers = new Map();
  const clamp = (v, max) => Math.max(-max, Math.min(max, v));
  function draw() {
    x = clamp(x, Math.max(0, (img.offsetWidth * zoom - pad.clientWidth) / 2));
    y = clamp(y, Math.max(0, (img.offsetHeight * zoom - pad.clientHeight) / 2));
    img.style.transform =
      "translate(" + x + "px," + y + "px) scale(" + zoom + ")";
    get("reset").textContent = Math.round(zoom * 100) + "%";
    get("less").disabled = zoom <= 1;
    get("more").disabled = zoom >= 6;
  }
  function scale(value, cx = 0, cy = 0) {
    const next = Math.max(1, Math.min(value, 6));
    x = cx + ((x - cx) * next) / zoom;
    y = cy + ((y - cy) * next) / zoom;
    zoom = next;
    draw();
  }
  get("less").onclick = () => scale(zoom / 1.5);
  get("more").onclick = () => scale(zoom * 1.5);
  get("reset").onclick = () => scale(1);
  box.addEventListener("keydown", (e) => {
    if (e.key === "+" || e.key === "=") scale(zoom * 1.5);
    if (e.key === "-") scale(zoom / 1.5);
    if (e.key === "0") scale(1);
  });
  const pos = (e) => {
    const r = pad.getBoundingClientRect();
    return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2];
  };
  const measure = () => {
    const [p, q = p] = pointers.values();
    return [
      (p[0] + q[0]) / 2,
      (p[1] + q[1]) / 2,
      Math.hypot(q[0] - p[0], q[1] - p[1]),
    ];
  };
  pad.onpointerdown = (e) => {
    if (e.button !== 0) return;
    pad.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, pos(e));
    gesture = measure();
    if (pointers.size !== 1) {
      lastTap = null;
      return;
    }
    if (
      lastTap &&
      performance.now() - lastTap.time < 300 &&
      Math.hypot(lastTap.x - gesture[0], lastTap.y - gesture[1]) < 22
    ) {
      scale(zoom === 1 ? 2.5 : 1, ...gesture);
      lastTap = null;
    } else lastTap = { time: performance.now(), x: gesture[0], y: gesture[1] };
  };
  pad.onpointermove = (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, pos(e));
    const next = measure();
    if (lastTap && Math.hypot(lastTap.x - next[0], lastTap.y - next[1]) > 10)
      lastTap = null;
    x += next[0] - gesture[0];
    y += next[1] - gesture[1];
    if (gesture[2] > 0) scale((zoom * next[2]) / gesture[2], ...next);
    else draw();
    gesture = next;
  };
  pad.onpointerup =
    pad.onpointercancel =
    pad.onlostpointercapture =
      (e) => {
        pointers.delete(e.pointerId);
        gesture = pointers.size ? measure() : null;
      };
  pad.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      scale(zoom * Math.exp(-e.deltaY * 0.002), ...pos(e));
    },
    { passive: false },
  );
  window.addEventListener("resize", draw, opts);
  img.onload = draw;
  img.src = src;
  draw();
}
