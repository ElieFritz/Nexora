/**
 * Banc d'essai : rejoue les saisons passées avec les cotes d'avant-match et compare
 * les probabilités annoncées aux scores réels.
 *
 *   npm run backtest
 *
 * Le moteur n'a aucun paramètre appris sur ces matchs : tout est hors échantillon.
 */
import fs from "node:fs";
import path from "node:path";
import { DIVISIONS, kickoffUtc, parseCsv, readOdds, toMatch, type Row } from "../server/footballData";
import { forecast, probability } from "../src/engine/model";
import { wins } from "../src/engine/markets";
import { buildPool, buildSeries, buildTicket, picksFor, type TicketStyle } from "../src/engine/tickets";
import type { Leg, Match } from "../src/engine/types";
import { legacyGrid } from "./legacy";

const SEASONS = ["1920", "2021", "2122", "2223", "2324", "2425", "2526"];
const CACHE = path.join(process.cwd(), ".cache", "football-data");

async function load(season: string, div: string): Promise<Row[]> {
  const file = path.join(CACHE, `${season}-${div}.csv`);
  if (!fs.existsSync(file)) {
    const res = await fetch(`https://www.football-data.co.uk/mmz4281/${season}/${div}.csv`);
    if (!res.ok) { console.warn(`absent : ${season}/${div} (${res.status})`); return []; }
    fs.mkdirSync(CACHE, { recursive: true });
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  return parseCsv(fs.readFileSync(file, "latin1"));
}

interface Played { match: Match; score: [number, number]; day: string }
const games: Played[] = [];
const files = SEASONS.flatMap((s) => Object.keys(DIVISIONS).map((d) => [s, d] as const));
// Téléchargements par six, puis lecture depuis le cache.
await Promise.all(Array.from({ length: 6 }, async (_, w) => {
  for (let i = w; i < files.length; i += 6) await load(...files[i]);
}));
for (const season of SEASONS) {
  for (const div of Object.keys(DIVISIONS)) {
    for (const row of await load(season, div)) {
      const match = toMatch({ ...row, Div: div });
      if (!match || !row.FTHG || !row.FTAG || !readOdds(row)["1"]) continue;
      games.push({ match, score: [Number(row.FTHG), Number(row.FTAG)], day: kickoffUtc(row.Date)!.slice(0, 10) });
    }
  }
}
if (!games.length) throw new Error("Aucun match chargé : football-data.co.uk est-il accessible ?");
const result = new Map(games.map((g) => [g.match.id, g.score]));
const won = (l: Leg) => wins(l.market, ...result.get(l.matchId)!);
const round = (x: number, d = 4) => Number(x.toFixed(d));

// 1. Calibration et précision, ancien moteur contre nouveau, sur les mêmes marchés.
const AUDITED = ["1", "X", "2", "1X", "X2", "O1.5", "O2.5", "U2.5", "O3.5", "U4.5", "BTTS", "NOBTTS"];
const BANDS = [0.5, 0.6, 0.7, 0.8, 0.9, 1.0001];
type Tally = { n: number; claimed: number; hit: number };
const tally = () => BANDS.slice(1).map((): Tally => ({ n: 0, claimed: 0, hit: 0 }));
const stats = { nexora: { bands: tally(), logloss: 0, goals: 0 }, legacy: { bands: tally(), logloss: 0, goals: 0 } };
let realGoals = 0;
const allPicks = new Map<string, Leg[]>();

for (const { match, score, day } of games) {
  realGoals += score[0] + score[1];
  const f = forecast(match)!;
  for (const [name, grid] of [["nexora", f.grid], ["legacy", legacyGrid(match.odds)]] as const) {
    const s = stats[name];
    for (let i = 0; i < grid.length; i++) s.goals += grid[i] * (Math.floor(i / 11) + (i % 11));
    const outcome = score[0] > score[1] ? "1" : score[0] === score[1] ? "X" : "2";
    s.logloss -= Math.log(Math.max(1e-6, probability(grid, outcome)));
    for (const m of AUDITED) {
      const p = probability(grid, m);
      const b = BANDS.findIndex((x, i) => p >= x && p < BANDS[i + 1]);
      if (b < 0 || b >= s.bands.length) continue;
      s.bands[b].n++;
      s.bands[b].claimed += p;
      if (wins(m, ...score)) s.bands[b].hit++;
    }
  }
  allPicks.set(day, [...(allPicks.get(day) ?? []), ...picksFor(match)]);
}
const bands = (t: Tally[]) => t.map((b, i) => ({
  from: BANDS[i], n: b.n, claimed: b.n ? round(b.claimed / b.n) : null, hit: b.n ? round(b.hit / b.n) : null,
}));

// 2. Une sélection par match au niveau de fiabilité demandé : la mieux payée au-dessus du seuil.
const levels = [0.7, 0.8, 0.9].map((min) => {
  let n = 0, hit = 0, odds = 0, back = 0;
  for (const picks of allPicks.values()) {
    const best = new Map<string, Leg>();
    for (const l of picks) if (l.prob >= min && l.odds > (best.get(l.matchId)?.odds ?? 0)) best.set(l.matchId, l);
    for (const l of best.values()) { n++; odds += l.odds; if (won(l)) { hit++; back += l.odds; } }
  }
  return { min, n, hit: round(hit / n), odds: round(odds / n, 3), payback: round(back / n, 3) };
});

// 3. Tickets complets, un par journée assez fournie.
const tickets = ([
  ["5 matchs sûrs", "all", 5, 2, 0.8],
  ["10 matchs, x10", "all", 10, 10, 0],
  ["3 scores exacts", "score", 3, 200, 0],
  ["100 matchs", "all", 100, 1000, 0.8],
] as Array<[string, TicketStyle, number, number, number]>).map(([name, style, size, target, min]) => {
  let n = 0, paid = 0, expected = 0, legsHit = 0, back = 0, best = 0;
  for (const picks of allPicks.values()) {
    const t = buildTicket(buildPool(picks, style, min), size, target);
    if (!t) continue;
    n++;
    expected += t.prob;
    const ok = t.legs.filter(won).length;
    legsHit += ok;
    best = Math.max(best, ok);
    if (ok === size) { paid++; back += t.odds; }
  }
  return { name, size, target, n, won: paid, expected: round(expected, 2), legHit: n ? round(legsHit / n / size) : null, best, payback: n ? round(back / n, 3) : null };
});

// 4. Les mêmes 100 matchs, découpés en 10 tickets de 10.
const split = { days: 0, anyWon: 0, expected: 0, tickets: 0, won: 0, payback: 0 };
for (const picks of allPicks.values()) {
  const series = buildSeries(buildPool(picks, "all"), 10, 10, 10);
  if (series.length < 10) continue;
  const winners = series.filter((t) => t.legs.every(won));
  split.days++;
  split.tickets += 10;
  split.won += winners.length;
  split.payback += winners.reduce((s, t) => s + t.odds, 0);
  if (winners.length) split.anyWon++;
  split.expected += 1 - series.reduce((x, t) => x * (1 - t.prob), 1);
}
split.payback = round(split.payback / split.tickets, 3);
split.expected = round(split.expected, 1);

const days = games.map((g) => g.day).sort();
const report = {
  matches: games.length, from: days[0], to: days[days.length - 1],
  goals: { real: round(realGoals / games.length, 2), nexora: round(stats.nexora.goals / games.length, 2), legacy: round(stats.legacy.goals / games.length, 2) },
  logloss: { nexora: round(stats.nexora.logloss / games.length), legacy: round(stats.legacy.logloss / games.length) },
  bands: { nexora: bands(stats.nexora.bands), legacy: bands(stats.legacy.bands) },
  levels, tickets, split,
};
fs.writeFileSync("src/data/backtest.json", JSON.stringify(report, null, 1) + "\n");
console.log(JSON.stringify(report, null, 1));
