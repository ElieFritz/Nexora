import { test } from "node:test";
import assert from "node:assert/strict";
import { readFixture } from "./helpers";
import { scoreModel } from "../src/utils/poisson";
import { RULES, buildTickets, evaluateMatch, type BetOption } from "../src/utils/betting";
import { fitDixonColes, predictRates, type HistoricalResult } from "../src/utils/dixonColesFit";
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
