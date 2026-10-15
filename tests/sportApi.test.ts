import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ApiError, type HttpFetch, type HttpResponse } from "../server/apiFootball";
import { DiskCache } from "../server/diskCache";
import { SportApiService, fractionalToDecimal } from "../server/sportApi";
import { readFixture } from "./helpers";

/*
 * Réponses réelles de SportAPI capturées le 13 octobre 2026 vers 14 h 40 UTC, réduites aux
 * champs lus par le serveur. L'horloge est fixée avant le premier coup d'envoi (15 h UTC).
 */
const NOW = Date.UTC(2026, 9, 13, 14, 0, 0);
const TODAY = "2026-10-13";
const KEY = "0000test0000msh0000fake0000jsn0000";
const HOUR = 3_600_000;

type Json = any;
const FEATURED = readFixture<Json>("sportapi/featured.json");
const ODDS = readFixture<Json>("sportapi/odds-2026-10-13.json");
const UCL_SEASONS = readFixture<Json>("sportapi/seasons-7.json");
const UCL_STANDINGS = readFixture<Json>("sportapi/standings-7.json");

const PATHS = {
  featured: "/odds/1/featured-events-by-popularity/football",
  odds: (day: string) => `/sport/football/odds/1/${day}`,
  seasons: (league: number) => `/unique-tournament/${league}/seasons`,
  standings: (league: number, season: number) => `/unique-tournament/${league}/season/${season}/standings/total`,
  live: "/sport/football/events/live",
};

/** Classement synthétique où chaque équipe citée a joué `matches` matchs. */
function standings(teamIds: number[], matches: number) {
  return {
    standings: [{
      rows: teamIds.map((id, i) => ({ team: { id }, matches, scoresFor: matches + i, scoresAgainst: matches + teamIds.length - i })),
    }],
  };
}

/** Routes réelles du 13 octobre, plus les deux ligues modélisables de la liste. */
function realRoutes(): Record<string, unknown> {
  return {
    [PATHS.featured]: FEATURED,
    [PATHS.odds(TODAY)]: ODDS,
    [PATHS.seasons(7)]: UCL_SEASONS,
    [PATHS.seasons(178)]: { seasons: [{ id: 70001 }] },
    [PATHS.standings(178, 70001)]: standings([197994, 37572, 247090, 8091, 11, 12, 13, 14, 15, 16], 30),
    [PATHS.seasons(2120)]: { seasons: [{ id: 70002 }] },
    [PATHS.standings(2120, 70002)]: standings([306937, 274374, 853572, 213003, 21, 22, 23, 24], 6),
  };
}

function fakeSportApi(routes: Record<string, unknown>, startRemaining = 45) {
  const calls: string[] = [];
  let remaining = startRemaining;
  const http: HttpFetch = async (url, headers) => {
    assert.equal(headers["x-rapidapi-host"], "sportapi7.p.rapidapi.com");
    const apiPath = url.replace("https://sportapi7.p.rapidapi.com/api/v1", "");
    calls.push(apiPath);
    remaining = Math.max(0, remaining - 1);
    const quota = { "x-ratelimit-requests-limit": "50", "x-ratelimit-requests-remaining": String(remaining) };
    const body = routes[apiPath];
    if (body === undefined) return { status: 404, body: null, headers: quota };
    if (typeof body === "number") return { status: body, body: { message: "erreur" }, headers: quota } as HttpResponse;
    return { status: 200, body, headers: quota };
  };
  return { http, calls };
}

const tempDirs: string[] = [];
after(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "quantbet-sportapi-"));
  tempDirs.push(dir);
  return dir;
}

/** Nom de fichier vérifié aussi par tests/test_sportapi.py : app.py lit le même cache. */
const FEATURED_CACHE_FILE = "34c23bb8e8ed29eed7f83f0ea3a1871d8344eaa9.json";

function tempDisk(clock: () => number): DiskCache {
  return new DiskCache(tempDir(), clock);
}

