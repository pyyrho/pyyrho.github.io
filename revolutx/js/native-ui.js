import { esc } from "./icons.js";
import { googleClient, resetRequest, hasLoginMail } from "./hosting.js";
import {embeddedBrowser, supportsKeys} from "./passkeys.js";
let gis, startingAndroid = false, lastLaunch = -Infinity;
export function authForm(register) {
  return `<form id="auth-form" class="native-form" data-method="${register ? "register" : "login"}">
    <input name="email" aria-label="E-mail" placeholder="E-mail" type="email" autocomplete="email" inputmode="email" enterkeyhint="next" maxlength="254" required>
    <div class="rx-secret" hidden>
      <input name="password" type="password" aria-label="Senha" placeholder="${register ? "Mínimo de 10 caracteres" : "Senha"}"
        autocomplete="${register ? "new-password" : "current-password"}" minlength="${register ? 10 : 1}" maxlength="256" required disabled>
      <button type="button" data-act="show-pass" aria-pressed="false">Mostrar</button>
    </div>
    <button class="primary" id="auth-button">Continuar</button>
  </form>
  <p id="auth-result" role="status" class="error"></p>
  <div class="login-options">
    <div class="login-rule">ou</div>
  </div>
  <div id="google-entry"></div>
  <div class="login-options">
    ${!register && supportsKeys()?'<button type="button" data-act="passkey-login" class="rx-passkey"><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="8" cy="9" r="4"/><path d="M1 20c0-6 12-6 12 0m6-7v8m0-3h3"/><circle cx="19" cy="10" r="3"/></svg>Usar chave de acesso</button>':""}
    <button type="button" class="textlink" data-act="${register ? "auth-login" : "auth-register"}">${register ? "Já tenho conta" : "Criar conta"}</button>
  </div>
  <div class="password-options" hidden>
    ${register ? "" : '<button type="button" class="outline" data-act="email-code" ' + (hasLoginMail() ? "" : "hidden") + '>Receber código por e-mail</button>'}
    <button type="button" class="textlink" data-act="auth-back">Voltar</button>
    ${register ? "" : '<button type="button" class="textlink" data-act="forgot">Esqueci minha senha</button>'}
  </div>
  <p class="rx-legal"><a href="./termos.html" target="_blank" rel="noopener">Termos de uso</a>
    <span aria-hidden="true"> · </span><a href="./privacidade.html" target="_blank" rel="noopener">Privacidade</a></p>`;
}
// Keep the official web button in its original document between opens.
// Detached iframes reload. Never retain credentials, or reuse a pending chooser.
export function resetLoginPanel(dialog) {
  const form = dialog.querySelector("#auth-form");
  if (!form || window.RxAndroid) return false;
  form.reset();
  form.elements.email.value = "";
  loginStep(form, false, false);
  return true;
}
export function loginStep(form, second, focus = true) {
  const panel = form.parentElement;
  const input = form.elements.password;
  input.disabled = !second;
  input.value = "";
  input.type = "password";
  const reveal = form.querySelector('[data-act="show-pass"]');
  reveal.setAttribute("aria-pressed","false");
  reveal.textContent = "Mostrar";
  panel.querySelector("#auth-result").textContent = "";
  form.querySelector(".rx-secret").hidden = !second;
  form.querySelector("#auth-button").textContent = !second ? "Continuar" :
    (form.dataset.method === "register" ? "Criar conta" : "Entrar");
  panel.querySelectorAll(".login-options,#google-entry").forEach(el=>el.hidden=second);
  panel.querySelector(".password-options").hidden = !second;
  if (focus) (second ? input : form.elements.email).focus();
}
let activeGoogle, configuredId, returning;
const hex = (bytes) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
let nativeAttempt;
export async function androidGoogle(onCredential, report, valid = () => true, resumable = false) {
  if (!window.RxAndroid?.chooseGoogle)
    return androidBrowserGoogle(onCredential, report, valid, resumable);
  if (nativeAttempt || startingAndroid || returning?.busy || !valid()) return;
  cancelGoogle();
  const attempt = nativeAttempt = {};
  try {
    const credential = await window.RxAndroid.chooseGoogle();
    if (nativeAttempt !== attempt || !valid()) return;
    if (credential) await onCredential(credential);
    else report("", true);
  } catch (error) {
    if (nativeAttempt === attempt && valid()) {
      // A provider cancellation can also mean a missing Android OAuth client.
      // Never guess the user's intent or reopen a picker automatically.
      const message = error?.code === "incomplete" ? "" :
        error?.code === "timeout" ? "O Google não respondeu a tempo." :
        "O Google não conseguiu confirmar a conta neste aparelho.";
      report(message, true);
    }
  } finally {
    if (nativeAttempt === attempt) nativeAttempt = null;
  }
}
// Start the Android login in the system browser, preserving the draft.
export async function androidBrowserGoogle(...args) {
  if (nativeAttempt || startingAndroid || returning?.busy || (returning && performance.now() - lastLaunch < 1500)) {
    if (args[3]) args[1]?.("");
    return;
  }
  startingAndroid = true;
  try {
    await prepareGoogle(...args);
  } catch {
    args[1]?.("Não consegui iniciar o Google. Tente de novo ou use o e-mail.");
  } finally {
    startingAndroid = false;
  }
}
async function prepareGoogle(
  onCredential,
  report,
  valid = () => true,
  resumable = false,
) {
  const verifier = hex(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = hex(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
    ),
  );
  returning = {
    onCredential,
    verifier,
    report,
    valid,
    until: Date.now() + 5 * 60 * 1000,
  };
  const flow = returning;
  localStorage.removeItem("rx-pending-google");
  // Only the ordinary login may be resumed after Android reclaims the
  // process. Password changes, deletion and account linking must restart.
  if (resumable && window.RxAndroid.seal) {
    try {
      const envelope = await window.RxAndroid.seal(
        JSON.stringify({ purpose: "signin", verifier, until: flow.until }),
      );
      if (returning !== flow) return;
      localStorage.setItem("rx-pending-google", envelope);
    } catch {}
  }
  if (returning === flow && flow.valid()) {
    lastLaunch = performance.now();
    window.RxAndroid.send("google", { challenge });
  }
}
export function cancelGoogle() {
  nativeAttempt = null;
  window.RxAndroid?.cancelGoogle?.();
  returning = null;
  localStorage.removeItem("rx-pending-google");
}
export function googleOpenFailed() {
  const flow = returning;
  cancelGoogle();
  if (flow?.valid()) flow.report("O navegador não abriu. Confira o navegador padrão ou entre com o e-mail.", true);
}
export async function returnGoogle(code, resume) {
  if (!/^[a-f0-9]{64}$/.test(code)) return;
  if (!returning && resume?.valid()) {
    const saved = localStorage.getItem("rx-pending-google");
    if (!saved) return;
    try {
      const data = JSON.parse(await window.RxAndroid.unseal(saved));
      if (
        data.purpose !== "signin" ||
        !data.verifier ||
        data.until < Date.now()
      )
        throw Error();
      if (
        !returning &&
        resume.valid() &&
        localStorage.getItem("rx-pending-google") === saved
      )
        returning = { ...resume, verifier: data.verifier, until: data.until };
    } catch {
      if (localStorage.getItem("rx-pending-google") === saved)
        localStorage.removeItem("rx-pending-google");
      resume.report("A entrada terminou. Escolha sua conta novamente.");
      return;
    }
  }
  const flow = returning;
  if (!flow || flow.busy || !flow.valid()) return;
  if (Date.now() > flow.until) {
    flow.report(
      "O tempo de entrada acabou. Toque no Google para tentar de novo.",
    );
    return;
  }
  try {
    flow.busy = true;
    const data = await resetRequest("android-finish", {
      code,
      verifier: flow.verifier,
    });
    if (returning !== flow || !flow.valid()) return;
    cancelGoogle();
    if (!data.credential) return flow.report("O Google não confirmou a conta. Tente de novo.");
    await flow.onCredential(data.credential);
  } catch {
    flow.busy = false;
    if (returning === flow && flow.valid())
      flow.report("Não foi possível voltar do Google. Tente entrar de novo.");
  }
}

