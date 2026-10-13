import { HorseRunner, PMUCRankResults } from "../types";

/**
 * Coefficients de Henery theta_r (1981)
 * Dérivés des statistiques d'ordre pour ajuster la probabilité conditionnelle
 * des chevaux placés aux rangs 2, 3, 4, 5.
 */
export const HENERY_THETA = [1.00, 0.81, 0.65, 0.52, 0.42];

/**
 * Calcul des forces intrinsèques s_i ajustées des cotes PMU,
 * de la réduction kilométrique et de la musique de performance récente.
 */
export function computeHorseStrengths(horses: HorseRunner[]): number[] {
  const baseStrengths = horses.map((h) => {
    // Inverse de la cote PMU
    let s = 1.0 / Math.max(1.05, h.cote);

    // Bonus réduction kilométrique (plus le chrono est faible, meilleur est le trotteur)
    if (h.redKm && h.redKm > 0) {
      const minKm = Math.min(...horses.map((x) => x.redKm || 80));
      const kmRatio = (minKm / Math.max(50, h.redKm) - 1.0) * 1.5;
      s *= Math.max(0.5, 1.0 + kmRatio);
    }

    // Analyse de la musique récente (ex: "1a2a1a", "0a6a5a")
    if (h.musique) {
      const digits = (h.musique.match(/\d/g) || []).slice(0, 3).map(Number);
      if (digits.length > 0) {
        const avgRank = digits.reduce((a, b) => a + b, 0) / digits.length;
        const formMultiplier = Math.max(0.6, 1.3 - (avgRank * 0.1));
        s *= formMultiplier;
      }
    }

    return s;
  });

  const sumS = baseStrengths.reduce((a, b) => a + b, 0);
  return baseStrengths.map((s) => (sumS > 0 ? s / sumS : 1 / horses.length));
}

/**
 * Modélisation Plackett-Luce avec Correction de Henery (1981)
 * pour calculer les probabilités marginales d'arrivée par rang (1 à 5).
 */
export function analyzePMUCHenery(horses: HorseRunner[]): PMUCRankResults {
  const n = horses.length;
  const strengths = computeHorseStrengths(horses);
  const numRanks = 5;
  const marginalProbs: number[][] = Array.from({ length: n }, () => Array(numRanks).fill(0));

  // Rang 1: Plackett-Luce standard (theta_1 = 1.0)
  for (let i = 0; i < n; i++) {
    marginalProbs[i][0] = strengths[i];
  }

  // Rangs 2 à 5 : Application de la correction de Henery theta_r
  for (let r = 1; r < numRanks; r++) {
    const theta = HENERY_THETA[r] ?? 0.35;
    const poweredS = strengths.map((s) => Math.pow(s, theta));
    const sumPowered = poweredS.reduce((a, b) => a + b, 0);

    for (let i = 0; i < n; i++) {
      let probAtRank = 0;
      for (let prev = 0; prev < n; prev++) {
        if (i === prev) continue;
        const denom = sumPowered - poweredS[prev];
        if (denom > 0) {
          probAtRank += marginalProbs[prev][r - 1] * (poweredS[i] / denom);
        }
      }
      marginalProbs[i][r] = probAtRank;
    }

    // Normalisation de la colonne de rang r
    let colSum = 0;
    for (let i = 0; i < n; i++) colSum += marginalProbs[i][r];
    if (colSum > 0) {
      for (let i = 0; i < n; i++) marginalProbs[i][r] /= colSum;
    }
  }

  // Calcul des combinaisons exactes Tiercé (Top 3)
  const tierceList: Array<{
    combination: string;
    horseNums: number[];
    probOrdre: number;
    fairOdds: number;
  }> = [];

  for (let i = 0; i < n; i++) {
    const p1 = strengths[i];
    const sTheta2 = strengths.map((s) => Math.pow(s, HENERY_THETA[1]));
    const denom2 = sTheta2.reduce((a, b) => a + b, 0) - sTheta2[i];

    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const p2 = denom2 > 0 ? sTheta2[j] / denom2 : 0;

      const sTheta3 = strengths.map((s) => Math.pow(s, HENERY_THETA[2]));
      const denom3 = sTheta3.reduce((a, b) => a + b, 0) - sTheta3[i] - sTheta3[j];

      for (let k = 0; k < n; k++) {
        if (k === i || k === j) continue;
        const p3 = denom3 > 0 ? sTheta3[k] / denom3 : 0;

        const probOrdre = p1 * p2 * p3;
        if (probOrdre > 0.0001) {
          tierceList.push({
            combination: `${horses[i].num} - ${horses[j].num} - ${horses[k].num} (${horses[i].nom} / ${horses[j].nom} / ${horses[k].nom})`,
            horseNums: [horses[i].num, horses[j].num, horses[k].num],
            probOrdre,
            fairOdds: 1.0 / probOrdre
          });
        }
      }
    }
  }

  tierceList.sort((a, b) => b.probOrdre - a.probOrdre);

  // Quinté Théorique N°1 (5 meilleurs chevaux par rang marginal décroissant)
  const sortedBy1st = [...horses.keys()].sort((a, b) => marginalProbs[b][0] - marginalProbs[a][0]);
  const top5Indices = sortedBy1st.slice(0, Math.min(5, n));
  const topQuinteComb = {
    combination: top5Indices.map((idx) => `${horses[idx].num}.${horses[idx].nom}`).join(" - "),
    horseNums: top5Indices.map((idx) => horses[idx].num),
    probOrdre: top5Indices.reduce((acc, idx, r) => acc * (marginalProbs[idx][r] || 0.01), 1.0),
    fairOdds: 0
  };
  topQuinteComb.fairOdds = 1.0 / Math.max(1e-7, topQuinteComb.probOrdre);

  return {
    horses,
    strengths,
    marginalProbs,
    topTierce: tierceList.slice(0, 15),
    topQuinte: [topQuinteComb]
  };
}
