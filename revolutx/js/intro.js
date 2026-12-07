let activeIntro = null;

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

/** Play the launch mark or replay it from appearance preferences. */
export function playIntro({ preview = false } = {}) {
  if (activeIntro) return activeIntro;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  if (reduced.matches || document.hidden || !document.body)
    return Promise.resolve();

  const previousFocus = document.activeElement;
  const overlay = element("div", "brand-intro");
  overlay.setAttribute("role", "region");
  overlay.setAttribute(
    "aria-label",
    preview ? "Prévia da abertura Revolutx" : "Abertura Revolutx",
  );

  const stage = element("div", "brand-intro__stage");
  stage.setAttribute("aria-hidden", "true");
  const mark = element("div", "brand-intro__mark");
  // Each layer preserves the supplied silhouette and its negative space.
  for (let index = 0; index < 9; index += 1) {
    const side = element("i", "brand-intro__side");
    side.style.setProperty("--depth", String(index));
    mark.append(side);
  }
  mark.append(element("i", "brand-intro__face"));
  stage.append(mark);
  const signature = element("div", "brand-intro__signature", "Revolutx");
  signature.setAttribute("aria-hidden", "true");
  const skip = element("button", "brand-intro__skip", "Pular abertura");
  skip.type = "button";
  overlay.append(stage, signature, skip);

  let resolveIntro;
  activeIntro = new Promise((resolve) => {
    resolveIntro = resolve;
  });
  const result = activeIntro;
  let finished = false;
  let timer;
  const finish = () => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("visibilitychange", onVisibility);
    reduced.removeEventListener("change", onReduced);
    overlay.remove();
    if (
      previousFocus instanceof HTMLElement &&
      previousFocus.isConnected &&
      previousFocus !== document.body
    ) {
      previousFocus.focus({ preventScroll: true });
    }
    activeIntro = null;
    resolveIntro();
  };
  const onKey = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      finish();
    } else if (event.key === "Tab") {
      event.preventDefault();
      skip.focus({ preventScroll: true });
    }
  };
  const onVisibility = () => {
    if (document.hidden) finish();
  };
  const onReduced = () => {
    if (reduced.matches) finish();
  };

  skip.addEventListener("click", finish, { once: true });
  overlay.addEventListener("animationend", (event) => {
    if (event.target === overlay && event.animationName === "rxIntroFade")
      finish();
  });
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("visibilitychange", onVisibility);
  reduced.addEventListener("change", onReduced);
  document.body.append(overlay);
  skip.focus({ preventScroll: true });
  timer = setTimeout(finish, 2420);
  return result;
}
