import {
  portraits,
  companions,
  finishes,
  emptyProfile,
} from "../js/profile-options.js";
import { ServiceError } from "./billing.js";
const invalid = (text) => new ServiceError(400, "profile", text);
export async function handleProfile(sql, request, tier) {
  sql.exec(
    "CREATE TABLE IF NOT EXISTS studio_profile (id INTEGER PRIMARY KEY, value TEXT NOT NULL)",
  );
  const read = () => {
    const row = sql
      .exec("SELECT value FROM studio_profile WHERE id=1")
      .toArray()[0];
    return row ? JSON.parse(row.value) : { ...emptyProfile };
  };
  const result = (data) =>
    Response.json({
      profile: {
        ...data,
        pet: tier === "prisma" ? data.pet : "off",
        finish: tier === "prisma" ? data.finish : "silver",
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
    !Object.hasOwn(portraits, portrait) ||
    !Object.hasOwn(companions, pet) ||
    !Object.hasOwn(finishes, finish)
  )
    throw invalid("Escolha uma das opções do perfil.");
  if (
    typeof photo !== "string" ||
    (photo &&
      (photo.length > 100000 ||
        !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(photo)))
  )
    throw invalid("A foto precisa ser uma imagem válida.");
  if (tier !== "prisma" && (pet !== "off" || finish !== "silver"))
    throw new ServiceError(
      403,
      "prisma",
      "A personalização de mascotes faz parte do Prisma.",
    );
  const next = {
    name: name.trim(),
    birth,
    portrait,
    photo,
    pet: tier === "prisma" ? pet : current.pet,
    finish: tier === "prisma" ? finish : current.finish,
    version: current.version + 1,
  };
  sql.exec(
    "INSERT OR REPLACE INTO studio_profile VALUES(1,?)",
    JSON.stringify(next),
  );
  return result(next);
}
