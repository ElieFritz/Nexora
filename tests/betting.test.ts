import { test } from "node:test";
import assert from "node:assert/strict";
import {
  RULES, buildTickets, evaluateMatch, floorStake, kellyFraction, type BetOption,
} from "../src/utils/betting";
import { scoreModel } from "../src/utils/poisson";
import type { FootballMatch } from "../src/types";

function match(overrides: Partial<FootballMatch> = {}): FootballMatch {
  return {
    fixtureId: 1,
    homeTeam: "Dom",
    awayTeam: "Ext",
    status: "NS",
    lambda: 1.6,
    mu: 1.0,
    rho: -0.06,
    modelSource: "test",
    odds1: 2.1,
    oddsN: 3.4,
    odds2: 3.6,
    oddsOver25: 1.9,
    oddsOver35: 3.2,
    oddsBtts: 1.85,
    oddsHandicapMinus2: 7.5,
    oddsSource: "test",
    ...overrides,
  };
}

function option(fixtureId: number, prob: number, odds: number): BetOption {
  return { key: "home", label: `S${fixtureId}`, matchLabel: `M${fixtureId}`, fixtureId, prob, odds, ev: prob * odds - 1 };
}

test("Kelly et arrondi des mises", () => {
  assert.ok(Math.abs(kellyFraction(0.6, 2) - 0.2) < 1e-15);
  assert.equal(kellyFraction(0.4, 2), 0);
  assert.equal(kellyFraction(0.9, 1), 0);
  assert.equal(floorStake(299.99), 200);
  assert.equal(floorStake(300), 300);
  assert.equal(floorStake(0.29 * 1000), 200);
  assert.equal(floorStake(99), 0);
  assert.equal(floorStake(-5), 0);
});

test("aucune option n'est évaluée sans cote réelle", () => {
  const none = evaluateMatch(
    match({ odds1: null, oddsN: null, odds2: null, oddsOver25: null, oddsOver35: null, oddsBtts: null, oddsHandicapMinus2: null }),
    10000, 0.25,
  );
  assert.equal(none.status, "cotes_indisponibles");
  assert.equal(none.options.length, 0);
  const partial = evaluateMatch(match({ oddsHandicapMinus2: null, oddsBtts: null }), 10000, 0.25);
  assert.deepEqual(partial.options.map((o) => o.key), ["home", "away", "over25", "over35"]);
});

test("statuts : modèle indisponible et match commencé", () => {
  assert.equal(evaluateMatch(match({ lambda: null }), 10000, 0.25).status, "modele_indisponible");
  const live = evaluateMatch(match({ status: "2H", elapsed: 67 }), 10000, 0.25);
  assert.equal(live.status, "match_commence");
  assert.equal(live.stake, 0);
});

test("le handicap −2 utilise P(x − y ≥ 3), comme app.py", () => {
  const evaluation = evaluateMatch(match(), 10000, 0.25);
  const handicap = evaluation.options.find((o) => o.key === "homeMinus2");
  assert.ok(handicap);
  assert.equal(handicap.prob, scoreModel(1.6, 1.0, -0.06).markets.homeMinus2);
});

test("un pari retenu mise c × Kelly arrondi vers le bas", () => {
  // λ élevé : la victoire domicile devient une value bet nette.
  const evaluation = evaluateMatch(match({ lambda: 2.6, mu: 0.7, odds1: 1.8 }), 10000, 0.25);
  assert.equal(evaluation.status, "retenu");
  assert.ok(evaluation.best && evaluation.best.ev > RULES.minRetainedEv && evaluation.best.prob >= RULES.minRetainedProb);
  const expected = 0.25 * kellyFraction(evaluation.best.prob, evaluation.best.odds);
  assert.ok(Math.abs(evaluation.kellyFraction - expected) < 1e-15);
  assert.equal(evaluation.stake, floorStake(10000 * expected));
  assert.ok(evaluation.stake <= 10000 * expected);
});

test("tickets : triés par probabilité puis par espérance, sans doublon", () => {
  const selections = [
    option(1, 0.62, 1.9),
    option(2, 0.8, 1.32),
    option(3, 0.58, 2.4),
    option(4, 0.75, 1.45),
    option(5, 0.66, 1.75),
  ];
  const tickets = buildTickets(selections, 1_000_000, 0.25);
  assert.equal(tickets.length, 2);
  assert.deepEqual(tickets[0].selections.map((s) => s.fixtureId), [2, 4, 5]);
  assert.deepEqual(tickets[1].selections.map((s) => s.fixtureId), [3, 1, 5]);
  for (const ticket of tickets) {
    const joint = ticket.selections.reduce((p, s) => p * s.prob, 1);
    const odds = ticket.selections.reduce((p, s) => p * s.odds, 1);
    assert.ok(Math.abs(ticket.evGlobal - (joint * odds - 1)) < 1e-12);
  }
  const identical = buildTickets([option(1, 0.7, 1.6), option(2, 0.6, 1.9)], 1_000_000, 0.25);
  assert.equal(identical.length, 1);
});

test("tickets : jamais de mise plancher ni de dépassement de plafond", () => {
  const selections = [option(1, 0.7, 1.7), option(2, 0.68, 1.75), option(3, 0.66, 1.8)];
  const small = buildTickets(selections, 500, 0.25);
  for (const ticket of small) {
    assert.ok(ticket.stake <= 500 * ticket.kellyFraction + 1e-9);
    if (!ticket.playable) assert.equal(ticket.stake, 0);
  }
  const rich = buildTickets(
    [option(1, 0.9, 1.6), option(2, 0.88, 1.7), option(3, 0.86, 1.75), option(4, 0.85, 1.8)],
    1_000_000, 1,
  );
  const total = rich.reduce((s, t) => s + t.kellyFraction, 0);
  assert.ok(total <= RULES.maxTicketsTotalFraction + 1e-12);
  for (const ticket of rich) assert.ok(ticket.kellyFraction <= RULES.maxTicketFraction + 1e-12);
});
