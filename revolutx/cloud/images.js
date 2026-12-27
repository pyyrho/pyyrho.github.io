// images.js — geração de imagem com rodízio de contas Cloudflare Workers AI.
// Port do cloudflare_images.py do bot, usando o mesmo rodízio do keypool.js.
//
// Variáveis (Cloudflare → Settings → Variables and Secrets, tipo Secret):
//   CLOUDFLARE_ACCOUNT_ID,   CLOUDFLARE_API_TOKEN      (conta 1)
//   CLOUDFLARE_ACCOUNT_ID_2, CLOUDFLARE_API_TOKEN_2    (conta 2)
//   ... qualquer número, sem teto. Cada token tem que ser da mesma conta do ID
//   com o mesmo número.
//
// Por que REST e não o binding `AI`: o binding sempre usa a conta do próprio
// Worker. Pra rodar em rodízio entre várias contas é preciso chamar a API REST
// com o par ID + token de cada uma.
//
// Uso no worker:
//   import { generateImage } from "./images.js";
//   const { bytes, mime } = await generateImage(env, prompt);
//   return new Response(bytes, { headers: { "content-type": mime } });

import { rotateOver, PoolError } from "./keypool.js";

const MODEL = "@cf/black-forest-labs/flux-1-schnell";
const POOL_ID = "CLOUDFLARE_IMAGES";
const ACCOUNT_ID_RE = /^[a-fA-F0-9]{32}$/;
const QUOTA_RE = /quota|allocation|rate.?limit|too many requests|billing|paid plan|payment|not allowed|account blocked/i;
const QUOTA_CODES = new Set(["3036", "3023", "5018", "5016", "3041", "5035", "4006"]);

export function discoverCloudflareAccounts(env) {
  const primaryAccount = String(env.CLOUDFLARE_ACCOUNT_ID || "").trim();
  const found = [];
  const usedNumbers = new Set();
  const seen = new Set();

  const names = Object.keys(env || {})
    .map((name) => ({ name, m: /^CLOUDFLARE_API_TOKEN(?:_(\d+))?$/.exec(name) }))
    .filter((x) => x.m && typeof env[x.name] === "string" && env[x.name].trim())
    .map((x) => ({ name: x.name, number: Number(x.m[1] || 1), bare: x.m[1] === undefined }))
    .sort((a, b) => a.number - b.number || (b.bare ? 1 : 0) - (a.bare ? 1 : 0));

  for (const { name, number } of names) {
    if (usedNumbers.has(number)) continue;
    let account = String(env[`CLOUDFLARE_ACCOUNT_ID_${number}`] || "").trim();
    if (!account && number === 1) account = primaryAccount;
    if (!account) account = primaryAccount;
    if (!ACCOUNT_ID_RE.test(account)) continue; // ID ausente ou inválido: ignora a conta
    const token = env[name].trim();
    const pair = `${account}:${token}`;
    if (seen.has(pair)) continue;
    seen.add(pair);
    usedNumbers.add(number);
    found.push({ number, account, token });
  }
  return found;
}

export function imagesAvailable(env) {
  return discoverCloudflareAccounts(env).length > 0;
}

function isQuotaError(data) {
  const errors = data && Array.isArray(data.errors) ? data.errors : [];
  return errors.some(
    (e) => e && (QUOTA_CODES.has(String(e.code)) || QUOTA_RE.test(String(e.message || "")))
  );
}

function syntheticResponse(status, data) {
  // Mantém o corpo (o keypool lê "daily"/"allocation" para decidir o cooldown).
  return new Response(JSON.stringify(data ?? {}), { status, headers: { "content-type": "application/json" } });
}

async function callCloudflare(item, prompt, signal) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${item.account}/ai/run/${MODEL}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${item.token}`, "content-type": "application/json" },
    body: JSON.stringify({ prompt: prompt.trim(), steps: 4 }),
    signal,
    redirect: "manual",
  });

  let data = null;
  try {
    data = await res.clone().json();
  } catch {
    data = null;
  }

  // A Cloudflare às vezes devolve erro de cota com status 200 ou 400.
  if (isQuotaError(data)) return syntheticResponse(429, data);
  if (res.ok && !(data && data.success === true && data.result && typeof data.result.image === "string")) {
    return syntheticResponse(400, data); // resposta sem imagem: não adianta trocar de conta
  }
  return res;
}

function sniffMime(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return "image/png";
  if (bytes[0] === 0x52 && bytes[1] === 0x49) return "image/webp";
  return "image/jpeg";
}

/**
 * Gera uma imagem em rodízio entre as contas. Devolve { bytes, mime, keyNumber }.
 * Erros viram PoolError com mensagem segura (sem citar provedor).
 */
export async function generateImage(env, prompt) {
  if (typeof prompt !== "string" || prompt.trim().length < 1 || prompt.trim().length > 2048) {
    throw new PoolError("invalid", "Descreva a imagem em até 2.048 caracteres.");
  }
  const accounts = discoverCloudflareAccounts(env);
  if (!accounts.length) throw new PoolError("no_keys", "A geração de imagens está indisponível no momento.");

  const { response, keyNumber } = await rotateOver(POOL_ID, accounts, (item, signal) =>
    callCloudflare(item, prompt, signal)
  );

  if (!response.ok) {
    throw new PoolError("invalid", "Não foi possível gerar essa imagem. Tente outra descrição.");
  }
  const data = await response.json();
  const binary = atob(data.result.image);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return { bytes, mime: sniffMime(bytes), keyNumber };
}
