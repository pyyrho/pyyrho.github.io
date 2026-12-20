import {
  portraits,
  companions,
  petMoves,
  finishes,
  emptyProfile,
} from "../js/profile-options.js";
import { isPaid } from "../js/plan-catalog.js";
import { ServiceError } from "./billing.js";
const invalid = (text) => new ServiceError(400, "profile", text);
function profiles(sql) {
  sql.exec(
    "CREATE TABLE IF NOT EXISTS studio_profile (id INTEGER PRIMARY KEY, value TEXT NOT NULL)",
  );
  const read = () => {
    const row = sql
      .exec("SELECT value FROM studio_profile WHERE id=1")
      .toArray()[0];
    return { ...emptyProfile, ...(row ? JSON.parse(row.value) : {}) };
  };
  const google = sql
    .exec("SELECT value FROM studio_profile WHERE id=2")
    .toArray()[0];
  const store = (id, value) =>
    sql.exec(
      "INSERT OR REPLACE INTO studio_profile VALUES(?,?)",
      id,
      JSON.stringify(value),
    );
  return { read, store, google: google ? JSON.parse(google.value) : null };
}
// Google claims come exclusively from a verified ID token. Keep overrides per field.
export function syncGoogleProfile(sql, google) {
  const { read, store, google: prior } = profiles(sql);
  const current = read();
  const automaticName = prior ? current.name === prior.name : !current.name;
  const automaticPhoto = prior
    ? current.photo === prior.photo && current.portrait === "person"
    : !current.photo && current.portrait === "person";
  const name = automaticName && google.name ? google.name : current.name;
  const photo = automaticPhoto && google.photo ? google.photo : current.photo;
  if (current.name !== name || current.photo !== photo)
    store(1, { ...current, name, photo, version: current.version + 1 });
  store(2, {
    ...google,
    name: google.name || prior?.name || "",
    photo: google.photo || prior?.photo || "",
  });
}
// Browser canvas emits JPEG. Require a consistent marker stream, dimensions
// and an actual scan ending exactly at EOI. Never accept an SVG or remote URL.
export function validPhoto(photo) {
  if (
    typeof photo !== "string" ||
    photo.length > 100000 ||
    !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(photo)
  )
    return false;
  let bytes;
  try {
    bytes = atob(photo.slice(23));
  } catch {
    return false;
  }
  const at = (i) => bytes.charCodeAt(i),
    word = (i) => (at(i) << 8) | at(i + 1);
  let frame = false,
    scan = false,
    i = 2;
  while (i < bytes.length) {
    if (at(i++) !== 255) return false;
    while (at(i) === 255) i++;
    const marker = at(i++);
    if (marker === 217) return scan && i === bytes.length;
    const n = word(i);
    if (n < 2 || i + n > bytes.length) return false;
    if ([192, 193, 194].includes(marker)) {
      if (
        frame ||
        n < 11 ||
        !word(i + 3) ||
        !word(i + 5) ||
        word(i + 3) > 1024 ||
        word(i + 5) > 1024
      )
        return false;
      frame = true;
    }
    i += n;
    if (marker === 218) {
      if (!frame || n < 8 || i >= bytes.length - 2) return false;
      scan = true;
      while (i < bytes.length) {
        if (at(i) !== 255) {
          i++;
          continue;
        }
        const code = at(i + 1);
        if (code === 0 || (code >= 208 && code <= 215)) {
          i += 2;
          continue;
        }
        break;
      }
    }
  }
  return false;
}
export async function handleProfile(sql, request, tier) {
  const { read, store, google } = profiles(sql);
  const result = (data) =>
    Response.json({
      google,
      profile: {
        ...data,
        pet: isPaid(tier) ? data.pet : "off",
        petName: isPaid(tier) ? data.petName : "",
        petMove: isPaid(tier) ? data.petMove : "float",
        finish: isPaid(tier) ? data.finish : "silver",
      },
      tier,
    });
  if (request.method === "GET") return result(read());
  let fields;
  try {
    fields = await request.json();
  } catch {
    throw invalid("Perfil inválido.");
  }
  const current = read();
  if (!fields || fields.version !== current.version)
    throw new ServiceError(
      409,
      "profile_changed",
      "Seu perfil mudou em outro aparelho. Reabra o perfil para ver a versão atual.",
    );
  const { name, birth, portrait, photo, pet, finish } = fields;
  if (
    typeof name !== "string" ||
    name.trim().length > 48 ||
    /[<>\u202a-\u202e\u2066-\u2069]/.test(name) ||
    /[\u0000-\u001f]/.test(name)
  )
    throw invalid("Use um nome com até 48 caracteres.");
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  if (
    typeof birth !== "string" ||
    (birth &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(birth) ||
        birth < "1900-01-01" ||
        birth > today ||
        !Number.isFinite(Date.parse(birth)) ||
        new Date(birth).toISOString().slice(0, 10) !== birth))
  )
    throw invalid("Confira a data de nascimento.");
  if (
    ![portrait, pet, finish].every((v) => typeof v === "string") ||
    !Object.hasOwn(portraits, portrait) ||
    !Object.hasOwn(companions, pet) ||
    !Object.hasOwn(finishes, finish)
  )
    throw invalid("Escolha uma das opções do perfil.");
  if (
    typeof photo !== "string" ||
    (photo && photo !== google?.photo && !validPhoto(photo))
  )
    throw invalid("A foto precisa ser uma imagem válida.");
  const { petName = isPaid(tier) ? current.petName : "", petMove = isPaid(tier) ? current.petMove : "float" } = fields;
  if (typeof petName !== "string" || petName.length > 24 || /[<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(petName) ||
      typeof petMove !== "string" || !Object.hasOwn(petMoves,petMove))
    throw invalid("Confira o movimento e use um apelido de até 24 caracteres.");
  if (!isPaid(tier) && (pet !== "off" || finish !== "silver" || petName || petMove !== "float"))
    throw new ServiceError(
      403,
      "prisma",
      "Os planos Prisma e Ápice incluem mascotes.",
    );
  const next = {
    name: name.trim(),
    birth,
    portrait,
    photo,
    pet: isPaid(tier) ? pet : current.pet,
    finish: isPaid(tier) ? finish : current.finish,
    petName: isPaid(tier) ? petName.trim() : current.petName,
    petMove: isPaid(tier) ? petMove : current.petMove,
    version: current.version + 1,
  };
  store(1, next);
  return result(next);
}
