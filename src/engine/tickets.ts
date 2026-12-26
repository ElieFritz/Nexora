import { MARKETS, type MarketGroup } from "./markets";
import { forecast, probability } from "./model";
import type { Leg, Match, Odds, Pick } from "./types";

/** `mixed` : scores exacts et matchs nuls dans un même ticket. */
export type TicketStyle = "all" | MarketGroup | "mixed";

/**
 * Marge appliquée quand la cote n'est pas publiée : cote ≈ 1 / p^k, l'inverse de
 * `devig`. Environ 5 % à pile ou face, moins sur un favori, plus sur un score exact.
 */
const MARGIN: Record<MarketGroup, number> = { result: 0.93, goals: 0.93, score: 0.9 };
const MIN_ODDS = 1.02;
const MIN_PROB = 0.02;

const DOUBLE_CHANCE: Record<string, [string, string]> = { "1X": ["1", "X"], X2: ["X", "2"], "12": ["1", "2"] };

function price(market: string, group: MarketGroup, prob: number, odds: Odds): Omit<Pick, "market" | "prob"> {
  if (odds[market] > 1) return { odds: odds[market], estimated: false };
  // Double chance : répartir la mise sur les deux issues donne exactement cette cote.
  const pair = DOUBLE_CHANCE[market];
  if (pair) return { odds: 1 / (1 / odds[pair[0]] + 1 / odds[pair[1]]), estimated: true };
  return { odds: prob ** -MARGIN[group], estimated: true };
}

/** Tous les pronostics jouables d'un match à venir. */
export function picksFor(match: Match): Leg[] {
  if (match.status !== "scheduled") return [];
  const f = forecast(match);
  if (!f) return [];
  const legs: Leg[] = [];
  for (const group of Object.keys(MARKETS) as MarketGroup[]) {
    for (const market of MARKETS[group]) {
      const modelled = probability(f.grid, market);
      const p = price(market, group, modelled, match.odds);
      // Si le modèle est plus optimiste que la cote publiée, c'est presque toujours lui
      // qui se trompe : on ne promet jamais mieux que ce que paie le bookmaker.
      const prob = Math.min(modelled, 1 / p.odds);
      if (prob < MIN_PROB) continue;
      if (p.odds < MIN_ODDS) continue;
      legs.push({
        matchId: match.id, home: match.home, away: match.away, league: match.league,
        kickoff: match.kickoff, market, prob, odds: Math.floor(p.odds * 100) / 100, estimated: p.estimated,
      });
    }
  }
  return legs.filter((l) => l.odds >= MIN_ODDS);
}

export interface Ticket {
  legs: Leg[];
  odds: number;
  /** Probabilité que tout le ticket passe (matchs indépendants). */
  prob: number;
}

export function summarize(legs: Leg[]): Ticket {
  return {
    legs,
    odds: legs.reduce((x, l) => x * l.odds, 1),
    prob: legs.reduce((x, l) => x * l.prob, 1),
  };
}

const groupOf = new Map<string, MarketGroup>(
  (Object.keys(MARKETS) as MarketGroup[]).flatMap((g) => MARKETS[g].map((m) => [m, g] as const)),
);

type Candidate = { leg: Leg; lp: number; lo: number };
export type Pool = Candidate[][];

const fits = (market: string, style: TicketStyle) =>
  style === "all" || (style === "mixed" ? market === "X" || groupOf.get(market) === "score" : groupOf.get(market) === style);
const isScore = (c: Candidate) => c.leg.market[0] === "S";

/**
 * Choisit `scores` scores exacts et `draws` nuls dans des matchs différents pour
 * maximiser la valeur totale (programmation dynamique, exacte).
 */
function assign(pool: Pool, scores: number, draws: number, value: (c: Candidate) => number): Candidate[] | null {
  const width = draws + 1;
  const best = new Float64Array((scores + 1) * width).fill(-Infinity);
  best[0] = 0;
  const tops = pool.map((row) => {
    let score: Candidate | undefined, draw: Candidate | undefined;
    for (const c of row) {
      if (!isScore(c)) draw = c;
      else if (!score || value(c) > value(score)) score = c;
    }
    return { score, draw };
  });
  // 0 = match laissé de côté, 1 = score exact, 2 = nul
  const choice = tops.map(({ score, draw }) => {
    const vs = score ? value(score) : -Infinity, vd = draw ? value(draw) : -Infinity;
    const taken = new Uint8Array(best.length);
    for (let s = scores; s >= 0; s--) {
      for (let d = draws; d >= 0; d--) {
        const i = s * width + d;
        const viaScore = s ? best[i - width] + vs : -Infinity;
        const viaDraw = d ? best[i - 1] + vd : -Infinity;
        if (viaScore > best[i]) { best[i] = viaScore; taken[i] = 1; }
        if (viaDraw > best[i]) { best[i] = viaDraw; taken[i] = 2; }
      }
    }
    return taken;
  });
  let i = best.length - 1;
  if (best[i] === -Infinity) return null;
  const chosen: Candidate[] = [];
  for (let m = pool.length - 1; m >= 0; m--) {
    if (choice[m][i] === 1) { chosen.push(tops[m].score!); i -= width; }
    else if (choice[m][i] === 2) { chosen.push(tops[m].draw!); i -= 1; }
  }
  return chosen;
}

