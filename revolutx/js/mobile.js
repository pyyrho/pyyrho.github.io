import {releaseAlerts} from "./hosting.js";
import * as db from "./store.js";
// Lock direction only after a clear horizontal movement. Native scrolling,
// text selection, browser zoom and scrollable code/table regions keep priority.
export function installSwipe(openMenu, cancelHold) {
  const media = matchMedia("(max-width:735px)");
  const body = document.body;
  const sidebar = document.getElementById("sidebar");
  const scrim = document.getElementById("scrim");
  const content = document.querySelector(".shell");
  let drag;
  function finish(event) {
    const d = drag;
    drag = null;
    if (!d) return;
    cancelAnimationFrame(d.frame);
    if (!d.active) return;
    const completed =
      event?.type === "touchend" &&
      media.matches &&
      !document.querySelector("dialog[open]");
    if (completed && event.cancelable) event.preventDefault();
    const distance = d.distance;
    const enough =
      distance >= Math.min(62, d.width * 0.21) ||
      (distance > 30 &&
        distance / Math.max(1, performance.now() - d.time) > 0.42);
    body.classList.remove("dragging-menu");
    sidebar.style.removeProperty("--drawer-x");
    scrim.style.removeProperty("--drawer-opacity");
    content?.style.removeProperty("--drawer-progress");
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
      if (Math.max(Math.abs(dx), dy) < 7) return;
      if (
        dx < 1.18 * dy ||
        dx <= 0 ||
        window.getSelection()?.isCollapsed === false
      )
        return finish();
      drag.active = true;
      cancelHold();
      body.classList.add("dragging-menu");
    }
    if (event.cancelable) event.preventDefault();
    drag.distance = Math.max(0, Math.min(dx, drag.width));
    if (!drag.frame) drag.frame = requestAnimationFrame(() => {
      if (!drag) return;
      drag.frame = 0;
      const amount = drag.open ? drag.width - drag.distance : drag.distance;
      sidebar.style.setProperty("--drawer-x", amount - drag.width + "px");
      scrim.style.setProperty("--drawer-opacity", amount / drag.width);
      content?.style.setProperty("--drawer-progress", amount / drag.width);
    });
  }
  // Register before touchstart. WebViews can commit to scrolling before
  // a lazily registered listener receives its first cancelable move.
  document.addEventListener("touchmove", move, {passive:false});
  document.addEventListener(
    "touchstart",
    (event) => {
      if (drag) finish();
      if (
        !media.matches ||
        event.touches.length !== 1 ||
        document.querySelector("dialog[open]") ||
        event.target.closest("input:not([type=text]),select,video,audio,[contenteditable=true],[data-no-swipe]") ||
        (event.target.matches("input,textarea") &&
          (event.target.value || event.target === document.activeElement))
      )
        return;
      for (let p = event.target; p && p !== body; p = p.parentElement)
        if (
          p.scrollWidth > p.clientWidth + 2 &&
          (p.scrollLeft > 0 || p.matches("pre, table, .katex-display, .prefs-nav")) &&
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

    },
    { passive: true },
  );
  document.addEventListener("touchend", finish, { passive: false });
  document.addEventListener("touchcancel", finish, { passive: true });
  window.addEventListener("blur", finish);
  media.addEventListener("change", finish);
}

let permission = "unknown";
let consent = null;
export function androidPermission(message) {
  if (
    !window.RxAndroid ||
    !["ask", "allowed", "blocked"].includes(message.value)
  )
    return;
  permission = message.value;
  window.RxAndroid.sdk = Number(message.sdk);
  if (message.completed === "true" && consent) consent(permission);
}

function askAndroid() {
  if (permission === "allowed") return Promise.resolve(permission);
  return new Promise((resolve) => {
    const timer = setTimeout(() => finish("timeout"), 90000);
    const finish = (answer) => {
      if (consent !== finish) return;
      consent = null;
      clearTimeout(timer);
      resolve(answer);
    };
    consent = finish;
    window.RxAndroid.send("requestAlerts");
  });
}

