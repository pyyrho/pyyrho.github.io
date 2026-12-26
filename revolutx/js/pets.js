import { esc } from "./icons.js";
import { companions, finishes, petMoves } from "./profile-options.js";

// Share one decoded atlas across the grid, preview and conversation. Let
// the compositor interpolate the individual poses on the screen clock.
const release = globalThis.document?.querySelector('meta[name="rx-release"]')?.content;
const suffix = /^\d+\.\d+$/.test(release) ? "?rx=" + release : "";
const layers = {dog:11, cat:9, parrot:8, fox:8, bunny:10, penguin:6};
const creatures = new Set(Object.keys(layers));
const atlases = new Map();
let sheet;
function motionRules() {
  if (!sheet) sheet = new Promise((resolve, reject) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "./companion-rig.css" + suffix;
    link.onload = resolve;
    link.onerror = () => { link.remove(); sheet = null; reject(); };
    document.head.append(link);
  });
  return sheet;
}
function atlas(color) {
  if (!atlases.has(color)) {
    const image = new Image();
    image.decoding = "async";
    image.src = "./art/companions/" + color + "-rig.webp" + suffix;
    const prepared = Promise.all([motionRules(), image.decode()]).then(() => image);
    prepared.catch(() => {
      if (atlases.get(color) === prepared) atlases.delete(color);
    });
    if (atlases.size >= 2) atlases.delete(atlases.keys().next().value);
    atlases.set(color, prepared);
  }
  return atlases.get(color);
}
if (globalThis.customElements && !customElements.get("rx-pose")) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const watcher = globalThis.IntersectionObserver && new IntersectionObserver(entries => {
    for (const {target,isIntersecting} of entries) {
      if (!target.isConnected) continue;
      target.toggleAttribute("data-in-view", isIntersecting);
      if (isIntersecting) target.prepare();
    }
  });
  customElements.define("rx-pose", class extends HTMLElement {
    static get observedAttributes() { return ["data-color"]; }
    connectedCallback() {
      if (watcher) watcher.observe(this);
      else {
        this.setAttribute("data-in-view", "");
        this.prepare();
      }
    }
    disconnectedCallback() {
      watcher?.unobserve(this);
      this.removeAttribute("data-in-view");
    }
    attributeChangedCallback() {
      this.removeAttribute("data-ready");
      this.style.removeProperty("--atlas");
      this.prepare();
    }
    async prepare() {
      const color = this.dataset.color;
      if (!this.isConnected || !this.hasAttribute("data-in-view") ||
          this.hasAttribute("data-ready") || !Object.hasOwn(finishes,color) ||
          reduced.matches || document.body.classList.contains("still")) return;
      try {
        const image = await atlas(color);
        if (!this.isConnected || color !== this.dataset.color) return;
        this.style.setProperty("--atlas", 'url("' + image.src + '")');
        this.setAttribute("data-ready", "");
      } catch { /* Keep the static 3D pose offline. */ }
    }
  });
  const resume = () => {
    for (const pose of document.querySelectorAll("rx-pose[data-in-view]:not([data-ready])"))
      pose.prepare();
  };
  reduced.addEventListener?.("change", resume);
  window.addEventListener("online", resume);
  if (document.body) new MutationObserver(resume).observe(document.body, {
    attributes:true, attributeFilter:["class"],
  });
}
const traits = Object.freeze({
  dog: "Um dragão atrevido que bate as asas e solta faíscas.",
  cat: "Um golem de pedra gentil que ergue o punho para dar um oi.",
  parrot: "Uma nuvem impaciente que solta raios e pingos de chuva.",
  fox: "Um mago distraído que brinca com uma estrela.",
  bunny: "Um espírito da floresta que acena e sacode as folhas.",
  penguin: "Uma gotinha saltitante que quase perde a coroa.",
  orbit: "Um robô curioso que olha de um lado para o outro.",
  lynx: "Um sentinela atento que mexe as orelhas ao ouvir algo.",
  drone: "Um explorador veloz que inclina as hélices para fazer curvas.",
});

export function companionName(type, nickname) {
  if (type === "off" || !Object.hasOwn(companions, type)) return "";
  return (typeof nickname === "string" && nickname.trim()) || companions[type];
}

export function petModel(type, finish = "silver", move = "float") {
  if (!Object.hasOwn(companions, type) || type === "off") return "";
  const palette = Object.hasOwn(finishes, finish) ? finish : "silver";
  const action = Object.hasOwn(petMoves, move) ? move : "float";
  const creature = creatures.has(type);
  const inner = creature
    ? '<rx-pose class="pet-figure" data-rx-view="creature/' + type + '/' + palette +
      '" data-color="' + palette + '">' + '<i></i>'.repeat(layers[type]) + '</rx-pose>'
    : '<span class="pet-body"><i class="pet-ear left"></i><i class="pet-ear right"></i><i class="pet-visor"><b></b><b></b></i><i class="pet-collar"></i></span>';
  return (
    '<span class="pet-stage pet-' +
    type +
    (creature ? " creature" : "") +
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
      '<section class="prefs-group pet-locked"><h2>Prisma e Ápice</h2><p class="help">Escolha uma das seis criaturas em 3D ou um dos três robôs para acompanhar a conversa. As escolhas ficam vinculadas ao seu perfil.</p>' +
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
    Number(info.version) +
    '">' +
    '<section><h2>Companheiro</h2><div class="pet-picks" role="group" aria-label="Companheiro">' +
    Object.entries(companions)
      .map(
        ([type, label]) =>
          '<button type="button" class="pet-choice" data-kind="' +
          type +
          '" aria-pressed="' +
          (type === (Object.hasOwn(companions, info.pet) ? info.pet : "off")) +
          '">' +
          (petModel(type, info.finish, "still") ||
            '<span class="pet-off" aria-hidden="true">–</span>') +
          '<span class="pet-label">' + label + "</span></button>",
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
  let lastModel, lastColor;
  function update() {
    const { pet, finish: color, petMove, petName } = read();
    const model = [pet, color, petMove].join("/");
    const preview = get("#pet-preview");
    if (model !== lastModel) {
      preview.innerHTML = pet === "off" ? "Sem mascote" :
        petModel(pet, color, petMove) +
        '<b class="pet-caption" dir="auto"></b><small class="pet-trait">' +
        traits[pet] + "</small>";
      lastModel = model;
    }
    if (pet !== "off") {
      preview.querySelector(".pet-caption").textContent = companionName(pet, petName);
      name.placeholder = companions[pet];
    } else name.placeholder = "Opcional";
    finish.options[0].textContent = creatures.has(pet)
      ? "Natural"
      : finishes.silver;
    name.disabled = move.disabled = finish.disabled = pet === "off";
    status.textContent = "";
    if (lastColor === color) return;
    lastColor = color;
    for (const el of root.querySelectorAll(".pet-choice .pet-stage")) {
      for (const token of [...el.classList]) {
        if (!token.startsWith("alloy-") || token === "alloy-" + color) continue;
        el.classList.replace(token, "alloy-" + color);
        const figure = el.querySelector(".pet-figure");
        if (figure) {
          figure.dataset.rxView = "creature/" + el.parentElement.dataset.kind + "/" + color;
          figure.dataset.color = color;
        }
      }
    }
  }
  root.addEventListener("click", (e) => {
    const choice = e.target.closest(".pet-choice[data-kind]");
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
