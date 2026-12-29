import {supportsKeys, keyPanel} from "./passkeys.js";
import { esc } from "./icons.js";
import {
  securityRequest,
  saveSession,
  hasRecoveryMail,
  resetRequest,
  testStripe,
  savedSession,
} from "./hosting.js";
import { mountGoogle } from "./native-ui.js";
import { plans } from "./plan-catalog.js";

const ordinary = (label, act, style = "outline") =>
  '<button type="button" class="' +
  style +
  '" data-act="' +
  act +
  '">' +
  label +
  "</button>";
const emailField =
  '<label>E-mail<input type="email" name="email" inputmode="email" autocomplete="email" maxlength="254" required></label>';
const current =
  '<label>Senha atual do RevolutX<input name="password" type="password" autocomplete="current-password" maxlength="256" required></label>';
const next =
  '<label>Nova senha<input type="password" name="next" autocomplete="new-password" minlength="10" maxlength="256" required><small>Use pelo menos 10 caracteres.</small></label><label>Repita a nova senha<input type="password" name="repeat" autocomplete="new-password" minlength="10" maxlength="256" required></label>';
const hint =
  '<p class="rx-account-result" role="status" aria-live="polite"></p>';
const action = (label) =>
  '<button type="submit" class="primary">' + label + "</button>";
const back = ordinary("Voltar", "security", "textlink");
const help = (msg) => '<p class="help">' + msg + "</p>";
const form = (content) =>
  '<form class="native-form rx-security">' + content + "</form>" + hint;
const support = '<a href="mailto:revolutx.ai@gmail.com">Falar com o suporte</a>';
function message(text) {
  const el = document.querySelector(".rx-account-result");
  if (el) el.textContent = text;
}
function wire(fn) {
  const f = document.querySelector("form.rx-security");
  let busy = false;
  async function run(e) {
    e.preventDefault();
    if (busy) return;
    busy = true;
    const submit = f.querySelector('[type="submit"]');
    if (submit) submit.disabled = true;
    try {
      message("Verificando…");
      await fn(Object.fromEntries(new FormData(f)), f);
    } catch (err) {
      if (f.isConnected) message(err.message);
    } finally {
      busy = false;
      if (submit) submit.disabled = false;
    }
  }
  f.addEventListener("submit", run);
  return f;
}
function checkNext(data) {
  if (data.next !== data.repeat) throw Error("As senhas não coincidem.");
}
export function recoveryCard(show, code, title, exit) {
  show(
    title,
    '<div class="rx-security">' +
      help(
        "Guarde este código em um local seguro fora do aplicativo. Ele só é exibido uma vez e permite redefinir a senha uma única vez. O código anterior foi invalidado.",
      ) +
      '<code class="rx-rescue" tabindex="0">' +
      esc(code) +
      "</code>" +
      ordinary("Copiar código", "copy-recovery") +
      hint +
      ordinary("Já guardei", exit, "primary") +
      "</div>",
  );
  const button = document.querySelector('[data-act="copy-recovery"]');
  button.onclick = async (e) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(code);
      message("Código copiado. Guarde-o em um local seguro.");
    } catch {
      const range = document.createRange();
      range.selectNodeContents(document.querySelector(".rx-rescue"));
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      message("Selecione Copiar no seu aparelho.");
    }
  };
}
export function emailCode(show, email, signin) {
  show(
    "Entrar com código",
    form(
      '<div class="rx-identity"><small>E-mail da conta</small><strong>' + esc(email) + '</strong></div>' +
      '<input type="hidden" name="email">' +
      '<label>Código de 6 dígitos<input name="code" class="login-digits" type="text" autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" placeholder="000000" required></label>' +
      action("Entrar") +
      ordinary("Reenviar código", "resend-login") +
      ordinary("Voltar ao login", "auth-login", "textlink"),
    ),
  );
  const f = wire(async data => {
    if (sending) return;
    resend.disabled = true;
    await signin("code-login", { email, code: data.code });
    if (f.isConnected && Date.now() >= until) resend.disabled = false;
  });
  f.elements.email.value = email;
  const resend = f.querySelector('[data-act="resend-login"]');
  let until = 0, sending = false;
  function countdown() {
    if (!f.isConnected) return;
    const left = Math.ceil((until - Date.now()) / 1000);
    resend.textContent = left > 0 ? "Reenviar em " + left + " s" : "Reenviar código";
    resend.disabled = left > 0;
    if (left > 0) setTimeout(countdown, 1000);
  }
  async function request(e) {
    e?.stopPropagation();
    if (sending || resend.disabled) return;
    sending = resend.disabled = true;
    const submit = f.querySelector('[type="submit"]');
    submit.disabled = true;
    message("Solicitando o código…");
    try {
      await resetRequest("code-request", { email });
      if (!f.isConnected) return;
      message("Se o e-mail estiver cadastrado, use o código mais recente. Ele vale por 10 minutos. Confira também a pasta de spam.");
      until = Date.now() + 60000;
      countdown();
      f.elements.code.value = "";
      f.elements.code.focus();
    } catch (err) {
      if (f.isConnected) message(err.message || "Confira sua conexão e tente novamente.");
      resend.disabled = false;
    } finally {
      sending = submit.disabled = false;
    }
  }
  resend.onclick = request;
  void request();
}

