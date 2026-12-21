import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { petModel, petPanel, bindPets } from "../js/pets.js";
import {
  companions,
  finishes,
  emptyProfile,
  petMoves,
} from "../js/profile-options.js";

const animals = ["dog", "cat", "parrot", "fox", "bunny", "penguin"];
const robots = ["orbit", "lynx", "drone"];
const read = (file, encoding = "utf8") =>
  readFile(new URL("../" + file, import.meta.url), encoding);

test("o seletor e a conversa usam os mesmos animais em todos os acabamentos", async () => {
  const css = await read("interactions.css");
  const html = petPanel(emptyProfile, true, true);
  for (const [index, animal] of animals.entries()) {
    assert.ok(html.includes('data-kind="' + animal + '"'));
    assert.ok(html.includes(companions[animal]));
    const column = (index % 3) * 50;
    const row = index < 3 ? 0 : 100;
    const rule =
      ".pet-" +
      animal +
      ".pet-figure{background-position:" +
      column +
      "%" +
      row +
      "%";
    assert.ok(css.replace(/\s/g, "").includes(rule), animal);
    for (const finish of Object.keys(finishes)) {
      for (const move of Object.keys(petMoves)) {
        const preview = petModel(animal, finish, move);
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
  for (const kind of ["orbit","lynx","drone",...animals]) {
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

test("cada acabamento tem oito poses animadas", async () => {
  for (const finish of Object.keys(finishes)) {
    const bytes = await read("art/companions/"+finish+"-motion.webp", null);
    let count=0;
    for (let pos=12; pos+8<=bytes.length;) {
      if (bytes.toString("ascii",pos,pos+4)==="ANMF") count++;
      const size=bytes.readUInt32LE(pos+4);
      pos+=8+size+(size%2);
    }
    assert.equal(count,8);
  }
});