test("cotes fractionnaires converties en cotes décimales", () => {
  assert.equal(fractionalToDecimal("9/10"), 1.9);
  assert.equal(fractionalToDecimal("5/4"), 2.25);
  assert.equal(fractionalToDecimal("2/1"), 3);
  assert.equal(fractionalToDecimal(1.85), 1.85);
  assert.equal(fractionalToDecimal("0/1"), null);
  assert.equal(fractionalToDecimal("abc"), null);
  assert.equal(fractionalToDecimal(null), null);
});

test("synchronisation du jour : matchs réels et cotes en 2 requêtes, aucun classement payé", async () => {
  const api = fakeSportApi(realRoutes());
  const service = new SportApiService(api.http, tempDisk(() => NOW), () => NOW);
  const result = await service.loadMatches(KEY, "today", TODAY);

  // Parmi les plus suivis, le modèle du marché suffit : seuls la liste et les cotes sont payées.
  assert.deepEqual(api.calls, [PATHS.featured, PATHS.odds(TODAY)]);
  assert.equal(result.provider, "sportapi");
  assert.equal(result.quotaPeriod, "mois");
  assert.deepEqual(result.quota, { current: 7, limit_day: 50 });
  assert.equal(result.dataFetchedAt, new Date(NOW).toISOString());

  // Les 15 matchs du 13 octobre, tous cotés, dans l'ordre des coups d'envoi.
  assert.equal(result.matches.length, 15);
  const kickoffs = result.matches.map((m) => Date.parse(m.matchDate ?? ""));
  assert.deepEqual(kickoffs, [...kickoffs].sort((a, b) => a - b));
  assert.ok(result.matches.every((m) => m.status === "NS" && m.oddsSource === "bet365 via SportAPI"));

  const lens = result.matches.find((m) => m.fixtureId === 16939003);
  assert.ok(lens);
  assert.equal(lens.homeTeam, "RC Lens");
  assert.equal(lens.odds1, 1 + 8 / 5);
  assert.equal(lens.oddsN, 1 + 27 / 10);
  assert.equal(lens.odds2, 1 + 31 / 20);
  assert.equal(lens.oddsOver25, null);
  assert.equal(lens.lambda, null);
  assert.match(lens.modelSource, /Début de compétition \(journée 2\)/);

  const qualifier = result.matches.find((m) => m.fixtureId === 16363631);
  assert.ok(qualifier);
  assert.match(qualifier.modelSource, /journée 1/);

  const estonia = result.matches.find((m) => m.fixtureId === 15432420);
  assert.ok(estonia);
  assert.equal(estonia.lambda, null);
  assert.equal(estonia.modelSource, "Classement non chargé : choisissez cette compétition pour l'analyser");
  assert.match(result.message, /15 matchs importants, 15 avec cotes, 0 modélisés/);
});

