import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createRng } from "../src/utils/random";
import type { HistoricalResult } from "../src/utils/dixonColesFit";

const here = dirname(fileURLToPath(import.meta.url));

export function readFixture<T>(name: string): T {
  return JSON.parse(readFileSync(join(here, "fixtures", name), "utf8")) as T;
}

/** Tirage de Poisson par la méthode de Knuth, suffisant pour λ < 10. */
export function poissonSample(rng: () => number, lambda: number): number {
  const limit = Math.exp(-lambda);
  let k = 0;
  let p = rng();
  while (p > limit) {
    k++;
    p *= rng();
  }
  return k;
}

export interface SyntheticLeague {
  results: HistoricalResult[];
  attack: number[];
  defence: number[];
  homeAdvantage: number;
  baseRate: number;
  teams: string[];
}

/** Championnat synthétique aller-retour à paramètres connus, sans dépendance Dixon-Coles. */
export function syntheticLeague(seed: number, numTeams = 20, homeAdvantage = 1.3, baseRate = 1.2): SyntheticLeague {
  const rng = createRng(seed);
  const gaussian = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
  const teams = Array.from({ length: numTeams }, (_, i) => `Equipe ${String(i + 1).padStart(2, "0")}`);
  const attack = teams.map(() => Math.exp(0.25 * gaussian()));
  const defence = teams.map(() => Math.exp(0.2 * gaussian()));
  const meanA = attack.reduce((a, b) => a + b, 0) / numTeams;
  const meanB = defence.reduce((a, b) => a + b, 0) / numTeams;
  for (let i = 0; i < numTeams; i++) {
    attack[i] /= meanA;
    defence[i] /= meanB;
  }
  const results: HistoricalResult[] = [];
  const start = Date.UTC(2025, 7, 1);
  let day = 0;
  for (let h = 0; h < numTeams; h++) {
    for (let a = 0; a < numTeams; a++) {
      if (h === a) continue;
      const lambda = baseRate * homeAdvantage * attack[h] * defence[a];
      const mu = baseRate * attack[a] * defence[h];
      results.push({
        home: teams[h],
        away: teams[a],
        homeGoals: poissonSample(rng, lambda),
        awayGoals: poissonSample(rng, mu),
        timestamp: start + (day++ % 280) * 86_400_000,
      });
    }
  }
  return { results, attack, defence, homeAdvantage, baseRate, teams };
}

/** Tirage d'un score selon la loi Dixon-Coles exacte, par inversion de la fonction de répartition. */
export function sampleDixonColes(rng: () => number, lambda: number, mu: number, rho: number): [number, number] {
  const n = 40;
  const px = [Math.exp(-lambda)];
  const py = [Math.exp(-mu)];
  for (let k = 1; k < n; k++) {
    px.push((px[k - 1] * lambda) / k);
    py.push((py[k - 1] * mu) / k);
  }
  const u = rng();
  let cumulative = 0;
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) {
      let p = px[x] * py[y];
      if (x === 0 && y === 0) p *= 1 - lambda * mu * rho;
      else if (x === 0 && y === 1) p *= 1 + lambda * rho;
      else if (x === 1 && y === 0) p *= 1 + mu * rho;
      else if (x === 1 && y === 1) p *= 1 - rho;
      cumulative += p;
      if (u <= cumulative) return [x, y];
    }
  }
  return [n - 1, n - 1];
}

export function correlation(a: number[], b: number[]): number {
  const n = a.length;
  const ma = a.reduce((s, v) => s + v, 0) / n;
  const mb = b.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return num / Math.sqrt(da * db);
}
