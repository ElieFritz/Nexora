import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError, ApiFootballService, parseBookmakerOdds, type HttpFetch, type HttpResponse } from "../server/apiFootball";
import { TtlCache } from "../server/ttlCache";
import { syntheticLeague } from "./helpers";

const NOW = Date.UTC(2026, 9, 13, 9, 0, 0);
const TODAY = "2026-10-13";

type Handler = (url: string) => HttpResponse;

function fakeApi(handler: Handler) {
  const calls: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const http: HttpFetch = async (url) => {
    calls.push(url);
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 5));
    inFlight--;
    return handler(url);
  };
  return { http, calls, maxInFlight: () => maxInFlight };
}

const ok = (body: unknown, headers: Record<string, string> = {}): HttpResponse => ({ status: 200, body, headers });
const forbidden: HttpResponse = { status: 403, body: { message: "forbidden" }, headers: {} };

function fixture(id: number, home: number, away: number, short: string, leagueId = 39) {
  return {
    fixture: { id, date: `${TODAY}T18:00:00+00:00`, timestamp: NOW / 1000 + id, status: { short, long: short, elapsed: short === "NS" ? null : 55 } },
    league: { id: leagueId, season: 2026, name: "Premier League", country: "England" },
    teams: { home: { id: home, name: `Equipe ${String(home).padStart(2, "0")}` }, away: { id: away, name: `Equipe ${String(away).padStart(2, "0")}` } },
    goals: { home: short === "NS" ? null : 1, away: short === "NS" ? null : 0 },
  };
}

/** Historique d'une saison au format API-Football, construit sur le championnat synthétique. */
function historyBody() {
  const league = syntheticLeague(5);
  return {
    response: league.results.map((r, i) => ({
      fixture: { id: 90000 + i, timestamp: Math.floor(r.timestamp / 1000) + 400 * 86400, status: { short: "FT" } },
      teams: { home: { id: Number(r.home.slice(-2)), name: r.home }, away: { id: Number(r.away.slice(-2)), name: r.away } },
      goals: { home: r.homeGoals, away: r.awayGoals },
      score: { fulltime: { home: r.homeGoals, away: r.awayGoals } },
    })),
  };
}

const ODDS_ITEM = {
  fixture: { id: 1 },
  bookmakers: [{
    name: "Bet365",
    bets: [
      { id: 1, name: "Match Winner", values: [{ value: "Home", odd: "1.80" }, { value: "Draw", odd: "3.60" }, { value: "Away", odd: "4.50" }] },
      { id: 5, name: "Goals Over/Under", values: [{ value: "Over 2.5", odd: "1.90" }, { value: "Under 2.5", odd: "1.90" }] },
      { id: 8, name: "Both Teams Score", values: [{ value: "Yes", odd: "1.75" }] },
    ],
  }],
};

function standardHandler(history = historyBody()): Handler {
  return (url) => {
    if (url.includes("rapidapi") && url.endsWith("/status")) return forbidden;
    if (url.endsWith("/status")) {
      return ok({ response: { account: { firstname: "Ada", lastname: "L" }, subscription: { plan: "Free" }, requests: { current: 3, limit_day: 100 } } });
    }
    if (url.includes(`/fixtures?date=${TODAY}`)) return ok({ response: [fixture(2, 3, 4, "NS"), fixture(1, 1, 2, "NS"), fixture(3, 5, 6, "FT")] });
    if (url.includes("/odds?")) return ok({ paging: { current: 1, total: 1 }, response: [ODDS_ITEM] }, { "x-ratelimit-requests-limit": "100", "x-ratelimit-requests-remaining": "90" });
    if (url.includes("/fixtures?league=39&season=2026")) return ok(history);
    if (url.includes("/fixtures?live=all")) return ok({ response: [fixture(7, 1, 2, "1H"), fixture(8, 3, 4, "2H")] });
    return { status: 404, body: {}, headers: {} };
  };
}

