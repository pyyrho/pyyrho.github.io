import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fetchPackage, validateRelease } from "../js/distribution.js";

const descriptor = JSON.parse(readFileSync(new URL("../android-release.json", import.meta.url)));
const info = validateRelease(descriptor);
const file = readFileSync(new URL("../downloads/Revolutx-"+info.version+".apk", import.meta.url));
const read = (signal = new AbortController().signal) => fetchPackage(info, signal);

test("O download troca de endereço sem redirecionar a aba nem enviar credenciais", async t => {
  const hosts = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    hosts.push(new URL(url).hostname);
    assert.equal(options.redirect, "error");
    assert.equal(options.credentials, "omit");
    assert.equal(options.referrerPolicy, "no-referrer");
    return hosts.length === 1 ? new Response(null, {status:503}) : new Response(file);
  });
  const apk = await read();
  assert.deepEqual(hosts, ["pyyrho.github.io","raw.githubusercontent.com"]);
  assert.deepEqual(Buffer.from(await apk.arrayBuffer()), file);
});

test("Uma cópia alterada só pode ser substituída por outra com SHA-256 válido", async t => {
  const changed = Buffer.from(file);
  changed[41] ^= 1;
  let hits = 0;
  t.mock.method(globalThis, "fetch", async () => new Response(++hits === 1 ? changed : file));
  assert.equal((await read()).size, info.bytes);
  assert.equal(hits,2);
});

test("O botão de salvar não recebe um APK corrompido, maior ou truncado", async t => {
  let bytes;
  t.mock.method(globalThis, "fetch", async () => new Response(bytes));
  for (bytes of [Buffer.alloc(info.bytes), file.subarray(0,9000), Buffer.alloc(info.bytes+1)])
    await assert.rejects(read(),/size|digest/);
});

test("Cancelar impede a segunda tentativa e a entrega do arquivo", async t => {
  const controller = new AbortController();
  const requests = t.mock.method(globalThis,"fetch", async () => {
    controller.abort();
    return new Response(null,{status:500});
  });
  await assert.rejects(read(controller.signal));
  await assert.rejects(read(controller.signal));
  assert.equal(requests.mock.callCount(), 1);
});
