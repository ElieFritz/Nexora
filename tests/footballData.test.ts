import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError, type ApiFootballService, type HttpFetch, type SyncMode, type SyncResult } from "../server/apiFootball";
import type { SportApiService } from "../server/sportApi";
import { FootballDataService, isRapidApiKey } from "../server/footballData";

const RAPIDAPI_KEY = "0000test0000msh0000fake0000jsn0000";
const APISPORTS_KEY = "0123456789abcdef0123456789abcdef";

function stub(provider: SyncResult["provider"]) {
  const calls: string[] = [];
  const service = {
    async loadMatches(key: string, mode: SyncMode, today: string, competition = "featured") {
      calls.push(`${key}|${mode}|${today}${competition === "featured" ? "" : `|${competition}`}`);
      return { provider } as SyncResult;
    },
    async eventOdds(key: string, eventId: number) {
      calls.push(`cotes ${eventId}`);
      return { odds: { "1N": 1.5 }, fetchedAt: "2026-10-15T08:00:00.000Z", quota: null };
    },
  };
  return { service, calls };
}

function statusEndpoint(subscribed: boolean) {
  const calls: string[] = [];
  const http: HttpFetch = async (url, headers) => {
    calls.push(`${url}|${headers["x-rapidapi-host"]}`);
    return subscribed
      ? { status: 200, body: { response: { account: { firstname: "Test" } } }, headers: {} }
      : { status: 403, body: { message: "You are not subscribed to this API." }, headers: {} };
  };
  return { http, calls };
}

function facade(subscribed: boolean) {
  const apiFootball = stub("api-football");
  const sportApi = stub("sportapi");
  const status = statusEndpoint(subscribed);
  const service = new FootballDataService(
    apiFootball.service as unknown as ApiFootballService,
    sportApi.service as unknown as SportApiService,
    status.http,
  );
  return { service, apiFootball, sportApi, status };
}

test("reconnaît une clé RapidAPI", () => {
  assert.equal(isRapidApiKey(RAPIDAPI_KEY), true);
  assert.equal(isRapidApiKey(APISPORTS_KEY), false);
});

test("clé RapidAPI sans abonnement API-Football : SportAPI, vérification mise en cache", async () => {
  const { service, apiFootball, sportApi, status } = facade(false);
  const first = await service.loadMatches(` ${RAPIDAPI_KEY} `, "today", "2026-10-13");
  await service.loadMatches(RAPIDAPI_KEY, "next", "2026-10-13");
  assert.equal(first.provider, "sportapi");
  assert.deepEqual(sportApi.calls, [`${RAPIDAPI_KEY}|today|2026-10-13`, `${RAPIDAPI_KEY}|next|2026-10-13`]);
  assert.equal(apiFootball.calls.length, 0);
  assert.deepEqual(status.calls, ["https://api-football-v1.p.rapidapi.com/v3/status|api-football-v1.p.rapidapi.com"]);
});

test("clé RapidAPI abonnée à API-Football : API-Football, plus complet", async () => {
  const { service, apiFootball, sportApi } = facade(true);
  const result = await service.loadMatches(RAPIDAPI_KEY, "today", "2026-10-13");
  assert.equal(result.provider, "api-football");
  assert.equal(apiFootball.calls.length, 1);
  assert.equal(sportApi.calls.length, 0);
});

test("compétition choisie transmise au fournisseur ; cotes complètes avec SportAPI seulement", async () => {
  const sport = facade(false);
  await sport.service.loadMatches(RAPIDAPI_KEY, "next", "2026-10-15", "ucl");
  assert.deepEqual(sport.sportApi.calls, [`${RAPIDAPI_KEY}|next|2026-10-15|ucl`]);
  const odds = await sport.service.eventOdds(RAPIDAPI_KEY, 16938793);
  assert.equal(odds.odds["1N"], 1.5);
  assert.equal(sport.sportApi.calls[1], "cotes 16938793");

  const football = facade(true);
  await assert.rejects(football.service.eventOdds(RAPIDAPI_KEY, 1), (err: unknown) => err instanceof ApiError && err.status === 400);
});

test("clé API-Sports : API-Football directement, sans sonde RapidAPI", async () => {
  const { service, apiFootball, status } = facade(false);
  await service.loadMatches(APISPORTS_KEY, "live", "2026-10-13");
  assert.equal(apiFootball.calls.length, 1);
  assert.equal(status.calls.length, 0);
});
