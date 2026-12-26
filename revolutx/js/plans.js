import { esc, icon } from "./icons.js";
import { plans, isPaid } from "./plan-catalog.js";
import { hasHostedEngine, hasBilling, hasPlanBackend } from "./hosting.js";
const price = (tier) =>
  new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
    minimumFractionDigits: 0,
  }).format(plans[tier].monthly / 100);
const calendar = new Intl.DateTimeFormat("pt-BR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "America/Sao_Paulo",
});
function control(action, label, primary = false, disabled = false, tier = "") {
  return (
    '<button type="button" class="' +
    (primary ? "primary" : "outline") +
    '" data-act="' +
    action +
    '" data-id="' +
    tier +
    '" ' +
    (disabled ? "disabled" : "") +
    ">" +
    esc(label) +
    (disabled ? "" : icon("arrow", 16)) +
    "</button>"
  );
}
const planEmblems = {
  essential: '<span class="mark"></span>',
  prisma: `<svg viewBox="0 0 80 80" focusable="false">
    <defs>
      <linearGradient id="prism-face" x1="0" y1="0" x2=".55" y2="1"><stop stop-color="#fff"/><stop offset=".54" stop-color="#cebaff"/><stop offset="1" stop-color="#7662ec"/></linearGradient>
      <linearGradient id="prism-base" x2=".75" y2="1"><stop stop-color="#a8caff"/><stop offset="1" stop-color="#4230bd"/></linearGradient>
    </defs>
    <g class="refract" stroke-linecap="round" stroke-width="3">
      <path d="M6 45L39 40" stroke="white"/>
      <path d="M39 40L73 23" stroke="#ff9edb"/>
      <path d="M39 40L74 31" stroke="#ffcf98"/>
      <path d="M39 40L75 39" stroke="#fff7bd"/>
      <path d="M39 40L75 47" stroke="#69f6ea"/>
      <path d="M39 40L72 55" stroke="#80a6ff"/>
    </g>
    <g class="gem" stroke-linejoin="round">
      <path d="M13 59L37 13L62 56L39 65Z" fill="url(#prism-base)" stroke="#eae1ff" stroke-width="1.5"/>
      <path d="M13 59L37 13L39 65Z" fill="url(#prism-face)"/>
      <path d="M37 13L62 56L39 65Z" fill="#624dd4" opacity=".6"/>
      <path d="M13 59L39 48L62 56L39 65Z" fill="#8c91ff"/>
      <path d="M13 59L39 48L39 65Z" fill="#e9ceff"/>
      <path d="M37 13L39 65M13 59L39 48L62 56" fill="none" stroke="#fff" stroke-width="1.1"/>
      <path d="M18 49L37 13L50 35L37 26Z" fill="#fff" opacity=".45"/>
    </g>
    <path class="flash" d="M37 4L39 11L46 13L39 15L37 22L35 15L28 13L35 11Z" fill="white"/>
  </svg>`,
  apex: `<svg viewBox="0 0 80 80" focusable="false">
    <defs>
      <linearGradient id="apex-face" x2=".8" y2="1"><stop stop-color="#e5ffff"/><stop offset=".55" stop-color="#70dbff"/><stop offset="1" stop-color="#5663ff"/></linearGradient>
      <linearGradient id="apex-deep" x2=".9" y2="1"><stop stop-color="#d9cdff"/><stop offset=".53" stop-color="#8f88ff"/><stop offset="1" stop-color="#4525bc"/></linearGradient>
    </defs>
    <g fill="none" stroke="#a9dcff" stroke-width="1.6">
      <path d="M7 55C-1 37 68 11 74 25"/>
    </g>
    <g class="gem">
      <path d="M40 8L62 37L40 70L18 37Z" fill="url(#apex-face)" stroke="#ceeaff" stroke-width="1.3"/>
      <path d="M40 8L62 37L40 70Z" fill="url(#apex-deep)"/>
      <path d="M40 8L31 40L18 37ZM40 8L49 40L40 44Z" fill="#fff" opacity=".54"/>
      <path d="M18 37L40 44L40 70Z" fill="#465de2"/>
      <path d="M62 37L40 44L40 70Z" fill="#5740bf"/>
      <path d="M31 41L40 70L49 41L40 44Z" fill="#71c5ff"/>
      <path d="M18 37L40 44L62 37M40 8V44" fill="none" stroke="#e1fdff" stroke-width="1.1"/>
    </g>
    <path d="M7 55C13 70 81 41 74 25" fill="none" stroke="#d2efff" stroke-width="1.8"/>
    <circle class="moonlet" cx="14" cy="58" r="3.6" fill="#9bfffd"/>
    <path class="flash" d="M60 6L62 13L69 15L62 17L60 24L58 17L51 15L58 13Z" fill="#fff"/>
  </svg>`,
};
function card(tier, description, features, action, active) {
  const plan = plans[tier],
    plus = isPaid(tier);
  return (
    '<article class="plan-card ' +
    tier +
    '"><header><span class="plan-symbol" aria-hidden="true" data-plan-symbol="' +
    tier +
    '">' +
    planEmblems[tier] +
    "</span>" +
    (active
      ? '<small class="plan-current">' + icon("check", 14) + "Seu plano</small>"
      : "") +
    "</header><h2>" +
    plan.name +
    "</h2><p>" +
    description +
    '</p><div class="plan-price">' +
    (plus ? price(tier) : "Grátis") +
    (plus ? "<small> por mês</small>" : "") +
    "</div><ul>" +
    [plan.daily + " mensagens por dia", ...features]
      .map((line) => "<li>" + icon("check", 15) + esc(line) + "</li>")
      .join("") +
    "</ul><footer>" +
    action +
    "</footer></article>"
  );
}
export function billingHelp() {
  return '<div class="plan-assistance"><p>Se o portal não abrir, peça o cancelamento ou o reembolso pelo atendimento. Informe o e-mail da conta e a data da compra. Nunca envie senhas, códigos ou números de cartão.</p>' +
    '<a href="mailto:revolutx.ai@gmail.com?subject=Atendimento%20de%20assinatura">revolutx.ai@gmail.com</a> · <a href="./termos.html#cancelamento" target="_blank" rel="noopener">Prazos e condições</a></div>';
}
export function planContents(user, data = null, error = "") {
  const ready = hasHostedEngine(),
    premium = isPaid(data?.tier);
  let status = "",
    freeAction = "";
  if (data) {
    status =
      '<div class="usage-head"><div><small>Uso de hoje</small><strong>' +
      esc(plans[data.tier].name) +
      "</strong></div>" +
      control("refresh-plan", "Atualizar") +
      '</div><progress value="' +
      Number(data.used) +
      '" max="' +
      Number(data.limit) +
      '" aria-label="Mensagens usadas hoje"></progress><div class="usage-foot"><span>' +
      Number(data.used) +
      " de " +
      Number(data.limit) +
      " mensagens usadas</span><span>Renova à meia-noite de Brasília</span></div>";
    if (data.tools?.image && data.tools?.audio)
      status +=
        "<p>Imagens: " +
        Number(data.tools.image.used) +
        " de " +
        Number(data.tools.image.limit) +
        ". Transcrições: " +
        Number(data.tools.audio.used) +
        " de " +
        Number(data.tools.audio.limit) +
        ".</p>";
    if (premium && data.paidThrough)
      status +=
        "<p>" +
        (data.ending
          ? "Cancelamento agendado. Acesso até "
          : "Período atual pago até ") +
        calendar.format(data.paidThrough) +
        ".</p>";
    if (data.owner) status += control("sandbox", "Testar Stripe");
    if (data.linkRequired)
      status +=
        '<p class="plan-return">Há dois acessos para o mesmo e-mail. Vincule-os em <strong>Conta e segurança</strong> antes de iniciar outra assinatura.</p>';
    if (data.manage) status += control("portal", "Gerenciar assinatura");
  } else if (error)
    status =
      '<p role="alert">' +
      esc(error) +
      "</p>" +
      control("refresh-plan", "Tentar novamente");
  else if (!hasPlanBackend())
    status =
      "<p>O servidor está temporariamente indisponível. Tente novamente em instantes.</p>";
  else if (!user)
    status =
      "<p>Entre para consultar seu consumo e acessar as opções da sua conta.</p>" +
      control("login", "Entrar na conta");
  else status = '<p role="status">Consultando sua conta…</p>';
  if (data?.owner)
    freeAction =
      data.tier === "essential"
        ? control("plan-chat", "Conversar no meu plano")
        : control("owner-plan", "Testar Essencial", false, false, "essential");
  else if (premium) freeAction = control("portal", "Gerenciar assinatura");
  else if (ready && (data || !user))
    freeAction = control(
      user ? "plan-chat" : "login",
      user ? "Conversar no meu plano" : "Entrar para conversar",
    );
  else if (!ready) freeAction = control("new", "Abrir conversa");
  function subscribe(tier) {
    if (data?.tier === tier)
      return control("plan-chat", "Conversar no meu plano", true);
    if (data?.owner)
      return control(
        "owner-plan",
        "Testar " + (tier === "apex" ? "Ápice" : "Prisma"),
        true,
        false,
        tier,
      );
    if (data?.existing) return control("portal", "Gerenciar assinatura");
    if (data?.linkRequired) return control("security", "Vincular contas");
    if (!hasBilling(tier))
      return control("checkout", "Assinaturas em preparação", true, true, tier);
    if (!user) return control("login", "Entrar para assinar", true);
    return control(
      "checkout",
      "Assinar por " + price(tier) + "/mês",
      true,
      !data,
      tier,
    );
  }
  const returning = location.hash === "#planos/retorno";
  return (
    (data?.owner
      ? '<p class="plan-return" role="status"><strong>Acesso de proprietário</strong> · Teste qualquer plano sem assinar. O consumo do dia acompanha a conta e as APIs podem usar créditos.</p>'
      : "") +
    (returning && !premium && !data?.owner
      ? '<p class="plan-return" role="status">Ao voltar do pagamento, seu acesso aparece assim que a assinatura for confirmada. Use Atualizar para consultar novamente.</p>'
      : "") +
    '<div class="plan-grid">' +
    card(
      "essential",
      "Respostas rápidas para estudar, escrever e resolver as perguntas do dia.",
      ["Temas Sistema, Claro e Escuro", "Pesquisa com até 4 fontes", "1 imagem e 4 transcrições por dia", "Leitura e download de projetos anteriores"],
      freeAction,
      data?.tier === "essential",
    ) +
    card(
      "prisma",
      "Mais raciocínio para depurar código, analisar alternativas e desenvolver ideias em etapas.",
      [
        "Pesquisa com até 8 fontes",
        "5 imagens e 20 transcrições por dia",
        "Modelo de maior capacidade",
        "Criação e edição de sites e projetos",
        "Terminal local, Python e exportação ZIP",
        "Mascotes personalizáveis",
        "Temas Galáxia, Ciano e Oceano",
      ],
      subscribe("prisma"),
      data?.tier === "prisma",
    ) +
    card(
      "apex",
      "Para investigar problemas de lógica, conferir demonstrações e trabalhar com matemática avançada.",
      [
        "Raciocínio aprofundado",
        "Respostas mais longas",
        "Pesquisa com até 8 fontes",
        "5 imagens e 20 transcrições por dia",
        "Criação e edição de sites e projetos",
        "Terminal local, Python e exportação ZIP",
        "Mascotes personalizáveis",
        "Temas Galáxia, Ciano e Oceano",
      ],
      subscribe("apex"),
      data?.tier === "apex",
    ) +
    '</div><section class="plan-usage" aria-label="Estado da conta">' +
    status +
    '</section><details class="plan-support"><summary>Cancelamento, reembolso e suporte</summary>' + billingHelp() + '</details><p class="plan-fine">A cota vale para a nuvem do estúdio e acompanha sua conta em todos os aparelhos. Ao atingir o limite, você pode aguardar a renovação. Para gerenciar a assinatura, abra o portal ou use o atendimento acima. <a href="./termos.html" target="_blank" rel="noopener">Termos de uso</a> · <a href="./privacidade.html" target="_blank" rel="noopener">Privacidade</a></p>'
  );
}
