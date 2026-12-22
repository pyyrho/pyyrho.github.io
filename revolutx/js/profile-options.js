export const portraits = Object.freeze({
  person: "Pessoa",
  pilot: "Piloto",
  cat: "Gato",
});
// Stable profile keys keep older clients and the account service compatible.
export const companions = Object.freeze({
  dog: "Brasa",
  cat: "Granito",
  parrot: "Nimbo",
  fox: "Lume",
  bunny: "Broto",
  penguin: "Gota",
  orbit: "Órbita",
  lynx: "Lince",
  drone: "Vetor",
  off: "Desativado",
});
export const finishes = Object.freeze({
  silver: "Prata",
  caramel: "Caramelo",
  mint: "Menta",
  sky: "Azul",
  violet: "Violeta",
  rose: "Coral",
  bronze: "Bronze",
  graphite: "Grafite",
});
export const petMoves = Object.freeze({float:"Flutuar",bounce:"Pular",sway:"Balançar",still:"Só gestos"});
export const emptyProfile = Object.freeze({
  name: "",
  birth: "",
  portrait: "person",
  photo: "",
  pet: "off",
  petName: "",
  petMove: "float",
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
