import { MatchInput, MarketAnalysis } from "../types";

/**
 * Calcul factoriel pour la loi de Poisson discrète
 */
function factorial(n: number): number {
  if (n <= 1) return 1;
  let res = 1;
  for (let i = 2; i <= n; i++) res *= i;
  return res;
}

/**
 * Fonction de masse de probabilité (PMF) de la loi de Poisson :
 * P(X = k) = (lambda^k * exp(-lambda)) / k!
 */
export function poissonPmf(k: number, lmbda: number): number {
  if (lmbda <= 0 || k < 0) return 0;
  return (Math.pow(lmbda, k) * Math.exp(-lmbda)) / factorial(k);
}

/**
 * Facteur de correction de dépendance bivariée de Dixon & Coles (1997)
 * pour corriger la sous-estimation systématique des scores faibles (0-0, 1-0, 0-1, 1-1).
 */
export function tauDixonColes(x: number, y: number, lmbda: number, mu: number, rho = -0.06): number {
  if (x === 0 && y === 0) {
    return 1.0 - (lmbda * mu * rho);
  } else if (x === 0 && y === 1) {
    return 1.0 + (lmbda * rho);
  } else if (x === 1 && y === 0) {
    return 1.0 + (mu * rho);
  } else if (x === 1 && y === 1) {
    return 1.0 - rho;
  }
  return 1.0;
}

/**
 * Analyse stochastique complète d'un match de football
 */
export function analyzeFootballMatch(
  match: MatchInput,
  gamma = 0.25, // Avantage terrain
  rho = -0.06,  // Dépendance Dixon-Coles
  fractionalKelly = 0.25
): MarketAnalysis {
  // Ajustement de division : divFactor = 0.45 * deltaDiv
  // Si deltaDiv > 0 (l'équipe domicile est plus forte/division supérieure), le facteur augmente lambda et diminue mu
  const divFactor = 0.45 * match.deltaDiv;
  const lmbda = Math.max(0.2, Math.exp(match.alphaHome - match.betaAway + gamma + divFactor));
  const mu = Math.max(0.2, Math.exp(match.alphaAway - match.betaHome - divFactor));

  const GRID_SIZE = 8;
  const scoreMatrix: number[][] = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(0));

  let totalProb = 0;
  for (let x = 0; x < GRID_SIZE; x++) {
    const px = poissonPmf(x, lmbda);
    for (let y = 0; y < GRID_SIZE; y++) {
      const py = poissonPmf(y, mu);
      const tau = tauDixonColes(x, y, lmbda, mu, rho);
      const val = Math.max(0, px * py * tau);
      scoreMatrix[x][y] = val;
      totalProb += val;
    }
  }

  // Normalisation de la matrice pour sum = 1.0
  if (totalProb > 0) {
    for (let x = 0; x < GRID_SIZE; x++) {
      for (let y = 0; y < GRID_SIZE; y++) {
        scoreMatrix[x][y] /= totalProb;
      }
    }
  }

  // Calcul des probabilités de marchés
  let prob1 = 0;
  let probN = 0;
  let prob2 = 0;
  let probOver15 = 0;
  let probOver25 = 0;
  let probOver35 = 0;
  let probBtts = 0;
  let probAhHomeMinus15 = 0;
  let probAhHomeMinus05 = 0;

  for (let x = 0; x < GRID_SIZE; x++) {
    for (let y = 0; y < GRID_SIZE; y++) {
      const p = scoreMatrix[x][y];
      if (x > y) prob1 += p;
      else if (x === y) probN += p;
      else prob2 += p;

      if (x + y > 1.5) probOver15 += p;
      if (x + y > 2.5) probOver25 += p;
      if (x + y > 3.5) probOver35 += p;

      if (x > 0 && y > 0) probBtts += p;

      if (x - y > 1.5) probAhHomeMinus15 += p;
      if (x - y > 0.5) probAhHomeMinus05 += p;
    }
  }

  // Espérance mathématique : E(V) = (p * Odds) - 1
  const ev1 = (prob1 * match.odds1) - 1.0;
  const evN = (probN * match.oddsN) - 1.0;
  const ev2 = (prob2 * match.odds2) - 1.0;

  // Filtre de sécurité strict : (Probabilité >= 70%) ET (E(V) > +4.0%)
  let bestEv = -1.0;
  let recommendation = "AUCUN PARI (Risque élevé)";
  let chosenProb = 0;
  let chosenOdds = 1.0;
  let isValueBet = false;

  if (ev2 > bestEv && prob2 >= 0.70) {
    bestEv = ev2;
    recommendation = `${match.awayTeam} Gagnant (2)`;
    chosenProb = prob2;
    chosenOdds = match.odds2;
  }
  if (ev1 > bestEv && prob1 >= 0.70) {
    bestEv = ev1;
    recommendation = `${match.homeTeam} Gagnant (1)`;
    chosenProb = prob1;
    chosenOdds = match.odds1;
  }

  let kellyStakePercent = 0;
  if (bestEv > 0.04 && chosenProb >= 0.70) {
    isValueBet = true;
    const b = chosenOdds;
    const fStar = (chosenProb * (b - 1.0) - (1.0 - chosenProb)) / (b - 1.0);
    kellyStakePercent = Math.max(0, fStar * fractionalKelly * 100);
  }

  return {
    prob1,
    probN,
    prob2,
    fairOdds1: 1.0 / Math.max(0.001, prob1),
    fairOddsN: 1.0 / Math.max(0.001, probN),
    fairOdds2: 1.0 / Math.max(0.001, prob2),
    ev1,
    evN,
    ev2,
    probOver15,
    probUnder15: 1.0 - probOver15,
    probOver25,
    probUnder25: 1.0 - probOver25,
    probOver35,
    probUnder35: 1.0 - probOver35,
    probBtts,
    probBttsNo: 1.0 - probBtts,
    probAhHomeMinus15,
    probAhHomeMinus05,
    bestEv,
    recommendation,
    chosenProb,
    chosenOdds,
    kellyStakePercent,
    isValueBet,
    lambda: lmbda,
    mu,
    scoreMatrix
  };
}
