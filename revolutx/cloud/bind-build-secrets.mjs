// One production migration for Revolutx. No secrets in files, CLI arguments,
// browser assets, diagnostic responses or build output.
import { spawnSync } from "node:child_process";
import { bindings, credential } from "./providers.js";

const worker = "revolutx-studio";
const ci = process.env;
function wrangler(args, input) {
  const result = spawnSync("wrangler", ["secret", ...args, "--name", worker], {
    input,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    timeout: 45000,
  });
  if (result.status !== 0) throw new Error("Wrangler unavailable");
  return result.stdout;
}

async function migrate() {
  if (
    ci.WORKERS_CI !== "1" ||
    ci.WORKERS_CI_BRANCH !== "main" ||
    ci.WRANGLER_COMMAND !== "deploy" ||
    (ci.WRANGLER_CI_OVERRIDE_NAME && ci.WRANGLER_CI_OVERRIDE_NAME !== worker)
  )
    return;
  const candidates = ["gemini", "groq", "tavily", "serper"].filter((service) =>
    credential(ci, service),
  );
  if (!candidates.length) {
    console.log("Revolutx: no provider keys configured at build time.");
    return;
  }
  // Skip existing bindings, including plaintext entries and legacy aliases.
  const response = await fetch(
    "https://revolutx-studio.isabellesophi77.workers.dev/api/status",
    { redirect: "error", signal: AbortSignal.timeout(10000) },
  );
  if (!response.ok) throw new Error("Status unavailable");
  const status = await response.json();
  if (status.service !== "revolutx-ai") throw new Error("Unexpected Worker");
  const secrets = JSON.parse(wrangler(["list", "--format", "json"]));
  const existing = new Set(secrets.map((secret) => secret.name));
  const additions = {};
  for (const service of candidates) {
    const names = bindings[service];
    if (status[service] !== false || names.some((name) => existing.has(name)))
      continue;
    additions[names[0]] = credential(ci, service);
  }
  if (Object.keys(additions).length) {
    wrangler(["bulk"], JSON.stringify(additions));
    console.log(
      "Revolutx: submitted missing provider secrets for this Worker.",
    );
  }
}

migrate().catch(() => {
  console.warn(
    "Revolutx: verify the production bindings in the Worker dashboard.",
  );
});
