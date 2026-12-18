import { esc, icon } from "./icons.js";
import {
  emptyProfile,
  googlePhoto,
  portraits,
  companions,
  finishes,
} from "./profile-options.js";
import { isPaid, plans } from "./plan-catalog.js";
import { profileRequest } from "./hosting.js";

let google = null,
  owner = "",
  info = { ...emptyProfile },
  tier = "essential",
  loading;
document.addEventListener(
  "error",
  (event) => {
    const img = event.target;
    if (img?.matches?.(".rx-avatar img"))
      img.parentElement.innerHTML = icon("user", 21);
  },
  true,
);
const cachedKey = (id) => "rx-portrait:" + id;
function safePhoto(value) {
  if (googlePhoto(value)) return googlePhoto(value);
  return typeof value === "string" &&
    value.length <= 100000 &&
    /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(value)
    ? value
    : "";
}
export const displayName = () => info.name || "Meu perfil";
export function avatar(data = info) {
  const photo = safePhoto(data.photo);
  return (
    '<span class="rx-avatar face-' +
    (Object.hasOwn(portraits, data.portrait) ? data.portrait : "person") +
    '" aria-hidden="true">' +
    (photo
      ? '<img referrerpolicy="no-referrer" src="' + esc(photo) + '" alt="">'
      : data.portrait === "person"
        ? icon("user", 21)
        : '<i class="avatar-head"><b></b></i>') +
    "</span>"
  );
}
export function petModel(type, finish) {
  if (!Object.hasOwn(companions, type) || type === "off") return "";
  return (
    '<span class="pet-stage pet-' +
    type +
    " alloy-" +
    (Object.hasOwn(finishes, finish) ? finish : "silver") +
    '" aria-hidden="true"><span class="pet-shadow"></span><span class="pet-body"><i class="pet-ear left"></i><i class="pet-ear right"></i><i class="pet-visor"><b></b><b></b></i><i class="pet-collar"></i></span></span>'
  );
}
export const currentTier = () => tier;
// Reconcile profile and subscription changes from authenticated responses only.
export function applyTier(value) {
  if (!owner || !Object.hasOwn(plans, value) || tier === value) return;
  tier = value;
  window.dispatchEvent(new Event("rx-profile"));
}
export function livePet(request) {
  if (
    !isPaid(tier) ||
    (request?.model && request.model !== plans[tier].name) ||
    !info.pet ||
    info.pet === "off"
  )
    return "";
  return (
    '<div class="live-companion">' + petModel(info.pet, info.finish) + "</div>"
  );
}
function accept(data, id) {
  if (owner !== id || data.profile?.version < info.version) return;
  info = { ...emptyProfile, ...data.profile };
  tier = isPaid(data.tier) ? data.tier : "essential";
  google = data.google || null;
  try {
    localStorage.setItem(
      cachedKey(id),
      JSON.stringify({
        name: info.name,
        portrait: info.portrait,
        photo: safePhoto(info.photo),
      }),
    );
  } catch {}
  window.dispatchEvent(new Event("rx-profile"));
}
export function bindProfile(id = "") {
  owner = id;
  google = null;
  tier = "essential";
  info = { ...emptyProfile };
  loading = null;
  if (!id) return;
  try {
    const cached = JSON.parse(localStorage.getItem(cachedKey(id)) || "{}");
    info.name = typeof cached.name === "string" ? cached.name.slice(0, 48) : "";
    info.photo = safePhoto(cached.photo);
    info.portrait = cached.portrait;
  } catch {}
  void retrieve().catch(() => {});
}
let checked = 0;
export function refreshProfile() {
  if (!owner || Date.now() - checked < 60000 || !navigator.onLine) return;
  checked = Date.now();
  void retrieve().catch(() => {});
}
function retrieve() {
  checked = Date.now();
  const id = owner;
  if (!loading) {
    const task = profileRequest().then((data) => accept(data, id));
    loading = task;
    task
      .finally(() => {
        if (loading === task) loading = null;
      })
      .catch(() => {});
  }
  return loading;
}
async function resizePhoto(file) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 12 * 1024 * 1024
  )
    throw Error("Escolha uma foto JPG, PNG ou WebP de até 12 MB.");
  const url = URL.createObjectURL(file),
    image = new Image();
  try {
    image.src = url;
    await image.decode();
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 192;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#28292c";
    ctx.fillRect(0, 0, 192, 192);
    ctx.drawImage(
      image,
      (image.naturalWidth - side) / 2,
      (image.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      192,
      192,
    );
    const photo = canvas.toDataURL("image/jpeg", 0.84);
    if (!safePhoto(photo)) throw Error();
    return photo;
  } catch {
    throw Error("Não consegui ler essa foto. Escolha outra imagem.");
  } finally {
    URL.revokeObjectURL(url);
  }
}
const options = (list, current) =>
  Object.entries(list)
    .map(
      ([k, v]) =>
        '<option value="' +
        k +
        '"' +
        (k === current ? " selected" : "") +
        ">" +
        v +
        "</option>",
    )
    .join("");
