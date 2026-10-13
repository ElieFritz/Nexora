/** Probabilités de marché dérivées de la loi jointe des scores. */
export interface MarketProbabilities {
  home: number;
  draw: number;
  away: number;
  over15: number;
  over25: number;
  over35: number;
  bttsYes: number;
  /** Victoire domicile par au moins 2 buts d'écart. */
  homeMinus1: number;
  /** Victoire domicile par au moins 3 buts d'écart (handicap européen −2). */
  homeMinus2: number;
  awayMinus1: number;
  awayMinus2: number;
}

/** Loi des scores Dixon-Coles calculée sur une grille adaptative exacte. */
export interface ScoreModel {
  lambda: number;
  mu: number;
  rho: number;
  /** Taille n de la grille n×n réellement utilisée. */
  gridSize: number;
  /** Masse de probabilité restée hors grille (inférieure à 1e-11). */
  tailMass: number;
  /** Coin 8×8 de la matrice, pour l'inspecteur. */
  displayMatrix: number[][];
  markets: MarketProbabilities;
}

/**
 * Rencontre prête pour l'analyse. Une cote à `null` signifie « indisponible chez le
 * bookmaker » : elle n'est jamais remplacée par une valeur inventée.
 */
export interface FootballMatch {
  fixtureId: number;
  homeTeam: string;
  awayTeam: string;
  league?: string;
  country?: string;
  status?: string;
  statusLong?: string;
  elapsed?: number | null;
  liveGoals?: { home: number; away: number } | null;
  matchDate?: string;
  /** Buts attendus de l'équipe à domicile ; `null` si le modèle n'est pas disponible. */
  lambda: number | null;
  /** Buts attendus de l'équipe à l'extérieur ; `null` si le modèle n'est pas disponible. */
  mu: number | null;
  /** Paramètre de dépendance Dixon-Coles des scores faibles. */
  rho: number;
  /** Origine de λ et μ, affichée telle quelle. */
  modelSource: string;
  odds1: number | null;
  oddsN: number | null;
  odds2: number | null;
  oddsOver25: number | null;
  oddsOver35: number | null;
  oddsBtts: number | null;
  oddsHandicapMinus2: number | null;
  oddsSource: string | null;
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

export interface PMUCCombination {
  combination: string;
  horseNums: number[];
  probOrdre: number;
  fairOdds: number;
}

export interface PMUCRankResults {
  horses: HorseRunner[];
  strengths: number[];
  /** Probabilités exactes [cheval][rang 0..4] sous le modèle de Henery. */
  marginalProbs: number[][];
  topTierce: PMUCCombination[];
  topQuinte: PMUCCombination[];
}

export interface MonteCarloSummary {
  numSimulations: number;
  seed: number;
  medianFinal: number;
  meanFinal: number;
  p5VaR95: number;
  p95: number;
  probProfit: number;
  probDrawdown20: number;
  probRuin: number;
  /** Moyenne divisée par l'écart-type du rendement final sur l'horizon. */
  returnToRisk: number;
  trajectoriesSample: number[][];
  percentileMedianPath: number[];
  percentileP5Path: number[];
  percentileP95Path: number[];
  finalHistogram: Array<{ bin: string; count: number; value: number }>;
}