function loadGoogle() {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (!gis)
    gis = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      const fail = () => {
        clearTimeout(timer);
        script.remove();
        gis = null;
        reject(Error("O Google não respondeu. Tente novamente."));
      };
      const timer = setTimeout(fail, 6500);
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.onerror = fail;
      script.onload = () => {
        clearTimeout(timer);
        if (window.google?.accounts?.id) resolve();
        else fail();
      };
      document.head.append(script);
    });
  return gis;
}
// Start only the script download for guests. Account selection still requires
// an explicit action in the sign-in dialog.
export function warmGoogle() {
  if (!window.RxAndroid && !embeddedBrowser() && googleClient()) void loadGoogle().catch(() => {});
}

function googleAccessLink() {
  const link = document.createElement("a");
  link.href = "./google-access.html";
  link.onclick = () => {
    try {
      sessionStorage.setItem("rx-login-route", location.hash);
    } catch {}
  };
  return link;
}

function immediateGoogleOption() {
  const link = googleAccessLink();
  link.className = "google-direct";
  link.innerHTML = `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24">
    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.57c2.09-1.92 3.27-4.75 3.27-8.09Z"/>
    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.76c-.99.66-2.25 1.05-3.71 1.05-2.86 0-5.29-1.93-6.16-4.53H2.15v2.84A11 11 0 0 0 12 23Z"/>
    <path fill="#FBBC05" d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.15a11 11 0 0 0 0 9.88Z"/>
    <path fill="#EA4335" d="M12 5.37c1.62 0 3.06.56 4.2 1.64l3.15-3.15A10.55 10.55 0 0 0 12 1a11 11 0 0 0-9.85 6.06L5.84 9.9C6.71 7.3 9.14 5.37 12 5.37Z"/>
  </svg>Continuar com o Google`;
  return link;
}

