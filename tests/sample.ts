import type { Match } from "../src/engine/types";

/** Matchs fictifs à cotes plausibles, pour les tests et le développement hors ligne. */
export function sampleMatches(count: number, now = Date.UTC(2030, 0, 5, 12)): Match[] {
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const cut = (p: number, margin = 1.05) => Math.round(100 / (p * margin)) / 100;
  return Array.from({ length: count }, (_, i) => {
    const draw = 0.2 + rnd() * 0.09;
    const home = (1 - draw) * (0.12 + rnd() * 0.76);
    const over = 0.4 + rnd() * 0.25;
    return {
      id: `test:${i}`, home: `Équipe ${2 * i + 1}`, away: `Équipe ${2 * i + 2}`,
      league: `Championnat ${1 + (i % 6)}`, kickoff: new Date(now + (i % 9) * 3600e3).toISOString(), status: "scheduled",
      odds: { "1": cut(home), X: cut(draw), "2": cut(1 - draw - home), "O2.5": cut(over), "U2.5": cut(1 - over) },
    };
  });
}
