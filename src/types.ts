export interface TeamStats {
  name: string;
  alpha: number; // Force d'attaque
  beta: number;  // Vulnérabilité défensive
  division: number;
}

export interface MatchInput {
  id?: string;
  homeTeam: string;
  awayTeam: string;
  deltaDiv: number; // Division domicile - Division extérieur (négatif si domicile est division inférieure)
  odds1: number;
  oddsN: number;
  odds2: number;
  alphaHome: number;
  betaHome: number;
  alphaAway: number;
  betaAway: number;
}

export interface MarketAnalysis {
  prob1: number;
  probN: number;
  prob2: number;
  fairOdds1: number;
  fairOddsN: number;
  fairOdds2: number;
  ev1: number;
  evN: number;
  ev2: number;
  probOver15: number;
  probUnder15: number;
  probOver25: number;
  probUnder25: number;
  probOver35: number;
  probUnder35: number;
  probBtts: number;
  probBttsNo: number;
  probAhHomeMinus15: number;
  probAhHomeMinus05: number;
  bestEv: number;
  recommendation: string;
  chosenProb: number;
  chosenOdds: number;
  kellyStakePercent: number;
  isValueBet: boolean;
  lambda: number;
  mu: number;
  scoreMatrix: number[][]; // 8x8
}

export interface HorseRunner {
  id: number;
  num: number;
  nom: string;
  cote: number;
  redKm: number; // secondes ou dixièmes (ex: 68.2 pour 1'08"2)
  musique: string;
  jockey?: string;
}

export interface PMUCRankResults {
  horses: HorseRunner[];
  strengths: number[];
  marginalProbs: number[][]; // [horse_index][rank 0..4]
  topTierce: Array<{
    combination: string;
    horseNums: number[];
    probOrdre: number;
    fairOdds: number;
  }>;
  topQuinte: Array<{
    combination: string;
    horseNums: number[];
    probOrdre: number;
    fairOdds: number;
  }>;
}

export interface MonteCarloSummary {
  medianFinal: number;
  meanFinal: number;
  p5VaR95: number;
  p95: number;
  probProfit: number;
  probDrawdown20: number;
  probRuin: number;
  sharpeRatio: number;
  trajectoriesSample: number[][];
  percentileMedianPath: number[];
  percentileP5Path: number[];
  percentileP95Path: number[];
  finalHistogram: Array<{ bin: string; count: number; value: number }>;
}
