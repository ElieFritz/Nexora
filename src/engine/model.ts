import { wins } from "./markets";
import type { Match, Odds } from "./types";

/** Scores de 0 à 10 par équipe : la masse au-delà est négligeable. */
const N = 11;
/** Corrélation Dixon-Coles des petits scores. */
const RHO = -0.05;
/** Total de buts moyen, utilisé seulement si le bookmaker ne cote pas le +/- 2,5. */
const PRIOR_TOTAL = 2.65;

export type ScoreGrid = Float64Array;

/**
 * Retire la marge du bookmaker par la méthode de la puissance : on cherche k tel
 * que Σ (1/cote)^k = 1. Contrairement à la simple division par la somme, elle
 * corrige le biais qui surestime les outsiders.
 */
export function devig(odds: number[]): number[] {
  const q = odds.map((o) => 1 / o);
  let lo = 0.5;
  let hi = 3;
  for (let i = 0; i < 50; i++) {
    const k = (lo + hi) / 2;
    if (q.reduce((s, x) => s + x ** k, 0) > 1) lo = k;
    else hi = k;
  }
  const p = q.map((x) => x ** ((lo + hi) / 2));
  const s = p.reduce((a, b) => a + b, 0);
  return p.map((x) => x / s);
}

function poisson(lambda: number): Float64Array {
  const p = new Float64Array(N);
  p[0] = Math.exp(-lambda);
  for (let k = 1; k < N; k++) p[k] = (p[k - 1] * lambda) / k;
  return p;
}

export function scoreGrid(lambda: number, mu: number, rho = RHO): ScoreGrid {
  const ph = poisson(lambda);
  const pa = poisson(mu);
  const g = new Float64Array(N * N);
  let total = 0;
  for (let h = 0; h < N; h++) {
    for (let a = 0; a < N; a++) {
      let v = ph[h] * pa[a];
      if (h < 2 && a < 2) {
        if (h === 0 && a === 0) v *= 1 - lambda * mu * rho;
        else if (h === 0) v *= 1 + lambda * rho;
        else if (a === 0) v *= 1 + mu * rho;
        else v *= 1 - rho;
      }
      g[h * N + a] = v;
      total += v;
    }
  }
  for (let i = 0; i < g.length; i++) g[i] /= total;
  return g;
}

const winningCells = new Map<string, number[]>();

export function probability(grid: ScoreGrid, market: string): number {
  let cells = winningCells.get(market);
  if (!cells) {
    cells = [];
    for (let i = 0; i < N * N; i++) if (wins(market, Math.floor(i / N), i % N)) cells.push(i);
    winningCells.set(market, cells);
  }
  let p = 0;
  for (const i of cells) p += grid[i];
  return p;
}

interface Target { home: number; draw: number; away: number; over?: number }

function marketTarget(odds: Odds): Target | null {
  if (!(odds["1"] > 1 && odds["X"] > 1 && odds["2"] > 1)) return null;
  const [home, draw, away] = devig([odds["1"], odds["X"], odds["2"]]);
  const over = odds["O2.5"] > 1 && odds["U2.5"] > 1 ? devig([odds["O2.5"], odds["U2.5"]])[0] : undefined;
  return { home, draw, away, over };
}

function summary(g: ScoreGrid) {
  let home = 0, draw = 0, over = 0;
  for (let h = 0; h < N; h++) {
    for (let a = 0; a < N; a++) {
      const v = g[h * N + a];
      if (h > a) home += v;
      else if (h === a) draw += v;
      if (h + a > 2) over += v;
    }
  }
  return { home, draw, away: 1 - home - draw, over };
}

/** Buts attendus de chaque équipe qui reproduisent au mieux les cotes. */
function fitGoals(t: Target): [number, number] {
  const loss = (x: number, y: number) => {
    const s = summary(scoreGrid(Math.exp(x), Math.exp(y)));
    const total = Math.exp(x) + Math.exp(y);
    return (s.home - t.home) ** 2 + (s.away - t.away) ** 2 +
      (t.over === undefined ? 0.02 * (total - PRIOR_TOTAL) ** 2 : 2 * (s.over - t.over) ** 2);
  };
  // Recherche par motif le long du total et de l'écart de buts.
  let x = Math.log(PRIOR_TOTAL / 2);
  let y = x;
  let best = loss(x, y);
  for (let step = 0.4; step > 0.002; ) {
    let moved = false;
    for (const [dx, dy] of [[1, -1], [-1, 1], [1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = Math.min(1.9, Math.max(-3, x + dx * step));
      const ny = Math.min(1.9, Math.max(-3, y + dy * step));
      const l = loss(nx, ny);
      if (l < best) { best = l; x = nx; y = ny; moved = true; break; }
    }
    if (!moved) step /= 2;
  }
  return [Math.exp(x), Math.exp(y)];
}

/** Recale la grille pour qu'elle redonne exactement les probabilités du marché. */
function reconcile(g: ScoreGrid, t: Target): ScoreGrid {
  for (let it = 0; it < 12; it++) {
    const s = summary(g);
    const fh = t.home / s.home, fd = t.draw / s.draw, fa = t.away / s.away;
    for (let h = 0; h < N; h++)
      for (let a = 0; a < N; a++) g[h * N + a] *= h > a ? fh : h === a ? fd : fa;
    if (t.over === undefined) break;
    const over = summary(g).over;
    const fo = t.over / over, fu = (1 - t.over) / (1 - over);
    for (let h = 0; h < N; h++) for (let a = 0; a < N; a++) g[h * N + a] *= h + a > 2 ? fo : fu;
  }
  return g;
}

export interface Forecast { grid: ScoreGrid; goals: [number, number] }

/**
 * Prévision d'un match, ou null si le bookmaker ne le cote pas : sans cote réelle
 * il n'y a pas d'information, donc pas de prévision.
 */
export function forecast(match: Match): Forecast | null {
  const t = marketTarget(match.odds);
  if (!t) return null;
  const [lambda, mu] = fitGoals(t);
  if (match.status === "live" && match.score && match.elapsed !== undefined) {
    // En direct : on ne simule que les buts restants, ajoutés au score actuel.
    const left = Math.max(0.01, (95 - match.elapsed) / 95);
    const rest = scoreGrid(lambda * left, mu * left, 0);
    const grid = new Float64Array(N * N);
    const [sh, sa] = match.score;
    for (let h = 0; h < N; h++)
      for (let a = 0; a < N; a++)
        grid[Math.min(N - 1, h + sh) * N + Math.min(N - 1, a + sa)] += rest[h * N + a];
    return { grid, goals: [lambda, mu] };
  }
  return { grid: reconcile(scoreGrid(lambda, mu), t), goals: [lambda, mu] };
}

export function topScores(grid: ScoreGrid, count: number): Array<{ score: [number, number]; prob: number }> {
  return Array.from(grid, (prob, i) => ({ score: [Math.floor(i / N), i % N] as [number, number], prob }))
    .sort((a, b) => b.prob - a.prob)
    .slice(0, count);
}
