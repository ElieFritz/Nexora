/**
 * Compétitions proposées au choix. « featured » : les matchs les plus suivis des trois
 * prochains jours, toutes compétitions confondues. Les autres chargent la prochaine
 * journée de la compétition, même si elle a lieu dans plus de trois jours.
 * Le serveur traduit chaque clé en identifiant propre au fournisseur.
 */
export const COMPETITIONS = [
  { key: "featured", label: "Les plus suivis" },
  { key: "ucl", label: "Ligue des champions" },
  { key: "uel", label: "Ligue Europa" },
  { key: "uecl", label: "Ligue Conférence" },
  { key: "epl", label: "Premier League" },
  { key: "laliga", label: "LaLiga" },
  { key: "seriea", label: "Serie A" },
  { key: "bundesliga", label: "Bundesliga" },
  { key: "ligue1", label: "Ligue 1" },
] as const;

export type CompetitionKey = (typeof COMPETITIONS)[number]["key"];

export const COMPETITION_KEYS: CompetitionKey[] = COMPETITIONS.map((c) => c.key);

export function isCompetitionKey(value: unknown): value is CompetitionKey {
  return typeof value === "string" && (COMPETITION_KEYS as string[]).includes(value);
}

export function competitionLabel(key: CompetitionKey): string {
  return COMPETITIONS.find((c) => c.key === key)?.label ?? key;
}
