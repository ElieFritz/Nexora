import type { FootballMatch, KnownOdds, ScoreModel, SelectionKey } from "../types";
import { MAX_RATE, MIN_RATE, scoreModel } from "./poisson";
import { evaluateSelections, halfTimeModel, selectionProbabilities, type SelectionEvaluation } from "./selections";

/**
 * Modèle du marché : les buts attendus de chaque équipe sont déduits des cotes réelles
 * du bookmaker, qui intègrent déjà la forme, les absences et le niveau des équipes.
 * On en tire ensuite la probabilité de chaque pari, y compris ceux sans cote connue.
 *
 * 1. La marge du bookmaker est retirée par la méthode de Shin (1993), qui la fait peser
 *    davantage sur les outsiders, comme chez les bookmakers.
 * 2. λ et μ sont ajustés pour que la loi de Dixon-Coles reproduise les probabilités du
 *    1N2 et, quand leurs cotes sont connues, celles des marchés « plus de 2,5 buts » et
 *    « les deux équipes marquent » (moindres carrés, méthode de Levenberg-Marquardt).
 *
 * Spécification dupliquée à l'identique dans `app.py` ; la parité est testée.
 */

/**
 * Dépendance des scores faibles : −0,13, valeur estimée par Dixon et Coles (1997). Sur
 * cinq matchs de Ligue des champions d'octobre 2026, c'est aussi la valeur qui reproduit
 * le mieux les cotes bet365 des marchés de buts à partir du seul 1N2 : 3,9 points d'écart
 * moyen, contre 6,9 avec −0,06.
 */
export const MARKET_RHO = -0.13;
/** Au-delà d'un point de probabilité d'écart moyen, les cotes ne sont pas cohérentes avec le modèle. */
export const FIT_MAX_ERROR = 0.01;
const FIT_STEP = 1e-5;
const FIT_MAX_ITERATIONS = 100;
const LOG_MIN_RATE = Math.log(MIN_RATE);
const LOG_MAX_RATE = Math.log(MAX_RATE);

/**
 * Probabilités sans marge d'un marché complet, par la méthode de Shin. La part z de
 * parieurs initiés est trouvée par dichotomie pour que les probabilités somment à 1.
 * Nul si une cote manque ou n'est pas valide.
 */
export function shinProbabilities(odds: ReadonlyArray<number | null | undefined>): number[] | null {
  if (odds.length < 2) return null;
  const inverse: number[] = [];
  for (const o of odds) {
    if (o == null || !Number.isFinite(o) || !(o > 1)) return null;
    inverse.push(1 / o);
  }
  let booksum = 0;
  for (const p of inverse) booksum += p;
  if (booksum <= 1) return inverse.map((p) => p / booksum);

  const at = (z: number) => inverse.map((p) => (Math.sqrt(z * z + (4 * (1 - z) * p * p) / booksum) - z) / (2 * (1 - z)));
  let low = 0;
  let high = 0.99;
  for (let i = 0; i < 100; i++) {
    const middle = (low + high) / 2;
    let sum = 0;
    for (const p of at(middle)) sum += p;
    if (sum > 1) low = middle;
    else high = middle;
  }
  const probs = at((low + high) / 2);
  let total = 0;
  for (const p of probs) total += p;
  return probs.map((p) => p / total);
}

export interface MarketTargets {
  home: number;
  draw: number;
  away: number;
  /** Probabilité sans marge de « plus de 2,5 buts », si les deux cotes du marché sont connues. */
  over25: number | null;
  /** Probabilité sans marge de « les deux équipes marquent », si les deux cotes sont connues. */
  bttsYes: number | null;
}

/** Probabilités sans marge des marchés utiles à l'ajustement ; nul sans 1N2 complet. */
export function marketTargets(odds: KnownOdds): MarketTargets | null {
  const result = shinProbabilities([odds["1"], odds.N, odds["2"]]);
  if (!result) return null;
  const goals = shinProbabilities([odds.over25, odds.under25]);
  const btts = shinProbabilities([odds.bttsYes, odds.bttsNo]);
  return {
    home: result[0],
    draw: result[1],
    away: result[2],
    over25: goals ? goals[0] : null,
    bttsYes: btts ? btts[0] : null,
  };
}

export interface MarketFit {
  lambda: number;
  mu: number;
  rho: number;
  /** Écart quadratique moyen entre les probabilités du modèle et celles du marché. */
  error: number;
  usesGoals: boolean;
  usesBtts: boolean;
}

function clampLog(value: number): number {
  return Math.min(LOG_MAX_RATE, Math.max(LOG_MIN_RATE, value));
}

function residuals(x: number, y: number, targets: MarketTargets, rho: number): number[] {
  const m = scoreModel(Math.exp(x), Math.exp(y), rho).markets;
  const r = [m.home - targets.home, m.away - targets.away];
  if (targets.over25 !== null) r.push(m.over25 - targets.over25);
  if (targets.bttsYes !== null) r.push(m.bttsYes - targets.bttsYes);
  return r;
}

function sumSquares(values: number[]): number {
  let sum = 0;
  for (const v of values) sum += v * v;
  return sum;
}