/** Regroupe les pronostics par match. `minProb` = fiabilité minimale par sélection. */
export function buildPool(picks: Leg[], style: TicketStyle, minProb = 0): Pool {
  const byMatch = new Map<string, Pool[number]>();
  for (const leg of picks) {
    if (leg.prob < minProb || !fits(leg.market, style)) continue;
    const row = byMatch.get(leg.matchId) ?? [];
    row.push({ leg, lp: Math.log(leg.prob), lo: Math.log(leg.odds) });
    byMatch.set(leg.matchId, row);
  }
  return [...byMatch.values()];
}

/**
 * Le ticket de `size` matchs le plus probable dont la cote atteint `targetOdds`.
 *
 * On maximise Σ log p sous la contrainte Σ log cote ≥ log(cible). Pour un poids w
 * donné, chaque match choisit son meilleur pronostic selon log p + w·log cote et on
 * garde les `size` meilleurs ; une dichotomie trouve le plus petit w qui atteint la
 * cible. Un seul pronostic par match : deux paris du même match sont corrélés.
 *
 * `mixed` impose une moitié de scores exacts (arrondie en dessous), le reste en nuls.
 */
export function buildTicket(pool: Pool, size: number, targetOdds: number, mixed = false): Ticket | null {
  if (pool.length < size || size < (mixed ? 2 : 1)) return null;
  const scores = Math.floor(size / 2);
  if (mixed && !assign(pool, scores, size - scores, (c) => c.lp)) return null;
  const target = Math.log(targetOdds);

  const solve = (w: number) => {
    if (mixed) {
      const chosen = assign(pool, scores, size - scores, (c) => c.lp + w * c.lo)!;
      return { chosen, lo: chosen.reduce((s, c) => s + c.lo, 0) };
    }
    const best = pool.map((row) => {
      let top = row[0];
      let score = -Infinity;
      for (const c of row) {
        const s = c.lp + w * c.lo;
        if (s > score) { score = s; top = c; }
      }
      return { c: top, score };
    });
    best.sort((a, b) => b.score - a.score);
    const chosen = best.slice(0, size).map((b) => b.c);
    return { chosen, lo: chosen.reduce((s, c) => s + c.lo, 0) };
  };

  let hi = 1;
  let found = solve(hi);
  while (found.lo < target && hi < 1000) { hi *= 2; found = solve(hi); }
  if (found.lo < target) return null;
  let lo = 0;
  const zero = solve(0);
  if (zero.lo >= target) found = zero;
  else {
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      const r = solve(mid);
      if (r.lo >= target) { hi = mid; found = r; } else lo = mid;
    }
    // Rendre le surplus de cote : remplacer une sélection par une plus sûre du même match.
    const rows = new Map(pool.map((r) => [r[0].leg.matchId, r]));
    let slack = found.lo - target;
    const chosen = [...found.chosen];
    for (;;) {
      let gain = 1e-9, at = -1, swap = chosen[0];
      chosen.forEach((c, i) => {
        for (const alt of rows.get(c.leg.matchId)!) {
          if (mixed && isScore(alt) !== isScore(c)) continue;
          if (c.lo - alt.lo <= slack && alt.lp - c.lp > gain) { gain = alt.lp - c.lp; at = i; swap = alt; }
        }
      });
      if (at < 0) break;
      slack -= chosen[at].lo - swap.lo;
      chosen[at] = swap;
    }
    found = { chosen, lo: target + slack };
  }
  return summarize(found.chosen.map((c) => c.leg).sort((a, b) => b.prob - a.prob));
}

/** Le nombre de matchs qui donne le plus de chances d'atteindre la même cote. */
export function bestSize(pool: Pool, targetOdds: number, max = 20, mixed = false): Ticket | null {
  let best: Ticket | null = null;
  for (const n of [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20]) {
    if (n > max) break;
    const t = buildTicket(pool, n, targetOdds, mixed);
    if (t && (!best || t.prob > best.prob)) best = t;
  }
  return best;
}

/** `count` tickets sans aucun match en commun. */
export function buildSeries(pool: Pool, size: number, targetOdds: number, count: number, mixed = false): Ticket[] {
  const out: Ticket[] = [];
  let left = pool;
  for (let i = 0; i < count; i++) {
    const t = buildTicket(left, size, targetOdds, mixed);
    if (!t) break;
    out.push(t);
    const used = new Set(t.legs.map((l) => l.matchId));
    left = left.filter((row) => !used.has(row[0].leg.matchId));
  }
  return out;
}
