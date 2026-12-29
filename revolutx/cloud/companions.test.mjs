import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { petModel, petPanel, bindPets, companionName } from "../js/pets.js";
import {
  companions,
  finishes,
  emptyProfile,
  petMoves,
} from "../js/profile-options.js";

const creatures = ["dog", "cat", "parrot", "fox", "bunny", "penguin"];
const robots = ["orbit", "lynx", "drone"];
const read = (file, encoding = "utf8") =>
  readFile(new URL("../" + file, import.meta.url), encoding);

test("o seletor e a conversa usam as mesmas criaturas em todos os acabamentos", async () => {
  const css = await read("interactions.css");
  const html = petPanel(emptyProfile, true, true);
  for (const [index, creature] of creatures.entries()) {
    assert.ok(html.includes('data-kind="' + creature + '"'));
    assert.ok(html.includes(companions[creature]));
    const column = (index % 3) * 50;
    const row = index < 3 ? 0 : 100;
    const rule =
      ".pet-" +
      creature +
      ".pet-figure{background-position:" +
      column +
      "%" +
      row +
      "%";
    assert.ok(css.replace(/\s/g, "").includes(rule), creature);
    for (const finish of Object.keys(finishes)) {
      for (const move of Object.keys(petMoves)) {
        const preview = petModel(creature, finish, move);
        assert.ok(preview.includes("pet-figure"));
        assert.ok(preview.includes("alloy-" + finish));
        assert.ok(preview.includes("move-" + move));
      }
    }
  }
  for (const robot of robots) assert.match(petModel(robot), /pet-visor/);
  assert.doesNotMatch(
    petPanel(emptyProfile, false, true),
    /pet-figure|pet-choice/,
  );
});

test("os modelos ignoram valores externos ao catálogo e respeitam a opção de desativar", () => {
  for (const value of [
    "off",
    "constructor",
    "__proto__",
    "desconhecido",
    '" onclick="',
  ]) {
    assert.equal(petModel(value), "");
  }
  assert.equal(
    petModel("fox", "constructor", "toString"),
    petModel("fox", "silver", "float"),
  );
});

test("cada cor tem uma única imagem transparente com seis células quadradas", async () => {
  const css = await read("interactions.css");
  const web = await read("index.html");
  const version = JSON.parse(await read("android-release.json")).versionName;
  assert.equal(Object.keys(finishes).length, 8);
  const images = new Set();
  for (const finish of Object.keys(finishes)) {
    const path = "art/companions/" + finish + ".webp";
    const bytes = await read(path, null);
    assert.ok(css.includes(path + "?rx=" + version));
    assert.ok(!web.includes(path));
    assert.equal(bytes.toString("ascii", 8, 16), "WEBPVP8X");
    assert.ok(bytes[20] & 0x10, "transparência em " + finish);
    const width = bytes.readUIntLE(24, 3) + 1;
    const height = bytes.readUIntLE(27, 3) + 1;
    assert.equal(width / 3, height / 2);
    assert.ok(width / 3 >= 300);
    images.add(bytes.toString("base64"));
  }
  assert.equal(images.size, Object.keys(finishes).length);
});

test("apelido não é escrito nos olhos do visor", () => {
  for (const kind of ["orbit","lynx","drone",...creatures]) {
    const caption = {};
    const preview = {querySelector(selector) {
      assert.equal(selector, ".pet-caption");
      assert.ok(this.innerHTML.includes('class="pet-caption"'));
      return caption;
    }};
    const fields = {
      "[name=petName]": {value:"Pingo"},
      "[name=finish]": {value:"silver",options:[{}]},
      "[name=petMove]": {value:"still"},
      '[aria-pressed="true"]': {dataset:{kind}},
      "#pet-preview": preview, "#pet-save": {}, "[role=status]": {}
    };
    bindPets({dataset:{},querySelector:s=>fields[s],querySelectorAll:()=>[],addEventListener(){}});
    assert.equal(caption.textContent,"Pingo");
  }
});

