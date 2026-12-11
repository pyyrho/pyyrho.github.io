import { esc, icon } from "./icons.js";
import { plans, monthlyCentavos } from "./plan-catalog.js";
import { hasHostedEngine, hasBilling, hasPlanBackend } from "./hosting.js";
const price = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 0,
  minimumFractionDigits: 0,
}).format(monthlyCentavos / 100);
const calendar = new Intl.DateTimeFormat("pt-BR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "America/Sao_Paulo",
});
function control(action, label, primary = false, disabled = false) {
  return (
    '<button type="button" class="' +
    (primary ? "primary" : "outline") +
    '" data-act="' +
    action +
    '" ' +
    (disabled ? "disabled" : "") +
    ">" +
    esc(label) +
    (disabled ? "" : icon("arrow", 16)) +
    "</button>"
  );
}
function card(tier, description, features, action, active) {
  const plan = plans[tier],
    plus = tier === "prisma";
  return (
    '<article class="plan-card ' +
    tier +
    '"><header><span class="plan-symbol">' +
    icon(plus ? "layers" : "wave", 27) +
    "</span>" +
    (active
      ? '<small class="plan-current">' + icon("check", 14) + "Seu plano</small>"
      : "") +
    "</header><h2>" +
    plan.name +
    "</h2><p>" +
    description +
    '</p><div class="plan-price">' +
    (plus ? price : "Grátis") +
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
export function planContents(user, data = null, error = "") {
  const ready = hasHostedEngine(),
    billing = hasBilling(),
    premium = data?.tier === "prisma";
  let status = "",
    freeAction = "",
    paidAction = "";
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
  if (ready && (data || !user))
    freeAction = control(
      user ? "plan-chat" : "login",
      user ? "Conversar no meu plano" : "Entrar para conversar",
    );
  else if (!ready) freeAction = control("new", "Abrir conversa");
  if (premium)
    paidAction = control(
      ready ? "plan-chat" : "portal",
      ready ? "Conversar com Prisma" : "Gerenciar assinatura",
      true,
    );
  else if (!billing)
    paidAction = control("checkout", "Assinaturas em preparação", true, true);
  else if (!user) paidAction = control("login", "Entrar para assinar", true);
  else if (data?.existing)
    paidAction = control("portal", "Consultar assinatura", true);
  else
    paidAction = control(
      "checkout",
      "Assinar por " + price + "/mês",
      true,
      !data,
    );
  const returning = location.hash === "#planos/retorno";
  return (
    (returning && !premium
      ? '<p class="plan-return" role="status">Ao voltar do pagamento, seu acesso aparece assim que a assinatura for confirmada. Use Atualizar para consultar novamente.</p>'
      : "") +
    '<div class="plan-grid">' +
    card(
      "essential",
      "Respostas rápidas para estudar, escrever e resolver as perguntas do dia.",
      ["Pesquisa com até 4 fontes", "1 imagem e 4 transcrições por dia"],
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
        "Mascotes 3D personalizáveis",
      ],
      paidAction,
      premium,
    ) +
    '</div><section class="plan-usage" aria-label="Estado da conta">' +
    status +
    '</section><p class="plan-fine">A cota vale para a nuvem do estúdio e acompanha sua conta em todos os aparelhos. Ao atingir o limite, você pode aguardar a renovação. A assinatura mensal pode ser gerenciada pelo portal de pagamento.</p>'
  );
}
