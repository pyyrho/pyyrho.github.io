import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");
test("bibliotecas locais, avisos de licença e integridade dos recursos opcionais", async () => {
  const locked = JSON.parse(await read("cloud/integrity.json"));
  const actual = {};
  for (const folder of ["vendor/", "fonts/"]) {
    const list = await readdir(new URL(folder, root), {
      recursive: true,
      withFileTypes: true,
    });
    for (const item of list) {
      if (!item.isFile()) continue;
      const path =
        item.parentPath.slice(root.pathname.length) + "/" + item.name;
      const name = path.replace(/^\/+/, "").replaceAll("//", "/");
      actual[name] = createHash("sha256")
        .update(await readFile(new URL(name, root)))
        .digest("hex");
    }
  }
  assert.deepEqual(actual, locked);
  for (const name of [
    "vendor/markdown-it.LICENSE",
    "vendor/katex/LICENSE",
    "vendor/pptxgen.LICENSE",
    "vendor/fflate.LICENSE",
    "vendor/skulpt.LICENSE",
    "fonts/OFL.txt",
    "fonts/inter-OFL.txt",
  ])
    assert(locked[name]);
  const lab = await read("js/lab.js");
  assert.match(lab, /crypto\.subtle\.digest/);
  assert.match(lab, /frame.setAttribute\("sandbox", "allow-scripts"\)/);
  assert(!lab.includes("allow-same-origin"));
});
test("material privado fora dos recursos do estúdio", async () => {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    const name = entry.name;
    if (
      /(?:^|\/)(?:node_modules|\.git|\.wrangler)(?:\/|$)/.test(entry.parentPath)
    )
      continue;
    if (!entry.isFile()) continue;
    const relative = entry.parentPath.slice(root.pathname.length) + "/" + name;
    if (!/^(js|fonts|vendor|art|android\/res)\//.test(relative)) continue;
    assert(
      !/^(?:\.env|\.dev\.vars)|\.(?:key|pfx|jks|pem|keystore|p12|sqlite|idsig|apk)$/i.test(
        name,
      ),
    );
  }
  const text = await read("android/AndroidManifest.xml");
  assert(
    text.includes('android:allowBackup="false"') &&
      text.includes('android:usesCleartextTraffic="false"'),
  );
  assert(!text.includes('android:debuggable="true"'));
  const app = await read("android/src/StudioActivity.java");
  assert(!app.includes("addJavascriptInterface"));
  assert(
    app.includes("setAllowFileAccess(false)") &&
      app.includes("MIXED_CONTENT_NEVER_ALLOW"),
  );
  assert.match(
    await read("android/src/SessionVault.java"),
    /AES\/GCM\/NoPadding/,
  );
  assert.match(
    await read("js/google-access.js"),
    /package=app\.revolutx\.android;end/,
  );
});
test("venda e privacidade oferecem links públicos de atendimento, cancelamento e escolhas", async () => {
  assert((await read("privacidade.html")).includes('id="cookies"'));
  assert((await read("termos.html")).includes('id="cancelamento"'));
  const code = await read("js/app.js");
  for (const action of [
    "privacy-memory",
    "privacy-web",
    "continue-payment",
    "confirm-thread",
  ])
    assert(code.includes('case "' + action + '"'));
});
