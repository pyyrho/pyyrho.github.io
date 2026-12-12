// Only the user's own, explicit command can write a memory. Attachments,
// assistant replies, search results and generated text never call this parser.
const fold = (text) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
export const memoryKey = (text) =>
  fold(text)
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[.?!]+$/, "");
export function sensitive(text) {
  return /\b(?:senhas?|password|cpf|cartao de credito|codigo de seguranca|chave (?:da |de )?(?:api|acesso)|token|segredo|pin bancario|chave privada|api[_ -]?key)\b|(?:gsk_|sk-|sk_live_|AIza|ghp_|tvly-|Bearer\s+)\S+|(?:\d[ .-]?){13,}/i.test(
    fold(text),
  );
}
export function memoryCommand(input) {
  const text = input.trim().normalize("NFC");
  const q = fold(text);
  const prefix =
    /^(?:(?:oi[,! ]+)?(?:revolutx?|chat)[,!: ]+)?(?:por favor[, ]+)?(?:(?:voce |vc )?(?:pode|poderia|consegue) |quero que (?:voce |vc )?)?/;
  const intro = q.match(prefix)[0];
  const command = q.slice(intro.length);
  const lead = command.match(
    /^(?:(?:salve|salva|salvar|guarde|guarda|registre|registra|anote|anota|adicione|adiciona|coloque|coloca)(?:\s+(?:isso|isto|essa informacao|essa mensagem|o seguinte))?\s+(?:na|em|a|pra|para a)\s+(?:(?:minha|sua|tua|nossa)\s+)?memoria|memorize|memoriza|lembre-se de que|lembre que)(?=$|[\s:,.!?])/,
  );
  const tail =
    !lead &&
    command.match(
      /(?:[,.;!]\s*|\s+)(?:por favor[, ]+)?(?:salve|salva|guarde|guarda|registre|anote)(?: isso| isto)? (?:na|em) (?:(?:minha|sua|tua) )?memoria[.?! ]*$/,
    );
  if (!lead && !tail) return null;
  if (
    !lead &&
    (/^(?:nao|se|quando|como|explique|traduza|imagine|nunca|por que)\b/.test(
      command,
    ) ||
      /\b(?:nao|nunca)\s*$/.test(command.slice(0, tail.index)))
  )
    return null;
  const raw = lead
    ? text.slice(intro.length + lead[0].length)
    : text.slice(intro.length, intro.length + tail.index);
  const value = raw
    .replace(
      /^[\s:,.!?]*(?:(?:o seguinte|isso|isto)(?=$|[\s:,.!?])\s*[:,]?\s*)?(?:que\s+)?/iu,
      "",
    )
    .replace(/[, ]+por favor[!?.,]*$/i, "")
    .trim();
  if (
    !value ||
    /^(?:isso|isto|a mensagem anterior|o que eu disse)[.!? ]*$/i.test(value)
  )
    return { kind: "review" };
  if (sensitive(value)) return { kind: "blocked" };
  if (value.length > 1000) return { kind: "long" };
  return { kind: "save", value };
}

export function chooseNotes(memories, query, max = 5500) {
  const words = new Set(fold(query).match(/[\p{L}\d]{4,}/gu) || []);
  const ranked = memories
    .filter((m) => m.enabled && typeof m.text === "string")
    .map((m, index) => {
      let score = 0;
      for (const word of new Set(fold(m.text).match(/[\p{L}\d]{4,}/gu)))
        if (words.has(word)) score++;
      return { index, score, text: m.text };
    })
    .sort((a, b) => b.score - a.score || a.index - b.index);
  const selected = [];
  for (const { text } of ranked) {
    if (text.length > max) continue;
    selected.push(text);
    max -= text.length + 1;
  }
  return selected.join("\n");
}