/**
 * λ et μ (en logarithme, pour rester positifs) qui reproduisent au mieux les probabilités
 * du marché. Avec le seul 1N2, deux équations pour deux inconnues : la solution est exacte.
 * Nul si les cotes ne sont pas reproductibles à un point de probabilité près.
 */
export function fitMarketRates(targets: MarketTargets, rho = MARKET_RHO): MarketFit | null {
  if (![targets.home, targets.draw, targets.away].every((p) => p > 0 && p < 1)) return null;
  const startTotal = 2.7;
  let x = clampLog(Math.log(startTotal * (targets.home + targets.draw / 2)));
  let y = clampLog(Math.log(startTotal * (targets.away + targets.draw / 2)));
  let r = residuals(x, y, targets, rho);
  let cost = sumSquares(r);
  let damping = 1e-3;

  for (let iteration = 0; iteration < FIT_MAX_ITERATIONS && cost > 1e-28; iteration++) {
    // Jacobien par différences centrées.
    const rxp = residuals(x + FIT_STEP, y, targets, rho);
    const rxm = residuals(x - FIT_STEP, y, targets, rho);
    const ryp = residuals(x, y + FIT_STEP, targets, rho);
    const rym = residuals(x, y - FIT_STEP, targets, rho);
    let a11 = 0;
    let a12 = 0;
    let a22 = 0;
    let g1 = 0;
    let g2 = 0;
    for (let i = 0; i < r.length; i++) {
      const jx = (rxp[i] - rxm[i]) / (2 * FIT_STEP);
      const jy = (ryp[i] - rym[i]) / (2 * FIT_STEP);
      a11 += jx * jx;
      a12 += jx * jy;
      a22 += jy * jy;
      g1 += jx * r[i];
      g2 += jy * r[i];
    }

    // Pas de Levenberg-Marquardt : amorti tant qu'il n'améliore pas l'ajustement.
    let moved = -1;
    for (let attempt = 0; attempt < 30; attempt++) {
      const b11 = a11 * (1 + damping);
      const b22 = a22 * (1 + damping);
      const det = b11 * b22 - a12 * a12;
      if (!(det > 0)) {
        damping *= 10;
        continue;
      }
      const nx = clampLog(x - (b22 * g1 - a12 * g2) / det);
      const ny = clampLog(y - (b11 * g2 - a12 * g1) / det);
      const nr = residuals(nx, ny, targets, rho);
      const nextCost = sumSquares(nr);
      if (nextCost < cost) {
        moved = Math.abs(nx - x) + Math.abs(ny - y);
        x = nx;
        y = ny;
        r = nr;
        cost = nextCost;
        damping = Math.max(1e-15, damping / 10);
        break;
      }
      damping *= 10;
    }
    if (moved < 1e-13) break;
  }

  const error = Math.sqrt(cost / r.length);
  if (!(error <= FIT_MAX_ERROR)) return null;
  return {
    lambda: Math.exp(x),
    mu: Math.exp(y),
    rho,
    error,
    usesGoals: targets.over25 !== null,
    usesBtts: targets.bttsYes !== null,
  };
}

/** Cotes réelles connues d'un match : 1N2 et marchés principaux, puis cotes complémentaires. */
export function knownOdds(match: FootballMatch): KnownOdds {
  const odds: KnownOdds = {};
  const set = (key: SelectionKey, value: number | null | undefined) => {
    if (value != null && Number.isFinite(value) && value > 1) odds[key] = value;
  };
  set("1", match.odds1);
  set("N", match.oddsN);
  set("2", match.odds2);
  set("over25", match.oddsOver25);
  set("over35", match.oddsOver35);
  set("bttsYes", match.oddsBtts);
  for (const [key, value] of Object.entries(match.extraOdds ?? {})) set(key as SelectionKey, value);
  return odds;
}

export interface MarketAnalysis {
  /** « marche » : probabilités déduites des cotes ; « modele » : de notre modèle, faute de cotes 1N2. */
  source: "marche" | "modele";
  fit: MarketFit | null;
  fullTime: ScoreModel;
  halfTime: ScoreModel;
  selections: SelectionEvaluation[];
}

/**
 * Probabilités de tous les paris d'un match. Les cotes du marché sont la meilleure
 * estimation disponible ; sans 1N2 complet, le modèle indépendant prend le relais.
 */
export function analyzeMarkets(match: FootballMatch, independent: ScoreModel | null): MarketAnalysis | null {
  const odds = knownOdds(match);
  const targets = marketTargets(odds);
  const fit = targets ? fitMarketRates(targets) : null;
  let fullTime: ScoreModel;
  let source: MarketAnalysis["source"];
  if (fit) {
    fullTime = scoreModel(fit.lambda, fit.mu, fit.rho);
    source = "marche";
  } else if (independent) {
    fullTime = independent;
    source = "modele";
  } else {
    return null;
  }
  const halfTime = halfTimeModel(fullTime);
  return { source, fit, fullTime, halfTime, selections: evaluateSelections(selectionProbabilities(fullTime, halfTime), odds) };
}
