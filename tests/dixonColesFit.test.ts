import { test } from "node:test";
import assert from "node:assert/strict";
import { fitDixonColes, predictRates } from "../src/utils/dixonColesFit";
import { createRng } from "../src/utils/random";
import { correlation, sampleDixonColes, syntheticLeague } from "./helpers";

test("l'ajustement retrouve les paramètres d'un championnat synthétique", () => {
  const league = syntheticLeague(42);
  const fit = fitDixonColes(league.results, { xiPerDay: 0 });
  assert.equal(fit.converged, true);
  assert.ok(fit.iterations < 1000, `${fit.iterations} itérations`);
  assert.deepEqual(fit.teams, league.teams);

  const corrAttack = correlation(fit.attack.map(Math.log), league.attack.map(Math.log));
  const corrDefence = correlation(fit.defence.map(Math.log), league.defence.map(Math.log));
  assert.ok(corrAttack > 0.8, `corrélation attaque ${corrAttack}`);
  assert.ok(corrDefence > 0.7, `corrélation défense ${corrDefence}`);
  assert.ok(Math.abs(fit.homeAdvantage - league.homeAdvantage) < 0.15, `H = ${fit.homeAdvantage}`);
  // Sur 380 matchs, l'écart-type de l'estimateur de ρ est d'environ 0,075.
  assert.ok(Math.abs(fit.rho) < 0.25, `ρ = ${fit.rho}`);

  const meanAttack = fit.attack.reduce((a, b) => a + b, 0) / fit.attack.length;
  assert.ok(Math.abs(meanAttack - 1) < 1e-9);
});

test("ρ est estimé sans biais, avec ou sans dépendance des scores faibles", () => {
  for (const trueRho of [0, -0.12]) {
    const estimates: number[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      const league = syntheticLeague(seed);
      const rng = createRng(500 + seed);
      const results = league.results.map((r) => {
        const h = league.teams.indexOf(r.home);
        const a = league.teams.indexOf(r.away);
        const lambda = league.baseRate * league.homeAdvantage * league.attack[h] * league.defence[a];
        const mu = league.baseRate * league.attack[a] * league.defence[h];
        const [homeGoals, awayGoals] = sampleDixonColes(rng, lambda, mu, trueRho);
        return { ...r, homeGoals, awayGoals };
      });
      estimates.push(fitDixonColes(results, { xiPerDay: 0 }).rho);
    }
    const mean = estimates.reduce((a, b) => a + b, 0) / estimates.length;
    // Écart-type de la moyenne sur 12 championnats : environ 0,022.
    assert.ok(Math.abs(mean - trueRho) < 0.07, `ρ vrai ${trueRho}, moyenne estimée ${mean}`);
  }
});

test("les buts attendus prédits sont réalistes et cohérents avec les buts observés", () => {
  const league = syntheticLeague(7);
  const fit = fitDixonColes(league.results, { xiPerDay: 0 });
  let predicted = 0;
  let observed = 0;
  for (const r of league.results) {
    const rates = predictRates(fit, r.home, r.away);
    assert.ok(rates);
    predicted += rates.lambda + rates.mu;
    observed += r.homeGoals + r.awayGoals;
  }
  // Le taux de base est l'estimateur du maximum de vraisemblance : les totaux coïncident.
  assert.ok(Math.abs(predicted - observed) / observed < 0.02, `${predicted} vs ${observed}`);
  const perMatch = predicted / league.results.length;
  assert.ok(perMatch > 2 && perMatch < 3.5, `${perMatch} buts par match`);
});

test("la pondération temporelle donne plus de poids aux matchs récents", () => {
  const league = syntheticLeague(3);
  const flat = fitDixonColes(league.results, { xiPerDay: 0 });
  const decayed = fitDixonColes(league.results, { xiPerDay: 0.01 });
  const sumFlat = flat.effectiveMatches.reduce((a, b) => a + b, 0);
  const sumDecayed = decayed.effectiveMatches.reduce((a, b) => a + b, 0);
  assert.equal(sumFlat, 2 * league.results.length);
  assert.ok(sumDecayed < sumFlat);
});

test("une équipe inconnue ou sans historique suffisant n'est pas prédite", () => {
  const results = [
    { home: "A", away: "B", homeGoals: 2, awayGoals: 1, timestamp: 0 },
    { home: "B", away: "A", homeGoals: 0, awayGoals: 0, timestamp: 86_400_000 },
  ];
  const fit = fitDixonColes(results);
  assert.equal(predictRates(fit, "A", "Z"), null);
  assert.equal(predictRates(fit, "A", "B"), null);
  assert.ok(predictRates(fit, "A", "B", 1));
});

test("des résultats inexploitables sont rejetés", () => {
  assert.throws(() => fitDixonColes([{ home: "A", away: "A", homeGoals: 1, awayGoals: 0, timestamp: 0 }]));
});
