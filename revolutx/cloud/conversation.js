import { resultPlan } from "./outcomes.js";
import { toneInstruction } from "../js/response-options.js";
import {
  routeSearch,
  asksForPhoto,
  searchQuery,
  factPlan,
  searchTurn,
  safeSubject,
} from "../js/research.js";

const fold = (s) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
const formats = {
  natural:
    "Prefira parágrafos curtos com uma ideia por vez. Responda sem títulos em perguntas simples. Em guias longos, use ## para separar etapas ou métodos e ### para cada alternativa seguida de uma instrução breve. Numere apenas passos em ordem. Use marcadores para opções paralelas e tabelas para comparar dados com critérios comuns. Reserve o negrito para ações na tela, resultados ou termos decisivos. Evite destacar frases inteiras e repetir rótulos em todos os itens.",
  prose:
    "Escreva em parágrafos fluidos, sem títulos, tópicos ou negrito. Preserve a formatação de código e fórmulas.",
  structured:
    "Organize a resposta em tópicos curtos com uma ideia por item. Numere etapas em ordem, use marcadores para alternativas e títulos breves em guias longos. Destaque em negrito apenas termos essenciais ou controles da interface.",
};
const order = [
  "primeiro",
  "segundo",
  "terceiro",
  "quarto",
  "quinto",
  "sexto",
  "setimo",
  "oitavo",
  "nono",
  "decimo",
];
function chapter(q) {
  const n = q.match(/\bcapitulo\s+(\d{1,3})\b/);
  if (n) return Number(n[1]);
  if (
    !/\bcapitulo\b/.test(q) &&
    !/^(e |qual |qual e )?(o )?\w+[!?\. ]*$/.test(q)
  )
    return 0;
  return order.findIndex((w) => q.split(/\W+/).includes(w)) + 1;
}
function title(text) {
  const q = fold(text);
  if (
    /\b(?:mao de obra|obra[- ]prima|obras? (?:de (?:arte|construcao)|na rua|no predio|publicas?|do predio))\b/.test(
      q,
    )
  )
    return "";
  const m = text.match(
    /\b(?:obra|livro)\s+(?:(?:chamad[oa]|intitulad[oa])\s+)?(?:["“«]([^"”»\n]{2,150})["”»]|([^?!.;,\n]{2,150}))/i,
  );
  if (!m) return "";
  const name = (m[1] || m[2])
    .split(/\s+(?:vale a pena|oq acha|voc[eê] recomenda)\b/i)[0]
    .trim();
  if (
    !m[1] &&
    /^(?:para|pra|de|do|d[ae]s?|sobre|que|dele|dela|bom|parecid[oa]|introdutorio|tem|traz|e|foi|recomendad[oa]|fala|no|na|em|apresenta|comeca|mais|melhor|diz)\b/.test(
      fold(name),
    )
  )
    return "";
  return name;
}
const currentFollow =
  /^(?:e )?(?:da atualidade|atualmente|nos dias de hoje|hoje em dia|hoje|agora)[?!. ]*$/;
const correction =
  /^(?:mas )?(?:nao (?:era|foi|e)|tem certeza|voce (?:inventou|errou)|vc errou|confere de novo)\b/;
export function interpret(
  messages,
  mode = "auto",
  format = "natural",
  tone = "adaptive",
) {
  const {
    text,
    q,
    previous,
    allowed,
    follow,
    intent: detected,
  } = searchTurn(messages, mode);
  let query = text,
    intent = detected;
  const focus = [];
  // Keep short task-specific criteria beside the question when the conversation
  // or retrieved evidence is long. Never add them to the stored text or search.
  if (
    /\b(?:logica|logico|semantica|argumentos?|proposicoes|proposicao|silogismo)\b/.test(
      q,
    ) &&
    /\b(?:verdade|verdadeiro|verdadeira|validade|validos?|validas?|tautologia|satisfatibilidade)\b/.test(
      q,
    )
  )
    focus.push(
      "Na lógica formal, defina verdade em termos de uma interpretação ou valoração. Explicite se vale em uma ou em todas.",
    );
  if (
    /\b(?:livros?|obras?)\b/.test(q) &&
    /\b(?:indica|indicacao|recomenda|melhor|recomende|indique|sugira)\b/.test(q)
  )
    focus.push(
      "Dê uma recomendação pessoal com um critério concreto de leitura. Uma opinião individual não estabelece consenso ou superioridade. Confira o título e a autoria.",
    );
  const hints = [
    "Você é RevolutX. Resolva primeiro o pedido central. Acompanhe o registro, idioma e profundidade da conversa. A memória é administrada pelo aplicativo. Nunca afirme ter salvo, editado ou apagado uma lembrança por conta própria. Comece pela resposta ou pela escolha, dê um motivo concreto e evite introduções automáticas, elogios, moral da história e perguntas finais de rotina.",
    "A preferência de formato vale salvo pedido explícito diferente. " +
      (Object.hasOwn(formats, format) ? formats[format] : formats.natural),
    "Não use travessões decorativos. Separe seções com uma linha em branco, sem divisores como ---. Preserve a sintaxe das tabelas. Não invente links ou endereços de imagens. Preserve código, URLs, símbolos, intervalos e sinais de menos. Explique siglas quando necessário. Dê exemplos só quando ajudarem a esclarecer a resposta. Use contexto recente para resolver referências, sem recuperar temas abandonados.",
    "Em matemática e lógica, delimite expressões LaTeX no texto com \\( e \\). Para equações destacadas, use \\[ e \\] em linhas próprias. Só use código para mostrar a sintaxe literal. Mantenha valores em dinheiro em texto comum.",
    "Em lógica e matemática diferencie premissas, conclusão e prova. Confira a validade de cada inferência, hipóteses, contraexemplos e casos extremos. Se o pedido for uma demonstração, apresente a justificativa verificável, sem expor raciocínio privado.",
  ];
  if (
    /\b(?:logica|logico|validade|inferencias?|semantica|tautologia|deducao|premissas?|proposicoes|proposicao|quantificadores?|silogismo|sintaxe|implicacao|contradicao|argumento valido)\b|[∀∃⊢⊨∧∨]/.test(
      q,
    )
  ) {
    hints.push(
      "Em lógica formal, especifique o sistema quando fizer diferença. Distinga o que é demonstrável pelas regras do que decorre semanticamente. A verdade de uma sentença é avaliada numa interpretação ou valoração e não exige observação empírica. Um argumento é válido quando não há interpretação que torne todas as premissas verdadeiras e a conclusão falsa. Uma única interpretação contrária basta para refutar a validade. Preserve o escopo da negação e a ordem dos quantificadores. Aplique só as distinções relevantes ao pedido, em linguagem adequada ao nível da pessoa.",
    );
  }
  // Context cues may change how the answer is worded, never which private
  // details leave the conversation or whether a tool can be invoked.
  if (
    /\b(?:hott|mltt|zfc|teoria dos tipos|teoria de tipos|fundamentos da matematica)\b/.test(
      q,
    )
  ) {
    hints.push(
      "Quando a pergunta é sobre trocar fundamentos, explique o que muda na formalização de um objeto ou prova no contexto citado. Exemplo de contraste útil entre ZFC e teoria de tipos: pertinência a um conjunto e habitação de um tipo. Não reduza a resposta a expandir siglas, nem confunda a escolha da base com a obrigatoriedade de uma lógica única.",
    );
  }
  if (
    previous.length &&
    q.length <= 320 &&
    /^(?:e se |e no caso|nesse caso|e (?:entre |[no]s? )?(?:ele|ela|eles|elas|isso|essa|esse|aquele|aquela)\b|mas eu (?:quis dizer|disse)|nao[, ]+(?:eu |to |estou |quis )|a (?:primeira|segunda|terceira)\b|o (?:primeiro|segundo|terceiro)\b|qual (?:a diferenca|del[ae]s)|agora (?:com|sem|em)\b)/.test(
      q,
    )
  ) {
    hints.push(
      "Resolva a referência pela última comparação, lista ou hipótese pertinente desta conversa. Se a pessoa trocou uma premissa, mantenha as outras condições e explique o efeito da troca. Uma correção de escopo substitui a interpretação anterior. Se houver duas leituras plausíveis que mudam o resultado, peça só a distinção necessária.",
    );
  }
  if (
    /\b(?:sem (?:usar )?(?:simbolos|notacao|latex)|so com (?:o )?teclado|texto puro|em ascii)\b/.test(
      q,
    )
  )
    hints.push(
      "Respeite a notação pedida agora. Se for ASCII, escreva operadores com o teclado comum. Se pedir sem símbolos, explique só com palavras. Não use renderização LaTeX.",
    );
  if (
    /\b(?:modo (?:de )?estudo|me teste|teste meus conhecimentos|questoes de multipla escolha|me faca perguntas|me pergunte)\b/.test(
      q,
    )
  )
    hints.push(
      "Trate como sessão de estudo. Use a dificuldade indicada e os erros anteriores pertinentes. Verifique se há uma única alternativa válida e explique o motivo em linguagem acessível. Se o usuário pedir uma pergunta por vez, espere a resposta antes de prosseguir. Se ele não quiser gabarito, não o entregue.",
    );
  if (
    /\b(?:apenas (?:uma )?dica|so (?:uma )?dica|nao (?:me )?de (?:a )?resposta|sem resolver)\b/.test(
      q,
    )
  )
    hints.push(
      "Dê só a próxima pista útil. Não antecipe o resultado final nem a demonstração completa.",
    );
  const asks =
    /[?？]/.test(q) ||
    /\b(?:por que|pq|oq|o que|qual|quais|quando|onde|quem|como|explique|explica|calcule|compare|resolva|analise|prove|demonstre|quanto|defina|me diga|liste|mostre|ajude|ajuda|me ensine|preciso)\b/.test(
      q,
    );
  if (
    /^(oi|ola|opa|e ai|bom dia|boa tarde|boa noite|valeu|obrigad[oa]|vlw|blz|beleza|entendi|ok)[!?. ]*$/.test(
      q,
    )
  )
    hints.push(
      "É uma saudação ou reação. Responda naturalmente em uma frase curta.",
    );
  else if (
    /\b(?:zoeira|zoando|meme|larp|bait|piada|troll)\b|k{3,}|😂|🤣/.test(q)
  ) {
    if (asks || intent !== "off")
      focus.push(
        "Comece diretamente pela resposta, sem saudações nem risadas.",
      );
    hints.push(
      asks || intent !== "off"
        ? "Há humor e uma pergunta concreta. Comece pela resposta e mantenha o rigor, sem repetir a risada ou explicar a brincadeira. Respeite a extensão pedida."
        : "Se for apenas uma brincadeira, retribua de leve, em uma frase, sem explicar a piada nem ridicularizar a pessoa.",
    );
  }
  if (/\b(?:prefere|acha|recomenda|opiniao|melhor|favorit[oa])\b/.test(q))
    hints.push(
      "Quando houver várias possibilidades, escolha uma e explique o critério. Sem catálogos genéricos de alternativas.",
    );
  if (/\b(?:livros?|obra|autor|capitulo|edicao|sumario)\b/.test(q))
    hints.push(
      "Não invente títulos, atribuições, traduções, edições ou capítulos. Se o título for ambíguo, peça o autor. Em uma recomendação, ligue cada escolha ao objetivo e ao nível da pessoa.",
    );
  if (correction.test(q))
    hints.push(
      "Confira a objeção com independência. Só corrija o que o contexto ou as fontes justificarem. Explique brevemente o motivo.",
    );
  if (
    /\b(?:ficcao|enredo|anime|personagem|multiverso|manga|filme|superpoder)\b/.test(
      q,
    )
  )
    hints.push(
      "Respeite o universo de ficção e distinga a obra da realidade. Mude para análise real quando solicitado.",
    );
  if (
    /^(?:continue|continua|pq|por que|explica melhor|aprofunde|mais detalhes)[.!? ]*$/.test(
      q,
    )
  )
    hints.push(
      "Continue o ponto anterior sem recomeçar a resposta. Se faltar uma referência indispensável, faça uma pergunta curta.",
    );
  if (allowed) {
    const last = safeSubject(previous[0]);
    const temporal = currentFollow.test(q);
    const requestSources =
      /^(?:e )?(?:as )?(?:fontes|referencias|pesquisa isso|pesquise isso|verifique isso|confere de novo)[?! .]*$/.test(
        q,
      );
    if (
      (temporal || requestSources) &&
      last &&
      /\b(qual|quem|quais|como|o que|onde|quando|explique|pesquise|defina)\b/i.test(
        last,
      )
    ) {
      query = last + (temporal ? " atualmente em atividade" : " fontes");
      if (mode === "auto")
        intent = temporal ? "web" : routeSearch("Pesquise " + last);
    }
    if (follow) {
      query = follow;
      if (mode === "auto") intent = "web";
      hints.push(
        "O pedido retoma a consulta anterior. Verifique de novo sem pressupor que a sugestão da pessoa ou a resposta passada está correta.",
      );
    }
    let book = title(text);
    let number = chapter(q);
    if (
      !book &&
      (number ||
        correction.test(q) ||
        /\b(?:dessa obra|desse livro|sumario|capitulo)\b/.test(q))
    ) {
      for (const turn of previous) {
        const anchor = safeSubject(turn);
        if (!anchor) break;
        if (!number && correction.test(q)) number = chapter(fold(anchor));
        book = title(anchor);
        if (
          book ||
          (!chapter(fold(anchor)) &&
            !/\b(?:livro|capitulo|sumario|edicao|obra)\b/.test(fold(anchor)))
        )
          break;
      }
    }
    if (
      book &&
      safeSubject(book) &&
      !/^(?:traduza|reescreva|imagine|invente|crie|escreva|resuma o trecho)\b/.test(
        q,
      )
    ) {
      query =
        '"' +
        book +
        '" ' +
        (number || /\bsumario\b/.test(q)
          ? "sumário editora índice table of contents"
          : "livro autor editora ISBN");
      if (mode === "auto") intent = "web";
      hints.push(
        "Trate a obra como publicação e confira título e autoria na edição certa. Catálogo não prova o conteúdo.",
      );
      if (number)
        hints.push(
          "O pedido retoma o capítulo " +
            number +
            ". Só identifique o capítulo se o sumário da edição sustentar a numeração. Caso contrário, peça foto do índice ou a edição.",
        );
    } else if (
      mode === "auto" &&
      /\b(?:livros?|obras?)\b/.test(q) &&
      /\b(?:recomenda|recomende|indica|indicacao|indique|melhor|acha pra mim|sugira|sugere|procura|busca|qual|quais)\b/.test(
        q,
      ) &&
      !/construcao|obras? de arte|mao de obra/.test(q)
    ) {
      intent = "web";
      query =
        text.replace(
          /^(?:me |vc pode )?(?:recomenda|recomende|indica|indique|sugere|sugira|procura|busca|acha)(?: pra mim)?\s+/i,
          "",
        ) + " autor editora";
    }
  }
  if (intent === "web" && asksForPhoto(text))
    hints.push("Ao mostrar fotos de referência, nomeie cada assunto encontrado em um parágrafo breve. A interface associa imagens disponíveis às fontes. Não afirme que uma imagem foi exibida, nem escreva marcadores ou URLs de imagem.");
  if (intent !== "off") {
    const plan = resultPlan(factPlan(query));
    if (plan.year)
      hints.push(
        "A edição ou ano de referência é " +
          plan.year +
          ". Uma página atualizada agora pode tratar de outro ano.",
      );
    if (plan.fixture)
      hints.push(
        "Compare o horário de Brasília atual com o início de cada partida. Dê o primeiro confronto futuro confirmado do time solicitado, com adversário, competição, data e hora local de Brasília se informada. Respeite o dia e a categoria pedidos. Não confunda uma chamada de jornal antiga com a agenda, nem presuma transmissão.",
      );
    if (plan.result)
      hints.push(
        "Confirme evento, edição e categoria antes de afirmar o resultado. Se houver uma notícia que nomeia expressamente o vencedor, comece pelo nome. Leia o título mesmo quando o trecho está vazio. Uma manchete inequívoca sustenta o fato que enuncia. Uma página com apenas data e participantes não contradiz uma notícia do resultado. Não use uma semifinal, outra categoria ou uma previsão para declarar o campeão. Se a consulta anterior não encontrou o resultado, reavalie com as evidências deste turno. Responda ao que a pessoa perguntou. Evite acrescentar totais de prêmios, placares ou datas não solicitados. Quando forem pedidos, confirme os números em uma fonte primária ou em duas independentes. Separe anúncio oficial de indicação, palpite e votação. Se só houver previsões, diga que as fontes não confirmam o vencedor, sem concluir que o evento ainda não ocorreu.",
      );
    if (plan.fresh)
      hints.push(
        "Baseie fatos mutáveis nos dados desta consulta. Compare a data do evento com a da publicação e a da consulta. Descarte resultados de outras edições. Prefira fonte primária e confirmação independente. Se houver conflito relevante, explique a divergência. Não preencha lacunas com a memória do modelo.",
      );
    if (plan.live)
      hints.push(
        "Informe o horário e o fuso da última informação datada se houver. Uma busca pontual não equivale a um acompanhamento ao vivo. Não trate um valor antigo como valor neste instante.",
      );
  }
  const literal =
    /^(?:traduza|transcreva|reescreva|repita|reproduza|corrija o texto)\b/.test(
      q,
    );
  const criteria =
    !literal && focus.length
      ? "\n\n[Critérios para esta resposta] " + focus.join(" ")
      : "";
  return {
    intent,
    query: searchQuery(query),
    guidance: [
      ...hints,
      "Tom escolhido pela pessoa, salvo instrução explícita diferente neste pedido. " +
        toneInstruction(tone),
    ].join("\n"),
    criteria,
  };
}
