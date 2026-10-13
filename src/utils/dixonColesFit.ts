/**
 * Ajustement du modèle de Dixon & Coles (1997) par maximum de vraisemblance pondéré.
 *
 *   λ = C · H · A[domicile] · B[extérieur]     (buts attendus à domicile)
 *   μ = C · A[extérieur] · B[domicile]         (buts attendus à l'extérieur)
 *
 * A = force offensive, B = faiblesse défensive, H = avantage du terrain, C = taux de base.
 * Chaque match pèse exp(−ξ · âge en jours), comme dans l'article original.
 * Un a priori Gamma de mode 1 et de force κ sur A et B rapproche de la moyenne les
 * équipes qui ont peu joué et rend le modèle identifiable.
 *
 * Optimisation par montée par blocs : à paramètres des autres blocs fixés, chaque bloc
 * (attaques, défenses, H, C) a un maximum en forme fermée. La vraisemblance pénalisée est
 * concave en log-paramètres, donc la méthode converge vers l'optimum global. Un recalage
 * d'échelle exact après chaque passe supprime la direction lente A·s, B·t, C/(s·t).
 * Coût O(N) par itération pour N matchs.
 *
 * ρ est ensuite estimé seul, par bisection sur la dérivée de sa log-vraisemblance concave,
 * λ et μ étant fixés. L'effet de ρ sur les autres paramètres est du second ordre.
 *
 * Cette logique est dupliquée à l'identique dans `app.py`, et la parité est testée.
 */

export interface HistoricalResult {
  home: string;
  away: string;
  homeGoals: number;
  awayGoals: number;
  /** Date du match en millisecondes depuis l'époque Unix. */
  timestamp: number;
}

export interface DixonColesFit {
  teams: string[];
  attack: number[];
  defence: number[];
  homeAdvantage: number;
  baseRate: number;
  rho: number;
  /** Somme des poids temporels des matchs de chaque équipe. */
  effectiveMatches: number[];
  matchCount: number;
  iterations: number;
  converged: boolean;
}

export interface FitOptions {
  /** Décroissance temporelle par jour. */
  xiPerDay?: number;
  /** Date de référence en ms ; par défaut le match le plus récent. */
  referenceTime?: number;
  /** Force κ de l'a priori, en buts équivalents. */
  priorStrength?: number;
  maxIterations?: number;
  tolerance?: number;
}

/** ξ = 0,0065 par demi-semaine dans Dixon & Coles (1997), soit environ 0,0019 par jour. */
export const DEFAULT_XI_PER_DAY = 0.0019;
export const DEFAULT_PRIOR_STRENGTH = 2;
/** En dessous de ce nombre de matchs pondérés, une équipe n'est pas prédite. */
export const MIN_EFFECTIVE_MATCHES = 3;
const DAY_MS = 86_400_000;

function isUsable(result: HistoricalResult): boolean {
  return (
    result.home !== result.away &&
    Number.isFinite(result.homeGoals) && result.homeGoals >= 0 &&
    Number.isFinite(result.awayGoals) && result.awayGoals >= 0 &&
    Number.isFinite(result.timestamp)
  );
}

