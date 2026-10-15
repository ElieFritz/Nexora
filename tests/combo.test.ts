import { test } from "node:test";
import assert from "node:assert/strict";
import { mostProbableCombo, type ComboCandidate } from "../src/utils/combo";
import { SELECTION_FAMILIES, type SelectionEvaluation, type SelectionFamily } from "../src/utils/selections";
import type { SelectionKey } from "../src/types";

function sel(key: SelectionKey, family: SelectionFamily, prob: number, odds: number | null = null): SelectionEvaluation {
  return { key, family, prob, fairOdds: 1 / prob, odds, ev: odds !== null ? prob * odds - 1 : null };
}

const CANDIDATES: ComboCandidate[] = [
  { fixtureId: 10, selections: [sel("1", "resultat", 0.72, 1.33), sel("1N", "resultat", 0.88), sel("over15", "buts", 0.8)] },
  { fixtureId: 20, selections: [sel("over15", "buts", 0.76), sel("bttsYes", "deux_marquent", 0.6), sel("htN", "mi_temps", 0.42)] },
  { fixtureId: 30, selections: [sel("2", "resultat", 0.55, 1.7), sel("N2", "resultat", 0.74), sel("under45", "buts", 0.9)] },
  { fixtureId: 40, selections: [sel("12", "resultat", 0.7), sel("over25", "buts", 0.5)] },
];

const ALL = SELECTION_FAMILIES;

test("un pari par match : le plus probable dont la cote atteint le minimum", () => {
  const combo = mostProbableCombo(CANDIDATES, { legs: 3, minOdds: 1.3, families: ALL });
  assert.ok(combo);
  // 1N à 88 % et under45 à 90 % ont une cote juste sous 1,30 : exclus.
  assert.deepEqual(combo.legs.map((l) => [l.fixtureId, l.key]), [
    [20, "over15"],
    [30, "N2"],
    [10, "1"],
  ]);
  const joint = 0.76 * 0.74 * 0.72;
  assert.ok(Math.abs(combo.jointProb - joint) < 1e-15);
  assert.ok(Math.abs(combo.fairOdds - 1 / joint) < 1e-12);
  assert.equal(combo.odds, null, "deux cotes ne sont pas connues");
  assert.equal(combo.ev, null);
  assert.deepEqual(combo.bench.map((l) => l.fixtureId), [40]);
});

test("la cote réelle prime sur la cote juste pour le seuil", () => {
  // Cote juste 1/0,72 = 1,39 mais cote réelle 1,33 : refusée à 1,35, acceptée à 1,30.
  const strict = mostProbableCombo(CANDIDATES, { legs: 4, minOdds: 1.35, families: ["resultat"] });
  assert.ok(strict);
  assert.ok(!strict.legs.some((l) => l.fixtureId === 10 && l.key === "1"));
  const loose = mostProbableCombo(CANDIDATES, { legs: 4, minOdds: 1.3, families: ["resultat"] });
  assert.ok(loose && loose.legs.some((l) => l.fixtureId === 10 && l.key === "1"));
});

test("familles de paris filtrées", () => {
  const goals = mostProbableCombo(CANDIDATES, { legs: 4, minOdds: 1.01, families: ["buts"] });
  assert.ok(goals);
  assert.ok(goals.legs.every((l) => l.family === "buts"));
  assert.deepEqual(goals.legs.map((l) => l.key), ["under45", "over15", "over15", "over25"]);
});

test("cote totale réelle et rendement quand toutes les cotes sont connues", () => {
  const combo = mostProbableCombo(CANDIDATES, { legs: 2, minOdds: 1.3, families: ["resultat"] });
  assert.ok(combo);
  // 12 (70 %, cote juste) l'emporte sur 1 (72 %) ? Non : 1 est plus probable.
  assert.deepEqual(combo.legs.map((l) => l.key), ["N2", "1"]);
  assert.equal(combo.odds, null);
  const realOnly = mostProbableCombo(
    [
      { fixtureId: 1, selections: [sel("1", "resultat", 0.72, 1.33)] },
      { fixtureId: 2, selections: [sel("2", "resultat", 0.55, 1.7)] },
    ],
    { legs: 2, minOdds: 1.2, families: ALL },
  );
  assert.ok(realOnly && realOnly.odds !== null && realOnly.ev !== null);
  assert.ok(Math.abs(realOnly.odds - 1.33 * 1.7) < 1e-12);
  assert.ok(Math.abs(realOnly.ev - (0.72 * 0.55 * 1.33 * 1.7 - 1)) < 1e-12);
});

test("moins de deux matchs éligibles : pas de combiné", () => {
  assert.equal(mostProbableCombo(CANDIDATES, { legs: 3, minOdds: 2.5, families: ["resultat"] }), null);
  assert.equal(mostProbableCombo([], { legs: 3, minOdds: 1.2, families: ALL }), null);
  assert.equal(mostProbableCombo(CANDIDATES, { legs: 1, minOdds: 1.2, families: ALL }), null);
});
