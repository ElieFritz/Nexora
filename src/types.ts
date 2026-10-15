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
 * Paris proposés par le moteur, au-delà du 1N2 : double chance, nombre de buts,
 * les deux équipes marquent, première mi-temps.
 */
export type SelectionKey =
  | "1" | "N" | "2" | "1N" | "N2" | "12"
  | "over05" | "over15" | "over25" | "over35" | "under15" | "under25" | "under35" | "under45"
  | "bttsYes" | "bttsNo"
  | "ht1" | "htN" | "ht2" | "htOver05" | "htOver15" | "htUnder15";

/** Cotes réelles connues d'un match, par pari. */
export type KnownOdds = Partial<Record<SelectionKey, number>>;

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
  /** Cotes réelles d'autres marchés (double chance, buts, mi-temps), quand le fournisseur les donne. */
  extraOdds?: KnownOdds | null;
}

export interface HorseRunner {
  id: number;
  num: number;
  nom: string;
  cote: number;
  /** Réduction kilométrique en secondes (68.2 pour 1'08"2) ; 0 quand elle est inconnue. */
  redKm: number;
  musique: string;
  jockey?: string;
}

/** Course du programme PMU, telle que renvoyée par /api/pmu/programme. */
export interface PmuCourse {
  num: number;
  libelle: string;
  discipline: string;
  distance: number | null;
  partants: number | null;
  /** Heure de départ, ISO 8601 en UTC. */
  heureDepart: string | null;
  statut: string;
  terminee: boolean;
  /** Course support du Quinté+. */
  quinte: boolean;
  /**
   * Arrivée officielle jusqu'à la 5e place, une fois la course courue : un groupe par
   * place, plusieurs numéros dans un groupe en cas d'ex aequo.
   */
  arrivee: number[][] | null;
}

export interface PmuReunion {
  num: number;
  hippodrome: string;
  /** Code pays sur trois lettres (FRA, GBR...). */
  pays: string;
  courses: PmuCourse[];
}

/** Partant d'une course, tel que renvoyé par /api/pmu/course. */
export interface PmuRunner {
  num: number;
  nom: string;
  /** Dernier rapport simple gagnant en direct, sinon le rapport de référence du matin. */
  cote: number | null;
  coteType: "direct" | "reference" | null;
  musique: string;
  driver: string;
  courses: number | null;
  victoires: number | null;
  places: number | null;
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
