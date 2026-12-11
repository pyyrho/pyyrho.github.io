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
    '</button></form><p id="auth-result" role="status" class="error"></p><div id="google-entry"></div><button class="textlink" data-act="' +
    (register ? "auth-login" : "auth-register") +
    '">' +
    (register ? "Já tenho conta" : "Criar uma conta") +
    "</button>"
  );
}
export async function mountGoogle(target, onCredential) {
  if (!googleClient() || !target?.isConnected) return;
  try {
    if (!window.google?.accounts && !gis)
      gis = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://accounts.google.com/gsi/client";
        script.async = true;
        script.onload = resolve;
        script.onerror = () => {
          gis = null;
          script.remove();
          reject(Error());
        };
        document.head.append(script);
      });
    if (gis) await gis;
    if (!target.isConnected) return;
    google.accounts.id.initialize({
      client_id: googleClient(),
      callback: (r) => {
        if (target.isConnected) void onCredential(r.credential);
      },
      ux_mode: "popup",
      auto_select: false,
    });
    google.accounts.id.renderButton(target, {
      type: "standard",
      theme: "outline",
      shape: "pill",
      text: "continue_with",
      locale: "pt_BR",
    });
  } catch {
    if (target.isConnected)
      target.textContent = "Google indisponível neste momento.";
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