// A window owns its GIS control. Moving a live iframe between containers
// navigates it again, so leave the login slot attached across other sheets.
export function dialogContents(body, markup, keepGoogle) {
  const existing = keepGoogle && body.querySelector(":scope > #google-entry");
  if (!existing) {
    body.innerHTML = markup;
    return;
  }
  const next = document.createElement("template");
  next.innerHTML = markup;
  const marker = next.content.querySelector("#google-entry");
  existing.hidden = !marker;
  for (const node of [...body.childNodes]) if (node !== existing) node.remove();
  let before = true;
  for (const node of [...next.content.childNodes]) {
    if (node === marker) { before = false; continue; }
    body.insertBefore(node,before ? existing : null);
  }
}

const panels = new WeakMap();
function embeddedEntry(slot,status) {
  const a=immediateGoogleOption();
  const android=/Android/i.test(navigator.userAgent);
  const url=new URL("./google-access.html?open=1",location.href);
  // The in-app browser may forbid leaving the app. Never forward a session,
  // a draft, the account's e-mail or a return URL from the page.
  a.href=android?`intent://${url.host}${url.pathname}?open=1#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;S.browser_fallback_url=${encodeURIComponent(url.href)};end`:url.href;
  if(!android) {a.target="_blank";a.rel="noopener noreferrer"}
  a.onclick=()=>{
    status.textContent="Se o navegador não abrir, use o menu ⋯ e escolha “Abrir no navegador”. Você também pode entrar por e-mail aqui.";
  };
  slot.append(a);
}

