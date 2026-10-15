import { test } from "node:test";
import assert from "node:assert/strict";
import { readFixture } from "./helpers";
import { scoreModel } from "../src/utils/poisson";
import { RULES, buildTickets, evaluateMatch, type BetOption } from "../src/utils/betting";
import { fitDixonColes, predictRates, type HistoricalResult } from "../src/utils/dixonColesFit";
import { predictFromStandings, ratingsFromStandings, type StandingRow } from "../src/utils/standingsModel";
import { MARKET_RHO, analyzeMarkets, marketTargets, shinProbabilities } from "../src/utils/marketModel";
import { FIRST_HALF_SHARE, type SelectionFamily } from "../src/utils/selections";
import { mostProbableCombo } from "../src/utils/combo";
import { parseEventOdds } from "../server/sportApi";
import type { KnownOdds } from "../src/types";
import type { FootballMatch, MarketProbabilities } from "../src/types";

/**
 * Parité avec app.py : les vecteurs de tests/fixtures sont produits par
 * generate_parity.py, avec une référence indépendante pour les probabilités.
 */

function close(actual: number, expected: number, tolerance: number, label: string) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)),
    `${label} : ${actual} au lieu de ${expected}`,
  );
}

test("marchés identiques à la référence indépendante", () => {
  const cases = readFixture<Array<{ lambda: number; mu: number; rho: number; markets: MarketProbabilities }>>(
    "parity_markets.json",
  );
  // La grille laisse au plus 1e-12 de masse par équipe hors calcul : tolérance 1e-11.
  for (const c of cases) {
    const markets = scoreModel(c.lambda, c.mu, c.rho).markets;
    for (const key of Object.keys(c.markets) as Array<keyof MarketProbabilities>) {
      close(markets[key], c.markets[key], 1e-11, `${key} λ=${c.lambda} μ=${c.mu}`);
    }
  }
});

interface BettingFixture {
  rules: Record<string, number>;
  decisions: Array<{
    match: FootballMatch;
    bankroll: number;
    kellyC: number;
    expected: { status: string; bestKey: string | null; bestEv: number | null; kellyFraction: number; stake: number };
  }>;
  tickets: Array<{
    selections: BetOption[];
    bankroll: number;
    kellyC: number;
    expected: Array<{
      kind: string; fixtureIds: number[]; labels: string[]; cumOdds: number; jointProb: number;
      kellyFraction: number; stake: number; playable: boolean;
    }>;
  }>;
}

test("règles de sélection identiques à app.py", () => {
  const fixture = readFixture<BettingFixture>("parity_betting.json");
  assert.deepEqual({ ...RULES }, fixture.rules);
});

test("décisions par match identiques à app.py", () => {
  const fixture = readFixture<BettingFixture>("parity_betting.json");
  for (const [i, d] of fixture.decisions.entries()) {
    const result = evaluateMatch(d.match, d.bankroll, d.kellyC);
    assert.equal(result.status, d.expected.status, `cas ${i}`);
    assert.equal(result.best?.key ?? null, d.expected.bestKey, `cas ${i}`);
    if (d.expected.bestEv !== null && result.best) close(result.best.ev, d.expected.bestEv, 1e-12, `EV cas ${i}`);
    close(result.kellyFraction, d.expected.kellyFraction, 1e-12, `Kelly cas ${i}`);
    assert.equal(result.stake, d.expected.stake, `mise cas ${i}`);
  }
});

test("tickets combinés identiques à app.py", () => {
  const fixture = readFixture<BettingFixture>("parity_betting.json");
  for (const [i, c] of fixture.tickets.entries()) {
    const tickets = buildTickets(c.selections, c.bankroll, c.kellyC);
    assert.equal(tickets.length, c.expected.length, `cas ${i}`);
    tickets.forEach((ticket, j) => {
      const expected = c.expected[j];
      assert.equal(ticket.kind, expected.kind);
      assert.deepEqual(ticket.selections.map((s) => s.fixtureId), expected.fixtureIds);
      assert.deepEqual(ticket.selections.map((s) => s.label), expected.labels);
      close(ticket.cumOdds, expected.cumOdds, 1e-12, `cote cas ${i}`);
      close(ticket.jointProb, expected.jointProb, 1e-12, `probabilité cas ${i}`);
      close(ticket.kellyFraction, expected.kellyFraction, 1e-12, `Kelly cas ${i}`);
      assert.equal(ticket.stake, expected.stake, `mise cas ${i}`);
      assert.equal(ticket.playable, expected.playable);
    });
  }
});

test("ajustement Dixon-Coles identique à app.py", () => {
  const fixture = readFixture<{
    results: HistoricalResult[];
    options: { referenceTime: number };
    expected: {
      teams: string[]; attack: number[]; defence: number[]; homeAdvantage: number; baseRate: number; rho: number;
      converged: boolean; predictions: Array<{ home: string; away: string; lambda: number; mu: number }>;
    };
  }>("parity_fit.json");
  const fit = fitDixonColes(fixture.results, fixture.options);
  const e = fixture.expected;
  assert.deepEqual(fit.teams, e.teams);
  assert.equal(fit.converged, e.converged);
  fit.attack.forEach((v, i) => close(v, e.attack[i], 1e-8, `attaque ${e.teams[i]}`));
  fit.defence.forEach((v, i) => close(v, e.defence[i], 1e-8, `défense ${e.teams[i]}`));
  close(fit.homeAdvantage, e.homeAdvantage, 1e-8, "avantage du terrain");
  close(fit.baseRate, e.baseRate, 1e-8, "taux de base");
  close(fit.rho, e.rho, 1e-8, "ρ");
  for (const p of e.predictions) {
    const rates = predictRates(fit, p.home, p.away);
    assert.ok(rates);
    close(rates.lambda, p.lambda, 1e-8, `λ ${p.home}`);
    close(rates.mu, p.mu, 1e-8, `μ ${p.home}`);
  }
});

