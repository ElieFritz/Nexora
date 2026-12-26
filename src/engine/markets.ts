/**
 * Un marché = un identifiant + une règle « gagné / perdu » sur le score final.
 * La même règle sert à calculer la probabilité et à régler le pari : les deux ne
 * peuvent donc pas diverger.
 *
 *   1 X 2 · 1X X2 12 · O2.5 U3.5 · BTTS NOBTTS · H2 / A2 (gagne par 2+) · S2-1
 */
export type MarketGroup = "result" | "goals" | "score";

const SCORES: string[] = [];
for (let h = 0; h <= 4; h++) for (let a = 0; a <= 4; a++) if (h + a <= 6) SCORES.push(`S${h}-${a}`);

export const MARKETS: Record<MarketGroup, string[]> = {
  result: ["1", "X", "2", "1X", "X2", "12", "H2", "A2", "H3", "A3"],
  goals: ["O0.5", "O1.5", "O2.5", "O3.5", "O4.5", "U1.5", "U2.5", "U3.5", "U4.5", "U5.5", "BTTS", "NOBTTS"],
  score: SCORES,
};

export function wins(market: string, h: number, a: number): boolean {
  switch (market) {
    case "1": return h > a;
    case "X": return h === a;
    case "2": return a > h;
    case "1X": return h >= a;
    case "X2": return a >= h;
    case "12": return h !== a;
    case "BTTS": return h > 0 && a > 0;
    case "NOBTTS": return h === 0 || a === 0;
  }
  const rest = market.slice(1);
  switch (market[0]) {
    case "O": return h + a > Number(rest);
    case "U": return h + a < Number(rest);
    case "H": return h - a >= Number(rest);
    case "A": return a - h >= Number(rest);
    case "S": return rest === `${h}-${a}`;
  }
  throw new Error(`Marché inconnu : ${market}`);
}

export function label(market: string, home: string, away: string): string {
  switch (market) {
    case "1": return `${home} gagne`;
    case "X": return "Match nul";
    case "2": return `${away} gagne`;
    case "1X": return `${home} ou nul`;
    case "X2": return `${away} ou nul`;
    case "12": return "Pas de nul";
    case "BTTS": return "Les deux marquent";
    case "NOBTTS": return "Une équipe ne marque pas";
  }
  const rest = market.slice(1);
  switch (market[0]) {
    case "O": return `Plus de ${rest.replace(".", ",")} buts`;
    case "U": return `Moins de ${rest.replace(".", ",")} buts`;
    case "H": return `${home} par ${rest} buts ou plus`;
    case "A": return `${away} par ${rest} buts ou plus`;
    case "S": return `Score ${rest.replace("-", " – ")}`;
  }
  return market;
}
