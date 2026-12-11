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
else
  await mountGoogle(
    document.querySelector("#google-entry"),
    async (credential) => {
      try {
        status.textContent = "Conectando sua conta…";
        await enter("google", { credential });
        try {
          sessionStorage.setItem("rx-return-from-google", "1");
        } catch {}
        location.replace(back.href);
      } catch (e) {
        status.textContent =
          e.message || "Não foi possível concluir a entrada. Tente novamente.";
      }
    },
  );
