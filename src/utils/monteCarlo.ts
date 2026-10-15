import type { MonteCarloSummary } from "../types";
import { createRng, quickselect } from "./random";

export interface SimulatedBet {
  name: string;
  prob: number;
  odds: number;
  /** Mise en % de la bankroll courante. */
  kellyStakePct: number;
}

const SAMPLE_PATHS = 25;
const NUM_BINS = 18;

/**
 * Simulation de Monte-Carlo de la bankroll : les paris du portefeuille sont joués en
 * boucle sur `numSteps` pas, chacun misant une fraction fixe du capital courant.
 *
 * Boucle par pas puis par simulation, sur des Float64Array : la coupe transversale de
 * chaque pas est disponible immédiatement, ses percentiles sont extraits par sélection
 * rapide en O(S), puis la mémoire est réutilisée. Coût O(T·S) et mémoire O(S), contre
 * O(T·S·log S) et O(T·S) auparavant.
 *
 * Sans aucun pari, le capital ne bouge pas : aucun portefeuille fictif n'est simulé.
 */
export function runMonteCarlo(
  initialBankroll: number,
  bets: SimulatedBet[],
  numSimulations = 10000,
  numSteps = 50,
  seed = 1,
): MonteCarloSummary {
  const S = Math.max(1, Math.floor(numSimulations));
  const portfolio = bets;
  const m = portfolio.length;
  const T = m > 0 ? Math.max(0, Math.floor(numSteps)) : 0;
  const winFactor = new Float64Array(m);
  const lossFactor = new Float64Array(m);
  const winProb = new Float64Array(m);
  for (let j = 0; j < m; j++) {
    const fraction = Math.min(1, Math.max(0.001, portfolio[j].kellyStakePct / 100));
    winFactor[j] = 1 + fraction * (portfolio[j].odds - 1);
    lossFactor[j] = 1 - fraction;
    winProb[j] = portfolio[j].prob;
  }

  const rng = createRng(seed);
  const capital = new Float64Array(S).fill(initialBankroll);
  const minimum = new Float64Array(S).fill(initialBankroll);
  const scratch = new Float64Array(S);
  const samples = Math.min(SAMPLE_PATHS, S);
  const trajectoriesSample: number[][] = Array.from({ length: samples }, () => [initialBankroll]);
  const percentileP5Path: number[] = [initialBankroll];
  const percentileMedianPath: number[] = [initialBankroll];
  const percentileP95Path: number[] = [initialBankroll];
  const k5 = Math.floor(0.05 * S);
  const k50 = Math.floor(0.5 * S);
  const k95 = Math.floor(0.95 * S);

  for (let t = 1; t <= T; t++) {
    const j = (t - 1) % m;
    const p = winProb[j];
    const up = winFactor[j];
    const down = lossFactor[j];
    for (let s = 0; s < S; s++) {
      const value = capital[s] * (rng() < p ? up : down);
      capital[s] = value;
      if (value < minimum[s]) minimum[s] = value;
    }
    for (let s = 0; s < samples; s++) trajectoriesSample[s].push(capital[s]);
    scratch.set(capital);
    const v5 = quickselect(scratch, k5, 0, S - 1);
    const v50 = quickselect(scratch, k50, k5, S - 1);
    const v95 = quickselect(scratch, k95, k50, S - 1);
    percentileP5Path.push(v5);
    percentileMedianPath.push(v50);
    percentileP95Path.push(v95);
  }

  let profitCount = 0;
  let ruinCount = 0;
  let drawdownCount = 0;
  let meanCapital = 0;
  let meanReturn = 0;
  let m2 = 0;
  for (let s = 0; s < S; s++) {
    const value = capital[s];
    if (value > initialBankroll) profitCount++;
    if (value < 0.2 * initialBankroll) ruinCount++;
    if (minimum[s] < 0.8 * initialBankroll) drawdownCount++;
    meanCapital += (value - meanCapital) / (s + 1);
    // Algorithme de Welford : moyenne et variance en une passe.
    const r = ((value - initialBankroll) / initialBankroll) * 100;
    const delta = r - meanReturn;
    meanReturn += delta / (s + 1);
    m2 += delta * (r - meanReturn);
  }
  const stdDev = Math.sqrt(m2 / S);

  const finals = capital.slice().sort(); // tri numérique natif des TypedArray
  const minVal = finals[0];
  const binWidth = Math.max(1, (finals[S - 1] - minVal) / NUM_BINS);
  const counts = new Int32Array(NUM_BINS);
  for (let s = 0; s < S; s++) {
    const bin = Math.min(NUM_BINS - 1, Math.floor((finals[s] - minVal) / binWidth));
    counts[bin]++;
  }
  const finalHistogram = Array.from(counts, (count, b) => {
    const start = minVal + b * binWidth;
    return { bin: `${Math.round(start / 1000)}k`, value: Math.round(start + binWidth / 2), count };
  });

  return {
    numSimulations: S,
    seed,
    medianFinal: finals[k50],
    meanFinal: meanCapital,
    p5VaR95: finals[k5],
    p95: finals[k95],
    probProfit: (profitCount / S) * 100,
    probDrawdown20: (drawdownCount / S) * 100,
    probRuin: (ruinCount / S) * 100,
    returnToRisk: stdDev > 0 ? meanReturn / stdDev : 0,
    trajectoriesSample,
    percentileMedianPath,
    percentileP5Path,
    percentileP95Path,
    finalHistogram,
  };
}

/** Demi-largeur de l'intervalle de confiance à 95 % d'une probabilité estimée, en points. */
export function confidenceHalfWidth(probabilityPct: number, numSimulations: number): number {
  const p = probabilityPct / 100;
  return 1.96 * Math.sqrt((p * (1 - p)) / Math.max(1, numSimulations)) * 100;
}