test("Ligue des champions : la vraie prochaine journée, avec les cotes de ses deux dates", async () => {
  // Jeudi 15 octobre 2026 : la 3e journée se joue les 20 et 21 octobre, hors des trois prochains jours.
  const now = Date.UTC(2026, 9, 15, 8, 0, 0);
  const next = readFixture<Json>("sportapi/ucl-next-2026-10-15.json");
  const markets = readFixture<Record<string, Json>>("sportapi/event-odds-ucl-2026-10-20.json");
  // Cotes groupées par date, reconstituées à partir du 1N2 réel de cinq de ces matchs.
  const oddsByDay: Record<string, Json> = { "2026-10-20": { odds: {} }, "2026-10-21": { odds: {} } };
  for (const [id, body] of Object.entries(markets)) {
    const event = next.events.find((e: Json) => String(e.id) === id);
    const day = new Date(event.startTimestamp * 1000).toISOString().slice(0, 10);
    oddsByDay[day].odds[id] = body.markets.find((m: Json) => m.marketId === 1);
  }
  const routes: Record<string, unknown> = {
    [PATHS.seasons(7)]: UCL_SEASONS,
    "/unique-tournament/7/season/96518/events/next/0": next,
    [PATHS.odds("2026-10-20")]: oddsByDay["2026-10-20"],
    [PATHS.odds("2026-10-21")]: oddsByDay["2026-10-21"],
  };
  const api = fakeSportApi(routes);
  const service = new SportApiService(api.http, tempDisk(() => now), () => now);

  const today = await service.loadMatches(KEY, "today", "2026-10-15", "ucl");
  assert.equal(today.matches.length, 0);
  assert.equal(
    today.message,
    "Pas de match de Ligue des champions aujourd'hui : la prochaine journée commence le mardi 20 octobre. Choisissez « À venir ».",
  );

  const result = await service.loadMatches(KEY, "next", "2026-10-15", "ucl");
  assert.deepEqual(api.calls, [
    PATHS.seasons(7),
    "/unique-tournament/7/season/96518/events/next/0",
    PATHS.odds("2026-10-20"),
    PATHS.odds("2026-10-21"),
  ]);
  // Seule la 3e journée : 18 matchs sur les 30 à venir renvoyés par l'API.
  assert.equal(result.matches.length, 18);
  assert.equal(result.message, "Ligue des champions · journée 3 : 18 matchs, 5 avec cotes, 0 modélisés par le classement");
  const psg = result.matches.find((m) => m.fixtureId === 16938793);
  assert.ok(psg);
  assert.equal(psg.homeTeam, "Paris Saint-Germain");
  assert.equal(psg.odds1, 2.4);
  assert.match(psg.modelSource, /Début de compétition \(journée 3\)/);
  assert.equal(result.matches[0].fixtureId, 16938793, "les matchs cotés d'abord, par coup d'envoi");
});

test("championnat choisi : classement payé une fois, puis réutilisé même parmi les plus suivis", async () => {
  const start = Math.floor(NOW / 1000) + 3 * 3600;
  const event = (id: number, home: number, away: number, round: number, offset = 0) => ({
    id, startTimestamp: start + offset, status: { type: "notstarted" },
    homeTeam: { id: home, name: `Club ${home}` }, awayTeam: { id: away, name: `Club ${away}` },
    tournament: { name: "Premier League", category: { name: "England" }, uniqueTournament: { id: 17, name: "Premier League" } },
    roundInfo: { round },
  });
  const events = [event(501, 1, 2, 10), event(502, 3, 4, 10, 600), event(503, 1, 3, 11, 7 * 86400)];
  const choices = { choices: [{ name: "1", fractionalValue: "6/5" }, { name: "X", fractionalValue: "5/2" }, { name: "2", fractionalValue: "9/4" }] };
  const routes: Record<string, unknown> = {
    [PATHS.seasons(17)]: { seasons: [{ id: 900 }] },
    "/unique-tournament/17/season/900/events/next/0": { events },
    [PATHS.odds(TODAY)]: { odds: { "501": choices, "502": choices } },
    [PATHS.standings(17, 900)]: standings([1, 2, 3, 4, 5, 6], 9),
    [PATHS.featured]: { featuredEvents: [events[0]] },
  };
  const api = fakeSportApi(routes);
  const dir = tempDir();

  const league = await new SportApiService(api.http, new DiskCache(dir, () => NOW), () => NOW).loadMatches(KEY, "next", TODAY, "epl");
  assert.deepEqual(api.calls, [PATHS.seasons(17), "/unique-tournament/17/season/900/events/next/0", PATHS.odds(TODAY), PATHS.standings(17, 900)]);
  assert.deepEqual(league.matches.map((m) => m.fixtureId), [501, 502]);
  assert.ok(league.matches.every((m) => m.lambda !== null && m.modelSource === "Poisson sur le classement · Premier League"));
  assert.equal(league.message, "Premier League · journée 10 : 2 matchs, 2 avec cotes, 2 modélisés par le classement");

  const before = api.calls.length;
  const featured = await new SportApiService(api.http, new DiskCache(dir, () => NOW), () => NOW).loadMatches(KEY, "today", TODAY);
  assert.deepEqual(api.calls.slice(before), [PATHS.featured], "classement et cotes relus sur disque");
  assert.ok(featured.matches[0].lambda !== null);
});

