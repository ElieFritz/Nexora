import type { SelectionKey } from "../types";
import type { SelectionEvaluation, SelectionFamily } from "./selections";

/**
 * Combiné le plus probable : un pari par match, les matchs étant supposés indépendants,
 * et seulement des paris dont la cote atteint un minimum choisi par le joueur.
 *
 * La probabilité du combiné est le produit des probabilités. Avec une contrainte de cote
 * par pari, le maximum s'obtient en gardant, pour chaque match, le pari éligible le plus
 * probable, puis les matchs dont ce pari est le plus sûr. Coût O(n·k + n log n).
 *
 * La cote prise en compte est la cote réelle du bookmaker quand elle est connue, sinon la
 * cote juste : un bookmaker paie un peu moins, ce que l'interface rappelle.
 *
 * Spécification dupliquée à l'identique dans `app.py` ; la parité est testée.
 */

export interface ComboOptions {
  /** Nombre de matchs du combiné. */
  legs: number;
  /** Cote minimale de chaque pari. */
  minOdds: number;
  /** Familles de paris autorisées. */
  families: readonly SelectionFamily[];
}

export interface ComboCandidate {
  fixtureId: number;
  selections: SelectionEvaluation[];
}

export interface ComboLeg extends SelectionEvaluation {
  fixtureId: number;
}

export interface MostProbableCombo {
  legs: ComboLeg[];
  /** Chance que tous les paris passent. */
  jointProb: number;
  /** Cote totale équitable, 1 / probabilité. */
  fairOdds: number;
  /** Cote totale réelle, si la cote de chaque pari est connue. */
  odds: number | null;
  /** Gain moyen par franc misé à la cote réelle, si elle est connue. */
  ev: number | null;
  /** Meilleurs paris des matchs suivants, pour remplacer un pari du combiné. */
  bench: ComboLeg[];
}

const BENCH_SIZE = 3;

/** Cote retenue pour un pari : réelle si elle est connue, sinon juste. */
export function legPrice(selection: SelectionEvaluation): number {
  return selection.odds ?? selection.fairOdds;
}

export function mostProbableCombo(candidates: ComboCandidate[], options: ComboOptions): MostProbableCombo | null {
  const picks: ComboLeg[] = [];
  for (const candidate of candidates) {
    let best: SelectionEvaluation | null = null;
    for (const selection of candidate.selections) {
      if (!options.families.includes(selection.family)) continue;
      if (!(selection.prob > 0 && selection.prob < 1)) continue;
      if (!(legPrice(selection) >= options.minOdds)) continue;
      if (
        best === null ||
        selection.prob > best.prob ||
        (selection.prob === best.prob && legPrice(selection) > legPrice(best))
      ) {
        best = selection;
      }
    }
    if (best) picks.push({ ...best, fixtureId: candidate.fixtureId });
  }
  picks.sort((a, b) => b.prob - a.prob || a.fixtureId - b.fixtureId);

  const count = Math.max(0, Math.floor(options.legs));
  const legs = picks.slice(0, count);
  if (legs.length < 2) return null;

  let jointProb = 1;
  let odds: number | null = 1;
  for (const leg of legs) {
    jointProb *= leg.prob;
    odds = odds !== null && leg.odds !== null ? odds * leg.odds : null;
  }
  return {
    legs,
    jointProb,
    fairOdds: 1 / jointProb,
    odds,
    ev: odds !== null ? jointProb * odds - 1 : null,
    bench: picks.slice(count, count + BENCH_SIZE),
  };
}

/** Clé stable d'un pari de combiné, pour l'affichage. */
export function legKey(leg: { fixtureId: number; key: SelectionKey }): string {
  return `${leg.fixtureId}-${leg.key}`;
}
