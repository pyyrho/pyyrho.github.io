// Set this to the HTTPS origin of a deployed Revolutx Worker when serving the UI on another host.
const workerOrigin = "";
let active = "";
export const hasHostedEngine = () => Boolean(active);
export async function discoverWorker() {
  const origin =
    workerOrigin ||
    (location.hostname.endsWith(".workers.dev") ? location.origin : "");
  if (!origin) return;
  try {
    const result = await fetch(origin + "/api/status", {
      cache: "no-store",
      signal: AbortSignal.timeout(3500),
    });
    if (result.ok && (await result.json()).service === "revolutx-ai")
      active = origin;
  } catch {}
}
export async function hostedReply(messages, onText, signal) {
  const response = await fetch(active + "/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages }),
    signal,
  });
  if (!response.ok)
    throw new Error(
      response.status === 429
        ? "O limite da IA hospedada foi atingido. Tente mais tarde ou escolha outro motor."
        : "O motor hospedado está indisponível.",
    );
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += value || "";
      const lines = buffer.split("\n");
      buffer = lines.pop();
      if (done && buffer) {
        lines.push(buffer);
        buffer = "";
      }
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const content = line.slice(5).trim();
        if (content === "[DONE]") return;
        if (!content) continue;
        const event = JSON.parse(content);
        if (event.error) throw new Error("O provedor interrompeu a resposta.");
        if (event.response) onText(event.response);
      }
      if (done)
        throw new Error("A conexão foi interrompida antes do fim da resposta.");
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
