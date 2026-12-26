import test from "node:test";
import assert from "node:assert/strict";
import { kickoffUtc, parseCsv, seasonPath, toMatch } from "../server/footballData";
import { readBets, toMatch as fromApi } from "../server/apiFootball";

test("football-data : BOM, heure de Londres, cotes d'un même bookmaker", () => {
  const [row] = parseCsv("\uFEFFDiv,Date,Time,HomeTeam,AwayTeam,B365H,B365D,B365A,AvgH,AvgD,AvgA,Avg>2.5,Avg<2.5\r\nE0,15/08/2026,15:00,Leeds,Fulham,2.1,3.4,3.5,2.12,3.41,,1.8,2.02\r\n,,,,\r\n");
  const m = toMatch(row)!;
  assert.equal(m.kickoff, "2026-08-15T14:00:00.000Z");
  assert.deepEqual(m.odds, { "1": 2.1, X: 3.4, "2": 3.5, "O2.5": 1.8, "U2.5": 2.02 });
  assert.equal(kickoffUtc("02/01/27", "20:00"), "2027-01-02T20:00:00.000Z");
  assert.equal(seasonPath("E0", "2027-01-02"), "mmz4281/2627/E0.csv");
  assert.equal(seasonPath("F1", "2026-08-15"), "mmz4281/2627/F1.csv");
  assert.equal(seasonPath("BRA", "2026-08-15"), "new/BRA.csv");
});

test("API-Football : marchés et règlement au temps réglementaire", () => {
  assert.deepEqual(readBets([
    { name: "Match Winner", values: [{ value: "Home", odd: "1.50" }] },
    { name: "Goals Over/Under", values: [{ value: "Over 2.5", odd: "1.80" }, { value: "Over 2.25", odd: "1.6" }] },
    { name: "Exact Score", values: [{ value: "2:1", odd: "8.5" }] },
  ]), { "1": 1.5, "O2.5": 1.8, "S2-1": 8.5 });
  const item = {
    fixture: { id: 9, date: "2026-12-26T15:00:00+00:00", status: { short: "AET", elapsed: 120 } },
    teams: { home: { name: "A" }, away: { name: "B" } }, league: { name: "Coupe", country: "France" },
    goals: { home: 2, away: 1 }, score: { fulltime: { home: 1, away: 1 } },
  };
  assert.deepEqual(fromApi(item, {})!.score, [1, 1]);
  assert.equal(fromApi({ ...item, fixture: { ...item.fixture, status: { short: "PST" } } }, {}), null);
});
