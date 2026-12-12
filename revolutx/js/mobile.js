// Lock direction only after a clear horizontal movement. Native scrolling,
// text selection, browser zoom and scrollable code/table regions keep priority.
export function installSwipe(openMenu, cancelHold) {
  const media = matchMedia("(max-width:735px)");
  const body = document.body;
  const sidebar = document.getElementById("sidebar");
  let drag;
  function finish(event) {
    const d = drag;
    drag = null;
    if (!d) return;
    document.removeEventListener("touchmove", move);
    if (!d.active) return;
    const completed =
      event?.type === "touchend" &&
      media.matches &&
      !document.querySelector("dialog[open]");
    if (completed && event.cancelable) event.preventDefault();
    const distance = d.distance;
    const enough =
      distance >= Math.min(82, d.width * 0.26) ||
      (distance > 36 &&
        distance / Math.max(1, performance.now() - d.time) > 0.42);
    body.classList.remove("dragging-menu");
    body.style.removeProperty("--drawer-x");
    body.style.removeProperty("--drawer-opacity");
    if (completed && enough) openMenu(!d.open);
  }
  function move(event) {
    if (
      !drag ||
      event.touches.length !== 1 ||
      !media.matches ||
      document.querySelector("dialog[open]")
    )
      return finish();
    const { clientX, clientY } = event.touches[0];
    const dx = (clientX - drag.x) * (drag.open ? -1 : 1);
    const dy = Math.abs(clientY - drag.y);
    if (!drag.active) {
      if (Math.max(Math.abs(dx), dy) < 9) return;
      if (
        dx < 1.6 * dy ||
        dx <= 0 ||
        !event.cancelable ||
        window.getSelection()?.isCollapsed === false
      )
        return finish();
      drag.active = true;
      cancelHold();
      body.classList.add("dragging-menu");
    }
    if (event.cancelable) event.preventDefault();
    drag.distance = Math.max(0, Math.min(dx, drag.width));
    const amount = drag.open ? drag.width - drag.distance : drag.distance;
    body.style.setProperty("--drawer-x", amount - drag.width + "px");
    body.style.setProperty("--drawer-opacity", amount / drag.width);
  }
  document.addEventListener(
    "touchstart",
    (event) => {
      if (drag) finish();
      if (
        !media.matches ||
        event.touches.length !== 1 ||
        document.querySelector("dialog[open]") ||
        event.target.closest(
          "input,textarea,select,video,audio,pre,table,[contenteditable],.composer",
        )
      )
        return;
      for (let p = event.target; p && p !== body; p = p.parentElement)
        if (
          p.scrollWidth > p.clientWidth + 2 &&
          /auto|scroll/.test(getComputedStyle(p).overflowX)
        )
          return;
      const { clientX: x, clientY: y } = event.touches[0];
      drag = {
        x,
        y,
        time: performance.now(),
        width: sidebar.offsetWidth,
        open: body.classList.contains("menu-open"),
      };
      document.addEventListener("touchmove", move, { passive: false });
    },
    { passive: true },
  );
  document.addEventListener("touchend", finish, { passive: false });
  document.addEventListener("touchcancel", finish, { passive: true });
  window.addEventListener("blur", finish);
  media.addEventListener("change", finish);
}

export function notificationState(scope) {
  if (
    !isSecureContext ||
    !("Notification" in window) ||
    !("serviceWorker" in navigator) ||
    !("ServiceWorkerRegistration" in window) ||
    !ServiceWorkerRegistration.prototype.showNotification
  )
    return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  try {
    if (
      Notification.permission === "granted" &&
      localStorage.getItem("rx-notify:" + scope) === "yes"
    )
      return "on";
  } catch {}
  return "off";
}
export const notificationHelp = {
  on: "Você receberá um aviso quando a resposta ficar pronta em segundo plano. Mantenha o aplicativo aberto.",
  off: "Receba um aviso neste dispositivo ao sair da conversa enquanto o aplicativo continua aberto.",
  blocked:
    "Para permitir avisos, abra as permissões deste site no navegador, libere as notificações e volte aqui.",
  unsupported:
    "Este navegador não oferece notificações aqui. Tente abrir o aplicativo instalado.",
};
export async function toggleNotifications(scope) {
  const state = notificationState(scope);
  const key = "rx-notify:" + scope;
  if (state === "on") {
    localStorage.removeItem(key);
    const reg = await navigator.serviceWorker.getRegistration("./");
    for (const n of (await reg?.getNotifications?.()) || [])
      if (n.tag.startsWith("rx-reply-")) n.close();
    return "Notificações desativadas.";
  }
  if (state !== "off") return notificationHelp[state];
  const permission =
    Notification.permission === "granted"
      ? "granted"
      : await Notification.requestPermission();
  if (permission !== "granted")
    return permission === "denied"
      ? notificationHelp.blocked
      : "Notificações não ativadas.";
  const reg = await navigator.serviceWorker.getRegistration("./");
  if (!reg?.active)
    return "O aplicativo ainda está sendo instalado. Tente de novo em instantes.";
  localStorage.setItem(key, "yes");
  return "Notificações ativadas neste dispositivo.";
}
export async function notifyReply(scope, thread, stillAway) {
  if (!stillAway() || notificationState(scope) !== "on") return;
  const reg = await navigator.serviceWorker.getRegistration("./");
  if (!reg?.active || !stillAway() || notificationState(scope) !== "on") return;
  await reg.showNotification("Revolutx", {
    body: "Sua resposta está pronta. Toque para abrir a conversa.",
    tag: "rx-reply-" + thread,
    data: { thread },
    icon: new URL("icon-192.png", reg.scope).href,
    badge: new URL("art/notification-badge.png", reg.scope).href,
  });
}
