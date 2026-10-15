import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError, type HttpFetch, type HttpResponse } from "../server/apiFootball";
import { PmuService, parisDate, parseParticipants, parseProgramme, pmuDate } from "../server/pmu";
import { readFixture } from "./helpers";

/* Programme et partants réels du 13 octobre 2026, réduits aux champs lus par le serveur. */
type Json = any;
const PROGRAMME = readFixture<Json>("pmu/programme-2026-10-13.json");
const PARTICIPANTS = readFixture<Json>("pmu/participants-R4C3.json");

test("dates au format PMU et journée de Paris", () => {
  assert.equal(pmuDate("2026-10-13"), "13102026");
  // 23 h 30 à Paris (UTC+2) : encore le 13 ; 0 h 30 : déjà le 14.
  assert.equal(parisDate(new Date(Date.UTC(2026, 9, 13, 21, 30))), "2026-10-13");
  assert.equal(parisDate(new Date(Date.UTC(2026, 9, 13, 22, 30))), "2026-10-14");
});

test("programme réel : réunions, courses, statuts, Quinté+ et arrivées", () => {
  const reunions = parseProgramme(PROGRAMME);
  assert.deepEqual(reunions.map((r) => [r.num, r.hippodrome, r.pays, r.courses.length]), [
    [1, "ParisLongchamp", "FRA", 9],
    [4, "VINCENNES", "FRA", 8],
  ]);

  const quinte = reunions[0].courses[0];
  assert.equal(quinte.quinte, true);
  assert.equal(quinte.terminee, true);
  assert.equal(quinte.discipline, "PLAT");
  assert.equal(quinte.heureDepart, "2026-10-13T11:55:00.000Z");
  assert.deepEqual(quinte.arrivee, [[9], [16], [2], [14], [1]]);
  assert.equal(reunions.flatMap((r) => r.courses).filter((c) => c.quinte).length, 1);

  // « FIN_COURSE » : la course est courue même avant l'arrivée définitive.
  assert.equal(reunions[0].courses[2].terminee, true);
  const next = reunions[1].courses[2];
  assert.equal(next.num, 3);
  assert.equal(next.statut, "ROUGE_AUX_PARTANTS");
  assert.equal(next.terminee, false);
  assert.equal(next.arrivee, null);
  assert.equal(next.partants, 17);
  assert.equal(next.distance, 2850);
});

test("arrivée avec ex aequo : les numéros restent groupés", () => {
  const body = {
    programme: {
      reunions: [{ numOfficiel: 1, courses: [{ numOrdre: 1, statut: "ARRIVEE_DEFINITIVE", ordreArrivee: [[3], [8], [1, 6], [2], [5], [4]] }] }],
    },
  };
  assert.deepEqual(parseProgramme(body)[0].courses[0].arrivee, [[3], [8], [1, 6], [2]]);
});

test("partants réels : cote en direct, sinon cote du matin, non-partants exclus", () => {
  const runners = parseParticipants(PARTICIPANTS);
  assert.equal(runners.length, 17);
  assert.deepEqual(runners[0], {
    num: 1,
    nom: "KUROKO LAUAR",
    cote: 43,
    coteType: "direct",
    musique: "0a8a3aDa0a3a2a5a3a7a",
    driver: "M. BARRE",
    courses: 54,
    victoires: 2,
    places: 31,
  });
  assert.deepEqual(runners.map((r) => r.num), [...runners.map((r) => r.num)].sort((a, b) => a - b));

  const edited = structuredClone(PARTICIPANTS);
  edited.participants[0].statut = "NON_PARTANT";
  delete edited.participants[1].dernierRapportDirect;
  delete edited.participants[2].dernierRapportDirect;
  delete edited.participants[2].dernierRapportReference;
  const parsed = parseParticipants(edited);
  assert.equal(parsed.length, 16);
  assert.equal(parsed[0].coteType, "reference");
  assert.equal(parsed[0].cote, PARTICIPANTS.participants[1].dernierRapportReference.rapport);
  assert.equal(parsed[1].cote, null);
  assert.equal(parsed[1].coteType, null);
});

function fakePmu(handler: (url: string) => HttpResponse) {
  const calls: string[] = [];
  const http: HttpFetch = async (url) => {
    calls.push(url);
    return handler(url);
  };
  return { http, calls };
}

test("service PMU : URL officielles, cache court, erreurs explicites", async () => {
  const api = fakePmu((url) =>
    url.includes("/participants")
      ? { status: 200, body: PARTICIPANTS, headers: {} }
      : { status: 200, body: PROGRAMME, headers: {} },
  );
  const service = new PmuService(api.http);
  const reunions = await service.programme("2026-10-13");
  await service.programme("2026-10-13");
  assert.equal(reunions.length, 2);
  assert.deepEqual(api.calls, [
    "https://online.turfinfo.api.pmu.fr/rest/client/1/programme/13102026?meteo=false&specialisation=INTERNET",
  ]);

  const runners = await service.participants("2026-10-13", 4, 3);
  assert.equal(runners.length, 17);
  assert.equal(api.calls[1], "https://online.turfinfo.api.pmu.fr/rest/client/1/programme/13102026/R4/C3/participants?specialisation=INTERNET");

  const missing = new PmuService(fakePmu(() => ({ status: 404, body: null, headers: {} })).http);
  await assert.rejects(missing.programme("2030-01-01"), (err: unknown) => err instanceof ApiError && err.status === 404);
  const broken = new PmuService(fakePmu(() => ({ status: 500, body: null, headers: {} })).http);
  await assert.rejects(broken.participants("2026-10-13", 1, 1), (err: unknown) => err instanceof ApiError && err.status === 502);
});
