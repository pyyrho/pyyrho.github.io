// Local, deterministic, first actual topic only. No second model request.
export function threadTitle(input, file = "") {
  const text = String(input || "").slice(0, 1500)
    .replace(/https?:\/\/[^\s]+/giu, "link")
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]+/giu, "e-mail")
    .replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/[~*#>\x60]/g, "").replace(/\s+/g, " ").trim();
  let topic = text;
  const intro = /^(?:(?:oi+|olá|ola|opa|e aí|bom dia|boa tarde|boa noite|tudo bem|beleza|ô|chat|revolutx?|por favor|pfv|me diz|me fala|me explica|me ensina|me mostra|(?:você |vc )?(?:pode(?:ria)?|consegue|conseguiria) me (?:dizer|explicar|ensinar|ajudar|mostrar)(?: a (?:entender|saber))?|(?:eu )?(?:queria|quero|preciso) (?:saber|entender))(?:[ ,.!?:…-]+|$))+/iu;
  topic = topic.replace(intro, "")
    .replace(/^como (?:eu )?(?:faço|faco|posso fazer) (?:para|pra) /i, "Como ")
    .replace(/^como (?:eu )?posso /i, "Como ")
    .replace(/^como (?:eu )?instalo /i, "Como instalar ")
    .replace(/^como (instalar|criar|configurar|usar|baixar|montar|editar) (?:um|uma) /iu, "Como $1 ")
    .replace(/\b(minecraft|whatsapp|android|python|javascript|github)\b/giu,
      word => ({minecraft:"Minecraft",whatsapp:"WhatsApp",android:"Android",python:"Python",
        javascript:"JavaScript",github:"GitHub"})[word.toLowerCase()])
    .split(/[?!](?: |$)|\.(?= [A-ZÀ-Ú])/u, 1)[0]
    .replace(/[, ]+(?:por favor|pfv|obrigad[oa])$/iu, "")
    .replace(/[\s,;:.!?…-]+$/u, "").trim();
  if (!topic) topic = String(file || "").trim();
  if (!topic) return "Nova conversa";
  const letters = Array.from(topic);
  if (letters.length > 66) {
    const short = letters.slice(0, 65).join("");
    topic = (short.lastIndexOf(" ") >= 32 ? short.slice(0, short.lastIndexOf(" ")) : short) + "…";
  }
  return topic.replace(/^\p{L}/u, ch => ch.toLocaleUpperCase("pt-BR"));
}

export function nextTitle(thread, input, file) {
  if (thread?.renamed || (thread && thread.title !== "Nova conversa" &&
      threadTitle(thread.title) !== "Nova conversa")) return null;
  return threadTitle(input, file);
}
