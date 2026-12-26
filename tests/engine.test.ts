import test from "node:test";
import assert from "node:assert/strict";
import { devig, forecast, probability } from "../src/engine/model";
import { MARKETS, wins } from "../src/engine/markets";
import { buildPool, buildSeries, buildTicket, picksFor } from "../src/engine/tickets";
import { analyzeRace } from "../src/engine/horses";
import { sampleMatches } from "./sample";

const near = (a: number, b: number, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

test("la prévision redonne les probabilités du marché", () => {
  for (const m of sampleMatches(60)) {
    const { grid, goals } = forecast(m)!;
    const [h, d, a] = devig([m.odds["1"], m.odds["X"], m.odds["2"]]);
    near(probability(grid, "1"), h);
    near(probability(grid, "X"), d);
    near(probability(grid, "2"), a);
    near(probability(grid, "O2.5"), devig([m.odds["O2.5"], m.odds["U2.5"]])[0]);
    assert.ok(goals[0] + goals[1] < 5, "buts attendus réalistes");
  }
});

test("marchés complémentaires et handicaps", () => {
  const { grid } = forecast(sampleMatches(1)[0])!;
  near(probability(grid, "O2.5") + probability(grid, "U2.5"), 1);
  near(probability(grid, "BTTS") + probability(grid, "NOBTTS"), 1);
  assert.equal(wins("H2", 2, 0), true);
  assert.equal(wins("H3", 2, 0), false);
  for (const m of Object.values(MARKETS).flat()) assert.equal(typeof wins(m, 1, 1), "boolean");
});

test("aucune prévision sans cote réelle", () => {
  const m = { ...sampleMatches(1)[0], odds: {} };
  assert.equal(forecast(m), null);
  assert.deepEqual(picksFor(m), []);
});

test("en direct : le score acquis est conservé", () => {
  const m = { ...sampleMatches(1)[0], status: "live" as const, elapsed: 88, score: [2, 0] as [number, number] };
  const { grid } = forecast(m)!;
  assert.equal(probability(grid, "S1-0"), 0);
  assert.ok(probability(grid, "1") > 0.98);
  assert.deepEqual(picksFor(m), []);
});

test("le ticket atteint la cible, un seul pronostic par match", () => {
  const picks = sampleMatches(120).flatMap(picksFor);
  for (const [style, size, target] of [["all", 100, 2000], ["score", 3, 500], ["goals", 10, 50], ["result", 5, 1]] as const) {
    const t = buildTicket(buildPool(picks, style), size, target)!;
    assert.equal(t.legs.length, size);
    assert.ok(t.odds >= target * 0.999, `${style} ${t.odds}`);
    assert.equal(new Set(t.legs.map((l) => l.matchId)).size, size);
  }
});

test("proche de l'optimum trouvé par force brute", () => {
  const pool = buildPool(sampleMatches(7).flatMap(picksFor), "result");
  for (const target of [3, 8, 25, 80]) {
    let best = 0;
    for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) for (let k = j + 1; k < pool.length; k++)
      for (const a of pool[i]) for (const b of pool[j]) for (const c of pool[k])
        if (a.leg.odds * b.leg.odds * c.leg.odds >= target) best = Math.max(best, a.leg.prob * b.leg.prob * c.leg.prob);
    const got = buildTicket(pool, 3, target)!.prob;
    assert.ok(got <= best + 1e-12 && got > best * 0.85, `cible ${target} : ${got} / ${best}`);
  }
});

test("scores + nuls : moitié-moitié et optimal", () => {
  const picks = sampleMatches(120).flatMap(picksFor);
  for (const [size, target] of [[2, 1], [5, 1000], [5, 20000], [20, 1]]) {
    const t = buildTicket(buildPool(picks, "mixed"), size, target, true)!;
    assert.equal(t.legs.filter((l) => l.market === "X").length, Math.ceil(size / 2));
    assert.equal(t.legs.filter((l) => l.market[0] === "S").length, Math.floor(size / 2));
    assert.equal(new Set(t.legs.map((l) => l.matchId)).size, size);
    assert.ok(t.odds >= target * 0.999);
  }
  const pool = buildPool(sampleMatches(8).flatMap(picksFor), "mixed");
  let best = 0;
  for (const a of pool) for (const b of pool) for (const c of pool) {
    if (a === b || a === c || b === c) continue;
    const s = Math.max(...a.filter((x) => x.leg.market[0] === "S").map((x) => x.leg.prob));
    best = Math.max(best, s * b.find((x) => x.leg.market === "X")!.leg.prob * c.find((x) => x.leg.market === "X")!.leg.prob);
  }
  near(buildTicket(pool, 3, 1, true)!.prob / best, 1, 1e-9);
  assert.equal(buildTicket(pool, 1, 1, true), null);
});

test("une série ne partage aucun match", () => {
  const s = buildSeries(buildPool(sampleMatches(120).flatMap(picksFor), "all"), 10, 5, 10);
  const ids = s.flatMap((t) => t.legs.map((l) => l.matchId));
  assert.equal(s.length, 10);
  assert.equal(new Set(ids).size, 100);
});

test("course : probabilités cohérentes", () => {
  const r = analyzeRace([2.4, 4.8, 6.5, 9, 12, 18, 25, 32].map((odds, i) => ({ num: i + 1, name: "", odds })), 3);
  near(r.top3.reduce((a, b) => a + b, 0), 3);
  assert.deepEqual([...r.combos[0].nums].sort(), [1, 2, 3]);
  assert.ok(r.combos[0].any > r.combos[0].ordered);
});
