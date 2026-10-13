import { test } from "node:test";
import assert from "node:assert/strict";
import {
  HENERY_THETA, analyzePMUCHenery, computeHorseStrengths, exactRankMarginals, orderedFinishProbability, parseMusique,
} from "../src/utils/pmuc";
import type { HorseRunner } from "../src/types";

const HORSES: HorseRunner[] = [
  { id: 1, num: 1, nom: "Idao de Tillard", cote: 2.4, redKm: 68.2, musique: "1a1a2a" },
  { id: 2, num: 2, nom: "Hohneck", cote: 4.8, redKm: 69.1, musique: "3a1a4a" },
  { id: 3, num: 3, nom: "Go On Boy", cote: 6.5, redKm: 68.8, musique: "2a2a1a" },
  { id: 4, num: 4, nom: "Hooker Berry", cote: 9.2, redKm: 70.0, musique: "4a5a2a" },
  { id: 5, num: 5, nom: "Ampia Mede SM", cote: 12.0, redKm: 70.4, musique: "5a3a4a" },
  { id: 6, num: 6, nom: "Emeraude de Bais", cote: 18.0, redKm: 71.2, musique: "6a4a7a" },
  { id: 7, num: 7, nom: "Hussard du Landret", cote: 25.0, redKm: 71.9, musique: "0a6a5a" },
  { id: 8, num: 8, nom: "San Moteur", cote: 32.0, redKm: 72.5, musique: "7a0a6a" },
];

/** Référence indépendante : énumération de toutes les arrivées sur 5 rangs. */
function bruteForceMarginals(strengths: number[]): number[][] {
  const n = strengths.length;
  const marginals = Array.from({ length: n }, () => new Array<number>(5).fill(0));
  const order: number[] = [];
  const visit = () => {
    if (order.length === 5) return;
    for (let i = 0; i < n; i++) {
      if (order.includes(i)) continue;
      order.push(i);
      marginals[i][order.length - 1] += orderedFinishProbability(strengths, order);
      visit();
      order.pop();
    }
  };
  visit();
  return marginals;
}

test("musique : « 0 » et les lettres D, A, T, R comptent comme non placé", () => {
  assert.deepEqual(parseMusique("1a2a1a"), [1, 2, 1]);
  assert.deepEqual(parseMusique("0a6a5a"), [10, 6, 5]);
  assert.deepEqual(parseMusique("Da1a2a"), [10, 1, 2]);
  assert.deepEqual(parseMusique("(25) 3m1a 4a5a"), [3, 1, 4]);
  assert.deepEqual(parseMusique("1A2A"), [1, 2]);
  assert.deepEqual(parseMusique("102"), [1, 10, 2]);
  assert.deepEqual(parseMusique(""), []);
});

test("un « 0 » dans la musique pénalise désormais le cheval", () => {
  const strengths = computeHorseStrengths(HORSES);
  const withoutZero = computeHorseStrengths(HORSES.map((h) => (h.num === 7 ? { ...h, musique: "5a6a5a" } : h)));
  assert.ok(strengths[6] < withoutZero[6]);
});

test("marginales exactes : identiques à l'énumération, chaque rang somme à 1", () => {
  const strengths = computeHorseStrengths(HORSES);
  const exact = exactRankMarginals(strengths);
  const brute = bruteForceMarginals(strengths);
  for (let i = 0; i < HORSES.length; i++) {
    for (let r = 0; r < 5; r++) assert.ok(Math.abs(exact[i][r] - brute[i][r]) < 1e-14);
    const top5 = exact[i].reduce((a, b) => a + b, 0);
    assert.ok(top5 <= 1 + 1e-12, `Top 5 du cheval ${i + 1} = ${top5}`);
    assert.ok(Math.abs(exact[i][0] - strengths[i]) < 1e-15);
  }
  for (let r = 0; r < 5; r++) {
    const column = exact.reduce((sum, row) => sum + row[r], 0);
    assert.ok(Math.abs(column - 1) < 1e-12);
  }
});

test("le Top 5 du favori n'excède plus 100 %", () => {
  const result = analyzePMUCHenery(HORSES);
  for (const row of result.marginalProbs) assert.ok(row.reduce((a, b) => a + b, 0) <= 1 + 1e-12);
});

test("tiercé : 15 combinaisons au plus, triées, probabilités séquentielles exactes", () => {
  const result = analyzePMUCHenery(HORSES);
  assert.ok(result.topTierce.length <= 15);
  for (let i = 1; i < result.topTierce.length; i++) {
    assert.ok(result.topTierce[i - 1].probOrdre >= result.topTierce[i].probOrdre);
  }
  const strengths = result.strengths;
  for (const combo of result.topTierce) {
    const order = combo.horseNums.map((num) => HORSES.findIndex((h) => h.num === num));
    assert.ok(Math.abs(combo.probOrdre - orderedFinishProbability(strengths, order)) < 1e-15);
  }
});

test("quinté : probabilité de l'arrivée ordonnée, pas un produit de marginales", () => {
  const result = analyzePMUCHenery(HORSES);
  const quinte = result.topQuinte[0];
  const order = quinte.horseNums.map((num) => HORSES.findIndex((h) => h.num === num));
  assert.ok(Math.abs(quinte.probOrdre - orderedFinishProbability(result.strengths, order)) < 1e-15);
  assert.ok(Math.abs(quinte.fairOdds * quinte.probOrdre - 1) < 1e-12);
});

test("le calcul reste rapide et borné pour 20 partants", () => {
  const field: HorseRunner[] = Array.from({ length: 20 }, (_, i) => ({
    id: i, num: i + 1, nom: `C${i + 1}`, cote: 2 + i * 1.7, redKm: 68 + (i % 5), musique: `${(i % 9) + 1}a1a`,
  }));
  const start = performance.now();
  const result = analyzePMUCHenery(field);
  const elapsed = performance.now() - start;
  assert.equal(result.marginalProbs.length, 20);
  assert.ok(elapsed < 200, `${elapsed} ms`);
  assert.equal(HENERY_THETA.length, 5);
});
