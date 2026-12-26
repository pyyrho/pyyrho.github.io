import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { threadTitle, nextTitle } from "../js/thread-title.js";

const read = name => readFile(new URL("../" + name, import.meta.url), "utf8");

test("o título identifica o primeiro assunto mesmo depois de uma saudação", () => {
  assert.equal(threadTitle("Oi, chat! Tudo bem?"), "Nova conversa");
  assert.equal(threadTitle("Bom dia! Pode me explicar como eu faço pra instalar um mod no minecraft? Depois quero mais dicas."),
               "Como instalar mod no Minecraft");
  assert.equal(threadTitle("Ô chat, me ensina como criar uma tabela no Excel, por favor?"),
               "Como criar tabela no Excel");
  assert.equal(nextTitle({title:"Oi!"}, "Quero entender frações"), "Frações");
  assert.equal(nextTitle({title:"Nova conversa"}, "", "lista.xlsx"), "Lista.xlsx");
  assert.equal(nextTitle({title:"Nova conversa",renamed:true},"Outro assunto"), null);
  assert.equal(nextTitle({title:"Viagem para Recife"},"Faça um resumo"), null);
});
test("títulos limitam o tamanho e não copiam links completos nem e-mails", () => {
  assert.equal(threadTitle("Veja https://exemplo.org/?token=valor e teste@exemplo.org"),"Veja link e e-mail");
  assert.equal(threadTitle("**Node.js** e Python?"),"Node.js e Python");
  assert.ok(Array.from(threadTitle("📱".repeat(90))).length <= 66);
  assert.match(threadTitle("Análise de dados ".repeat(14)),/…$/);
});
test("a ponte Android evita lançamentos simultâneos do login Google", async () => {
  const events = [];
  globalThis.window = { RxAndroid: {send:(type,data)=>events.push([type,data])} };
  globalThis.localStorage = { removeItem(){} };
  const { androidGoogle, cancelGoogle } = await import("../js/native-ui.js");
  const attempt = () => androidGoogle(()=>{},()=>assert.fail(),()=>true);
  await Promise.all([attempt(), attempt(), attempt()]);
  assert.equal(events.length, 1);
  assert.equal(events[0][0],"google");
  assert.deepEqual(Object.keys(events[0][1]),["challenge"]);
  cancelGoogle();
  await attempt();
  assert.equal(events.length,2);
  cancelGoogle();
});
test("só há avisos com permissão, em segundo plano e para a conta ativa", async () => {
  globalThis.indexedDB = {open(){ return {}; }};
  globalThis.isSecureContext = true;
  globalThis.localStorage = {getItem:()=>null};
  globalThis.window = {Notification:{permission:"granted"}, ServiceWorkerRegistration:class {}};
  globalThis.Notification = window.Notification;
  globalThis.ServiceWorkerRegistration = window.ServiceWorkerRegistration;
  ServiceWorkerRegistration.prototype.showNotification = () => {};
  const events = [];
  let closed = false;
  const reg = {
    active:true,scope:"https://example.org/app/",
    showNotification: (label,options) => events.push({label,options}),
    getNotifications: async()=>events.map(e=>({tag:e.options.tag, close(){closed=true;}}))
  };
  Object.defineProperty(globalThis.navigator,"serviceWorker",{value:{getRegistration:async()=>reg},configurable:true});
  const {notifyReply,clearProgress} = await import("../js/mobile.js");
  const db = await import("../js/store.js");
  const emit = (away=true,scope="guest",kind="site",active=true) =>
    notifyReply(scope,"test",()=>away,kind,active);
  await emit();
  db.records.set("pref/alerts-replies",{data:{value:true}});
  await emit(false);
  await emit(true,"wrong");
  assert.equal(events.length,0);
  await emit();
  assert.equal(events[0].options.silent,true);
  assert.match(events[0].label,/Criando seu site/);
  assert.deepEqual(events[0].options.data,{thread:"test"});
  await clearProgress("test");
  assert.ok(closed);
  await emit(true,"guest","nome privado",false);
  assert.equal(events[1].label,"Revolutx · Resposta pronta");
  assert.doesNotMatch(JSON.stringify(events),/nome privado/);
  Notification.permission="denied";
  await emit();
  assert.equal(events.length,2);
});
test("as novas paletas conservam o tipo de contraste já no primeiro quadro", async () => {
  const setup = await read("js/first-paint.js");
  const html = await read("index.html");
  const css = await read("studio.css");
  const {runInNewContext} = await import("node:vm");
  assert.ok(html.includes(setup.trim()));
  for (const [theme,tone] of [["cyan","light"],["navy","dark"],["galaxy","dark"]]) {
    const root = {dataset:{}};
    runInNewContext(setup,{ document:{documentElement:root},localStorage:{getItem:()=>JSON.stringify({theme})} });
    assert.equal(root.dataset.theme,tone);
    assert.equal(root.dataset.palette,tone); // Paid palette waits for the authenticated profile.
    assert.ok(css.includes('[data-palette="'+theme+'"]'));
  }
});
