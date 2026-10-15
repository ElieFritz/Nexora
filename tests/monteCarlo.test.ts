import { test } from "node:test";
import assert from "node:assert/strict";
import { runMonteCarlo, type SimulatedBet } from "../src/utils/monteCarlo";
import { createRng, quickselect } from "../src/utils/random";

/** Portefeuille de test : trois paris simples à espérance positive, mises en % du capital. */
const PORTFOLIO: SimulatedBet[] = [
  { name: "A", prob: 0.72, odds: 1.5, kellyStakePct: 3.8 },
  { name: "B", prob: 0.78, odds: 1.38, kellyStakePct: 5.2 },
  { name: "C", prob: 0.7, odds: 1.62, kellyStakePct: 3.2 },
];

test("quickselect donne le même résultat qu'un tri complet", () => {
  const rng = createRng(11);
  for (let trial = 0; trial < 50; trial++) {
    const n = 1 + Math.floor(rng() * 400);
    // Beaucoup de doublons, comme dans les capitaux simulés.
    const values = Float64Array.from({ length: n }, () => Math.round(rng() * 20));
    const sorted = values.slice().sort();
    const k = Math.floor(rng() * n);
    assert.equal(quickselect(values.slice(), k), sorted[k]);
  }
});

test("même graine, mêmes résultats ; autre graine, autres trajectoires", () => {
  const a = runMonteCarlo(10000, PORTFOLIO, 2000, 30, 5);
  const b = runMonteCarlo(10000, PORTFOLIO, 2000, 30, 5);
  const c = runMonteCarlo(10000, PORTFOLIO, 2000, 30, 6);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.trajectoriesSample, c.trajectoriesSample);
});

test("percentiles ordonnés et histogramme complet", () => {
  const result = runMonteCarlo(10000, PORTFOLIO, 5000, 60, 1);
  assert.equal(result.percentileMedianPath.length, 61);
  for (let t = 0; t <= 60; t++) {
    assert.ok(result.percentileP5Path[t] <= result.percentileMedianPath[t]);
    assert.ok(result.percentileMedianPath[t] <= result.percentileP95Path[t]);
  }
  assert.equal(result.finalHistogram.reduce((s, b) => s + b.count, 0), 5000);
  assert.equal(result.trajectoriesSample.length, 25);
  assert.equal(result.trajectoriesSample[0].length, 61);
});

test("la moyenne simulée converge vers l'espérance exacte", () => {
  const steps = 60;
  const sims = 20000;
  const result = runMonteCarlo(10000, PORTFOLIO, sims, steps, 9);
  let exact = 10000;
  for (let t = 0; t < steps; t++) {
    const bet = PORTFOLIO[t % PORTFOLIO.length];
    const f = bet.kellyStakePct / 100;
    exact *= bet.prob * (1 + f * (bet.odds - 1)) + (1 - bet.prob) * (1 - f);
  }
  assert.ok(Math.abs(result.meanFinal - exact) / exact < 0.01, `${result.meanFinal} vs ${exact}`);
});

test("sans pari, le capital ne bouge pas : aucun portefeuille fictif n'est simulé", () => {
  const result = runMonteCarlo(10000, [], 1000, 50, 3);
  assert.equal(result.percentileMedianPath.length, 1);
  assert.equal(result.medianFinal, 10000);
  assert.equal(result.meanFinal, 10000);
  assert.equal(result.probProfit, 0);
  assert.equal(result.probDrawdown20, 0);
  assert.equal(result.finalHistogram.reduce((s, b) => s + b.count, 0), 1000);
});