test("chargement du jour : cotes réelles, aucun match terminé, modèle ajusté", async () => {
  const api = fakeApi(standardHandler());
  const service = new ApiFootballService(api.http, () => NOW);
  const result = await service.loadMatches("cle", "today", TODAY);

  assert.equal(result.matches.length, 2);
  const [first, second] = result.matches;
  // Le match avec cotes passe devant, le match terminé est exclu.
  assert.equal(first.fixtureId, 1);
  assert.equal(first.odds1, 1.8);
  assert.equal(first.oddsOver25, 1.9);
  assert.equal(first.oddsBtts, 1.75);
  assert.equal(first.oddsOver35, null);
  assert.equal(first.oddsHandicapMinus2, null);
  assert.equal(first.oddsSource, "Bet365");
  // Aucune cote inventée pour le match sans cotes.
  assert.equal(second.fixtureId, 2);
  for (const key of ["odds1", "oddsN", "odds2", "oddsOver25", "oddsOver35", "oddsBtts", "oddsHandicapMinus2"] as const) {
    assert.equal(second[key], null);
  }
  for (const match of result.matches) {
    assert.ok(match.lambda !== null && match.mu !== null, match.modelSource);
    assert.ok(match.lambda > 0.3 && match.lambda < 4 && match.mu > 0.2 && match.mu < 4);
    assert.match(match.modelSource, /Dixon-Coles MLE/);
  }
  assert.deepEqual(result.quota, { current: 10, limit_day: 100 });
  // Fixtures, cotes et historique partent en parallèle.
  assert.ok(api.maxInFlight() >= 2);
});

test("une seconde synchronisation est servie par le cache, sans appel réseau", async () => {
  const api = fakeApi(standardHandler());
  const service = new ApiFootballService(api.http, () => NOW);
  await service.loadMatches("cle", "today", TODAY);
  const before = api.calls.length;
  await service.loadMatches("cle", "today", TODAY);
  assert.equal(api.calls.length, before);
  assert.equal(api.calls.filter((u) => u.endsWith("/status")).length, 2); // une sonde par fournisseur
  assert.equal(api.calls.filter((u) => u.includes("/fixtures?date=")).length, 1);
});

test("mode Live : ni cotes ni historique demandés", async () => {
  const api = fakeApi(standardHandler());
  const service = new ApiFootballService(api.http, () => NOW);
  const result = await service.loadMatches("cle", "live", TODAY);
  assert.equal(result.matches.length, 2);
  assert.equal(api.calls.filter((u) => u.includes("/odds")).length, 0);
  assert.equal(api.calls.filter((u) => u.includes("league=")).length, 0);
  for (const match of result.matches) {
    assert.equal(match.lambda, null);
    assert.equal(match.modelSource, "Non calculé en direct");
    assert.deepEqual(match.liveGoals, { home: 1, away: 0 });
  }
});

test("statut masqué : la requête des matchs sert de sonde et n'est pas répétée", async () => {
  const handler = standardHandler();
  const api = fakeApi((url) => {
    if (url.endsWith("/status")) return forbidden;
    if (url.includes("rapidapi")) return forbidden;
    return handler(url);
  });
  const service = new ApiFootballService(api.http, () => NOW);
  const result = await service.loadMatches("cle", "today", TODAY);
  assert.equal(result.source, "API-Football (API-Sports)");
  assert.equal(api.calls.filter((u) => u.includes("v3.football.api-sports.io/fixtures?date=")).length, 1);
});

test("clé invalide : erreur 401, et l'échec de détection est mémorisé brièvement", async () => {
  const api = fakeApi(() => forbidden);
  const service = new ApiFootballService(api.http, () => NOW);
  await assert.rejects(service.loadMatches("mauvaise", "today", TODAY), (err: unknown) => err instanceof ApiError && err.status === 401);
  const statusCalls = api.calls.filter((u) => u.endsWith("/status")).length;
  await assert.rejects(service.loadMatches("mauvaise", "today", TODAY));
  assert.equal(api.calls.filter((u) => u.endsWith("/status")).length, statusCalls);
});

test("une réponse avec champ errors est traitée comme un échec", async () => {
  const api = fakeApi((url) => {
    if (url.endsWith("/status")) return ok({ errors: { token: "Error/Missing application key" }, response: [] });
    return ok({ errors: { requests: "You have reached the request limit for the day" }, response: [] });
  });
  const service = new ApiFootballService(api.http, () => NOW);
  await assert.rejects(service.loadMatches("cle", "today", TODAY), (err: unknown) => err instanceof ApiError);
});