export async function mountGoogle(target,onCredential,fallback=true,nonce="",offerPrompt=false) {
  if(!target?.isConnected)return;
  const dialog=target.closest("dialog");
  const client=googleClient();
  const stored=panels.get(target);
  if(stored && stored.client===client && stored.nonce===nonce){
    stored.activate(onCredential);
    return;
  }
  stored?.destroy();
  if(!client){
    target.textContent="Google indisponível. Entre com o e-mail da conta.";
    return;
  }
  const status=document.createElement("p"),slot=document.createElement("div");
  slot.className="rx-gsi-slot";
  status.className="google-feedback";
  status.setAttribute("role","status");
  target.replaceChildren(slot,status);
  const valid=()=>target.isConnected && !target.closest("[hidden]") && (!dialog || dialog.open);
  if(window.RxAndroid){
    const button=immediateGoogleOption();
    button.href="#";
    button.onclick=e=>{
      e.preventDefault();
      if(valid())void androidBrowserGoogle(onCredential,text=>status.textContent=text,valid);
    };
    slot.append(button);
    return;
  }
  if(embeddedBrowser()) {
    if(dialog && fallback)embeddedEntry(slot,status);
    else{
      slot.remove();
      status.textContent="O Google precisa do navegador do aparelho. No menu ⋯, escolha “Abrir no navegador” ou use o e-mail no RevolutX.";
    }
    return;
  }
  const pending=immediateGoogleOption();
  if(dialog && fallback) pending.href="./google-access.html?open=1";
  else {
    pending.removeAttribute("href");
    pending.onclick=null;
    pending.inert=true;
    pending.setAttribute("aria-hidden","true");
  }
  pending.classList.add("rx-google-loading");
  slot.append(pending);
  const cache=new Map();
  const login=dialog && target.id==="google-entry";
  let sdk=false, stopped=false, busy=false, timer, resize, themeWatch, chosen=false;
  let callback=onCredential, selected="", lastWidth=0;
  function close(){
    if(dialog?.open && target.isConnected && !target.hidden)return;
    chosen=false;
    clearTimeout(timer);
    status.replaceChildren();
    if(activeGoogle===panel)activeGoogle=null;
    if(!login || !target.isConnected)destroy();
  }
  function destroy(){
    stopped=true;
    dialog?.removeEventListener("close",close);
    clearTimeout(timer);
    themeWatch?.disconnect();
    resize?.disconnect();
    for(const b of cache.values())b.stop();
    cache.clear();
    panels.delete(target);
    if(activeGoogle===panel)activeGoogle=null;
  }
  function failed(){
    if(stopped || !target.isConnected)return;
    destroy();
    const retry=immediateGoogleOption();
    if(dialog && fallback)retry.href="./google-access.html?open=1";
    else {
      retry.href="#";
      retry.onclick=e=>{ e.preventDefault();void mountGoogle(target,callback,fallback,nonce,offerPrompt); };
    }
    slot.replaceChildren(retry);
    slot.removeAttribute("aria-busy");
    status.textContent=dialog && fallback ? "Toque para continuar pelo navegador." : "O Google não respondeu. Toque para tentar de novo.";
  }
  const panel={
    client,nonce,destroy,
    activate(fn) {
      callback=fn;
      chosen=false;
      clearTimeout(timer);
      status.replaceChildren();
      activeGoogle=panel;
      draw();
    },
    async complete(token){
      if(!chosen || stopped || !valid() || busy || !token || activeGoogle!==panel)return;
      chosen=false;
      busy=true;
      clearTimeout(timer);
      slot.inert=true;
      try { await callback(token); }
      finally { slot.inert=false;busy=false;draw(); }
    }
  };
  panels.set(target,panel);
  dialog?.addEventListener("close",close);
  panel.activate(onCredential);

  function display() {
    const actual=cache.get(selected);
    const ready=!!actual?.ready;
    for(const [key,item] of cache){
      const visible=key===selected && ready;
      item.node.inert=!visible;
      item.node.className=visible?"rx-gsi-ready":"rx-gsi-pending";
    }
    pending.hidden=ready;
    slot.setAttribute("aria-busy",String(!ready));
  }
  function render(key,dark,width) {
    if(cache.has(key))return;
    const node=document.createElement("div");
    node.className="rx-gsi-pending";
    node.inert=true;
    node.style.width=width+"px";
    slot.append(node);
    let frame,watchdog;
    const observer=new MutationObserver(watch);
    const item={node,ready:false,stop(){clearTimeout(watchdog);observer.disconnect();node.remove()}};
    cache.set(key,item);
    function loaded(){
      if(stopped || cache.get(key)!==item || item.ready)return;
      clearTimeout(watchdog);
      observer.disconnect();
      item.ready=true;
      display();
    }
    function watch(){
      if(stopped || item.ready)return;
      const iframe=node.querySelector("iframe");
      if(iframe && iframe!==frame){
        frame=iframe;
        iframe.addEventListener("load",loaded,{once:true});
      }
      // GIS may render an immediately usable HTML button alongside a
      // zero-size iframe. The latter must not block a slow connection.
      if(node.querySelector("button,[role=button]")) loaded();
    }
    observer.observe(node,{childList:true,subtree:true});
    watchdog=setTimeout(()=>{
      if(!item.ready && !stopped){
        item.stop();
        cache.delete(key);
        if(selected===key)failed();
      }
    },10000);
    google.accounts.id.renderButton(node,{
      type:width<200?"icon":"standard",theme:dark?"filled_black":"outline",shape:"pill",size:"large",
      ...(width>=200?{width}:{}),text:"continue_with",locale:"pt_BR",
      click_listener:()=>{
        if(busy || stopped || !valid() || key!==selected || activeGoogle!==panel)return;
        chosen=true;
        status.replaceChildren();
        clearTimeout(timer);
        timer=setTimeout(()=>{
          if(chosen && valid() && !busy){
            status.textContent="Se a janela não abriu, toque no Google novamente ou use o e-mail.";
          }
        },45000);
      },
    });
    watch();
  }

  function draw(){
    if(stopped)return;
    if(!target.isConnected)return destroy();
    if(!sdk || !valid() || busy)return;
    const available=Math.min(400,Math.floor(target.clientWidth));
    if(!available)return;
    // Ignore keyboard, transient scrollbar and fractional-pixel fluctuations.
    // Re-fit after a real size change, such as an orientation change.
    const width=lastWidth && available>=lastWidth && available-lastWidth<16 ? lastWidth :
      available<200 ? 40 : Math.floor(available/4)*4;
    const dark=document.documentElement.dataset.theme==="dark";
    if(width!==lastWidth){
      for(const b of cache.values())b.stop();
      cache.clear();
      lastWidth=width;
    }
    selected=dark?"dark":"light";
    slot.style.setProperty("--gsi-width",width+"px");
    try{
      render(selected,dark,width);
      // Cache both official themes inside the same slot. Only one receives input.
      if(login)render(dark?"light":"dark",!dark,width);
      display();
    }catch{failed()}
  }
  try{
    if(!window.google?.accounts?.id)await loadGoogle();
    if(stopped || !target.isConnected)return destroy();
    if(configuredId!==client+nonce){
      google.accounts.id.initialize({
        client_id:client,...(nonce?{nonce}:{}),
        callback:r=>activeGoogle?.complete(r.credential),
        use_fedcm_for_button:true,use_fedcm_for_prompt:true,button_auto_select:false,auto_select:false,itp_support:true,
      });
      configuredId=client+nonce;
    }
    sdk=true;
    themeWatch=new MutationObserver(draw);
    themeWatch.observe(document.documentElement,{attributes:true,attributeFilter:["data-theme"]});
    if(globalThis.ResizeObserver){
      resize=new ResizeObserver(draw);
      resize.observe(target);
    }
    draw();
    if(!dialog && offerPrompt && !stopped && valid() && google.accounts.id.prompt){
      chosen=true;
      try{google.accounts.id.prompt()}catch{}
    }
  }catch{failed()}
}


export function videoForm() {
  return '<form id="video-form" class="native-form"><label>Descreva a cena<textarea name="prompt" minlength="1" maxlength="1500" rows="4" placeholder="O que acontece? Como a câmera se move?" required></textarea></label><label>Formato<select name="aspect"><option value="16:9">Horizontal</option><option value="9:16">Vertical</option></select></label><small>Clipe de 4 segundos. Você pode acompanhar o pedido nesta conversa.</small><button class="primary">Gerar vídeo</button></form>';
}
export function videoMarkup(m) {
  if (!m.video) return "";
  if (typeof m.video.url === "string" && m.video.url.startsWith("https://"))
    return (
      '<video class="generated-video" src="' +
      esc(m.video.url) +
      '" controls playsinline preload="metadata"></video><a class="textlink" href="' +
      esc(m.video.url) +
      '" target="_blank" rel="noopener noreferrer">Abrir vídeo original</a>'
    );
  return m.video.failed
    ? ""
    : '<button class="outline" data-act="check-video" data-id="' +
        esc(m.id) +
        '">Consultar vídeo</button>';
}
