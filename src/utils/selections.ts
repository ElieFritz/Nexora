import type { KnownOdds, ScoreModel, SelectionKey } from "../types";
import { scoreModel } from "./poisson";

/**
 * Paris évalués par le moteur et probabilité de chacun. Spécification dupliquée à
 * l'identique dans `app.py` (SELECTIONS, selection_probabilities) ; la parité est testée.
 */

/**
 * Part des buts marqués en première mi-temps : 44 %, comme dans les grands championnats
 * européens. Sur cinq matchs de Ligue des champions, cette valeur reproduit les cotes
 * bet365 du 1N2 à la mi-temps à 1 point près.
 */
export const FIRST_HALF_SHARE = 0.44;

export type SelectionFamily = "resultat" | "buts" | "deux_marquent" | "mi_temps";

/** Ordre d'affichage et famille de chaque pari. */
export const SELECTIONS: ReadonlyArray<{ key: SelectionKey; family: SelectionFamily }> = [
  { key: "1", family: "resultat" },
  { key: "N", family: "resultat" },
  { key: "2", family: "resultat" },
  { key: "1N", family: "resultat" },
  { key: "N2", family: "resultat" },
  { key: "12", family: "resultat" },
  { key: "over05", family: "buts" },
  { key: "over15", family: "buts" },
  { key: "over25", family: "buts" },
  { key: "over35", family: "buts" },
  { key: "under15", family: "buts" },
  { key: "under25", family: "buts" },
  { key: "under35", family: "buts" },
  { key: "under45", family: "buts" },
  { key: "bttsYes", family: "deux_marquent" },
  { key: "bttsNo", family: "deux_marquent" },
  { key: "ht1", family: "mi_temps" },
  { key: "htN", family: "mi_temps" },
  { key: "ht2", family: "mi_temps" },
  { key: "htOver05", family: "mi_temps" },
  { key: "htOver15", family: "mi_temps" },
  { key: "htUnder15", family: "mi_temps" },
];

export const SELECTION_FAMILIES: SelectionFamily[] = ["resultat", "buts", "deux_marquent", "mi_temps"];

export interface SelectionEvaluation {
  key: SelectionKey;
  family: SelectionFamily;
  /** Probabilité que le pari soit gagnant. */
  prob: number;
  /** Cote équitable, 1 / probabilité : un bookmaker paie toujours un peu moins. */
  fairOdds: number;
  /** Cote réelle du bookmaker, si elle est connue. */
  odds: number | null;
  /** Gain moyen par franc misé à la cote réelle, si elle est connue. */
  ev: number | null;
}

/**
 * Loi des scores de la première mi-temps : buts indépendants, au taux de 44 % des buts
 * attendus sur le match. La correction de Dixon-Coles ne vaut que pour le score final.
 */
export function halfTimeModel(fullTime: ScoreModel, share = FIRST_HALF_SHARE): ScoreModel {
  return scoreModel(share * fullTime.lambda, share * fullTime.mu, 0);
}

/**
 * Probabilité de chaque pari, tirée des lois exactes des scores du match et de la
 * première mi-temps. « Au plus 4 buts » se lit dans le coin 8×8 de la grille, qui
 * contient tous les scores de 4 buts ou moins.
 */
export function selectionProbabilities(fullTime: ScoreModel, halfTime: ScoreModel): Record<SelectionKey, number> {
  const m = fullTime.markets;
  const grid = fullTime.displayMatrix;
  let upToFour = 0;
  for (let x = 0; x <= 4; x++) {
    for (let y = 0; y <= 4 - x; y++) upToFour += grid[x][y];
  }
  const h = halfTime.markets;
  return {
    "1": m.home,
    N: m.draw,
    "2": m.away,
    "1N": m.home + m.draw,
    N2: m.draw + m.away,
    "12": m.home + m.away,
    over05: 1 - grid[0][0],
    over15: m.over15,
    over25: m.over25,
    over35: m.over35,
    under15: 1 - m.over15,
    under25: 1 - m.over25,
    under35: 1 - m.over35,
    under45: upToFour,
    bttsYes: m.bttsYes,
    bttsNo: 1 - m.bttsYes,
    ht1: h.home,
    htN: h.draw,
    ht2: h.away,
    htOver05: 1 - halfTime.displayMatrix[0][0],
    htOver15: h.over15,
    htUnder15: 1 - h.over15,
  };
}

/** Chaque pari avec sa probabilité, sa cote juste et, si elle est connue, sa cote réelle. */
export function evaluateSelections(probs: Record<SelectionKey, number>, odds: KnownOdds): SelectionEvaluation[] {
  return SELECTIONS.map(({ key, family }) => {
    const prob = probs[key];
    const real = odds[key];
    const price = real !== undefined && real > 1 ? real : null;
    return {
      key,
      family,
      prob,
      fairOdds: prob > 0 ? 1 / prob : Number.POSITIVE_INFINITY,
      odds: price,
      ev: price !== null ? prob * price - 1 : null,
    };
  });
}
