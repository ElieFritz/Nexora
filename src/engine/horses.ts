/**
 * Ordre d'arrivée d'une course (Plackett-Luce, exposants de Henery/Benter).
 *
 * La cote est la seule source de force : elle contient déjà la musique et la
 * réduction kilométrique, les rajouter compterait deux fois la même information.
 */
export interface Runner { num: number; name: string; odds: number }

export interface Combo { nums: number[]; ordered: number; any: number }

const THETA = [1, 0.81, 0.65, 0.52, 0.42];

export function strengths(runners: Runner[]): number[] {
  const q = runners.map((r) => 1 / Math.max(1.01, r.odds));
  const s = q.reduce((a, b) => a + b, 0);
  return q.map((x) => x / s);
}

/** Probabilité exacte de chaque combinaison des `size` premiers, et de finir dans les trois premiers. */
export function analyzeRace(runners: Runner[], size: 3 | 4 | 5) {
  const n = runners.length;
  const s = strengths(runners);
  const pow = THETA.map((t) => s.map((x) => x ** t));
  const sums = pow.map((row) => row.reduce((a, b) => a + b, 0));
  const top3 = new Array<number>(n).fill(0);
  const combos = new Map<number, { nums: number[]; best: number; any: number }>();
  const path: number[] = [];

  const walk = (rank: number, mask: number, p: number) => {
    if (rank === 3) for (const i of path) top3[i] += p;
    if (rank === size) {
      const c = combos.get(mask);
      if (!c) combos.set(mask, { nums: [...path], best: p, any: p });
      else {
        c.any += p;
        if (p > c.best) { c.best = p; c.nums = [...path]; }
      }
      return;
    }
    let left = sums[rank];
    for (const i of path) left -= pow[rank][i];
    for (let i = 0; i < n; i++) {
      if (mask & (1 << i)) continue;
      path.push(i);
      walk(rank + 1, mask | (1 << i), (p * pow[rank][i]) / left);
      path.pop();
    }
  };
  if (n > size) walk(0, 0, 1);

  return {
    win: s,
    top3,
    combos: [...combos.values()]
      .sort((a, b) => b.any - a.any)
      .slice(0, 5)
      .map((c): Combo => ({ nums: c.nums.map((i) => runners[i].num), ordered: c.best, any: c.any })),
  };
}