// Only a user gesture can subscribe this device. Preferences alone never
// create a Web Push subscription or grant the OS permission.
export const pushCapable=()=>!window.RxAndroid && "PushManager" in window && "serviceWorker" in navigator && db.scope!=="guest";
export function pushActive(scope){
  try{return pushCapable() && localStorage.getItem("rx-push-scope")===scope;}catch{return false;}
}
export async function unsubscribeUpdates(){
  if(!pushCapable())return;
  try{
    localStorage.removeItem("rx-push-scope");
    const reg=await navigator.serviceWorker.getRegistration("./");
    const sub=await reg?.pushManager?.getSubscription();
    await sub?.unsubscribe();
  }catch{}
}
export async function enableClosed(scope){
  if(!pushCapable() || notificationState(scope,"updates")!=="on")return false;
  const reg=await navigator.serviceWorker.getRegistration("./");
  if(!reg?.pushManager)return false;
  const {key}=await releaseAlerts({action:"key"});
  if(!/^[A-Za-z0-9_-]{87}$/.test(key)||db.scope!==scope)return false;
  const bytes=Uint8Array.from(atob(key.replaceAll("-","+").replaceAll("_","/")+"="),c=>c.charCodeAt(0));
  let sub=await reg.pushManager.getSubscription();
  const previous=new Uint8Array(sub?.options?.applicationServerKey||[]);
  if(sub&&(previous.length!==bytes.length || previous.some((n,i)=>bytes[i]!==n))){
    await sub.unsubscribe();
    sub=null;
  }
  if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});
  try{
    if(scope!==db.scope||!wantsAlerts(scope,"updates"))throw Error();
    await db.sync();
    if(scope!==db.scope||!wantsAlerts(scope,"updates"))throw Error();
    const {ok}=await releaseAlerts({action:"subscribe",url:sub.endpoint,key,version:document.querySelector('meta[name="rx-release"]').content});
    if(!ok || db.scope!==scope)throw Error();
    localStorage.setItem("rx-push-scope",scope);
    return true;
  }catch{
    await sub.unsubscribe().catch(()=>{});
    return false;
  }
}
// Consent belongs to the account. Browser/OS permission belongs to this device.
export function wantsAlerts(scope, kind="replies") {
  if(scope!==db.scope)return false;
  const saved = db.pref("alerts-"+kind,null);
  if(saved!==null)return saved===true;
  try{return kind==="replies" && localStorage.getItem("rx-notify:"+scope)==="yes";}catch{return false;}
}
export function restoreAlerts(synced=false){
  const scope=db.scope;
  if ((synced || scope==="guest") && db.pref("alerts-replies",null)===null && wantsAlerts(scope)) {
    void db.savePref("alerts-replies",true).catch(()=>{});
  }
  window.RxAndroid?.send("scheduleUpdates",{enabled:notificationState(scope,"updates")==="on"});
}
export function notificationState(scope,kind="replies") {
  let allowed;
  if(window.RxAndroid){
    if(permission==="blocked") return "blocked";
    allowed=permission==="allowed";
  }else{
    if(!isSecureContext || !("Notification" in window) ||
       !("serviceWorker" in navigator) || !("ServiceWorkerRegistration" in window) ||
       !ServiceWorkerRegistration.prototype.showNotification) return "unsupported";
    if(Notification.permission==="denied")return "blocked";
    allowed=Notification.permission==="granted";
  }
  return !wantsAlerts(scope,kind) ? "off" : allowed ? "on" : "pending";
}
export const notificationHelp={
  on:"Acompanhe o progresso e a conclusão enquanto o aplicativo estiver em execução. O conteúdo da conversa fica oculto.",
  off:"Receba um aviso quando a resposta ficar pronta em segundo plano.",
  pending:"Sua escolha está salva. Autorize as notificações neste dispositivo para recebê-las.",
  blocked:"O sistema bloqueou os avisos. Confira as permissões de notificação deste dispositivo.",
  unsupported:"No iPhone, adicione o site à Tela de Início pelo Safari e abra o ícone. É preciso um navegador com suporte a notificações."
};
export async function toggleNotifications(scope,kind="replies",forget=false){
  if(!["replies","updates"].includes(kind)||db.scope!==scope)return;
  const state=notificationState(scope,kind);
  if(state==="on"||forget){
    await db.savePref("alerts-"+kind,false);
    if(db.scope!==scope)return;
    if(kind==="updates"&&pushCapable()){
      await unsubscribeUpdates();
      if(scope===db.scope)await releaseAlerts({action:"remove"}).catch(()=>{});
    }
    if(kind==="replies"){
      try{localStorage.removeItem("rx-notify:"+scope);}catch{}
      window.RxAndroid?.send("clearReplies");
    }
    restoreAlerts();
    if(!window.RxAndroid){
      const reg=await navigator.serviceWorker?.getRegistration("./");
      for(const n of (await reg?.getNotifications?.())||[])
        if(kind==="replies"?n.tag.startsWith("rx-reply-"):n.tag==="rx-update") n.close();
    }
    return "Avisos desativados.";
  }
  if(state==="blocked"||state==="unsupported")return notificationHelp[state];
  if(window.RxAndroid){
    if(consent)return "Conclua o pedido de permissão do Android.";
    if(await askAndroid()!=="allowed")return notificationHelp.blocked;
  }else{
    const answer=Notification.permission==="granted"?"granted":await Notification.requestPermission();
    if(answer!=="granted")return answer==="denied"?notificationHelp.blocked:"Avisos não ativados.";
    const reg=await navigator.serviceWorker.getRegistration("./");
    if(!reg?.active)return "A instalação continua. Tente novamente em instantes.";
  }
  if(db.scope!==scope)return;
  await db.savePref("alerts-"+kind,true);
  if(db.scope!==scope)return;
  if(kind==="replies")try{localStorage.removeItem("rx-notify:"+scope);}catch{}
  restoreAlerts();
  return "Avisos ativados neste dispositivo.";
}
// Only these local labels are displayed. Neither prompts nor filenames are
// included in system notifications, even if a project has a custom title.
const categories = {
  reply: ["Preparando resposta", "Resposta pronta"],
  image: ["Preparando sua imagem", "Imagem pronta"],
  video: ["Preparando seu vídeo", "Vídeo pronto"],
  site: ["Criando seu site", "Site pronto"],
  project: ["Montando o projeto", "Projeto pronto"],
};
export async function notifyReply(scope, thread, stillAway, type = "reply", working = false) {
  const permitted = () => db.scope === scope && stillAway() && notificationState(scope) === "on";
  if (!permitted()) return;
  const kind = Object.hasOwn(categories, type) ? type : "reply";
  if (window.RxAndroid) {
    window.RxAndroid.send("replyAlert", { thread, kind, working });
    return;
  }
  const reg = await navigator.serviceWorker.getRegistration("./");
  if (!reg?.active || !permitted()) return;
  const tag = "rx-reply-" + (working ? "working-" : "") + thread;
  await reg.showNotification("Revolutx · " + categories[kind][working ? 0 : 1], {
    body: working ? "Toque para acompanhar a conversa." : "Toque para ver o resultado.",
    tag, silent: working, data: { thread },
    icon: new URL("icon-192.png", reg.scope).href,
    badge: new URL("art/notification-badge.png", reg.scope).href,
  });
  if (working && !permitted()) await clearProgress(thread);
}
export async function clearProgress(thread) {
  if (window.RxAndroid) return window.RxAndroid.send("dismissProgress", { thread });
  const reg = await navigator.serviceWorker?.getRegistration("./");
  const tag = "rx-reply-working-" + thread;
  for (const n of (await reg?.getNotifications?.({tag})) || []) if (n.tag === tag) n.close();
}
