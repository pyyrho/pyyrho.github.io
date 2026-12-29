import {
  discoverWorker,
  googleClient,
  enter,
  resetRequest,
} from "./hosting.js";
import { mountGoogle } from "./native-ui.js";
document.documentElement.dataset.theme=matchMedia("(prefers-color-scheme:light)").matches?"light":"dark";
const challenge = location.hash.match(/^#android=([a-f0-9]{64})$/)?.[1];
const android =
  !!challenge ||
  new URLSearchParams(location.search).get("app") === "android" ||
  location.hash.startsWith("#android");
const back = new URL("./", location.href);
let route;
if (!android)
  try {
    route = sessionStorage.getItem("rx-login-route");
    sessionStorage.removeItem("rx-login-route");
  } catch {}
if (route?.startsWith("#")) back.hash = route;
if (!android) {
  const button = document.querySelector("#go-back");
  button.href = back.href;
  button.hidden = false;
}
const status = document.querySelector("#login-status");
const discovery = discoverWorker();
if (!googleClient()) await discovery;
if (android) {
  document.querySelector("h1").textContent = "Entrar no RevolutX";
  document.querySelector("main > p").textContent =
    "Escolha uma conta para voltar ao aplicativo.";
  document.querySelector("#go-back").hidden = true;
}
if (android && !challenge)
  status.textContent =
    "Esta entrada expirou. Reabra o RevolutX no celular e toque em Entrar.";
else if (!googleClient())
  status.textContent =
    "O Google está indisponível. Volte para entrar com e-mail.";
else {
  const form = document.querySelector("#link-form");
  let proof,
    busy = false;
  async function complete(extra = {}) {
    if (!proof || busy) return;
    busy = true;
    try {
      status.textContent = "Conectando sua conta…";
      if (challenge) {
        const { code } = await resetRequest("android-start", {
          challenge,
          credential: proof,
        });
        if (!/^[a-f0-9]{64}$/.test(code))
          throw Error("Tente entrar novamente.");
        proof = "";
        document.querySelector("#google-entry").replaceChildren();
        status.textContent =
          "Conta confirmada. Volte ao aplicativo em até 90 segundos.";
        const a = document.querySelector("#go-back");
        a.hidden = false;
        a.className = "primary";
        a.textContent = "Voltar ao aplicativo";
        a.href =
          "intent://google/" +
          code +
          "#Intent;scheme=revolutx;package=app.revolutx.android;end";
        // Some browsers require a second gesture. Never navigate to the
        // web studio or open a new browser session to complete app login.
        const deadline = Date.now() + 90000;
        const expire = () => {
          a.hidden = true;
          a.removeAttribute("href");
          status.textContent =
            "Este retorno terminou. Se precisar, inicie uma nova entrada pelo aplicativo.";
        };
        a.onclick = (event) => {
          if (Date.now() >= deadline) {
            event.preventDefault();
            expire();
          }
        };
        setTimeout(expire, 90000);
        a.focus();
        try {
          location.replace(a.href);
        } catch {}
        return;
      }
      await enter("google", { credential: proof, ...extra });
      try {
        sessionStorage.setItem("rx-return-from-google", "1");
      } catch {}
      location.replace(back.href);
    } catch (e) {
      if (e.code === "link_required") {
        form.hidden = false;
        status.textContent =
          "Este e-mail tem senha. Confirme para reunir os registros sincronizados e manter o plano. As sessões antigas serão encerradas. Se continuar sem vincular, novas compras ficam bloqueadas.";
      } else
        status.textContent =
          e.message || "Não foi possível entrar. Tente novamente.";
    } finally {
      busy = false;
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    void complete({ linkPassword: form.elements.password.value });
  };
  document.querySelector("#skip-link").onclick = () =>
    complete({ separate: true });
  await mountGoogle(
    document.querySelector("#google-entry"),
    (credential) => {
      proof = credential;
      form.hidden = true;
      form.reset();
      return complete();
    },
    !challenge,
    challenge,
    !!challenge || new URLSearchParams(location.search).get("open")==="1",
  );
}
