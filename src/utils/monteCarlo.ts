import { MonteCarloSummary } from "../types";

export interface SimulatedBet {
  name: string;
  prob: number;
  odds: number;
  kellyStakePct: number;
}

/**
 * Exécute une simulation stochastique de Monte-Carlo (10 000 tirages)
 * pour évaluer la trajectoire de Bankroll, la VaR 95%, le Sharpe ratio et le risque de ruine.
 */
export function runMonteCarlo(
  initialBankroll: number,
  bets: SimulatedBet[],
  numSimulations = 10000,
  numSteps = 50
): MonteCarloSummary {
  if (bets.length === 0) {
    bets = [
      { name: "Pari 1 (Filtre Sécurité)", prob: 0.72, odds: 1.50, kellyStakePct: 3.8 },
      { name: "Pari 2 (Valeur Football)", prob: 0.76, odds: 1.42, kellyStakePct: 4.6 },
      { name: "Pari 3 (Tiercé Base)", prob: 0.70, odds: 1.58, kellyStakePct: 3.2 }
    ];
  }

  // Échantillonnage de trajectoires à conserver pour l'affichage (ex: 20 trajectoires)
  const SAMPLE_SIZE = 25;
  const sampledTrajectories: number[][] = Array.from({ length: SAMPLE_SIZE }, () => [initialBankroll]);

  // Tableaux de valeurs à chaque pas pour calculer médiane et percentiles
  const stepValues: number[][] = Array.from({ length: numSteps + 1 }, () => []);
  stepValues[0] = Array(numSimulations).fill(initialBankroll);

  const finalCapitals: number[] = new Array(numSimulations);
  let drawdown20Count = 0;
  let ruinCount = 0;
  let profitCount = 0;

  const ruinThreshold = 0.20 * initialBankroll;
  const drawdownThreshold = 0.80 * initialBankroll;

  for (let s = 0; s < numSimulations; s++) {
    let currentBankroll = initialBankroll;
    let minBankroll = currentBankroll;
    const isSampled = s < SAMPLE_SIZE;

    for (let t = 1; t <= numSteps; t++) {
      const bet = bets[(t - 1) % bets.length];
      const fraction = Math.max(0.001, (bet.kellyStakePct / 100));

      // Tirage de Bernoulli
      const isWin = Math.random() < bet.prob;
      if (isWin) {
        currentBankroll += currentBankroll * fraction * (bet.odds - 1.0);
      } else {
        currentBankroll -= currentBankroll * fraction;
      }

      if (currentBankroll < minBankroll) {
        minBankroll = currentBankroll;
      }

      if (isSampled) {
        sampledTrajectories[s].push(currentBankroll);
      }

      stepValues[t].push(currentBankroll);
    }

    finalCapitals[s] = currentBankroll;
    if (currentBankroll > initialBankroll) profitCount++;
    if (minBankroll < drawdownThreshold) drawdown20Count++;
    if (currentBankroll < ruinThreshold) ruinCount++;
  }

  // Tri pour quantiles
  finalCapitals.sort((a, b) => a - b);
  const p5Index = Math.floor(0.05 * numSimulations);
  const p50Index = Math.floor(0.50 * numSimulations);
  const p95Index = Math.floor(0.95 * numSimulations);

  const medianFinal = finalCapitals[p50Index];
  const meanFinal = finalCapitals.reduce((a, b) => a + b, 0) / numSimulations;
  const p5VaR95 = finalCapitals[p5Index];
  const p95 = finalCapitals[p95Index];

  // Calcul du chemin médian, p5 et p95 pas à pas
  const percentileMedianPath: number[] = [];
  const percentileP5Path: number[] = [];
  const percentileP95Path: number[] = [];

  for (let t = 0; t <= numSteps; t++) {
    const vals = stepValues[t];
    vals.sort((a, b) => a - b);
    percentileP5Path.push(vals[Math.floor(0.05 * vals.length)] || initialBankroll);
    percentileMedianPath.push(vals[Math.floor(0.50 * vals.length)] || initialBankroll);
    percentileP95Path.push(vals[Math.floor(0.95 * vals.length)] || initialBankroll);
  }

  // Rendements en %
  const returnsPct = finalCapitals.map((c) => ((c - initialBankroll) / initialBankroll) * 100);
  const meanReturn = returnsPct.reduce((a, b) => a + b, 0) / numSimulations;
  const variance = returnsPct.reduce((a, b) => a + Math.pow(b - meanReturn, 2), 0) / numSimulations;
  const stdDev = Math.sqrt(variance);
  const sharpeRatio = stdDev > 0 ? meanReturn / stdDev : 0;

  // Histogramme des rendements finaux (20 bins)
  const minVal = finalCapitals[0];
  const maxVal = finalCapitals[numSimulations - 1];
  const NUM_BINS = 18;
  const binWidth = Math.max(1, (maxVal - minVal) / NUM_BINS);
  const histogramBins: Array<{ bin: string; count: number; value: number }> = [];

  for (let b = 0; b < NUM_BINS; b++) {
    const bStart = minVal + b * binWidth;
    const bEnd = bStart + binWidth;
    const count = finalCapitals.filter((v) => v >= bStart && (b === NUM_BINS - 1 ? v <= bEnd : v < bEnd)).length;
    histogramBins.push({
      bin: `${Math.round(bStart / 1000)}k`,
      value: Math.round(bStart + binWidth / 2),
      count
    });
  }

  return {
    medianFinal,
    meanFinal,
    p5VaR95,
    p95,
    probProfit: (profitCount / numSimulations) * 100,
    probDrawdown20: (drawdown20Count / numSimulations) * 100,
    probRuin: (ruinCount / numSimulations) * 100,
    sharpeRatio,
    trajectoriesSample: sampledTrajectories,
    percentileMedianPath,
    percentileP5Path,
    percentileP95Path,
    finalHistogram: histogramBins
  };
}
