import {
  discoverWorker,
  googleClient,
  enter,
  resetRequest,
} from "./hosting.js";
import { mountGoogle } from "./native-ui.js";
const challenge = location.hash.match(/^#android=([a-f0-9]{64})$/)?.[1];
const back = new URL("./", location.href);
let route;
try {
  route = sessionStorage.getItem("rx-login-route");
  sessionStorage.removeItem("rx-login-route");
} catch {}
if (route?.startsWith("#")) back.hash = route;
document.querySelector("#go-back").href = back.href;
const status = document.querySelector("#login-status");
const discovery = discoverWorker();
if (!googleClient()) await discovery;
if (!googleClient())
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
        a.className = "primary";
        a.textContent = "Voltar ao aplicativo";
        a.href =
          "intent://google/" +
          code +
          "#Intent;scheme=revolutx;package=app.revolutx.android;end";
        a.focus();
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
  );
}
