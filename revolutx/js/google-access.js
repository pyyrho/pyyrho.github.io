import { discoverWorker, googleClient, enter } from "./hosting.js";
import { mountGoogle } from "./native-ui.js";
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
  await mountGoogle(document.querySelector("#google-entry"), (credential) => {
    proof = credential;
    form.hidden = true;
    form.reset();
    return complete();
  });
}
