import { test } from "node:test";
import assert from "node:assert/strict";
import { DISPLAY_GRID, gridSizeFor, poissonVector, rhoBounds, scoreModel } from "../src/utils/poisson";

const RATES: Array<[number, number, number]> = [
  [0.4, 0.3, -0.06],
  [1.3, 1.1, -0.1],
  [2.7, 1.7, -0.06],
  [4.8, 2.1, 0.05],
  [7.4, 0.3, -0.06],
];

test("la loi des scores somme à 1 sans renormalisation, y compris pour λ élevé", () => {
  for (const [lambda, mu, rho] of RATES) {
    const model = scoreModel(lambda, mu, rho);
    assert.ok(model.tailMass < 1e-11, `masse hors grille ${model.tailMass} pour λ=${lambda}`);
    const m = model.markets;
    assert.ok(Math.abs(m.home + m.draw + m.away - 1) < 1e-11);
  }
});

test("la grille s'adapte à λ au lieu d'être figée à 8×8", () => {
  assert.equal(scoreModel(1.2, 1.0, 0).gridSize >= DISPLAY_GRID, true);
  const big = scoreModel(7.4, 0.3, -0.06);
  assert.ok(big.gridSize > 20, `grille ${big.gridSize}`);
  assert.equal(big.displayMatrix.length, DISPLAY_GRID);
  assert.equal(big.displayMatrix[0].length, DISPLAY_GRID);
});

test("Over/Under et BTTS égalent leurs formes fermées exactes", () => {
  for (const [lambda, mu, rho] of RATES) {
    const { markets } = scoreModel(lambda, mu, rho);
    const e = Math.exp(-(lambda + mu));
    const t = lambda + mu;
    const p0 = e * (1 - lambda * mu * rho);
    const p1 = e * (mu * (1 + lambda * rho) + lambda * (1 + mu * rho));
    const p2 = e * ((t * t) / 2 - rho * lambda * mu);
    const over35 = 1 - e * (1 + t + (t * t) / 2 + t ** 3 / 6);
    const btts = (1 - Math.exp(-lambda)) * (1 - Math.exp(-mu)) - rho * lambda * mu * e;
    assert.ok(Math.abs(markets.over25 - (1 - p0 - p1 - p2)) < 1e-11);
    assert.ok(Math.abs(markets.over35 - over35) < 1e-11);
    assert.ok(Math.abs(markets.bttsYes - btts) < 1e-11);
  }
});

test("les handicaps sont des écarts d'au moins 2 et 3 buts", () => {
  const model = scoreModel(2.2, 0.9, -0.05);
  const n = 40;
  const px = poissonVector(2.2, n);
  const py = poissonVector(0.9, n);
  let minus2 = 0;
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) if (x - y >= 3) minus2 += px[x] * py[y];
  // Les cellules corrigées par τ ont un écart < 3 : le handicap −2 n'en dépend pas.
  assert.ok(Math.abs(model.markets.homeMinus2 - minus2) < 1e-12);
  assert.ok(model.markets.homeMinus1 > model.markets.homeMinus2);
});

test("ρ est ramené dans l'intervalle qui garde τ positif", () => {
  const [low, high] = rhoBounds(3, 2);
  const model = scoreModel(3, 2, -5);
  assert.equal(model.rho, low);
  assert.equal(scoreModel(3, 2, 5).rho, high);
  for (const row of model.displayMatrix) for (const p of row) assert.ok(p >= 0);
});

test("gridSizeFor garantit une queue sous le seuil", () => {
  for (const lambda of [0.1, 1, 3, 6, 9]) {
    const n = gridSizeFor(lambda);
    const p = poissonVector(lambda, n);
    const mass = p.reduce((a, b) => a + b, 0);
    assert.ok(1 - mass < 1e-12, `λ=${lambda}`);
  }
});
