import { esc } from "./icons.js";
import { googleClient } from "./hosting.js";
let gis;
export function authForm(register) {
  return (
    '<form id="auth-form" class="native-form" data-method="' +
    (register ? "register" : "login") +
    '"><label>E-mail<input name="email" type="email" autocomplete="email" inputmode="email" maxlength="254" required></label><label>Senha<input name="password" type="password" autocomplete="' +
    (register ? "new-password" : "current-password") +
    '" minlength="' +
    (register ? 10 : 1) +
    '" maxlength="256" required></label>' +
    (register ? "<small>Use pelo menos 10 caracteres.</small>" : "") +
    '<button class="primary" id="auth-button">' +
    (register ? "Criar conta" : "Entrar") +
    "</button></form>" +
    (!register
      ? '<button type="button" class="textlink rx-forgot" data-act="forgot">Esqueci minha senha</button>'
      : "") +
    '<p id="auth-result" role="status" class="error"></p><div id="google-entry"></div><button class="textlink" data-act="' +
    (register ? "auth-login" : "auth-register") +
    '">' +
    (register ? "Já tenho conta" : "Criar uma conta") +
    '</button><p class="rx-legal">Ao continuar, você aceita os <a href="./termos.html" target="_blank" rel="noopener">Termos de uso</a> e pode consultar a <a href="./privacidade.html" target="_blank" rel="noopener">Política de privacidade</a>.</p>'
  );
}
let activeGoogle, configuredId;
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
export async function mountGoogle(target, onCredential, fallback = true) {
  if (!googleClient() || !target?.isConnected) return;
  const status = document.createElement("p"),
    slot = document.createElement("div");
  status.className = "google-feedback";
  status.setAttribute("role", "status");
  target.replaceChildren(slot, status);
  if (fallback && target.closest("dialog")) {
    const help = document.createElement("details"),
      summary = document.createElement("summary"),
      link = document.createElement("a");
    help.className = "google-recovery";
    summary.textContent = "Problemas com o Google?";
    link.href = "./google-access.html";
    link.textContent = "Acessar em tela inteira";
    link.onclick = () => {
      try {
        sessionStorage.setItem("rx-login-route", location.hash);
      } catch {}
    };
    help.append(summary, link);
    target.append(help);
  }
  let timer,
    observer,
    width = 0;
  const reset = () => {
    clearTimeout(timer);
    observer?.disconnect();
    if (activeGoogle === attempt) activeGoogle = null;
  };
  const attempt = {
    async complete(credential) {
      if (!target.isConnected || (dialog && !dialog.open)) return;
      clearTimeout(timer);
      status.textContent = "Conectando sua conta…";
      try {
        await onCredential(credential);
      } finally {
        status.textContent = "";
      }
    },
  };
  const dialog = target.closest("dialog");
  dialog?.addEventListener("close", reset, { once: true });
  try {
    status.textContent = "Carregando acesso pelo Google…";
    await loadGoogle();
    if (!target.isConnected || (dialog && !dialog.open)) return;
    activeGoogle = attempt;
    if (configuredId !== googleClient()) {
      google.accounts.id.initialize({
        client_id: googleClient(),
        callback: (r) => activeGoogle?.complete(r.credential),
        use_fedcm_for_button: true,
        use_fedcm_for_prompt: true,
        button_auto_select: false,
        auto_select: false,
        itp_support: true,
      });
      configuredId = googleClient();
    }
    const draw = () => {
      if (!target.isConnected || (dialog && !dialog.open)) {
        reset();
        return;
      }
      const available = Math.min(400, Math.floor(target.clientWidth));
      if (!available || width === available) return;
      width = available;
      slot.replaceChildren();
      google.accounts.id.renderButton(slot, {
        type: "standard",
        theme:
          document.documentElement.dataset.theme === "dark"
            ? "filled_black"
            : "outline",
        shape: "rectangular",
        size: "large",
        width: available,
        text: "continue_with",
        locale: "pt_BR",
        click_listener: () => {
          status.textContent = "Escolha sua conta Google para continuar.";
          clearTimeout(timer);
          timer = setTimeout(() => {
            if (target.isConnected)
              status.textContent =
                "A entrada ainda não voltou do Google. Toque novamente no botão ou entre com e-mail.";
          }, 20000);
        },
      });
    };
    status.textContent = "";
    draw();
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(draw);
      observer.observe(target);
    }
  } catch {
    if (!target.isConnected) return;
    status.textContent = "Não foi possível carregar o Google. ";
    const again = document.createElement("button");
    again.className = "textlink";
    again.type = "button";
    again.textContent = "Tentar novamente";
    again.onclick = () => {
      reset();
      void mountGoogle(target, onCredential, fallback);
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
