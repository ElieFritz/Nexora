import type { MarketProbabilities, ScoreModel } from "../types";

/** Taille de l'inspecteur de matrice affiché dans l'interface. */
export const DISPLAY_GRID = 8;
/** Masse de probabilité tolérée hors grille, pour chaque équipe. */
export const TAIL_EPSILON = 1e-12;
/** Garde-fou : une grille plus grande n'a aucun sens pour le football. */
const MAX_GRID = 64;
/** Bornes de λ et μ acceptées par le moteur. */
export const MIN_RATE = 0.05;
export const MAX_RATE = 10;

export function clampRate(rate: number): number {
  if (!Number.isFinite(rate)) return MIN_RATE;
  return Math.min(MAX_RATE, Math.max(MIN_RATE, rate));
}

/** Loi de Poisson P(X = k) pour k = 0..n−1, par récurrence p(k) = p(k−1)·λ/k. Coût O(n). */
export function poissonVector(lambda: number, n: number): Float64Array {
  const p = new Float64Array(n);
  p[0] = Math.exp(-lambda);
  for (let k = 1; k < n; k++) p[k] = (p[k - 1] * lambda) / k;
  return p;
}

/** Plus petite taille n telle que P(X ≥ n) < ε. */
export function gridSizeFor(lambda: number, epsilon = TAIL_EPSILON): number {
  let p = Math.exp(-lambda);
  let cdf = p;
  let k = 0;
  while (1 - cdf >= epsilon && k < MAX_GRID - 1) {
    k++;
    p = (p * lambda) / k;
    cdf += p;
  }
  return k + 1;
}

/** Intervalle de ρ qui garde les quatre facteurs τ de Dixon-Coles positifs. */
export function rhoBounds(lambda: number, mu: number): [number, number] {
  return [Math.max(-1 / lambda, -1 / mu), Math.min(1 / (lambda * mu), 1)];
}

/**
 * Loi jointe des scores de Dixon & Coles (1997) et marchés dérivés.
 *
 * La correction τ ne touche que les scores 0-0, 0-1, 1-0 et 1-1, et la somme de ses
 * effets est nulle : la masse totale reste exactement 1 sur une grille infinie. La
 * grille est donc dimensionnée pour que la masse hors grille soit négligeable, et
 * aucune renormalisation n'est appliquée. Coût O(n²) avec n ≈ λ + 7√λ + 10.
 */
export function scoreModel(lambdaIn: number, muIn: number, rhoIn: number): ScoreModel {
  const lambda = clampRate(lambdaIn);
  const mu = clampRate(muIn);
  const [rhoLow, rhoHigh] = rhoBounds(lambda, mu);
  const rho = Math.min(rhoHigh, Math.max(rhoLow, Number.isFinite(rhoIn) ? rhoIn : 0));

  const n = Math.max(DISPLAY_GRID, gridSizeFor(lambda), gridSizeFor(mu));
  const px = poissonVector(lambda, n);
  const py = poissonVector(mu, n);
  const tau00 = 1 - lambda * mu * rho;
  const tau01 = 1 + lambda * rho;
  const tau10 = 1 + mu * rho;
  const tau11 = 1 - rho;

  let home = 0, draw = 0, away = 0;
  let over15 = 0, over25 = 0, over35 = 0, bttsYes = 0;
  let homeMinus1 = 0, homeMinus2 = 0, awayMinus1 = 0, awayMinus2 = 0;
  let total = 0;
  const displayMatrix: number[][] = [];

  for (let x = 0; x < n; x++) {
    const row: number[] | null = x < DISPLAY_GRID ? new Array<number>(DISPLAY_GRID) : null;
    const pxx = px[x];
    for (let y = 0; y < n; y++) {
      let p = pxx * py[y];
      if (x < 2 && y < 2) p *= x === 0 ? (y === 0 ? tau00 : tau01) : y === 0 ? tau10 : tau11;
      total += p;

      const diff = x - y;
      if (diff > 0) {
        home += p;
        if (diff >= 2) {
          homeMinus1 += p;
          if (diff >= 3) homeMinus2 += p;
        }
      } else if (diff === 0) {
        draw += p;
      } else {
        away += p;
        if (diff <= -2) {
          awayMinus1 += p;
          if (diff <= -3) awayMinus2 += p;
        }
      }

      const goals = x + y;
      if (goals >= 2) {
        over15 += p;
        if (goals >= 3) {
          over25 += p;
          if (goals >= 4) over35 += p;
        }
      }
      if (x > 0 && y > 0) bttsYes += p;
      if (row !== null && y < DISPLAY_GRID) row[y] = p;
    }
    if (row !== null) displayMatrix.push(row);
  }

  const markets: MarketProbabilities = {
    home, draw, away, over15, over25, over35, bttsYes,
    homeMinus1, homeMinus2, awayMinus1, awayMinus2,
  };
  return { lambda, mu, rho, gridSize: n, tailMass: Math.max(0, 1 - total), displayMatrix, markets };
}
