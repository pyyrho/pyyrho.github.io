import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import markdownit from "../vendor/markdown-it.min.js";
import {routeSearch, declinesVisuals} from "../js/research.js";
import {imageRequest} from "../js/visual.js";
import {research} from "./search.js";
import worker from "./worker.js";

globalThis.markdownit = markdownit;
const {renderReply, messageText} = await import("../js/rich-text.js");
const view = (src, refs=[]) => renderReply(src,refs,false,true);
const moon = {url:"https://pt.wikipedia.org/?curid=1123",title:"Lua"};
const sample = "## Como instalar mods\n\n### Steam Workshop\n\nAbra a oficina e clique em **Inscrever-se**.\n\n### Gerenciador de mods\n\nUse o Vortex para ativar os mods.\n\n### Instalação manual\n\nExtraia o arquivo ZIP para a pasta.";

test("separadores desaparecem sem alterar exemplos, fórmulas, tabelas ou perguntas",()=>{
  const literal = "Texto com a sequência --- e `---`.\n\n```yaml\n---\nvalor: 1\n```";
  const table = "| Nome | Qtde |\n| --- | ---: |\n| A | 1 |\n| B | 2 |";
  for(const line of ["---","***","_ _ _","- - -"]) {
    const text="Início\n\n"+line+"\n\n"+literal+"\n\n"+table;
    assert.equal(view(text),view(text.replace("\n"+line+"\n","\n")));
    assert.equal(renderReply(text,[],true),renderReply(text.replace("\n"+line+"\n","\n"),[],true));
    assert.equal(messageText({role:"assistant",text}),text.replace("\n"+line+"\n","\n"));
    assert.equal(messageText({role:"user",text}),text);
  }
  assert.match(view(table), /<table>[\s\S]*Explorar gráfico/);
  assert.match(view("Título\n---"), /<h2>Título/);
});

test("guias ilustrados limitados e locais, sem imagens de origem inventada",async()=>{
  const html = view(sample+"\n\nAbra o terminal e execute o comando.");
  assert.equal(html.match(/<img /g)?.length,3);
  for (const id of ["workshop","manager","extract","mods","terminal","github"]) {
    const file="art/guides/"+id+".svg";
    const svg = await readFile(new URL("../"+file,import.meta.url),"utf-8");
    assert.doesNotMatch(svg,/<script|<image|href=|onload=/i);
    if (["workshop","manager","extract"].includes(id)) assert.ok(html.includes(file));
  }
  assert.match(view("- **Steam Workshop**. Abra a página do mod."), /class="guide-item"/);
  assert.doesNotMatch(view("Steam Workshop é uma oficina.\n\n![x](https://example.org/1.jpg)"),/<img|guide-thumb/);
  assert.doesNotMatch(view("```txt\n"+sample+"\n```"),/guide-thumb/);
  assert.doesNotMatch(renderReply(sample,[],true,true),/guide-thumb/);
  assert.doesNotMatch(view("| Ferramenta | Ação |\n|---|---|\n| Steam Workshop | Clique em Inscrever-se |"),/guide-thumb/);
  assert.equal(messageText({role:"assistant",text:sample}),sample);
});
test("ilustrações de pesquisa dependem de assunto citado e fonte pública condizente",()=>{
  assert.match(view("A Lua é um satélite natural.",[moon]),/data-article="pt\/id\/1123"/);
  assert.doesNotMatch(view("Luar ao anoitecer.",[moon]),/guide-slot/);
  assert.doesNotMatch(view("A Lua é um satélite natural.",[{...moon,url:"https://pt.wikipedia.org.exemplo.org/?curid=1123"}]),/guide-slot/);
  assert.doesNotMatch(view("A Lua é um satélite natural.",[{...moon,url:"https://pt.wikipedia.org/wiki/File:Foo"}]),/guide-slot/);
  assert.equal(routeSearch("Me mostre uma foto da Lua"),"web");
  assert.equal(routeSearch("Mostre fotos da Lua","off"),"off");
  assert.equal(routeSearch("Mostre fotos da Lua sem pesquisar"),"off");
  assert.equal(routeSearch("Me mostre uma foto da minha galeria"),"off");
  assert.equal(imageRequest("Me mostre uma foto da Lua",[]),false);
  assert.equal(imageRequest("Crie uma foto da Lua",[]),true);
});

