import { imagesAvailable } from "./images.js";
import { googleImages } from "./art-direction.js";
import { configured } from "./providers.js";
import { plans } from "../js/plan-catalog.js";

// A single capability inventory for the public status and the chat model.
// No key, account identifier or private provider configuration is serialized.
export function availableTools(env) {
  const keys = configured(env);
  return {
    research: true,
    files: keys.gemini,
    video: Boolean(env.AI_GATEWAY_API_KEY),
    web: keys.tavily || keys.serper,
    image: Boolean(env.AI) || googleImages(env) || imagesAvailable(env),
    imageEdit:
      Boolean(env.AI && env.DISABLE_FLUX2 !== "1") || googleImages(env),
    calculator: true,
    audio: Boolean(keys.groq || env.AI),
  };
}
export function toolContext(
  env,
  tier,
  search,
  intent,
  usage,
  files,
  guest = false,
) {
  const tools = availableTools(env);
  const remaining = (key) => Math.max(0, usage[key].limit - usage[key].used);
  const media = (name, key) =>
    name +
    (tools[key]
      ? guest
        ? " requer entrar na conta"
        : remaining(key)
          ? " disponível pelo aplicativo, cota restante hoje " + remaining(key)
          : " com cota esgotada hoje"
      : " indisponível");
  return [
    "Sua identidade no aplicativo é " +
      plans[tier].name +
      ". Este é o estado real das funções. Só explique quando pertinente.",
    "Pesquisa " +
      (search === "off"
        ? "desligada pela pessoa"
        : tools.web
          ? "na web e em índices públicos"
          : "limitada a bases públicas") +
      (intent === "off"
        ? ", sem busca nesta mensagem."
        : ", consulta pontual no modo " + intent + "."),
    media(
      "Criação de imagens a partir de texto por pedido direto ou em Criar imagem",
      "image",
    ) + ".",
    tools.imageEdit
      ? "Em Criar imagem é possível anexar até quatro fotos de referência ou pedir uma alteração na última imagem gerada neste dispositivo. Requer conta e usa a cota de imagens. A semelhança pode variar. A opção Editar texto na arte é local, sem cota."
      : "Edição por referência indisponível.",
    tier === "essential"
      ? "A calculadora de expressões, datas e estatísticas está disponível. Criação de sites, projetos, terminal e mascotes exigem Prisma ou Ápice. Responda a dúvidas de programação. Para um pedido de projeto completo, explique como usar o recurso nos planos pagos."
      : "O servidor dispõe de uma calculadora restrita para expressões, datas e estatísticas. No chat, abrir o computador do projeto permite ao usuário acompanhar arquivos, abrir prévias HTML locais e executar comandos como ls, check e python main.py. O servidor não acessa o aparelho nem executa terminal Linux ou navegador remoto. Não simule execuções. Só relate um cálculo da ferramenta se houver resultados locais.",
    media("Transcrição de áudio", "audio") + ".",
    tools.files
      ? "O aplicativo aceita fotos e PDFs anexados."
      : "Leitura de fotos e PDFs indisponível.",
    files
      ? "Há arquivos anexados neste pedido."
      : "Não presuma acesso a arquivos ausentes nem ao aparelho.",
    tools.video
      ? "Criação de vídeo pelo menu de ferramentas após entrar na conta."
      : "Geração de vídeo indisponível.",
    "Apenas o aplicativo executa ações. Não prometa monitoramento contínuo, tarefas em segundo plano ou edição direta de arquivo. Só diga que executou algo quando houver confirmação. Ferramenta configurada não garante sucesso da operação.",
  ].join("\n");
}
