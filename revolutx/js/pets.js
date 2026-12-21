import { esc } from "./icons.js";
import { companions, finishes, petMoves } from "./profile-options.js";

// All six models in the selected finish share a single transparent 3D render.
// No renderer is created for a thumbnail, preview or streaming response.
const animals = new Set(["dog", "cat", "parrot", "fox", "bunny", "penguin"]);
export function petModel(type, finish = "silver", move = "float") {
  if (!Object.hasOwn(companions, type) || type === "off") return "";
  const palette = Object.hasOwn(finishes, finish) ? finish : "silver";
  const action = Object.hasOwn(petMoves, move) ? move : "float";
  const animal = animals.has(type);
  const inner = animal
    ? '<span class="pet-figure"></span>'
    : '<span class="pet-body"><i class="pet-ear left"></i><i class="pet-ear right"></i><i class="pet-visor"><b></b><b></b></i><i class="pet-collar"></i></span>';
  return (
    '<span class="pet-stage pet-' +
    type +
    (animal ? " animal" : "") +
    " alloy-" +
    palette +
    " move-" +
    action +
    '" aria-hidden="true"><span class="pet-shadow"></span>' +
    inner +
    "</span>"
  );
}
export function petPanel(info, paid, signed) {
  if (!paid)
    return (
      '<section class="prefs-group pet-locked"><h2>Prisma e Ápice</h2><p class="help">Escolha um animal em 3D ou um dos três robôs para acompanhar as respostas. As escolhas ficam vinculadas ao seu perfil.</p>' +
      (signed
        ? ""
        : '<button class="outline" data-act="login">Entrar na conta</button> ') +
      '<button class="primary" data-act="go" data-id="planos">Ver planos</button></section>'
    );
  const options = (list, selected) =>
    Object.entries(list)
      .map(
        ([k, v]) =>
          '<option value="' +
          k +
          '"' +
          (selected === k ? " selected" : "") +
          ">" +
          v +
          "</option>",
      )
      .join("");
  return (
    '<div class="pet-studio" id="pet-studio" data-version="' +
    info.version +
    '">' +
    '<section><h2>Companheiro</h2><div class="pet-picks" role="group" aria-label="Companheiro">' +
    Object.entries(companions)
      .map(
        ([type, label]) =>
          '<button type="button" class="pet-choice" data-kind="' +
          type +
          '" aria-pressed="' +
          (type === info.pet) +
          '">' +
          (petModel(type, info.finish, "still") ||
            '<span class="pet-off" aria-hidden="true">–</span>') +
          label +
          "</button>",
      )
      .join("") +
    '</div></section><section class="pet-custom"><div id="pet-preview"></div><label>Apelido<input name="petName" maxlength="24" autocomplete="off" placeholder="Opcional" value="' +
    esc(info.petName) +
    '"></label>' +
    '<label>Cor<select name="finish">' +
    options(finishes, info.finish) +
    '</select></label><label>Movimento<select name="petMove">' +
    options(petMoves, info.petMove) +
    "</select></label>" +
    '<button class="primary" type="button" id="pet-save">Salvar mascote</button><small role="status"></small></section></div>'
  );
}

export function bindPets(root, save) {
  if (!root || root.dataset.bound) return;
  root.dataset.bound = "1";
  const get = (s) => root.querySelector(s),
    name = get("[name=petName]"),
    finish = get("[name=finish]"),
    move = get("[name=petMove]"),
    status = get("[role=status]"),
    submit = get("#pet-save");
  const read = () => ({
    pet: get('[aria-pressed="true"]').dataset.kind,
    finish: finish.value,
    petMove: move.value,
    petName: name.value.trim(),
  });
  let lastModel;
  function update() {
    const { pet, finish: color, petMove, petName } = read();
    const model = [pet, color, petMove].join("/");
    const preview = get("#pet-preview");
    if (model !== lastModel) {
      preview.innerHTML =
        pet === "off"
          ? "Sem mascote"
          : petModel(pet, color, petMove) + '<b class="pet-caption"></b>';
      lastModel = model;
    }
    if (pet !== "off")
      preview.querySelector(".pet-caption").textContent = petName || companions[pet];
    finish.options[0].textContent = animals.has(pet)
      ? "Natural"
      : finishes.silver;
    name.disabled = move.disabled = finish.disabled = pet === "off";
    status.textContent = "";
    for (const el of root.querySelectorAll(".pet-choice .pet-stage")) {
      for (const token of [...el.classList]) {
        if (token.startsWith("alloy-") && token !== "alloy-" + color)
          el.classList.replace(token, "alloy-" + color);
      }
    }
  }
  root.addEventListener("click", (e) => {
    const choice = e.target.closest("[data-kind]");
    if (!choice) return;
    for (const el of root.querySelectorAll("[data-kind]"))
      el.setAttribute("aria-pressed", String(el === choice));
    update();
  });
  root.addEventListener("input", update);
  submit.onclick = async () => {
    submit.disabled = true;
    root.inert = true;
    try {
      const version = await save(read(), Number(root.dataset.version));
      root.dataset.version = String(version);
      status.textContent = "Mascote salvo na conta.";
    } catch (e) {
      status.textContent = e.message;
    } finally {
      submit.disabled = false;
      root.inert = false;
    }
  };
  update();
}