test("toutes les cotes d'un match à la demande : 1 requête, gardée 6 h", async () => {
  const markets = readFixture<Record<string, Json>>("sportapi/event-odds-ucl-2026-10-20.json");
  const api = fakeSportApi({ "/event/16938793/odds/1/all": markets["16938793"] });
  const service = new SportApiService(api.http, tempDisk(() => NOW), () => NOW);
  const first = await service.eventOdds(KEY, 16938793);
  assert.equal(first.odds["1N"], 1.5);
  assert.equal(first.odds.htN, 2.75);
  assert.equal(first.fetchedAt, new Date(NOW).toISOString());
  assert.deepEqual(first.quota, { current: 6, limit_day: 50 });
  await service.eventOdds(KEY, 16938793);
  assert.equal(api.calls.length, 1);
  await assert.rejects(service.eventOdds(KEY, 1), (err: unknown) => err instanceof ApiError && err.status === 404);
});

test("aucune requête répétée : cache mémoire, puis cache disque après redémarrage", async () => {
  const api = fakeSportApi(realRoutes());
  const dir = tempDir();
  const disk = new DiskCache(dir, () => NOW);
  const first = await new SportApiService(api.http, disk, () => NOW).loadMatches(KEY, "today", TODAY);
  const paid = api.calls.length;

  // Format et nom de fichier partagés avec app.py.
  const entry = JSON.parse(readFileSync(path.join(dir, FEATURED_CACHE_FILE), "utf8"));
  assert.equal(entry.storedAt, NOW);
  assert.ok(Array.isArray(entry.value.featuredEvents));

  const sameProcess = new SportApiService(api.http, disk, () => NOW + HOUR / 2);
  // Nouvelle instance, même disque : rien n'est redemandé, le quota connu est relu.
  const second = await sameProcess.loadMatches(KEY, "today", TODAY);
  assert.equal(api.calls.length, paid);
  assert.equal(second.matches.length, first.matches.length);
  assert.deepEqual(second.quota, first.quota);
  assert.equal(second.dataFetchedAt, first.dataFetchedAt);

  await sameProcess.loadMatches(KEY, "today", TODAY);
  assert.equal(api.calls.length, paid);
});

test("après 6 h, la liste et les cotes sont redemandées", async () => {
  const routes = realRoutes();
  const api = fakeSportApi(routes);
  const dir = tempDir();
  await new SportApiService(api.http, new DiskCache(dir, () => NOW), () => NOW).loadMatches(KEY, "today", TODAY);
  const before = api.calls.length;

  // Même liste décalée de 7 h : les matchs de 15 h passent à 22 h, encore à venir.
  const later = NOW + 7 * HOUR;
  const shifted = { featuredEvents: FEATURED.featuredEvents.map((e: Json) => ({ ...e, startTimestamp: e.startTimestamp + 7 * 3600 })) };
  routes[PATHS.featured] = shifted;
  const result = await new SportApiService(api.http, new DiskCache(dir, () => later), () => later).loadMatches(KEY, "today", TODAY);

  assert.deepEqual(api.calls.slice(before), [PATHS.featured, PATHS.odds(TODAY)]);
  assert.ok(result.matches.length > 0);
});

test("un match commencé depuis la mise en cache n'est plus proposé avant-match", async () => {
  const api = fakeSportApi(realRoutes());
  const dir = tempDir();
  await new SportApiService(api.http, new DiskCache(dir, () => NOW), () => NOW).loadMatches(KEY, "today", TODAY);
  const paid = api.calls.length;

  // 17 h UTC, cache encore valide : les matchs de 15 h et 16 h 45 ont commencé.
  const at17 = NOW + 3 * HOUR;
  const result = await new SportApiService(api.http, new DiskCache(dir, () => at17), () => at17).loadMatches(KEY, "today", TODAY);
  assert.equal(api.calls.length, paid);
  assert.ok(result.matches.length > 0);
  assert.ok(result.matches.every((m) => Date.parse(m.matchDate ?? "") > at17));
  assert.equal(result.matches.length, 7);
});

