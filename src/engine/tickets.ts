import { MARKETS, type MarketGroup } from "./markets";
import { forecast, probability } from "./model";
import type { Leg, Match, Odds, Pick } from "./types";

export type TicketStyle = "all" | MarketGroup;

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

export type Pool = Array<Array<{ leg: Leg; lp: number; lo: number }>>;

/** Regroupe les pronostics par match. `minProb` = fiabilité minimale par sélection. */
export function buildPool(picks: Leg[], style: TicketStyle, minProb = 0): Pool {
  const byMatch = new Map<string, Pool[number]>();
  for (const leg of picks) {
    if (leg.prob < minProb || (style !== "all" && groupOf.get(leg.market) !== style)) continue;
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
 */
export function buildTicket(pool: Pool, size: number, targetOdds: number): Ticket | null {
  if (pool.length < size || size < 1) return null;
  const target = Math.log(targetOdds);

  const solve = (w: number) => {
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
export function bestSize(pool: Pool, targetOdds: number, max = 20): Ticket | null {
  let best: Ticket | null = null;
  for (const n of [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20]) {
    if (n > max) break;
    const t = buildTicket(pool, n, targetOdds);
    if (t && (!best || t.prob > best.prob)) best = t;
  }
  return best;
}

/** `count` tickets sans aucun match en commun. */
export function buildSeries(pool: Pool, size: number, targetOdds: number, count: number): Ticket[] {
  const out: Ticket[] = [];
  let left = pool;
  for (let i = 0; i < count; i++) {
    const t = buildTicket(left, size, targetOdds);
    if (!t) break;
    out.push(t);
    const used = new Set(t.legs.map((l) => l.matchId));
    left = left.filter((row) => !used.has(row[0].leg.matchId));
  }
  return out;
}
