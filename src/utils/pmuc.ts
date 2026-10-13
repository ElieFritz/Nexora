import type { HorseRunner, PMUCCombination, PMUCRankResults } from "../types";

/**
 * Coefficients de Henery θ_r (1981) appliqués aux forces pour les rangs 1 à 5 :
 * P(i au rang r | rangs précédents) = s_i^θ_r / Σ_{k restant} s_k^θ_r.
 */
export const HENERY_THETA = [1.0, 0.81, 0.65, 0.52, 0.42];
const NUM_RANKS = 5;
const TOP_TIERCE = 15;
const MIN_TIERCE_PROB = 0.0001;
/** Limite du codage des sous-ensembles sur 31 bits. */
export const MAX_RUNNERS = 30;
/** Rang attribué à une course sans place : « 0 » (au-delà de la 9e) ou D, A, T, R. */
const UNPLACED_RANK = 10;

/**
 * Lit les trois dernières performances d'une musique PMU, la plus récente en premier.
 * Chaque performance est un résultat suivi d'une lettre de discipline (a, m, p, h, s, c).
 * Les marqueurs d'année entre parenthèses sont ignorés.
 */
export function parseMusique(musique: string, maxRaces = 3): number[] {
  const cleaned = musique.replace(/\(\d+\)/g, " ");
  const ranks: number[] = [];
  for (const match of cleaned.matchAll(/([0-9DATR])([AMPHSC])/gi)) {
    const result = match[1].toUpperCase();
    ranks.push(result >= "1" && result <= "9" ? Number(result) : UNPLACED_RANK);
    if (ranks.length === maxRaces) return ranks;
  }
  if (ranks.length === 0) {
    // Saisie libre sans lettre de discipline : chiffres seuls.
    for (const ch of cleaned) {
      if (ch < "0" || ch > "9") continue;
      ranks.push(ch === "0" ? UNPLACED_RANK : Number(ch));
      if (ranks.length === maxRaces) break;
    }
  }
  return ranks;
}

/**
 * Forces normalisées s_i : inverse de la cote, ajusté par la réduction kilométrique
 * et la forme récente. Coût O(n).
 */
export function computeHorseStrengths(horses: HorseRunner[]): number[] {
  if (horses.length === 0) return [];
  let minKm = Infinity;
  for (const horse of horses) minKm = Math.min(minKm, horse.redKm || 80);

  const base = horses.map((horse) => {
    let s = 1.0 / Math.max(1.05, horse.cote);
    if (horse.redKm && horse.redKm > 0) {
      const kmRatio = (minKm / Math.max(50, horse.redKm) - 1.0) * 1.5;
      s *= Math.max(0.5, 1.0 + kmRatio);
    }
    if (horse.musique) {
      const ranks = parseMusique(horse.musique);
      if (ranks.length > 0) {
        const avgRank = ranks.reduce((a, b) => a + b, 0) / ranks.length;
        s *= Math.max(0.6, 1.3 - avgRank * 0.1);
      }
    }
    return s;
  });

  const sum = base.reduce((a, b) => a + b, 0);
  return base.map((s) => (sum > 0 ? s / sum : 1 / horses.length));
}

function poweredStrengths(strengths: number[], ranks: number): { powered: number[][]; totals: number[] } {
  const powered: number[][] = [];
  const totals: number[] = [];
  for (let r = 0; r < ranks; r++) {
    const row = strengths.map((s) => Math.pow(s, HENERY_THETA[r]));
    powered.push(row);
    totals.push(row.reduce((a, b) => a + b, 0));
  }
  return { powered, totals };
}

/**
 * Probabilités exactes P(cheval i au rang r) pour r = 1..5 sous le modèle de Henery.
 *
 * La probabilité conditionnelle au rang r ne dépend que de l'ensemble des chevaux déjà
 * placés, pas de leur ordre. Une programmation dynamique sur les sous-ensembles de
 * taille ≤ 4 suffit donc : coût O(C(n, ≤4) · n), contre O(n⁵) pour l'énumération des
 * arrivées, soit environ 6 000 états pour 20 partants.
 */