test("lecture des cotes : marchés absents laissés à null", () => {
  const odds = parseBookmakerOdds(ODDS_ITEM);
  assert.deepEqual(odds, {
    odds1: 1.8, oddsN: 3.6, odds2: 4.5, oddsOver25: 1.9, oddsOver35: null, oddsBtts: 1.75,
    oddsHandicapMinus2: null, oddsSource: "Bet365", extraOdds: { under25: 1.9 },
  });
  assert.equal(parseBookmakerOdds({}).oddsSource, null);
  assert.equal(parseBookmakerOdds({}).extraOdds, null);
});

test("lecture des cotes : double chance, buts, mi-temps et les deux marquent", () => {
  const odds = parseBookmakerOdds({
    bookmakers: [{
      name: "Bet365",
      bets: [
        { id: 12, name: "Double Chance", values: [{ value: "Home/Draw", odd: "1.20" }, { value: "Home/Away", odd: "1.30" }, { value: "Draw/Away", odd: "2.10" }] },
        { id: 13, name: "First Half Winner", values: [{ value: "Home", odd: "2.60" }, { value: "Draw", odd: "2.10" }, { value: "Away", odd: "5.00" }] },
        { id: 6, name: "Goals Over/Under First Half", values: [{ value: "Over 0.5", odd: "1.35" }, { value: "Over 1.5", odd: "2.75" }, { value: "Under 1.5", odd: "1.40" }] },
        { id: 5, name: "Goals Over/Under", values: [{ value: "Over 1.5", odd: "1.25" }, { value: "Under 4.5", odd: "1.10" }] },
        { id: 8, name: "Both Teams Score", values: [{ value: "Yes", odd: "1.80" }, { value: "No", odd: "1.95" }] },
      ],
    }],
  });
  assert.deepEqual(odds.extraOdds, {
    "1N": 1.2, "12": 1.3, N2: 2.1, ht1: 2.6, htN: 2.1, ht2: 5, htOver05: 1.35, htOver15: 2.75, htUnder15: 1.4,
    over15: 1.25, under45: 1.1, bttsNo: 1.95,
  });
  assert.equal(odds.oddsBtts, 1.8);
});

test("compétition choisie : prochains matchs de la ligue et cotes de la ligue", async () => {
  const api = fakeApi((url) => {
    if (url.includes("rapidapi") && url.endsWith("/status")) return forbidden;
    if (url.endsWith("/status")) return ok({ response: { account: { firstname: "Ada" }, requests: { current: 3, limit_day: 100 } } });
    if (url.includes("/fixtures?league=2&next=20")) return ok({ response: [fixture(1, 1, 2, "NS", 2), fixture(2, 3, 4, "NS", 2)] });
    if (url.includes("/odds?league=2&season=2026")) return ok({ paging: { current: 1, total: 1 }, response: [ODDS_ITEM] });
    if (url.includes("/fixtures?league=2&season=2026")) return ok(historyBody());
    return { status: 404, body: {}, headers: {} };
  });
  const result = await new ApiFootballService(api.http, () => NOW).loadMatches("cle", "next", TODAY, "ucl");
  assert.equal(result.matches.length, 2);
  assert.match(result.message, /^Ligue des champions : /);
  assert.equal(result.matches.find((m) => m.fixtureId === 1)?.odds1, 1.8);
  assert.ok(!api.calls.some((u) => u.includes("/odds?date=")), "pas de cotes par date pour une compétition");
});

test("cache : expiration et regroupement des chargements simultanés", async () => {
  let clock = 0;
  const cache = new TtlCache<number>(10, () => clock);
  let loads = 0;
  const loader = async () => {
    loads++;
    await new Promise((resolve) => setTimeout(resolve, 5));
    return 42;
  };
  const [a, b] = await Promise.all([cache.getOrLoad("k", 1000, loader), cache.getOrLoad("k", 1000, loader)]);
  assert.equal(a + b, 84);
  assert.equal(loads, 1);
  clock = 999;
  assert.equal(cache.get("k")?.value, 42);
  clock = 1000;
  assert.equal(cache.get("k"), undefined);
});
