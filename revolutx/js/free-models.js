const choices = [
  ["google/gemma-4-31b-it", "Gemma 4 31B"],
  ["google/gemma-4-26b-a4b-it", "Gemma 4 26B"],
  ["openai/gpt-oss-120b", "GPT OSS 120B"],
  ["meta-llama/llama-3.3-70b-instruct", "Llama 3.3 70B"],
  ["qwen/qwen3-32b", "Qwen 3 32B"],
  ["nvidia/nemotron-3.5-lightning", "Nemotron 3.5 Lightning"],
];
export function selectFreeModel(rows) {
  for (const [slug, name] of choices) {
    const key = "openrouter:" + slug + ":free";
    const item = rows.find((m) => [m.puterId, m.id].includes(key));
    if (!item || item.pricingOverrides?.length) continue;
    const input =
      item.costs?.[item.input_cost_key || "prompt"] ?? item.cost?.input;
    const output =
      item.costs?.[item.output_cost_key || "completion"] ?? item.cost?.output;
    if (input === 0 && output === 0) return { key, name };
  }
  throw new Error(
    "Nenhum modelo com preço zero confirmado está disponível agora. Tente novamente ou escolha o modo no dispositivo.",
  );
}
export async function currentFreeModel(signal) {
  const response = await fetch(
    "https://api.puter.com/puterai/chat/models/details",
    {
      cache: "no-store",
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(15000)])
        : AbortSignal.timeout(15000),
    },
  );
  if (!response.ok)
    throw new Error(
      "O catálogo está indisponível. Tente novamente ou use a IA no dispositivo.",
    );
  const data = await response.json();
  return selectFreeModel(Array.isArray(data) ? data : data.models);
}
