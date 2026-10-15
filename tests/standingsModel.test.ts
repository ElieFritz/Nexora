import { test } from "node:test";
import assert from "node:assert/strict";
import { readFixture } from "./helpers";
import {
  DEFAULT_HOME_ADVANTAGE,
  MIN_STANDINGS_MATCHES,
  STANDINGS_PRIOR_MATCHES,
  predictFromStandings,
  ratingsFromStandings,
  type StandingRow,
} from "../src/utils/standingsModel";

const close = (a: number, b: number, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

const ROWS: StandingRow[] = [
  { teamId: "A", matches: 10, goalsFor: 25, goalsAgainst: 5 },
  { teamId: "B", matches: 10, goalsFor: 10, goalsAgainst: 20 },
  { teamId: "C", matches: 10, goalsFor: 15, goalsAgainst: 15 },
  { teamId: "D", matches: 2, goalsFor: 6, goalsAgainst: 0 },
];

test("forces offensives et défensives rapprochées de la moyenne de la ligue", () => {
  const ratings = ratingsFromStandings(ROWS);
  assert.ok(ratings);
  const g = 56 / 32;
  const k = STANDINGS_PRIOR_MATCHES;
  close(ratings.goalsPerTeamMatch, g);
  const a = ratings.teams.get("A");
  assert.ok(a);
  close(a.attack, (25 + k * g) / ((10 + k) * g));
  close(a.defence, (5 + k * g) / ((10 + k) * g));
  // Une équipe qui a peu joué est fortement rapprochée de 1.
  const d = ratings.teams.get("D");
  assert.ok(d);
  assert.ok(Math.abs(d.attack - 1) < Math.abs(6 / 2 / g - 1));
});

test("deux équipes moyennes : λ/μ = H et λ + μ = 2g exactement", () => {
  const rows: StandingRow[] = [
    { teamId: "X", matches: 8, goalsFor: 12, goalsAgainst: 12 },
    { teamId: "Y", matches: 8, goalsFor: 12, goalsAgainst: 12 },
  ];
  const ratings = ratingsFromStandings(rows);
  assert.ok(ratings);
  const rates = predictFromStandings(ratings, "X", "Y");
  assert.ok(rates);
  close(rates.lambda / rates.mu, DEFAULT_HOME_ADVANTAGE);
  close(rates.lambda + rates.mu, 2 * ratings.goalsPerTeamMatch);
  assert.equal(rates.rho, 0);
});

test("la meilleure attaque face à la pire défense marque davantage", () => {
  const ratings = ratingsFromStandings(ROWS);
  assert.ok(ratings);
  const strong = predictFromStandings(ratings, "A", "B");
  const weak = predictFromStandings(ratings, "B", "A");
  assert.ok(strong && weak);
  assert.ok(strong.lambda > weak.lambda);
  assert.ok(strong.mu < weak.mu);
});

test("pas d'estimation pour une équipe absente ou qui a trop peu joué", () => {
  const ratings = ratingsFromStandings(ROWS);
  assert.ok(ratings);
  assert.equal(predictFromStandings(ratings, "A", "Z"), null);
  assert.equal(predictFromStandings(ratings, "A", "D"), null);
  assert.ok(predictFromStandings(ratings, "A", "D", 2));
  assert.equal(ratingsFromStandings([]), null);
  assert.equal(ratingsFromStandings([{ teamId: "A", matches: 3, goalsFor: 0, goalsAgainst: 0 }]), null);
});

test("classement réel de début de phase de ligue : aucune estimation", () => {
  const body = readFixture<{ standings: Array<{ rows: Array<Record<string, any>> }> }>("sportapi/standings-7.json");
  const rows: StandingRow[] = body.standings.flatMap((t) =>
    t.rows.map((r) => ({ teamId: String(r.team.id), matches: r.matches, goalsFor: r.scoresFor, goalsAgainst: r.scoresAgainst })),
  );
  assert.ok(rows.length >= 30);
  const ratings = ratingsFromStandings(rows);
  assert.ok(ratings);
  assert.ok(rows.every((r) => r.matches < MIN_STANDINGS_MATCHES));
  assert.equal(predictFromStandings(ratings, rows[0].teamId, rows[1].teamId), null);
});