test("criaturas compartilham peças HD e interpolam os gestos sem vídeo ou GIF", async () => {
  const service = await read("sw.js");
  const css = await read("interactions.css");
  const rig = await read("companion-rig.css");
  assert.match(css, /animation-play-state:paused/);
  assert.doesNotMatch(css, /--pet-motion/);
  assert.ok(service.includes('"-rig"') && service.includes("companion-rig.css"));
  for (const finish of Object.keys(finishes)) {
    const bytes = await read("art/companions/" + finish + "-rig.webp", null);
    assert.equal(bytes.toString("ascii",8,16),"WEBPVP8X");
    assert.ok(bytes[20] & 0x10);
    assert.equal(bytes[20] & 2,0);
    assert.equal(bytes.readUIntLE(24,3)+1,1024);
    assert.ok(bytes.length < 180000);
    for (const type of creatures) {
      const html = petModel(type, finish);
      assert.ok(html.includes('data-color="' + finish + '"'));
      assert.equal(html.match(/<i>/g).length, rig.split(".pet-"+type+" .pet-figure i:").length-1);
      assert.ok(rig.includes("@keyframes rx-" + companions[type].toLowerCase() + "-"));
    }
  }
  for (const [,keys] of rig.matchAll(/@keyframes [\w-]+\{\n([\s\S]+?)\n\}/g)) {
    const steps = keys.split("\n");
    assert.equal(steps[0].split("{")[1], steps.at(-1).split("{")[1]);
    assert.ok(steps.every(s => s.includes("{transform:")));
  }
});

test("perfis existentes ganham a criatura correspondente e mantêm o apelido", () => {
  const expected = ["Brasa", "Granito", "Nimbo", "Lume", "Broto", "Gota", "Órbita", "Lince", "Vetor"];
  for (const [index, kind] of [...creatures, ...robots].entries()) {
    assert.equal(companionName(kind, "   "), expected[index]);
    assert.equal(companionName(kind, " Naia "), "Naia");
    assert.equal(companionName(kind, "W".repeat(24)), "W".repeat(24));
    const html = petPanel({...emptyProfile, pet: kind}, true, true);
    assert.ok(html.includes('data-kind="' + kind + '" aria-pressed="true"'));
    assert.ok(html.includes('<span class="pet-label">' + expected[index] + '</span>'));
  }
  assert.equal(companionName("off","Naia"), "");
  assert.equal(companionName("constructor","Naia"), "");
  assert.doesNotMatch(petPanel({...emptyProfile, petName:'"><img>'},true,true), /<img>/);
});

test("os robôs têm gestos próprios e o campo de digitação exibe o mascote", async () => {
  const css = await read("interactions.css");
  for (const [kind, action] of [["orbit","rx-look"], ["lynx","rx-listen"], ["drone","rx-rotor"]])
    assert.ok(css.split("\n").some(line => line.includes(".pet-"+kind) && line.includes("animation:"+action)));
  assert.ok(css.includes("prefers-reduced-motion:no-preference"));
  assert.ok(css.includes("body:not(.still)"));
  const app = await read("js/app.js");
  assert.doesNotMatch(app, /typing-pet/);
  assert.match(app, /id="working-pet"[^]*livePet\(job\)[^]*<\/aside>[^]*id="live"/);
});

test("cada olho segue a mesma transformação do rosto e pisca sobre o próprio centro", async () => {
  const css = await read("companion-rig.css");
  function track(kind, index) {
    const rule = css.split(".pet-"+kind+" .pet-figure i:nth-child("+(index+1)+"){")[1].split("}")[0];
    const [x,y,w,h,,,,,ox,oy] = [...rule.matchAll(/(-?[\d.]+)%/g)].map(m=>3.84*Number(m[1]));
    const name = rule.split("animation-name:")[1];
    const body = css.split("@keyframes "+name+"{\n")[1].split("\n}")[0];
    const frames = body.split("\n").map(line=>{
      const [t,dx,dy,angle,sx,sy] = line.match(/-?[\d.]+/g).map(Number);
      return {t,dx:dx*w/100,dy:dy*h/100,a:angle*Math.PI/180,sx,sy};
    });
    return {x:x+ox*w/384,y:y+oy*h/384,frames};
  }
  const layers=[[5,6,7],[5,7,8],[5,6,7],[3,4,5],[6,7,8],[0,1,2]];
  for (const [n,kind] of creatures.entries()) {
    const [face,left,right] = layers[n].map(index=>track(kind,index));
    assert.equal(face.frames.length,49);
    for (const eye of [left,right]) {
      assert.equal(eye.frames.length,49);
      assert.ok(eye.frames.some(f=>f.sy<.2));
      for (const [i,f] of face.frames.entries()) {
        const e=eye.frames[i], x=(eye.x-face.x)*f.sx, y=(eye.y-face.y)*f.sy;
        const px=face.x+f.dx+x*Math.cos(f.a)-y*Math.sin(f.a);
        const py=face.y+f.dy+x*Math.sin(f.a)+y*Math.cos(f.a);
        assert.equal(e.t,f.t);
        assert.equal(e.a,f.a);
        assert.equal(e.sy,right.frames[i].sy);
        assert.ok(Math.hypot(eye.x+e.dx-px,eye.y+e.dy-py)<.04, kind+" "+i);
      }
    }
  }
});