export function exactRankMarginals(strengths: number[], numRanks = NUM_RANKS): number[][] {
  const n = strengths.length;
  if (n > MAX_RUNNERS) throw new RangeError(`Modèle PMUC limité à ${MAX_RUNNERS} partants`);
  const ranks = Math.min(numRanks, n);
  const { powered, totals } = poweredStrengths(strengths, ranks);
  const marginals = Array.from({ length: n }, () => new Array<number>(numRanks).fill(0));

  let masks: number[] = [0];
  let probs: number[] = [1];
  for (let r = 0; r < ranks; r++) {
    const nextIndex = new Map<number, number>();
    const nextMasks: number[] = [];
    const nextProbs: number[] = [];
    const weights = powered[r];
    for (let m = 0; m < masks.length; m++) {
      const mask = masks[m];
      let placedWeight = 0;
      for (let u = 0; u < n; u++) if (mask & (1 << u)) placedWeight += weights[u];
      const denominator = totals[r] - placedWeight;
      if (!(denominator > 0)) continue;
      const scale = probs[m] / denominator;
      for (let i = 0; i < n; i++) {
        if (mask & (1 << i)) continue;
        const p = scale * weights[i];
        marginals[i][r] += p;
        if (r === ranks - 1) continue;
        const nextMask = mask | (1 << i);
        const position = nextIndex.get(nextMask);
        if (position === undefined) {
          nextIndex.set(nextMask, nextMasks.length);
          nextMasks.push(nextMask);
          nextProbs.push(p);
        } else {
          nextProbs[position] += p;
        }
      }
    }
    masks = nextMasks;
    probs = nextProbs;
  }
  return marginals;
}

/** Probabilité exacte d'une arrivée dans l'ordre donné, sous le modèle de Henery. */
export function orderedFinishProbability(strengths: number[], order: number[]): number {
  const { powered, totals } = poweredStrengths(strengths, order.length);
  let probability = 1;
  for (let r = 0; r < order.length; r++) {
    let placedWeight = 0;
    for (let q = 0; q < r; q++) placedWeight += powered[r][order[q]];
    const denominator = totals[r] - placedWeight;
    if (!(denominator > 0)) return 0;
    probability *= powered[r][order[r]] / denominator;
  }
  return probability;
}

/**
 * Modélisation Plackett-Luce avec correction de Henery (1981).
 * Tiercé : énumération O(n³) des arrivées avec puissances précalculées une seule fois,
 * conservation des 15 meilleures seulement, libellés construits pour ces 15 lignes.
 */
export function analyzePMUCHenery(horses: HorseRunner[]): PMUCRankResults {
  const n = horses.length;
  const strengths = computeHorseStrengths(horses);
  const marginalProbs = exactRankMarginals(strengths);

  const { powered, totals } = poweredStrengths(strengths, Math.min(3, NUM_RANKS));
  const s2 = powered[1] ?? [];
  const s3 = powered[2] ?? [];
  const sum2 = totals[1] ?? 0;
  const sum3 = totals[2] ?? 0;

  const best: Array<{ p: number; i: number; j: number; k: number }> = [];
  for (let i = 0; i < n; i++) {
    const denominator2 = sum2 - s2[i];
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const p12 = strengths[i] * (denominator2 > 0 ? s2[j] / denominator2 : 0);
      const denominator3 = sum3 - s3[i] - s3[j];
      for (let k = 0; k < n; k++) {
        if (k === i || k === j) continue;
        const p = p12 * (denominator3 > 0 ? s3[k] / denominator3 : 0);
        if (p <= MIN_TIERCE_PROB) continue;
        if (best.length === TOP_TIERCE && p <= best[TOP_TIERCE - 1].p) continue;
        // Insertion stable : à égalité, l'arrivée énumérée en premier reste devant.
        let position = best.length;
        while (position > 0 && best[position - 1].p < p) position--;
        best.splice(position, 0, { p, i, j, k });
        if (best.length > TOP_TIERCE) best.pop();
      }
    }
  }

  const topTierce: PMUCCombination[] = best.map(({ p, i, j, k }) => ({
    combination: `${horses[i].num} - ${horses[j].num} - ${horses[k].num} (${horses[i].nom} / ${horses[j].nom} / ${horses[k].nom})`,
    horseNums: [horses[i].num, horses[j].num, horses[k].num],
    probOrdre: p,
    fairOdds: 1.0 / p,
  }));

  // Quinté théorique : les 5 meilleures chances de victoire, dans cet ordre,
  // avec la probabilité exacte de cette arrivée ordonnée.
  const order = [...horses.keys()].sort((a, b) => strengths[b] - strengths[a]).slice(0, Math.min(5, n));
  const quinteProb = orderedFinishProbability(strengths, order);
  const topQuinte: PMUCCombination[] = [
    {
      combination: order.map((idx) => `${horses[idx].num}.${horses[idx].nom}`).join(" - "),
      horseNums: order.map((idx) => horses[idx].num),
      probOrdre: quinteProb,
      fairOdds: 1.0 / Math.max(1e-12, quinteProb),
    },
  ];

  return { horses, strengths, marginalProbs, topTierce, topQuinte };
}