test("date de renouvellement du quota tirée de l'en-tête de l'API", async () => {
  const http: HttpFetch = async () => ({
    status: 200,
    body: { featuredEvents: [] },
    headers: { "x-ratelimit-requests-limit": "50", "x-ratelimit-requests-remaining": "44", "x-ratelimit-requests-reset": "86400" },
  });
  const result = await new SportApiService(http, tempDisk(() => NOW), () => NOW).loadMatches(KEY, "today", TODAY);
  assert.deepEqual(result.quota, { current: 6, limit_day: 50, resetAt: new Date(NOW + 86_400_000).toISOString() });
  assert.equal(result.matches.length, 0);
  assert.match(result.message, /Aucun match important à venir aujourd'hui/);
});

test("chaque clé ne voit que son propre quota", async () => {
  const http: HttpFetch = async (_url, headers) => ({
    status: 200,
    body: { featuredEvents: [] },
    headers: headers["x-rapidapi-key"] === KEY
      ? { "x-ratelimit-requests-limit": "50", "x-ratelimit-requests-remaining": "40" }
      : {},
  });
  const service = new SportApiService(http, tempDisk(() => NOW), () => NOW);
  const first = await service.loadMatches(KEY, "today", TODAY);
  const other = await service.loadMatches("autre0msh0cle0jsn0test", "today", TODAY);
  assert.deepEqual(first.quota, { current: 10, limit_day: 50 });
  assert.equal(other.quota, null);
});

test("clé non abonnée et quota épuisé deviennent des erreurs explicites", async () => {
  const refused = fakeSportApi({ [PATHS.featured]: 403 });
  await assert.rejects(
    new SportApiService(refused.http, tempDisk(() => NOW), () => NOW).loadMatches(KEY, "today", TODAY),
    (err: unknown) => err instanceof ApiError && err.status === 401,
  );
  const exhausted = fakeSportApi({ [PATHS.featured]: 429 });
  await assert.rejects(
    new SportApiService(exhausted.http, tempDisk(() => NOW), () => NOW).loadMatches(KEY, "today", TODAY),
    (err: unknown) => err instanceof ApiError && err.status === 429,
  );
});

test("matchs en direct : classés par importance, jamais gardés sur disque", async () => {
  const live = {
    events: [
      { id: 1, startTimestamp: Math.floor(NOW / 1000) - 1800, status: { type: "inprogress", description: "1st half" }, homeTeam: { id: 1, name: "Petit" }, awayTeam: { id: 2, name: "Club" }, homeScore: { current: 0 }, awayScore: { current: 1 }, tournament: { name: "Régionale", priority: 1, uniqueTournament: { id: 9, name: "Régionale" } } },
      { id: 2, startTimestamp: Math.floor(NOW / 1000) - 900, status: { type: "inprogress", description: "1st half" }, homeTeam: { id: 3, name: "Grand" }, awayTeam: { id: 4, name: "Club" }, homeScore: { current: 2 }, awayScore: { current: 2 }, tournament: { name: "Élite", priority: 500, uniqueTournament: { id: 8, name: "Élite" } } },
    ],
  };
  const api = fakeSportApi({ [PATHS.live]: live });
  const disk = tempDisk(() => NOW);
  const result = await new SportApiService(api.http, disk, () => NOW).loadMatches(KEY, "live", TODAY);
  assert.deepEqual(result.matches.map((m) => m.fixtureId), [2, 1]);
  assert.equal(result.matches[0].status, "LIVE");
  assert.deepEqual(result.matches[0].liveGoals, { home: 2, away: 2 });
  assert.equal(result.matches[0].lambda, null);

  await new SportApiService(api.http, disk, () => NOW).loadMatches(KEY, "live", TODAY);
  assert.equal(api.calls.filter((c) => c === PATHS.live).length, 2);
});
