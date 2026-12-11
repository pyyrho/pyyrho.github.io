export const portraits = Object.freeze({
  person: "Pessoa",
  pilot: "Piloto",
  cat: "Gato",
});
export const companions = Object.freeze({
  off: "Desativado",
  orbit: "Órbita",
  lynx: "Lince",
  drone: "Vetor",
});
export const finishes = Object.freeze({
  silver: "Titânio",
  bronze: "Bronze",
  graphite: "Grafite",
});
export const emptyProfile = Object.freeze({
  name: "",
  birth: "",
  portrait: "person",
  photo: "",
  pet: "off",
  finish: "silver",
  version: 0,
});

export function googlePhoto(value) {
  if (typeof value !== "string" || !value || value.length > 1500) return "";
  try {
    const u = new URL(value);
    if (
      u.protocol === "https:" &&
      /^lh\d+\.googleusercontent\.com$/.test(u.hostname) &&
      !u.username &&
      !u.password &&
      !u.port
    )
      return u.href;
  } catch {}
  return "";
}