interface MarketFixture {
  rho: number;
  firstHalfShare: number;
  parsedEvents: Record<string, KnownOdds>;
  shin: Array<{ odds: number[]; probs: number[] }>;
  analyses: Array<{
    id: string;
    fixtureId: number;
    odds: KnownOdds;
    targets: { home: number; draw: number; away: number; over25: number | null; bttsYes: number | null };
    fit: { lambda: number; mu: number; rho: number; error: number } | null;
    probs: Record<string, number>;
  }>;
  combos: Array<{
    options: { legs: number; minOdds: number; families: SelectionFamily[] };
    expected: { legs: Array<[number, string]>; jointProb: number; odds: number | null; bench: Array<[number, string]> } | null;
  }>;
}

test("modèle du marché identique à app.py sur de vraies cotes bet365", () => {
  const fixture = readFixture<MarketFixture>("parity_market.json");
  assert.equal(MARKET_RHO, fixture.rho);
  assert.equal(FIRST_HALF_SHARE, fixture.firstHalfShare);

  const events = readFixture<Record<string, unknown>>("sportapi/event-odds-ucl-2026-10-20.json");
  for (const [id, odds] of Object.entries(fixture.parsedEvents)) {
    assert.deepEqual(parseEventOdds(events[id]), odds, `lecture des marchés ${id}`);
  }
  for (const c of fixture.shin) {
    const probs = shinProbabilities(c.odds);
    assert.ok(probs);
    probs.forEach((p, i) => close(p, c.probs[i], 1e-12, `Shin ${c.odds.join("/")}`));
  }

  const candidates = [];
  for (const a of fixture.analyses) {
    const targets = marketTargets(a.odds);
    assert.ok(targets);
    for (const key of ["home", "draw", "away", "over25", "bttsYes"] as const) {
      const expected = a.targets[key];
      if (expected === null) assert.equal(targets[key], null, `${a.id} ${key}`);
      else close(targets[key] as number, expected, 1e-12, `${a.id} cible ${key}`);
    }
    const match: FootballMatch = {
      fixtureId: a.fixtureId, homeTeam: "Domicile", awayTeam: "Extérieur", status: "NS", lambda: null, mu: null, rho: 0,
      modelSource: "parité", odds1: null, oddsN: null, odds2: null, oddsOver25: null, oddsOver35: null, oddsBtts: null,
      oddsHandicapMinus2: null, oddsSource: null, extraOdds: a.odds,
    };
    const analysis = analyzeMarkets(match, null);
    assert.ok(analysis && analysis.fit && a.fit, a.id);
    close(analysis.fit.lambda, a.fit.lambda, 1e-9, `${a.id} λ`);
    close(analysis.fit.mu, a.fit.mu, 1e-9, `${a.id} μ`);
    for (const s of analysis.selections) close(s.prob, a.probs[s.key], 1e-9, `${a.id} ${s.key}`);
    candidates.push({ fixtureId: a.fixtureId, selections: analysis.selections });
  }

  for (const c of fixture.combos) {
    const combo = mostProbableCombo(candidates, c.options);
    if (c.expected === null) {
      assert.equal(combo, null);
      continue;
    }
    assert.ok(combo);
    assert.deepEqual(combo.legs.map((l) => [l.fixtureId, l.key]), c.expected.legs);
    assert.deepEqual(combo.bench.map((l) => [l.fixtureId, l.key]), c.expected.bench);
    close(combo.jointProb, c.expected.jointProb, 1e-9, "chance du combiné");
    if (c.expected.odds === null) assert.equal(combo.odds, null);
    else close(combo.odds as number, c.expected.odds, 1e-9, "cote du combiné");
  }
});

test("modèle de Poisson sur le classement identique à app.py", () => {
  const fixture = readFixture<{
    rows: StandingRow[];
    ratings: { goalsPerTeamMatch: number; homeAdvantage: number; teams: Record<string, { attack: number; defence: number }> };
    predictions: Array<{ home: string; away: string; rates: { lambda: number; mu: number; rho: number } | null }>;
  }>("parity_standings.json");
  const ratings = ratingsFromStandings(fixture.rows);
  assert.ok(ratings);
  close(ratings.goalsPerTeamMatch, fixture.ratings.goalsPerTeamMatch, 1e-14, "buts par équipe et par match");
  assert.equal(ratings.homeAdvantage, fixture.ratings.homeAdvantage);
  assert.deepEqual([...ratings.teams.keys()].sort(), Object.keys(fixture.ratings.teams).sort());
  for (const [team, expected] of Object.entries(fixture.ratings.teams)) {
    const actual = ratings.teams.get(team);
    assert.ok(actual);
    close(actual.attack, expected.attack, 1e-14, `attaque ${team}`);
    close(actual.defence, expected.defence, 1e-14, `défense ${team}`);
  }
  assert.ok(fixture.predictions.some((p) => p.rates === null));
  for (const p of fixture.predictions) {
    const rates = predictFromStandings(ratings, p.home, p.away);
    if (p.rates === null) {
      assert.equal(rates, null, `${p.home} – ${p.away}`);
      continue;
    }
    assert.ok(rates, `${p.home} – ${p.away}`);
    close(rates.lambda, p.rates.lambda, 1e-14, `λ ${p.home} – ${p.away}`);
    close(rates.mu, p.rates.mu, 1e-14, `μ ${p.home} – ${p.away}`);
    assert.equal(rates.rho, p.rates.rho);
  }
});
