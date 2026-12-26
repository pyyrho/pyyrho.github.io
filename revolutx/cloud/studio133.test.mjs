import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { drawer, morePage, tabFor, tabs } from "../js/navigation.js";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("lateral prioriza conversas, respeita títulos ocultos e preserva ações", () => {
  const rows = Array.from({length:24}, (_,i) => ({id:"t"+i, title:'Nome <teste> "' + i, pinned:i===0}));
  const html = drawer(rows, {label:'Teste" <b>', avatar:'', pending:true});
  assert.equal((html.match(/class="navitem"/g) || []).length, 2);
  assert.equal((html.match(/class="mini-thread"/g) || []).length, 18);
  assert.equal((html.match(/data-act="thread-more"/g) || []).length, 18);
  assert.doesNotMatch(html, /<teste>|<b>|data-id="t18"|data-act="update-app"|data-act="install"|data-id="(?:personalizacao|memoria|planos|sobre|projetos)"/);
  for (const name of ['inicio','mais','conversas','ajustes']) assert.ok(html.includes('data-id="' + name + '"'));
  for (const name of ['search','new','account']) assert.ok(html.includes('data-act="' + name + '"'));
  assert.match(html, /aria-label="Fixada"/);
  assert.match(drawer([], null), /Suas conversas aparecerão aqui/);
  assert.match(drawer(null, null), /data-act="login"/);
  assert.doesNotMatch(drawer(null, null), /mini-thread|empty-recents|recent-scroll/);
});

test("Mais separa a galeria da criação e mantém Ajustes na barra", () => {
  assert.deepEqual(tabs.map(t => t[0]), ['inicio','conversas','mais','projetos','ajustes']);
  for (const section of ['memoria','personalizacao','planos','sobre']) assert.equal(tabFor(section),'ajustes');
  for (const section of ['biblioteca','pesquisa']) assert.equal(tabFor(section),'mais');
  const hub = morePage();
  assert.match(hub,/data-act="go" data-id="projetos"/);
  assert.match(hub,/data-act="start-image"/);
  assert.match(hub,/data-act="project-pick" data-id="workspace"/);
  assert.match(hub,/Prisma e Ápice/);
});

test("Android mantém a altura da página ao arrastar, abrir e fechar o menu", async () => {
  const [bridge, controls, activity, css] = await Promise.all([
    "android/bridge.js","android/src/StudioControls.java","android/src/StudioActivity.java","studio.css"
  ].map(read));
  assert.match(activity, /content.addView\(view, new FrameLayout.LayoutParams\(-1, -1\)\)/);
  assert.match(controls, /parent.addView\(dock, new FrameLayout.LayoutParams\(-1, -2, Gravity.BOTTOM\)\)/);
  assert.match(css,/body:not\(\.chat-screen\) \.shell\s*\{[^}]*padding-bottom:var\(--native-dock/);
  let receive, changed;
  const sent = [], insets = [], classes = new Set();
  const port = {postMessage:raw => sent.push(JSON.parse(raw))};
  const context = {
    addEventListener(type, fn) { if (type === "message") receive = fn; },
    document:{
      documentElement:{dataset:{},hasAttribute:()=>false,style:{setProperty:(k,v)=>insets.push([k,v])}},
      body:{classList:{contains:name=>classes.has(name)}},
      querySelector:q => q === "#main .view" ? {dataset:{page:"pesquisa",tab:"mais"}} : null,
      getElementById() {}
    },
    MutationObserver:class {constructor(fn){changed=fn;}observe(){}},
    queueMicrotask, matchMedia:()=>({addEventListener(){}}), setTimeout, clearTimeout
  };
  context.top=context.window=context;
  runInNewContext(bridge,context);
  receive({source:null,ports:[port],data:"rx-mobile-port-v1"});
  context.RxAndroid.bind(() => assert.fail("inset encaminhado ao roteador"));
  const resize = height => port.onmessage({data:JSON.stringify({type:"dockInset",height})});
  resize("67");
  classes.add("dragging-menu");changed();await Promise.resolve();
  classes.delete("dragging-menu");classes.add("menu-open");changed();await Promise.resolve();
  classes.clear();changed();await Promise.resolve();
  assert.deepEqual(sent.map(m=>m.overlay),[false,true,false]);
  assert.ok(sent.every(m=>m.tab==="mais" && m.page==="pesquisa"));
  for (const h of ["abc","-1","1000"]) resize(h);
  assert.deepEqual(insets,[["--native-dock","67px"]]);
  resize("0");
  assert.deepEqual(insets.at(-1),["--native-dock","0px"]);
});
