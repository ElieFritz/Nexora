/** Ancien moteur QuantBet, figé tel quel : il ne sert que de point de comparaison dans le banc d'essai. */
import { scoreGrid } from "../src/engine/model";
import type { Odds } from "../src/engine/types";

export function legacyGrid(odds: Odds) {
  const o1 = odds["1"], o2 = odds["2"];
  const alphaHome = 1.4 + Math.min(1, 3.5 / Math.max(1.1, o1));
  const betaHome = 0.85 + Math.min(0.8, o2 / 10);
  const alphaAway = 1.2 + Math.min(1, 3.5 / Math.max(1.1, o2));
  const betaAway = 0.9 + Math.min(0.8, o1 / 10);
  return scoreGrid(Math.exp(alphaHome - betaAway + 0.25), Math.exp(alphaAway - betaHome), -0.06);
}
