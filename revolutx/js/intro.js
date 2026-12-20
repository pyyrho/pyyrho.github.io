// Reuse the actual launch screen in Settings. One animation, one duration.
let active;
export function playIntro() {
  if (active) return active;
  const reduce = matchMedia("(prefers-reduced-motion:reduce)");
  const root = document.documentElement;
  const copy = document.querySelector("#rx-launch-preview");
  if (
    !copy ||
    document.hidden ||
    root.hasAttribute("data-launch") ||
    reduce.matches
  )
    return Promise.resolve();
  const previous = document.activeElement;
  const panel = copy.content.firstElementChild.cloneNode(true);
  panel.classList.add("brand-intro");
  panel.setAttribute("aria-label", "Prévia da abertura Revolutx");
  const skip = panel.querySelector("button");
  let done,
    ending = false;
  active = new Promise((resolve) => {
    done = resolve;
  });
  function finish() {
    if (ending) return;
    ending = true;
    clearTimeout(timer);
    document.removeEventListener("keydown", key, true);
    document.removeEventListener("visibilitychange", finish);
    reduce.removeEventListener("change", finish);
    panel.classList.add("leaving");
    setTimeout(
      () => {
        panel.remove();
        root.removeAttribute("data-launch");
        window.dispatchEvent(new Event("rx-launch-end"));
        if (previous?.isConnected) previous.focus({ preventScroll: true });
        active = null;
        done();
      },
      reduce.matches ? 0 : 220,
    );
  }
  function key(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      finish();
    }
    if (e.key === "Tab") {
      e.preventDefault();
      skip.focus();
    }
  }
  skip.onclick = finish;
  document.addEventListener("keydown", key, true);
  document.addEventListener("visibilitychange", finish);
  reduce.addEventListener("change", finish);
  panel
    .querySelector(".launch-line")
    .addEventListener("animationiteration", finish, { once: true });
  const timer = setTimeout(finish, 2350);
  root.setAttribute("data-launch", "");
  document.body.append(panel);
  skip.focus({ preventScroll: true });
  return active;
}