export function forgot(show, email = "") {
  const mail = hasRecoveryMail();
  show(
    "Recuperar senha",
    '<div class="rx-reset">' +
    form(
      emailField +
      '<div class="reset-method" role="group" aria-label="Confirmar identidade" hidden>' +
        '<button type="button" aria-pressed="true">Com código</button>' +
        '<button type="button" aria-pressed="false">Com Google</button>' +
      '</div>' +
      '<div class="reset-by-code">' +
        '<label>Código de recuperação<input name="code" autocomplete="one-time-code" autocapitalize="characters" autocorrect="off" spellcheck="false" required maxlength="64"></label>' +
        (mail ? ordinary("Enviar código por e-mail", "send-recovery", "textlink") : "") +
      '</div>' +
      next +
      action("Redefinir senha") +
      '<section id="rx-gmail-recover" hidden>' +
        help("Confirme o mesmo Gmail para salvar a nova senha.") +
        '<div id="rx-reset-google"></div></section>',
    ) +
    '<details class="rx-legal"><summary>Precisa de ajuda?</summary>' +
      '<p>Use seu último código de recuperação ou gere um novo em <strong>Conta e segurança</strong> em um dispositivo conectado.</p>' +
      '<p>Nunca compartilhe senhas ou códigos.</p>' + support + '</details>' +
    ordinary("Voltar ao login", "auth-login", "textlink") + '</div>',
  );
  async function reset(data, proof) {
    checkNext(data);
    const result = await resetRequest("reset", {
      email: data.email, password: data.next, ...proof,
    });
    if (f.isConnected) recoveryCard(show, result.code, "Senha redefinida", "auth-login");
  }
  const f = wire(async data => {
    if (!gmail.hidden) throw Error("Confirme sua conta pelo botão do Google.");
    await reset(data, {code: data.code});
  });
  f.elements.email.value = email;
  const gmail = f.querySelector("#rx-gmail-recover");
  const methods = f.querySelector(".reset-method");
  const [byCode, byGoogle] = methods.querySelectorAll("button");
  let mounted = false;
  function choose(useGoogle) {
    methods.hidden = !/@gmail\.com$/i.test(f.elements.email.value.trim());
    useGoogle = useGoogle && !methods.hidden;
    message("");
    byCode.setAttribute("aria-pressed", String(!useGoogle));
    byGoogle.setAttribute("aria-pressed", String(useGoogle));
    gmail.hidden = !useGoogle;
    f.querySelector(".reset-by-code").hidden = useGoogle;
    f.elements.code.disabled = useGoogle;
    f.querySelector('[type="submit"]').hidden = useGoogle;
    if (!useGoogle || mounted) return;
    mounted = true;
    void mountGoogle(gmail.querySelector("#rx-reset-google"), async credential => {
      if (!f.isConnected || gmail.hidden || !f.reportValidity()) return;
      try {
        await reset(Object.fromEntries(new FormData(f)), {credential});
      } catch (e) {
        if (f.isConnected) message(e.message);
      }
    }, false);
  }
  byCode.onclick = () => choose(false);
  byGoogle.onclick = () => choose(true);
  f.elements.email.addEventListener("input", () => choose(false));
  choose(false);
  const send = f.querySelector('[data-act="send-recovery"]');
  if (send) send.onclick = async e => {
    e.stopPropagation();
    if (!f.elements.email.reportValidity()) return;
    send.disabled = true;
    const address = f.elements.email.value;
    try {
      await resetRequest("recover", { email: address });
      if (f.isConnected && gmail.hidden && address === f.elements.email.value)
        message("Se a conta tiver senha, procure o código na caixa de entrada e na pasta de spam. Ele vale por 15 minutos.");
      setTimeout(() => { send.disabled = false; }, 60000);
    } catch (error) {
      if (f.isConnected) message(error.message);
      send.disabled = false;
    }
  };
}
export function linkDialog(show, credential, signin, allowSeparate = true) {
  show(
    "Vincular acessos",
    help(
      "Já existe uma conta com esse e-mail. Confirme a senha do RevolutX para reunir as conversas sincronizadas, manter a assinatura e entrar pelos dois métodos.",
    ) +
      help(
        "A foto e as preferências do perfil Google já configuradas têm prioridade. Sincronize outros aparelhos antes de unir as contas. As sessões anteriores serão encerradas.",
      ) +
      form(current + action("Vincular e entrar")) +
      ordinary("Esqueci minha senha", "forgot", "textlink") +
      (allowSeparate
        ? ordinary(
            "Continuar pelo Google sem vincular",
            "skip-link",
            "textlink",
          )
        : "") +
      help(
        "Enquanto os acessos estiverem separados, novas assinaturas ficarão bloqueadas.",
      ),
  );
  const submit = async (options) => {
    await signin("google", { credential, ...options });
  };
  wire((data) => submit({ linkPassword: data.password }));
  const skip = document.querySelector('[data-act="skip-link"]');
  if (skip)
    skip.onclick = (e) => {
      e.stopPropagation();
      void submit({ separate: true });
    };
}
export async function securityPanel(show, signin, deleted, changed) {
  const token = savedSession()?.token;
  if (!token) return;
  show(
    "Conta e segurança",
    '<div id="rx-security-loading" class="help">Consultando a conta…</div>',
  );
  const node = document.querySelector("#rx-security-loading");
  let info;
  try {
    info = await securityRequest("status");
  } catch (e) {
    if (node.isConnected) node.textContent = e.message;
    return;
  }
  if (
    !node.isConnected ||
    !node.closest("dialog")?.open ||
    token !== savedSession()?.token
  )
    return;
  const loginMethod = info.google
    ? info.password
      ? "Google e senha"
      : "Google"
    : "E-mail e senha";
  const link = info.collision || !info.google;
  show(
    "Conta e segurança",
    '<div class="rx-security"><div class="rx-identity"><strong>' +
      esc(info.email) +
      "</strong><small>" +
      loginMethod +
      "</small></div>" +
      (info.collision
        ? help(
            "Vincule seus acessos para usar o mesmo plano e histórico nos dois métodos.",
          )
        : "") +
      (supportsKeys() ? ordinary("Chaves de acesso", "keys") : "") +
      (link ? ordinary("Vincular ao Google", "link-accounts") : "") +
      (info.google && info.collision
        ? ""
        : ordinary(
            info.password ? "Alterar senha" : "Criar senha",
            "password",
          )) +
      (info.password
        ? help(
            info.recovery
              ? "Seu código está ativo. Gerar outro invalida o anterior."
              : "Crie um código para recuperar o acesso se esquecer sua senha.",
          ) +
          ordinary(
            info.recovery
              ? "Substituir código de recuperação"
              : "Gerar código de recuperação",
            "code",
          )
        : "") +
      (Number.isInteger(info.sessions)
        ? help(
            info.sessions === 1
              ? "Só esta sessão está ativa."
              : info.sessions +
                  " sessões ativas, incluindo esta. As sessões duram até 30 dias.",
          )
        : "") +
      (info.sessions > 1 ? ordinary("Sair das outras sessões", "revoke") : "") +
      "<hr>" +
      ordinary("Excluir minha conta", "erase", "outline rx-danger") +
      hint +
      "</div>",
  );
  const root = document.querySelector(".rx-security");
  root.addEventListener("click", (e) => {
    const target = e.target.closest("button[data-act]");
    if (!target) return;
    e.stopPropagation();
    e.preventDefault();
    const act = target.dataset.act;
    if (act === "keys") {
      void keyPanel(show,()=>securityPanel(show,signin,deleted,changed));
      return;
    }
    if (act === "link-accounts") {
      show(
        "Vincular ao Google",
        help(
          "Escolha a conta Google de " +
            esc(info.email) +
            ". Em seguida, confirme a senha do RevolutX.",
        ) +
          '<div id="rx-link-google"></div>' +
          hint,
      );
      void mountGoogle(
        document.querySelector("#rx-link-google"),
        (credential) => linkDialog(show, credential, signin, false),
        false,
      );
      return;
    }
    const removing = act === "erase";
    const revoking = act === "revoke";
    const title = revoking
      ? "Sair das outras sessões"
      : removing
        ? "Excluir minha conta"
        : act === "password"
          ? "Definir nova senha"
          : "Código de recuperação";
    const confirm = removing
      ? '<label>Digite EXCLUIR para confirmar<input name="confirmation" required pattern="EXCLUIR" autocomplete="off" spellcheck="false"></label>'
      : "";
    show(
      title,
      help(
        revoking
          ? "Confirme sua identidade para encerrar as outras sessões. Você permanecerá conectado neste dispositivo."
          : removing
            ? "A exclusão é permanente. Ela remove o perfil, as conversas, as memórias e as preferências da conta. Se quiser uma cópia, exporte seus dados em Ajustes antes de continuar. Uma assinatura ativa precisa ser encerrada primeiro."
            : act === "password"
              ? "A alteração encerra suas outras sessões e gera um novo código de recuperação."
              : "Guarde o novo código fora do RevolutX. O anterior será invalidado.",
      ) +
        form(
          (act === "password" ? next : "") +
            confirm +
            (info.password ? current : "") +
            (info.password
              ? action(
                  revoking
                    ? "Sair das outras sessões"
                    : removing
                      ? "Excluir definitivamente"
                      : act === "password"
                        ? "Salvar nova senha"
                        : "Gerar código",
                )
              : "") +
            (info.google
              ? help(
                  (info.password ? "Ou confirme" : "Confirme") +
                    " sua identidade com o Google para " +
                    (removing
                      ? "excluir definitivamente a conta."
                      : "concluir."),
                ) + '<div id="rx-check-google"></div>'
              : ""),
        ) +
        (removing ? ordinary("Planos e uso", "go-plans", "textlink") : "") +
        back,
    );
    let busy = false;
    async function perform(data, credential) {
      if (busy || token !== savedSession()?.token) return;
      checkNext(data);
      if (removing && data.confirmation !== "EXCLUIR")
        throw Error("Digite EXCLUIR para confirmar.");
      busy = true;
      try {
        const value = await securityRequest(act, {
          password: data.password,
          credential,
          next: data.next,
          confirmation: data.confirmation,
        });
        if (value.revoked) {
          show(
            "Outras sessões encerradas",
            help("Apenas esta sessão continua ativa.") + back,
          );
          return;
        }
        if (value.deleted) {
          await deleted(value);
          return;
        }
        if (value.session && token === savedSession()?.token) {
          await saveSession(value.session);
          changed(value.session.user);
        }
        recoveryCard(
          show,
          value.code,
          act === "password" ? "Senha salva" : "Código de recuperação",
          "security",
        );
      } catch (err) {
        if (err.code === "manage") message(err.message);
        throw err;
      } finally {
        busy = false;
      }
    }
    const f = wire((data) => {
      if (!info.password) throw Error("Confirme com o Google.");
      return perform(data);
    });
    if (info.google)
      void mountGoogle(
        document.querySelector("#rx-check-google"),
        async (credential) => {
          for (const el of f.querySelectorAll('input:not([name="password"])'))
            if (!el.reportValidity()) return;
          try {
            await perform(Object.fromEntries(new FormData(f)), credential);
          } catch (err) {
            message(err.message);
          }
        },
        false,
      );
  });
}

