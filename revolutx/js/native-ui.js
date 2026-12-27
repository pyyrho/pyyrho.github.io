import { esc } from "./icons.js";
import { googleClient, resetRequest, hasLoginMail } from "./hosting.js";
let gis, unmountGoogle, startingAndroid = false, lastLaunch = -Infinity;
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
    <div id="google-entry"></div>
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
  const button = dialog.querySelector("#google-entry .rx-gsi-ready");
  return !!button && activeGoogle?.reusable?.(button) === true;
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
  panel.querySelector(".login-options").hidden = second;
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
// Explicit recovery action for devices without a usable Google provider.
export async function androidBrowserGoogle(...args) {
  if (nativeAttempt || startingAndroid || returning?.busy ||
      (returning && performance.now() - lastLaunch < 1500)) return;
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
    if (!data.credential) throw Error();
    await flow.onCredential(data.credential);
  } catch {
    flow.busy = false;
    if (flow.valid())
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
      const timer = setTimeout(fail, 10000);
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
  if (!window.RxAndroid && googleClient()) void loadGoogle().catch(() => {});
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

export async function mountGoogle(
  target,
  onCredential,
  fallback = true,
  nonce = "",
) {
  if (!target?.isConnected) return;
  unmountGoogle?.();
  if (!googleClient()) {
    target.textContent = "Google indisponível. Entre com o e-mail da conta.";
    return;
  }
  const status = document.createElement("p"),
    slot = document.createElement("div");
  slot.className = "rx-gsi-slot";
  status.className = "google-feedback";
  status.setAttribute("role", "status");
  target.replaceChildren(slot, status);
  if (window.RxAndroid) {
    const button = immediateGoogleOption();
    button.href = "#";
    const alternate = document.createElement("button");
    alternate.type = "button";
    alternate.className = "textlink";
    alternate.hidden = true;
    alternate.textContent = "Continuar em aba segura";
    const valid = () => target.isConnected && !!target.closest("dialog")?.open &&
      !target.closest("[hidden]");
    const report = (text, recover) => {
      status.textContent = text;
      if (recover) alternate.hidden = false;
    };
    button.onclick = (e) => {
      e.preventDefault();
      void androidGoogle(onCredential, report, valid);
    };
    alternate.onclick = () => void androidBrowserGoogle(onCredential, report, valid);
    slot.append(button);
    target.append(alternate);
    return;
  }
  if (fallback && target.closest("dialog")) {
    const help = document.createElement("details"),
      summary = document.createElement("summary"),
      link = googleAccessLink();
    help.className = "google-recovery";
    help.hidden = true;
    summary.textContent = "Problemas com o Google?";
    link.textContent = "Acessar em tela inteira";
    help.append(summary, link);
    target.append(help);
  }
  // Reserve the final button space, even when the SDK is cached. Only the
  // official control can receive a click or initiate a web login.
  const pending = immediateGoogleOption();
  pending.removeAttribute("href");
  pending.onclick = null;
  pending.inert = true;
  pending.classList.add("rx-google-loading");
  pending.setAttribute("aria-label", "Carregando acesso pelo Google");
  slot.setAttribute("aria-busy", "true");
  slot.append(pending);
  let timer, resizeTimer, swapTimer, stopped = false, busy = false, choosing = false, generation = 0,
    observer, insertion,
    width = 0;
  const dialog = target.closest("dialog");
  // A queued close event may arrive after the same dialog has reopened.
  const onClose = () => {
    if (!target.isConnected || (!dialog.open && !attempt.reusable(slot.querySelector(".rx-gsi-ready")))) reset();
  };
  const reset = () => {
    stopped = true;
    if (unmountGoogle === reset) unmountGoogle = null;
    clearTimeout(swapTimer);
    clearTimeout(timer);
    clearTimeout(resizeTimer);
    generation++;
    observer?.disconnect();
    insertion?.disconnect();
    dialog?.removeEventListener("close", onClose);
    if (activeGoogle === attempt) activeGoogle = null;
  };
  const theme = document.documentElement.dataset.theme;
  const client = googleClient();
  const attempt = {
    reusable(button) {
      return target.id === "google-entry" && dialog && !nonce && !stopped && !busy &&
        !choosing && target.isConnected && button?.parentNode === slot &&
        theme === document.documentElement.dataset.theme && client === googleClient() &&
        !status.textContent && !slot.querySelector(".rx-gsi-pending");
    },
    async complete(credential) {
      if (busy || stopped || !credential || !target.isConnected || (dialog && !dialog.open) ||
          target.closest("[hidden]")) return;
      busy = true;
      choosing = false;
      slot.inert = true;
      clearTimeout(timer);
      status.textContent = "Conectando sua conta…";
      try {
        await onCredential(credential);
      } finally {
        busy = false;
        slot.inert = false;
        status.textContent = "";
      }
    },
  };
  unmountGoogle = reset;
  dialog?.addEventListener("close", onClose);
  try {
    if (!window.google?.accounts?.id) {
      if (!slot.firstChild)
        status.textContent = "Carregando acesso pelo Google…";
      await loadGoogle();
    }
    if (stopped || !target.isConnected || (dialog && !dialog.open)) return reset();
    activeGoogle = attempt;
    if (configuredId !== googleClient() + nonce) {
      google.accounts.id.initialize({
        client_id: googleClient(),
        ...(nonce ? { nonce } : {}),
        callback: (r) => activeGoogle?.complete(r.credential),
        use_fedcm_for_button: true,
        use_fedcm_for_prompt: true,
        button_auto_select: false,
        auto_select: false,
        itp_support: true,
      });
      configuredId = googleClient() + nonce;
    }
    const draw = () => {
      if (!target.isConnected) {
        reset();
        return;
      }
      if (busy || choosing || stopped || (dialog && !dialog.open)) return;
      const available = Math.min(400, Math.floor(target.clientWidth));
      // A keyboard or scrollbar can resize the container during a tap.
      if (!available || (width && available >= width - 6 && available - width < 64)) return;
      width = available;
      const revision = ++generation;
      // Keep the visible button until the official replacement has laid out.
      slot.querySelector(".rx-gsi-pending")?.remove();
      const next = document.createElement("div");
      insertion?.disconnect();
      next.className = "rx-gsi-pending";
      next.style.width = available + "px";
      next.inert = true;
      slot.append(next);
      google.accounts.id.renderButton(next, {
        type: available < 200 ? "icon" : "standard",
        theme:
          document.documentElement.dataset.theme === "dark"
            ? "filled_black"
            : "outline",
        shape: "pill",
        size: "large",
        ...(available >= 200 ? { width: available } : {}),
        text: "continue_with",
        locale: "pt_BR",
        click_listener: () => {
          if (stopped || busy) return;
          choosing = true;
          status.textContent = "Escolha sua conta Google para continuar.";
          clearTimeout(timer);
          timer = setTimeout(() => {
            choosing = false;
            if (target.isConnected) {
              status.textContent = "Tente de novo ou entre com e-mail.";
              const help = target.querySelector(".google-recovery");
              if (help) help.hidden = false;
            }
          }, 20000);
        },
      });
      const swap = () => {
        if (stopped || revision !== generation || !next.isConnected) return;
        clearTimeout(swapTimer);
        if (choosing || busy) { next.remove(); width = 0; return; }
        if (!next.firstElementChild) {
          next.remove();
          if (!slot.querySelector(".rx-gsi-ready")) failed();
          return;
        }
        insertion?.disconnect();
        slot.removeAttribute("aria-busy");
        next.inert = false;
        next.className = "rx-gsi-ready";
        for (const child of Array.from(slot.children)) if (child !== next) child.remove();
      };
      // GIS can insert its iframe after renderButton returns. Keep the
      // placeholder (or the previous live button) until the new one loads.
      function watch() {
        if (revision !== generation || stopped || !next.firstElementChild) return;
        const iframe = next.querySelector("iframe");
        if (!iframe && !next.querySelector("button,[role=button]")) return;
        insertion.disconnect();
        const ready = () => requestAnimationFrame(() => requestAnimationFrame(swap));
        if (iframe) iframe.addEventListener("load", ready, {once:true});
        else ready();
      }
      insertion = new MutationObserver(watch);
      insertion.observe(next, {childList:true, subtree:true});
      clearTimeout(swapTimer);
      swapTimer = setTimeout(() => {
        if (!next.isConnected || stopped || revision !== generation) return;
        insertion.disconnect();
        next.remove();
        if (!slot.querySelector(".rx-gsi-ready")) failed();
      }, 10000);
      watch();
    };
    status.textContent = "";
    draw();
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          try { draw(); } catch { failed(); }
        }, 180);
      });
      observer.observe(target);
    }
  } catch {
    failed();
  }
  function failed() {
    if (stopped || !target.isConnected) return;
    reset();
    slot.removeAttribute("aria-busy");
    slot.replaceChildren();
    // Full-page login is available only via the explicit recovery link.
    const help = target.querySelector(".google-recovery");
    if (help) help.hidden = false;
    status.textContent = "Não foi possível carregar o Google. ";
    const again = document.createElement("button");
    again.className = "textlink";
    again.type = "button";
    again.textContent = "Tentar novamente";
    again.onclick = () => {
      reset();
      void mountGoogle(target, onCredential, fallback, nonce);
    };
    status.append(again);
  }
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