test("consulta e imagem pública usam domínios fixos, com crédito e sem sessão ou cota de IA",async t=>{
  const limiter=[];
  const env = {LIMITER:{limit:async({key})=>{limiter.push(key);return {success:true}}}};
  const fetchPhoto = key => worker.fetch(new Request("https://app.example/api/illustration?ref="+encodeURIComponent(key)),env);
  let calls=0;
  let bad=false;
  t.mock.method(globalThis,"fetch",async (input,init)=>{
    calls++;
    const url=new URL(input);
    assert.equal(init.redirect,"manual");
    assert.equal(new Headers(init.headers).has("authorization"),false);
    if(url.searchParams.get("generator")==="search"){
      assert.equal(url.searchParams.get("gsrsearch"),"Lua");
      assert.match(new Headers(init.headers).get("User-Agent"), /RevolutX/);
      return Response.json({query:{pages:[{title:"Lua",pageid:1123,ns:0,pageimage:"Lua.jpg",extract:"A Lua é um satélite natural da Terra."}]}});
    }
    if(url.hostname==="pt.wikipedia.org"){
      assert.equal(url.searchParams.get("pageids"),"1123");
      return Response.json({query:{pages:[{title:"Lua",pageid:1123,ns:0,pageimage:"Lua.jpg"}]}});
    }
    if(url.hostname==="commons.wikimedia.org") return Response.json({query:{pages:[{imageinfo:[{
      thumbwidth:500,thumbheight:420,
      thumburl:bad?"https://imagens.example.org/qualquer":"https://upload.wikimedia.org/wikipedia/commons/thumb/1/12/Lua.jpg/500px-Lua.jpg",
      descriptionurl:"https://commons.wikimedia.org/wiki/File:Lua.jpg",
      extmetadata:{Artist:{value:"<b>Autoria</b>"},LicenseShortName:{value:"CC BY-SA 4.0"},LicenseUrl:{value:"https://creativecommons.org/licenses/by-sa/4.0/"}}
    }]}]}});
    assert.equal(url.hostname,"upload.wikimedia.org");
    return new Response(new Uint8Array([255,216,255,224]),{headers:{"Content-Type":"image/jpeg"}});
  });
  assert.equal((await fetchPhoto("pt/id/1123?token=1")).status,204);
  assert.equal(calls,0);
  const results=await research("Mostre uma foto da Lua","web","essential",{});
  assert.equal(results[0].url,moon.url);
  const res=await fetchPhoto("pt/id/1123");
  assert.equal(res.status,200);
  const photo=await res.json();
  assert.equal(photo.credit,"Autoria");
  assert.equal(photo.license,"CC BY-SA 4.0");
  assert.match(photo.data,/^data:image\/jpeg;base64,/);
  assert.equal(calls,4);
  bad=true;
  assert.equal((await fetchPhoto("pt/id/1123")).status,204);
  assert.equal(calls,6);
  assert.ok(limiter.every(key=>key.startsWith("illustration:")));
});

test("um guia numerado usa o título só na primeira etapa e não duplica figuras", () => {
  const list = "### Steam Workshop\n\n1. Abra a biblioteca da Steam.\n2. Procure o jogo.\n3. Clique em Inscrever-se.";
  const html = view(list);
  assert.match(html, /<ol>\s*<li class="guide-item">[\s\S]+guides\/workshop.svg/);
  assert.equal(html.match(/guide-thumb/g)?.length, 1);
  assert.match(view("Copie o arquivo do mod para a pasta `mods`."), /guides\/mods.svg/);
  assert.match(view("Abra o GitHub e clique em **Code → Download ZIP**."), /guides\/github.svg/);
  assert.doesNotMatch(view("Vá até o terminal de ônibus."), /guide-thumb/);
  assert.doesNotMatch(view("Abra o exemplo `Steam Workshop`."), /guide-thumb/);
});

test("o pedido de foto aceita fala casual e respeita recusas e imagens pessoais", () => {
  for (const prompt of ["Manda aí uma foto da Lua", "Fotos de Goiânia", "Me mostra uma imagem do Sol"]) {
    assert.equal(routeSearch(prompt), "web");
    assert.equal(imageRequest(prompt, []), false);
  }
  for (const prompt of ["Não me mostre fotos da Lua", "Não quero ver fotos do Sol", "Só texto, sem ilustrações"]) {
    assert.equal(declinesVisuals(prompt), true);
    assert.equal(routeSearch(prompt), "off");
  }
  assert.equal(routeSearch("Me manda uma foto da minha casa"), "off");
  assert.equal(routeSearch("Manda aí uma foto da Lua", "off"), "off");
});

test("cada alternativa de uma lista usa a própria figura", () => {
  const text = "## Como instalar mods\n\n- **Steam Workshop**. Abra a oficina e clique em Inscrever-se.\n- **Vortex**. Use o gerenciador de mods.\n- **Instalação manual**. Extraia o arquivo ZIP na pasta.";
  assert.deepEqual(view(text).match(/guides\/[a-z]+/g),
    ["guides/workshop","guides/manager","guides/extract"]);
});

test("a pesquisa de fotos preserva acentos e tenta o título quando o índice falha", async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push(new URL(url));
    if (calls.length === 1) return new Response(null, {status:503});
    return Response.json({query:{pages:[{
      ns:0, pageid:20259, title:"Goiânia", extract:"Goiânia é a capital de Goiás.", pageimage:"Vista.jpg"
    }]}});
  });
  const rows = await research("Manda aí uma foto de Goiânia, por favor!", "web", "essential", {});
  assert.equal(calls.length, 2);
  assert.ok(calls.every(url=>url.origin==="https://pt.wikipedia.org"));
  assert.equal(calls[0].searchParams.get("gsrsearch"), "Goiânia");
  assert.equal(calls[1].searchParams.get("titles"), "Goiânia");
  assert.equal(rows[0].title, "Goiânia");
  assert.match(view("Conheça Goiânia.", rows), /data-article="pt\/id\/20259"/);
});

test("busca de foto prioriza o nome exato e ignora vídeos e homônimos", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json({query:{pages:[
    {index:1, ns:0, pageid:100, title:"Lua Azul", pageimage:"Lua.png", extract:"Um evento."},
    {index:2, ns:0, pageid:1123, title:"Lua", pageimage:"Moon.jpg", extract:"Um satélite natural."},
    {index:3, ns:0, pageid:102, title:"Fases da Lua", pageimage:"Fases.ogv", extract:"Uma animação."},
  ]}}));
  const rows = await research("Me mostra uma foto da lua", "web", "essential", {});
  assert.deepEqual(rows.map(r=>r.title), ["Lua"]);
});