export function fitDixonColes(results: HistoricalResult[], options: FitOptions = {}): DixonColesFit {
  const xi = options.xiPerDay ?? DEFAULT_XI_PER_DAY;
  const kappa = options.priorStrength ?? DEFAULT_PRIOR_STRENGTH;
  const maxIterations = options.maxIterations ?? 1000;
  const tolerance = options.tolerance ?? 1e-10;

  const data = results.filter(isUsable);
  if (data.length === 0) throw new Error("Aucun résultat exploitable pour l'ajustement Dixon-Coles");

  const teams = [...new Set(data.flatMap((r) => [r.home, r.away]))].sort();
  const teamIndex = new Map(teams.map((team, i) => [team, i]));
  const n = data.length;
  const t = teams.length;

  let reference = options.referenceTime ?? -Infinity;
  if (options.referenceTime === undefined) for (const r of data) reference = Math.max(reference, r.timestamp);

  const hi = new Int32Array(n);
  const ai = new Int32Array(n);
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const w = new Float64Array(n);
  const scored = new Float64Array(t);
  const conceded = new Float64Array(t);
  const effective = new Float64Array(t);
  let homeGoals = 0;
  let allGoals = 0;
  let totalWeight = 0;

  for (let k = 0; k < n; k++) {
    const r = data[k];
    const h = teamIndex.get(r.home) as number;
    const a = teamIndex.get(r.away) as number;
    const weight = Math.exp(-xi * Math.max(0, (reference - r.timestamp) / DAY_MS));
    hi[k] = h;
    ai[k] = a;
    x[k] = r.homeGoals;
    y[k] = r.awayGoals;
    w[k] = weight;
    scored[h] += weight * r.homeGoals;
    scored[a] += weight * r.awayGoals;
    conceded[h] += weight * r.awayGoals;
    conceded[a] += weight * r.homeGoals;
    effective[h] += weight;
    effective[a] += weight;
    homeGoals += weight * r.homeGoals;
    allGoals += weight * (r.homeGoals + r.awayGoals);
    totalWeight += weight;
  }

  const attack = new Float64Array(t).fill(1);
  const defence = new Float64Array(t).fill(1);
  const expected = new Float64Array(t);
  let home = 1;
  let base = Math.max(1e-6, allGoals / (2 * totalWeight));
  let iterations = 0;
  let converged = false;

  const previousAttack = new Float64Array(t);
  const previousDefence = new Float64Array(t);

  while (iterations < maxIterations) {
    iterations++;
    previousAttack.set(attack);
    previousDefence.set(defence);
    const previousHome = home;
    const previousBase = base;

    // Bloc attaques : A_i = (buts marqués + κ) / (buts attendus à A_i = 1 + κ).
    expected.fill(0);
    for (let k = 0; k < n; k++) {
      expected[hi[k]] += w[k] * base * home * defence[ai[k]];
      expected[ai[k]] += w[k] * base * defence[hi[k]];
    }
    for (let i = 0; i < t; i++) attack[i] = (scored[i] + kappa) / (expected[i] + kappa);

    // Bloc défenses : B_j = (buts encaissés + κ) / (buts attendus à B_j = 1 + κ).
    expected.fill(0);
    for (let k = 0; k < n; k++) {
      expected[hi[k]] += w[k] * base * attack[ai[k]];
      expected[ai[k]] += w[k] * base * home * attack[hi[k]];
    }
    for (let j = 0; j < t; j++) defence[j] = (conceded[j] + kappa) / (expected[j] + kappa);

    // Avantage du terrain.
    let denominator = 0;
    for (let k = 0; k < n; k++) denominator += w[k] * base * attack[hi[k]] * defence[ai[k]];
    if (denominator > 0 && homeGoals > 0) home = homeGoals / denominator;

    // Taux de base.
    denominator = 0;
    for (let k = 0; k < n; k++) {
      denominator += w[k] * (home * attack[hi[k]] * defence[ai[k]] + attack[ai[k]] * defence[hi[k]]);
    }
    if (denominator > 0 && allGoals > 0) base = allGoals / denominator;

    // Recalage d'échelle exact : λ et μ inchangés, a priori maximisé (moyennes de A et B = 1).
    let sumAttack = 0;
    let sumDefence = 0;
    for (let i = 0; i < t; i++) {
      sumAttack += attack[i];
      sumDefence += defence[i];
    }
    const s = t / sumAttack;
    const u = t / sumDefence;
    for (let i = 0; i < t; i++) {
      attack[i] *= s;
      defence[i] *= u;
    }
    base /= s * u;

    let change = Math.max(Math.abs(home - previousHome) / previousHome, Math.abs(base - previousBase) / previousBase);
    for (let i = 0; i < t; i++) {
      change = Math.max(
        change,
        Math.abs(attack[i] - previousAttack[i]) / previousAttack[i],
        Math.abs(defence[i] - previousDefence[i]) / previousDefence[i],
      );
    }
    if (change < tolerance) {
      converged = true;
      break;
    }
  }

  const rho = estimateRho(hi, ai, x, y, w, attack, defence, home, base);

  return {
    teams,
    attack: Array.from(attack),
    defence: Array.from(defence),
    homeAdvantage: home,
    baseRate: base,
    rho,
    effectiveMatches: Array.from(effective),
    matchCount: n,
    iterations,
    converged,
  };
}

function estimateRho(
  hi: Int32Array, ai: Int32Array, x: Float64Array, y: Float64Array, w: Float64Array,
  attack: Float64Array, defence: Float64Array, home: number, base: number,
): number {
  let low = -Infinity;
  let high = 1;
  const lowScores: Array<[number, number, number, number, number]> = [];
  for (let k = 0; k < x.length; k++) {
    const lambda = base * home * attack[hi[k]] * defence[ai[k]];
    const mu = base * attack[ai[k]] * defence[hi[k]];
    low = Math.max(low, -1 / lambda, -1 / mu);
    high = Math.min(high, 1 / (lambda * mu));
    if (x[k] < 2 && y[k] < 2) lowScores.push([x[k], y[k], lambda, mu, w[k]]);
  }

  // Dérivée de Σ w·log τ(ρ), strictement décroissante car chaque log τ est concave.
  const slope = (rho: number): number => {
    let g = 0;
    for (const [gx, gy, lambda, mu, weight] of lowScores) {
      if (gx === 0 && gy === 0) g += (weight * -lambda * mu) / (1 - lambda * mu * rho);
      else if (gx === 0) g += (weight * lambda) / (1 + lambda * rho);
      else if (gy === 0) g += (weight * mu) / (1 + mu * rho);
      else g += -weight / (1 - rho);
    }
    return g;
  };

  let lo = low + 1e-9;
  let hiBound = high - 1e-9;
  if (!(lo < hiBound) || lowScores.length === 0) return 0;
  if (slope(lo) <= 0) return lo;
  if (slope(hiBound) >= 0) return hiBound;
  for (let iter = 0; iter < 200 && hiBound - lo > 1e-13; iter++) {
    const mid = (lo + hiBound) / 2;
    if (slope(mid) > 0) lo = mid;
    else hiBound = mid;
  }
  return (lo + hiBound) / 2;
}

/** Buts attendus d'une affiche, ou `null` si l'une des équipes a trop peu d'historique. */
export function predictRates(
  fit: DixonColesFit,
  homeTeam: string,
  awayTeam: string,
  minEffectiveMatches = MIN_EFFECTIVE_MATCHES,
): { lambda: number; mu: number; rho: number } | null {
  const i = fit.teams.indexOf(homeTeam);
  const j = fit.teams.indexOf(awayTeam);
  if (i < 0 || j < 0) return null;
  if (fit.effectiveMatches[i] < minEffectiveMatches || fit.effectiveMatches[j] < minEffectiveMatches) return null;
  return {
    lambda: fit.baseRate * fit.homeAdvantage * fit.attack[i] * fit.defence[j],
    mu: fit.baseRate * fit.attack[j] * fit.defence[i],
    rho: fit.rho,
  };
}