export async function stripePanel(show, enabled) {
  const explanation = enabled
    ? "Ambiente de teste da Stripe. Nenhum valor real será cobrado. As compras de teste não alteram seu plano."
    : "Os testes de pagamento estão indisponíveis. Você pode testar os recursos de cada plano em Planos e uso.";
  show(
    "Testar Stripe",
    '<div class="rx-security">' +
      help(explanation) +
      (enabled
        ? '<div id="rx-test-plans"></div>' +
          ordinary("Atualizar resultados", "sandbox") +
          help(
            'Use o <a target="_blank" rel="noopener" href="https://docs.stripe.com/testing">cartão de teste oficial</a> somente se a página indicar o ambiente de teste. Ao voltar, abra esta janela para conferir a assinatura e testar o cancelamento.',
          )
        : "") +
      hint +
      "</div>",
  );
  if (!enabled) return;
  const el = document.querySelector("#rx-test-plans");
  const buttons = [];
  for (const tier of ["prisma", "apex"]) {
    const section = document.createElement("section");
    el.append(section);
    section.innerHTML =
      "<strong>" +
      esc(plans[tier].name) +
      "</strong><small>Consultando…</small>";
    try {
      const status = await testStripe("status", tier);
      section.querySelector("small").textContent =
        status.tier === tier
          ? status.ending
            ? "Cancelamento agendado"
            : "Pagamento confirmado"
          : status.existing
            ? "Assinatura pendente"
            : "Sem assinatura de teste";
      for (const command of ["checkout", "portal"]) {
        if (command === "checkout" ? status.existing : !status.manage) continue;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "outline";
        btn.textContent =
          command === "portal"
            ? "Portal de teste"
            : "Simular R$ " + plans[tier].monthly / 100 + "/mês";
        section.append(btn);
        buttons.push(btn);
        btn.onclick = async () => {
          buttons.forEach((b) => (b.disabled = true));
          try {
            const url = await testStripe(command, tier);
            if (el.isConnected && el.closest("dialog")?.open) {
              sessionStorage.setItem("rx-test-back", "yes");
              location.assign(url);
            }
          } catch (e) {
            message(e.message);
            buttons.forEach((b) => (b.disabled = false));
          }
        };
      }
    } catch (e) {
      section.querySelector("small").textContent = e.message;
    }
  }
}
