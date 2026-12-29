export const clean = (s) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
export function detectProject(text, active = "") {
  const s = clean(text.slice(0, 18000));
  if (
    !s ||
    /^(?:como\b|por que\b|o que\b|explique|explica\b|me ensina|nao\b|how\b|what\b|why\b)/.test(
      s,
    )
  )
    return "";
  const start = s.replace(/^(?:(?:oi|ola|chat|revolutx|por favor|agora|voce|pode|poderia|eu|quero|preciso|que|me|pra mim|vamos|please|can you|could you)[\s,.!?]+)*/,"").replace(/^(?:(?:use|usa|abra|abre|com|no) (?:o )?(?:computador(?: virtual)?|terminal|workspace)(?: do revolutx)?(?: e| para| pra)?[, ]+|(?:no|pelo) estudio de codigo[, ]+)/,"").replace(
    /^(?:(?:oi|ola|chat|revolutx|por favor|agora|voce|pode|poderia|eu|quero|preciso|que|me|pra mim|vamos|please|can you|could you)[\s,.!?]+)*/,
    "",
  );
  if (
    active &&
    /^(?:mud[ae]r?|alter[ae]r?|ajust[ae]r?|melhor[ae]r?|adicion[ae]r?|coloc[ae]r?|coloqu[e]|inclu[ia]r?|troc[ae]r?|troque|remov[ae]r?|tir[ae]r?|edite?|editar|corrij[ae]|corrige|atualiz[ae]r?|refa[zç]a?|aument[ae]|diminua|deix[ae]|substitua|edit|add|change|update|fix|remove)\b/.test(
      start,
    ) &&
    !/\b(imagem|foto|video|memoria|senha|conta|avatar|plano de assinatura)\b/.test(
      start,
    )
  )
    return active;
  if (
    !/^(?:cri[ae]r?|fac?a|faca|faz(?:er)?|mont[ae]r?|constru[ai]|gere?|gerar|prepar[ae]r?|desenvolv[ae]|escrev[ae]|program[ae]|build|create|make|write|generate|design)\s/.test(
      start,
    )
  )
    return "";
  // Respect the requested deliverable even if its subject is a language.
  const deliverable = start.match(
    /\b(site|pagina web|aplicativo|app|codigo|programa|sistema|projeto|estudio de codigo|backend|jogo|api|java|react|python|apresentacao|slides?|powerpoint|pptx|planilha|tabela em excel|csv|xlsx|spreadsheet|documento?|relatorio|pdf|docx|quiz|imagem|logo|banner|foto|video|prompt|texto|mensagem|resumo|roteiro|ideias?|tutorial|post|lista|icone|perguntas?)\b/,
  )?.[1];
  if (
    (!deliverable ||
      /^(?:site|pagina web|aplicativo|app|codigo|programa|sistema|projeto|estudio de codigo|backend|jogo|api|java|react|python)$/.test(
        deliverable,
      )) &&
    /\b(?:java|react|jsx|tsx|node\.?js|typescript|vue|backend|back-end|spring boot|flask|django|computador virtual|workspace|terminal do projeto|varios arquivos|multiplos arquivos|arquivos separados|projeto com arquivos|estudio de codigo|html e css separados|html css e javascript|site com varias paginas)\b/.test(
      start,
    )
  )
    return "workspace";
  const object = start
    .slice(0, 100)
    .match(
      /\b(site|website|landing page|pagina (?:web|html|de vendas)|apresentacao|slides?|powerpoint|pptx|planilha|tabela em excel|csv|xlsx|spreadsheet|documento?|relatorio de pesquisa|relatorio com fontes|relatorio|pdf|docx|python|quiz|jogo da memoria|miniapp|aplicativo de tarefas|app de tarefas|lista de tarefas|fluxograma|diagrama|cena 3d|grafico interativo|mermaid|smt-lib|z3|sympy|numpy|scipy|imagem|logo|banner|foto|video|prompt|texto|mensagem|resumo|roteiro|ideias?|tutorial|post|lista|icone|perguntas?)\b/,
    );
  if (!object) return "";
  const word = object[1];
  if (word.startsWith("relatorio ")) return "report";
  if (/^(site|website|landing|pagina)/.test(word))
    return /\b(?:javascript|js|python)\b/.test(start) ? "workspace" : "site";
  if (/^(apresentacao|slide|powerpoint|pptx)/.test(word)) return "slides";
  if (/^(planilha|tabela|csv|xlsx|spreadsheet)/.test(word)) return "sheet";
  if (/^(document|relatorio|pdf|docx)/.test(word)) return "document";
  if (
    /^(quiz|jogo da memoria|miniapp|aplicativo de tarefas|app de tarefas|lista de tarefas)$/.test(
      word,
    )
  )
    return "mini";
  if (/^(fluxograma|diagrama|cena 3d|grafico interativo|mermaid)$/.test(word))
    return "visual";
  if (word === "smt-lib" || word === "z3") return "logic";
  if (
    /^(python|sympy|scipy|numpy)$/.test(word) &&
    /\b(sympy|numpy|scipy|mpmath)\b/.test(start)
  )
    return "science";
  return word === "python" ? "python" : "";
}

export function visualInChat(prompt) {
  const q=clean(prompt);
  return /\b(?:fluxograma|diagrama|grafico interativo|cena 3d|modelo 3d)\b/.test(q) &&
    !/\b(?:projeto|editor|arquivo|baixavel|mermaid|html|svg|pdf|pptx|canvas|workspace|miniapp)\b/.test(q);
}

export function quizInChat(prompt) {
  const q=clean(prompt);
  return /\bquiz\b/.test(q) && !/\b(?:miniapp|mini app|aplicativo|app|html|arquivo|projeto|baixavel|site|website)\b/.test(q);
}

// All versions of the editor use the attachment marker. The legacy format
// must pass the same entitlement check as the structured field.
export function projectRequested(content, creation) {
  if (creation || /Anexo de texto · Editor de projetos|O usuário abriu o editor de projetos do RevolutX/i.test(content)) return true;
  const prompt = content.split("\n\nAnexo de texto ·", 1)[0];
  const type=detectProject(prompt);
  return Boolean(type && !(type==="mini" && quizInChat(prompt)) && !(type==="visual" && visualInChat(prompt)));
}
