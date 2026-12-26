// Shared product terms. Only the Worker decides a user's actual tier.
export const plans = Object.freeze({
  essential: {
    name: "Revolutx Essencial",
    daily: 30,
    monthly: 0,
    image: 1,
    audio: 4,
    sources: 4,
  },
  prisma: {
    name: "Revolutx Prisma",
    daily: 90,
    monthly: 2000,
    image: 5,
    audio: 20,
    sources: 8,
  },
  apex: {
    name: "Revolutx Ápice",
    daily: 180,
    monthly: 5000,
    image: 5,
    audio: 20,
    sources: 8,
  },
});
export const isPaid = (tier) => tier === "prisma" || tier === "apex";
export const premiumTheme = (value) => ["galaxy", "cyan", "navy"].includes(value);
export function availableTheme(value, tier) {
  if (!premiumTheme(value) || isPaid(tier)) return value;
  return value === "cyan" ? "light" : "dark";
}
