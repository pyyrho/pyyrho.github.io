import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { availableTheme, premiumTheme } from "../js/plan-catalog.js";
import { homeGreeting } from "../js/greeting.js";

const read = (name) => readFile(new URL("../" + name, import.meta.url), "utf8");

test("as quatro saudações usam um título de largura disponível, fora do antigo contêiner", async () => {
  const app = await read("js/app.js"), css = await read("studio.css");
  assert.match(app, /<h1 class="welcome-title">/);
  assert.doesNotMatch(app.slice(app.indexOf("function home()"), app.indexOf("function threadRow(")), /hero-copy/);
  assert.match(css, /\.welcome-title\s*\{[^}]*width:100%/);
  for (const hour of [1,8,15,21]) assert.equal(homeGreeting(hour).split("<br>").length, 2);
  assert.equal(homeGreeting(1), "E aí, coruja!<br><em>Qual é o plano?</em>");
});

test("só o Prisma e o Ápice aplicam os temas adicionais, inclusive após troca de conta", () => {
  for (const value of ["system","light","dark"]) {
    assert.equal(premiumTheme(value), false);
    for (const tier of ["essential","prisma","apex"]) assert.equal(availableTheme(value, tier), value);
  }
  for (const value of ["cyan","galaxy","navy"]) {
    assert.ok(premiumTheme(value));
    for (const tier of ["prisma","apex"]) assert.equal(availableTheme(value, tier), value);
    for (const tier of ["essential",undefined,"guest","invalid"])
      assert.equal(availableTheme(value, tier), value === "cyan" ? "light" : "dark");
  }
});

test("o canal de login ignora toque repetido, cancelamento e resposta tardia sem navegar", async () => {
  let receive;
  const sent = [], delivered = [], reports = [];
  const port = { postMessage(message) { sent.push(JSON.parse(message)); } };
  const context = {
    addEventListener(type, fn) { if (type === "message") receive = fn; },
    document: { documentElement:{dataset:{}}, getElementById() {} },
    MutationObserver: class {observe() {}},
    matchMedia: () => ({addEventListener(){}}),
    clearTimeout, setTimeout,
  };
  context.top = context.window = context;
  runInNewContext(await read("android/bridge.js"), context);
  receive({source:null,ports:[port],data:"rx-mobile-port-v1"});
  globalThis.window = context;
  globalThis.localStorage = { removeItem() {} };
  context.RxAndroid.bind(() => assert.fail("credencial encaminhada ao canal geral"));
  const { androidGoogle, cancelGoogle } = await import("../js/native-ui.js");
  const choose = () => androidGoogle(value => delivered.push(value), (message,browser) => reports.push({message,browser}));
  const reply = (id, state, credential="") => port.onmessage({data:JSON.stringify({type:"googleResult",id,state,credential})});
  const first = choose();
  await choose();
  assert.deepEqual(sent.map(v=>v.type),["chooseGoogle"]);
  reply(sent[0].id, "cancel");
  await first;
  assert.ok(reports[0].browser);
  const second = choose();
  const old = sent.at(-1).id;
  cancelGoogle();
  await second;
  assert.equal(sent.at(-1).type,"cancelGoogle");
  const third = choose();
  reply(old, "ok", "obsoleta");
  reply(sent.at(-1).id, "ok", "escolhida");
  await third;
  const fourth = choose();
  reply(sent.at(-1).id, "unavailable");
  await fourth;
  assert.deepEqual(delivered,["escolhida"]);
  assert.equal(reports.length,2);
  assert.ok(reports[1].browser);
  assert.ok(!sent.some(v => v.type === "google"));
});

test("a seleção de fotos e o acesso do Google usam APIs nativas com escopo limitado", async () => {
  const [app, doc, manifest, activity, auth, config] = await Promise.all([
    "js/app.js","index.html","android/AndroidManifest.xml","android/src/StudioActivity.java",
    "android/src/GoogleAccounts.java","js/service-config.js"
  ].map(read));
  assert.match(doc, /id="photo" type="file" accept="image\/\*" multiple/);
  assert.match(doc, /id="file" type="file" multiple/);
  assert.match(app, /class="attachment-choices attach-sheet"/);
  assert.match(activity, /new PickMultipleVisualMedia\(4\)/);
  assert.match(activity, /PickVisualMedia\.ImageOnly\.INSTANCE/);
  assert.match(activity, /Intent.ACTION_OPEN_DOCUMENT/);
  assert.doesNotMatch(manifest, /READ_MEDIA_IMAGES|READ_EXTERNAL_STORAGE|GET_ACCOUNTS/);
  assert.match(auth, /GetSignInWithGoogleOption.Builder/);
  const client = config.match(/[\w-]+\.apps\.googleusercontent\.com/)[0];
  assert.ok(auth.includes(client));
});
