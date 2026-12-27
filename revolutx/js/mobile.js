import {releaseAlerts} from "./hosting.js";
import * as db from "./store.js";
// The browser owns vertical scrolling and pinch zoom. Only the drawer and
// its shade change during a drag, without inherited styles on the whole chat.
export function installSwipe(openMenu, cancelHold) {
  const media = matchMedia("(max-width:735px)");
  const body = document.body;
  const sidebar = document.getElementById("sidebar");
  const scrim = document.getElementById("scrim");
  const dialog = document.getElementById("dialog");
  const excluded = "input,select,video,audio,textarea,[contenteditable=true],[data-no-swipe],pre,table,.katex-display,.prefs-nav,.rx-screen,.pc-host";
  let drag = null, skipTap = false;

  function finish(event) {
    const d = drag;
    if (!d || (event?.pointerId != null && event.pointerId !== d.id)) return;
    drag = null;
    if (!d.active) return;
    skipTap = true;
    const commit = event?.type === "pointerup" && media.matches && !dialog.open;
    const delta = d.position - d.start;
    const recent = commit && event.timeStamp - d.time < 85;
    const flick = recent && Math.abs(d.speed) > .43 && Math.abs(delta) > 14;
    const threshold = Math.min(62, d.width * .21);
    const next = flick ? d.speed > 0 : d.open ? delta > -threshold : delta > threshold;
    body.classList.remove("dragging-menu");
    sidebar.style.removeProperty("transform");
    scrim.style.removeProperty("opacity");
    if (commit && next !== d.open) openMenu(next);
  }

  function move(event) {
    const d = drag;
    if (!d || event.pointerId !== d.id) return;
    const dx = event.clientX - d.x;
    if (!d.active) {
      const dy = Math.abs(event.clientY - d.y);
      if (Math.max(Math.abs(dx), dy) < 6) return;
      if ((d.open ? -dx : dx) <= dy * 1.14 || dialog.open ||
          window.getSelection()?.isCollapsed === false) return finish();
      d.width = sidebar.offsetWidth;
      if (!d.width) return finish();
      d.start = d.open ? d.width : 0;
      // Reverse an unfinished slide at its actual position, even on fast swipes.
      if (sidebar.getAnimations?.().length && window.DOMMatrixReadOnly) {
        const matrix = new DOMMatrixReadOnly(getComputedStyle(sidebar).transform);
        d.start = Math.max(0, Math.min(d.width, d.width + matrix.m41));
      }
      d.active = true;
      cancelHold();
      if (d.target.hasPointerCapture?.(d.id) === false) {
        try { d.target.setPointerCapture(d.id); } catch {}
      }
      body.classList.add("dragging-menu");
    }
    const elapsed = event.timeStamp - d.time;
    if (elapsed > 0) d.speed = (event.clientX - d.lastX) / elapsed;
    d.time = event.timeStamp;
    d.lastX = event.clientX;
    const position = Math.max(0, Math.min(d.width, d.start + dx));
    if (position === d.position) return;
    d.position = position;
    sidebar.style.transform = "translate3d(" + (position - d.width) + "px,0,0)";
    scrim.style.opacity = String(position / d.width);
  }

  document.addEventListener("pointerdown", (event) => {
    skipTap = false;
    if (drag) finish();
    if (!media.matches || !event.isPrimary || event.pointerType === "mouse" ||
        event.button !== 0 || dialog.open || event.target.closest(excluded)) return;
    drag = {
      id: event.pointerId, target: event.target, open: body.classList.contains("menu-open"),
      x: event.clientX, lastX: event.clientX, y: event.clientY, time: event.timeStamp, speed: 0,
    };
  }, {passive:true});
  document.addEventListener("pointermove", move, {passive:true});
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"])
    document.addEventListener(name, finish, {passive:true});
  document.addEventListener("click", event => {
    if (skipTap && event.detail) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
    skipTap = false;
  }, true);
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
  on:"Acompanhe o andamento da resposta enquanto o aplicativo estiver em execução. As notificações ocultam o conteúdo da conversa.",
  off:"Receba um aviso quando a resposta estiver pronta, mesmo em segundo plano.",
  pending:"Sua escolha está salva. Autorize as notificações neste dispositivo para recebê-las.",
  blocked:"O sistema bloqueou os avisos. Confira as permissões de notificação deste dispositivo.",
  unsupported:"No iPhone, use o Safari para adicionar o site à Tela de Início e abra o aplicativo pelo ícone. O navegador precisa aceitar notificações."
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
  await reg.showNotification("RevolutX · " + categories[kind][working ? 0 : 1], {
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
