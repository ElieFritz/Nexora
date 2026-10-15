import { test } from "node:test";
import assert from "node:assert/strict";
import { readFixture } from "./helpers";
import {
  FIT_MAX_ERROR,
  MARKET_RHO,
  analyzeMarkets,
  fitMarketRates,
  knownOdds,
  marketTargets,
  shinProbabilities,
} from "../src/utils/marketModel";
import { FIRST_HALF_SHARE, SELECTIONS, halfTimeModel, selectionProbabilities } from "../src/utils/selections";
import { scoreModel } from "../src/utils/poisson";
import { parseEventOdds } from "../server/sportApi";
import type { FootballMatch } from "../src/types";

/* Tous les marchés bet365 de cinq matchs de Ligue des champions des 20 et 21 octobre 2026. */
const EVENTS = readFixture<Record<string, unknown>>("sportapi/event-odds-ucl-2026-10-20.json");
const PSG_BARCA = "16938793";
const CITY_AEK = "16938775";

const close = (actual: number, expected: number, tolerance: number, label = "") =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label} ${actual} au lieu de ${expected}`);

function baseMatch(overrides: Partial<FootballMatch> = {}): FootballMatch {
  return {
    fixtureId: 1, homeTeam: "Domicile", awayTeam: "Extérieur", status: "NS", lambda: null, mu: null, rho: 0,
    modelSource: "test", odds1: null, oddsN: null, odds2: null, oddsOver25: null, oddsOver35: null, oddsBtts: null,
    oddsHandicapMinus2: null, oddsSource: null, ...overrides,
  };
}

test("Shin : probabilités qui somment à 1, marge plus lourde sur l'outsider", () => {
  const odds = [1.25, 6.5, 11];
  const shin = shinProbabilities(odds);
  assert.ok(shin);
  close(shin.reduce((a, b) => a + b, 0), 1, 1e-12, "somme");
  const inverse = odds.map((o) => 1 / o);
  const booksum = inverse.reduce((a, b) => a + b, 0);
  const proportional = inverse.map((p) => p / booksum);
  assert.ok(shin[0] > proportional[0], "le favori garde plus de probabilité");
  assert.ok(shin[2] < proportional[2], "l'outsider en perd");
  const even = shinProbabilities([1.9, 1.9]);
  assert.ok(even);
  close(even[0], 0.5, 1e-12);
  assert.deepEqual(shinProbabilities([2, 2]), [0.5, 0.5]);
  assert.equal(shinProbabilities([1.5, null]), null);
  assert.equal(shinProbabilities([1, 3]), null);
  assert.equal(shinProbabilities([2]), null);
});

test("cotes réelles de tous les marchés : lecture fidèle, noms erronés de la mi-temps compris", () => {
  const odds = parseEventOdds(EVENTS[PSG_BARCA]);
  assert.equal(odds["1"], 1 + 7 / 5);
  assert.equal(odds.N, 4);
  assert.equal(odds["2"], 2.5);
  assert.equal(odds["1N"], 1.5);
  assert.equal(odds.ht1, 1 + 7 / 4);
  assert.equal(odds.htN, 1 + 7 / 4);
  assert.equal(odds.ht2, 1 + 15 / 8);
  assert.equal(odds.bttsYes, 1.25);
  assert.equal(odds.bttsNo, 1 + 11 / 4);
  assert.equal(odds.over25, 1.25);
  assert.equal(odds.under25, 4);
  assert.equal(odds.under45, 1 + 8 / 15);
  assert.equal(odds.over05, 1 + 1 / 200);
  // 1N2, double chance, mi-temps, les deux marquent, et 7 cotes de buts (0,5 à 4,5).
  assert.equal(Object.keys(odds).length, 19);
});

test("ajustement exact sur le seul 1N2 de matchs réels", () => {
  for (const id of Object.keys(EVENTS)) {
    const odds = parseEventOdds(EVENTS[id]);
    const targets = marketTargets({ "1": odds["1"], N: odds.N, "2": odds["2"] });
    assert.ok(targets);
    assert.equal(targets.over25, null);
    const fit = fitMarketRates(targets);
    assert.ok(fit, id);
    assert.ok(fit.error < 1e-9, `${id} : écart ${fit.error}`);
    const m = scoreModel(fit.lambda, fit.mu, fit.rho).markets;
    close(m.home, targets.home, 1e-9, `${id} domicile`);
    close(m.draw, targets.draw, 1e-9, `${id} nul`);
    close(m.away, targets.away, 1e-9, `${id} extérieur`);
  }
  const city = fitMarketRates(marketTargets(parseEventOdds(EVENTS[CITY_AEK])) as never);
  assert.ok(city && city.lambda > 2 * city.mu, "le grand favori marque bien plus");
});

test("avec le marché des buts, l'ajustement reprend aussi les buts", () => {
  const odds = parseEventOdds(EVENTS[PSG_BARCA]);
  const targets = marketTargets(odds);
  assert.ok(targets && targets.over25 !== null && targets.bttsYes !== null);
  const fit = fitMarketRates(targets);
  assert.ok(fit && fit.usesGoals && fit.usesBtts);
  assert.ok(fit.error < FIT_MAX_ERROR);
  const onlyResult = fitMarketRates(marketTargets({ "1": odds["1"], N: odds.N, "2": odds["2"] }) as never);
  assert.ok(onlyResult);
  // Le marché attend un match très ouvert : le total monte nettement avec les cotes de buts.
  assert.ok(fit.lambda + fit.mu > onlyResult.lambda + onlyResult.mu + 0.1);
  close(fit.lambda + fit.mu, 4.1, 0.15, "buts attendus");
});

test("calibration : ρ = −0,13 reproduit mieux les marchés de buts bet365 à partir du seul 1N2", () => {
  const rms = (rho: number) => {
    let squares = 0;
    let count = 0;
    for (const id of Object.keys(EVENTS)) {
      const odds = parseEventOdds(EVENTS[id]);
      const fit = fitMarketRates(marketTargets({ "1": odds["1"], N: odds.N, "2": odds["2"] }) as never, rho);
      assert.ok(fit);
      const m = scoreModel(fit.lambda, fit.mu, rho).markets;
      const pairs: Array<[number, number | undefined, number | undefined]> = [
        [m.over15, odds.over15, odds.under15],
        [m.over25, odds.over25, odds.under25],
        [m.over35, odds.over35, odds.under35],
        [m.bttsYes, odds.bttsYes, odds.bttsNo],
      ];
      for (const [model, yes, no] of pairs) {
        const market = shinProbabilities([yes, no]);
        if (!market) continue;
        squares += (model - market[0]) ** 2;
        count++;
      }
    }
    return Math.sqrt(squares / count);
  };
  assert.equal(MARKET_RHO, -0.13);
  const calibrated = rms(MARKET_RHO);
  assert.ok(calibrated < 0.045, `écart ${calibrated}`);
  assert.ok(calibrated < rms(-0.06) - 0.02, "nettement mieux que −0,06");
});

test("probabilités des paris cohérentes entre elles", () => {
  const ft = scoreModel(1.6, 1.1, MARKET_RHO);
  const ht = halfTimeModel(ft);
  close(ht.lambda, FIRST_HALF_SHARE * 1.6, 1e-15);
  close(ht.mu, FIRST_HALF_SHARE * 1.1, 1e-15);
  assert.equal(ht.rho, 0);
  const p = selectionProbabilities(ft, ht);
  assert.deepEqual(Object.keys(p).sort(), SELECTIONS.map((s) => s.key).sort());
  close(p["1"] + p.N + p["2"], 1, 1e-10);
  close(p["1N"], p["1"] + p.N, 1e-15);
  close(p.over15 + p.under15, 1, 1e-15);
  close(p.bttsYes + p.bttsNo, 1, 1e-15);
  close(p.ht1 + p.htN + p.ht2, 1, 1e-10);
  assert.ok(p.over05 > p.over15 && p.over15 > p.over25 && p.over25 > p.over35);
  assert.ok(p.under15 < p.under25 && p.under25 < p.under35 && p.under35 < p.under45 && p.under45 < 1);
  // « Au plus 4 buts » : somme exacte des scores de 4 buts ou moins.
  let upToFour = 0;
  ft.displayMatrix.forEach((row, x) => row.forEach((value, y) => {
    if (x + y <= 4) upToFour += value;
  }));
  close(p.under45, upToFour, 1e-12);
  assert.ok(p.htOver05 > p.htOver15);
  close(p.htOver15 + p.htUnder15, 1, 1e-15);
});

test("analyse d'un match : cotes du marché d'abord, notre modèle sinon, rien sans les deux", () => {
  const withOdds = analyzeMarkets(baseMatch({ odds1: 1.8, oddsN: 3.6, odds2: 4.5 }), null);
  assert.ok(withOdds);
  assert.equal(withOdds.source, "marche");
  assert.equal(withOdds.selections.length, SELECTIONS.length);
  const home = withOdds.selections.find((s) => s.key === "1");
  assert.ok(home && home.odds === 1.8 && home.ev !== null && home.ev < 0, "le marché contre lui-même : la marge seule");
  const doubleChance = withOdds.selections.find((s) => s.key === "1N");
  assert.ok(doubleChance && doubleChance.odds === null && doubleChance.ev === null);

  const independent = scoreModel(1.4, 1.2, -0.05);
  const modelOnly = analyzeMarkets(baseMatch({ lambda: 1.4, mu: 1.2 }), independent);
  assert.ok(modelOnly);
  assert.equal(modelOnly.source, "modele");
  assert.equal(modelOnly.fullTime, independent);

  assert.equal(analyzeMarkets(baseMatch({ odds1: 1.8, oddsN: 3.6 }), null), null);

  const extra = knownOdds(baseMatch({ odds1: 1.8, oddsN: 3.6, odds2: 4.5, extraOdds: { "1N": 1.2, over25: 1.9, under25: 1.9 } }));
  assert.deepEqual(extra, { "1": 1.8, N: 3.6, "2": 4.5, "1N": 1.2, over25: 1.9, under25: 1.9 });
});