export async function editProfile(show, dismiss, notice) {
  show(
    "Meu perfil",
    '<p id="profile-loading" role="status">Carregando perfil…</p><button class="textlink" data-act="logout">Sair da conta</button>',
  );
  const view = document.querySelector("#profile-loading"),
    id = owner;
  try {
    await retrieve();
  } catch {
    if (view.isConnected)
      view.textContent =
        "Não foi possível carregar o perfil. Feche e tente novamente.";
    return;
  }
  if (!view.isConnected || !view.closest("dialog")?.open || id !== owner)
    return;
  let draft = { ...info },
    photoRead = 0;
  const paid = isPaid(tier);
  show(
    "Meu perfil",
    '<form id="rx-profile" class="native-form"><div class="profile-picture"><span id="portrait-preview">' +
      avatar(draft) +
      '</span><label class="outline upload-photo">Escolher foto<input type="file" name="file" accept="image/jpeg,image/png,image/webp"></label><button type="button" class="textlink" id="remove-photo" ' +
      (!draft.photo ? "hidden" : "") +
      ">Remover foto</button></div>" +
      (google
        ? '<div class="google-profile"><div><strong>Conta Google</strong><span>' +
          esc(google.email) +
          "</span></div>" +
          (google.photo || google.name
            ? '<button type="button" class="textlink" id="reset-google">Usar perfil do Google</button>'
            : "") +
          "</div>"
        : "") +
      '<label>Nome de exibição<input name="name" autocomplete="nickname" maxlength="48" value="' +
      esc(draft.name) +
      '" placeholder="Como quer aparecer?"></label>' +
      '<label>Data de nascimento <small>Opcional e privada</small><input name="birth" type="date" min="1900-01-01" value="' +
      esc(draft.birth) +
      '"></label>' +
      '<label>Avatar do perfil<select name="portrait">' +
      options(portraits, draft.portrait) +
      "</select></label>" +
      (paid
        ? '<fieldset class="pet-controls"><legend>Mascote da conversa</legend><div id="pet-preview"></div><label>Companheiro<select name="pet">' +
          options(companions, draft.pet) +
          '</select></label><label>Acabamento<select name="finish">' +
          options(finishes, draft.finish) +
          "</select></label></fieldset>"
        : '<p class="profile-note">Os planos Prisma e Ápice incluem mascotes animados para acompanhar as respostas.</p>') +
      '<p id="profile-result" role="status"></p><button type="submit" class="primary">Salvar perfil</button></form><div class="dialog-foot"><button class="textlink" data-act="security">Conta e segurança</button><button class="textlink" data-act="sync">Sincronizar</button><button class="textlink" data-act="logout">Sair da conta</button></div>',
  );
  const form = document.querySelector("#rx-profile"),
    f = form.elements,
    result = form.querySelector("#profile-result"),
    save = form.querySelector('[type="submit"]');
  f.birth.max = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const preview = () => {
    form.querySelector("#portrait-preview").innerHTML = avatar(draft);
    form.querySelector("#remove-photo").hidden = !draft.photo;
  };
  const petPreview = () => {
    if (paid)
      form.querySelector("#pet-preview").innerHTML = petModel(
        f.pet.value,
        f.finish.value,
      );
  };
  petPreview();
  f.portrait.onchange = () => {
    photoRead++;
    draft.portrait = f.portrait.value;
    draft.photo = "";
    save.disabled = false;
    preview();
  };
  form.querySelector("#remove-photo").onclick = () => {
    photoRead++;
    draft.photo = "";
    f.file.value = "";
    save.disabled = false;
    preview();
  };
  const restore = form.querySelector("#reset-google");
  if (restore)
    restore.onclick = () => {
      photoRead++;
      if (google.name) f.name.value = google.name;
      if (google.photo) {
        draft.photo = google.photo;
        draft.portrait = f.portrait.value = "person";
        f.file.value = "";
      }
      save.disabled = false;
      result.textContent = "Confira a prévia e salve seu perfil.";
      preview();
    };
  f.file.onchange = async () => {
    const file = f.file.files[0];
    if (!file) return;
    const n = ++photoRead;
    save.disabled = true;
    try {
      const image = await resizePhoto(file);
      if (n === photoRead) {
        draft.photo = image;
        result.textContent = "";
        preview();
      }
    } catch (e) {
      result.textContent = e.message;
    } finally {
      if (n === photoRead) save.disabled = false;
    }
  };
  if (paid) f.pet.onchange = f.finish.onchange = petPreview;
  form.onsubmit = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (save.disabled || id !== owner) return;
    save.disabled = true;
    try {
      const data = await profileRequest({
        ...draft,
        name: f.name.value,
        birth: f.birth.value,
        pet: paid ? f.pet.value : "off",
        finish: paid ? f.finish.value : "silver",
      });
      accept(data, id);
      if (form.isConnected && id === owner) {
        dismiss();
        notice("Perfil salvo.");
      }
    } catch (err) {
      result.textContent = err.message;
    } finally {
      save.disabled = false;
    }
  };
}
