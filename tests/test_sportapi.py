"""Tests du client SportAPI, du cache disque partagé et du choix du fournisseur d'app.py."""

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import app  # noqa: E402

FIXTURES = ROOT / "tests" / "fixtures" / "sportapi"
TODAY = "2026-10-13"
NOW = 1_791_900_000.0  # 13 octobre 2026, 14 h UTC : avant le premier coup d'envoi
KEY = "0000test0000msh0000fake0000jsn0000"
APISPORTS_KEY = "0123456789abcdef0123456789abcdef"
# Nom de fichier vérifié aussi par tests/sportApi.test.ts : le cache est partagé avec Node.
FEATURED_CACHE_FILE = "34c23bb8e8ed29eed7f83f0ea3a1871d8344eaa9.json"

FEATURED_PATH = "/odds/1/featured-events-by-popularity/football"
LIVE_PATH = "/sport/football/events/live"


def odds_path(day):
    return f"/sport/football/odds/1/{day}"


def seasons_path(league):
    return f"/unique-tournament/{league}/seasons"


def standings_path(league, season):
    return f"/unique-tournament/{league}/season/{season}/standings/total"


def load(name):
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


FEATURED = load("featured.json")
ODDS = load("odds-2026-10-13.json")


def standings(team_ids, matches):
    return {"standings": [{"rows": [
        {"team": {"id": tid}, "matches": matches, "scoresFor": matches + i, "scoresAgainst": matches + len(team_ids) - i}
        for i, tid in enumerate(team_ids)]}]}


def real_routes():
    return {
        FEATURED_PATH: FEATURED,
        odds_path(TODAY): ODDS,
        seasons_path(7): load("seasons-7.json"),
        seasons_path(178): {"seasons": [{"id": 70001}]},
        standings_path(178, 70001): standings([197994, 37572, 247090, 8091, 11, 12, 13, 14, 15, 16], 30),
        seasons_path(2120): {"seasons": [{"id": 70002}]},
        standings_path(2120, 70002): standings([306937, 274374, 853572, 213003, 21, 22, 23, 24], 6),
    }


class FakeSportApi:
    def __init__(self, routes, remaining=45):
        self.routes = routes
        self.remaining = remaining
        self.calls = []

    def __call__(self, url, headers, timeout):
        assert headers["x-rapidapi-host"] == "sportapi7.p.rapidapi.com"
        path = url.replace(app.SPORTAPI_BASE_URL, "")
        self.calls.append(path)
        self.remaining = max(0, self.remaining - 1)
        quota = {"X-RateLimit-Requests-Limit": "50", "X-RateLimit-Requests-Remaining": str(self.remaining)}
        body = self.routes.get(path)
        if body is None:
            return 404, None, quota
        if isinstance(body, int):
            return body, {"message": "erreur"}, quota
        return 200, body, quota


class SportApiTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self._tmp.name)

    def tearDown(self):
        self._tmp.cleanup()

    def client(self, fake, now=NOW):
        return app.SportApiClient(fake, disk=app.DiskCache(self.dir, clock=lambda: now), clock=lambda: now)

    def test_cotes_fractionnaires(self):
        self.assertEqual(app.fractional_to_decimal("9/10"), 1.9)
        self.assertEqual(app.fractional_to_decimal("5/4"), 2.25)
        self.assertEqual(app.fractional_to_decimal(1.85), 1.85)
        self.assertIsNone(app.fractional_to_decimal("0/1"))
        self.assertIsNone(app.fractional_to_decimal("abc"))
        self.assertIsNone(app.fractional_to_decimal(None))

    def test_synchronisation_du_jour(self):
        fake = FakeSportApi(real_routes())
        result = self.client(fake).load_matches(KEY, "today", TODAY)
        # Parmi les plus suivis, le modèle du marché suffit : seuls la liste et les cotes sont payées.
        self.assertEqual(fake.calls, [FEATURED_PATH, odds_path(TODAY)])
        self.assertEqual(result["provider"], "sportapi")
        self.assertEqual(result["quota"], {"current": 7, "limit_day": 50})
        self.assertEqual(result["quota_period"], "mois")
        matches = result["matches"]
        self.assertEqual(len(matches), 15)
        lens = next(m for m in matches if m["fixture_id"] == 16939003)
        self.assertEqual(lens["odds_1"], 1 + 8 / 5)
        self.assertIsNone(lens["lambda_home"])
        self.assertIn("Début de compétition (journée 2)", lens["model_source"])
        estonia = next(m for m in matches if m["fixture_id"] == 15432420)
        self.assertEqual(estonia["model_source"], "Classement non chargé : choisissez cette compétition pour l'analyser")
        self.assertEqual(sum(m["lambda_home"] is not None for m in matches), 0)
        # Sans modèle indépendant, jamais de recommandation ; les cotes donnent les probabilités.
        self.assertEqual(app.evaluate_match(lens, 10000, 0.25)["status"], "modele_indisponible")
        analysis = app.analyze_markets(lens, None)
        self.assertEqual(analysis["source"], "marche")

    def test_ligue_des_champions_prochaine_journee(self):
        now = 1_792_051_200.0  # jeudi 15 octobre 2026, 8 h UTC
        following = load("ucl-next-2026-10-15.json")
        markets = load("event-odds-ucl-2026-10-20.json")
        odds_by_day = {"2026-10-20": {"odds": {}}, "2026-10-21": {"odds": {}}}
        for event_id, body in markets.items():
            event = next(e for e in following["events"] if str(e["id"]) == event_id)
            day = app._utc_date(event["startTimestamp"])
            odds_by_day[day]["odds"][event_id] = next(m for m in body["markets"] if m["marketId"] == 1)
        routes = {seasons_path(7): load("seasons-7.json"), "/unique-tournament/7/season/96518/events/next/0": following,
                  odds_path("2026-10-20"): odds_by_day["2026-10-20"], odds_path("2026-10-21"): odds_by_day["2026-10-21"]}
        fake = FakeSportApi(routes)
        client = self.client(fake, now)
        today = client.load_matches(KEY, "today", "2026-10-15", "ucl")
        self.assertEqual(today["matches"], [])
        self.assertIn("la prochaine journée commence le mardi 20 octobre", today["message"])
        result = client.load_matches(KEY, "next", "2026-10-15", "ucl")
        self.assertEqual(fake.calls, [seasons_path(7), "/unique-tournament/7/season/96518/events/next/0",
                                      odds_path("2026-10-20"), odds_path("2026-10-21")])
        self.assertEqual(len(result["matches"]), 18)
        self.assertEqual(result["message"],
                         "Ligue des champions · journée 3 : 18 matchs, 5 avec cotes, 0 modélisés par le classement")
        self.assertEqual(result["matches"][0]["fixture_id"], 16938793)

    def test_championnat_classement_paye_une_fois(self):
        start = int(NOW) + 3 * 3600

        def event(event_id, home, away, round_number, offset=0):
            return {"id": event_id, "startTimestamp": start + offset, "status": {"type": "notstarted"},
                    "homeTeam": {"id": home, "name": f"Club {home}"}, "awayTeam": {"id": away, "name": f"Club {away}"},
                    "tournament": {"name": "Premier League", "category": {"name": "England"},
                                   "uniqueTournament": {"id": 17, "name": "Premier League"}},
                    "roundInfo": {"round": round_number}}

        events = [event(501, 1, 2, 10), event(502, 3, 4, 10, 600), event(503, 1, 3, 11, 7 * 86400)]
        choices = {"choices": [{"name": "1", "fractionalValue": "6/5"}, {"name": "X", "fractionalValue": "5/2"},
                               {"name": "2", "fractionalValue": "9/4"}]}
        routes = {seasons_path(17): {"seasons": [{"id": 900}]},
                  "/unique-tournament/17/season/900/events/next/0": {"events": events},
                  odds_path(TODAY): {"odds": {"501": choices, "502": choices}},
                  standings_path(17, 900): standings([1, 2, 3, 4, 5, 6], 9),
                  FEATURED_PATH: {"featuredEvents": [events[0]]}}
        fake = FakeSportApi(routes)
        league = self.client(fake).load_matches(KEY, "next", TODAY, "epl")
        self.assertEqual(fake.calls, [seasons_path(17), "/unique-tournament/17/season/900/events/next/0",
                                      odds_path(TODAY), standings_path(17, 900)])
        self.assertEqual([m["fixture_id"] for m in league["matches"]], [501, 502])
        self.assertTrue(all(m["lambda_home"] is not None for m in league["matches"]))
        before = len(fake.calls)
        featured = self.client(fake).load_matches(KEY, "today", TODAY)
        self.assertEqual(fake.calls[before:], [FEATURED_PATH])
        self.assertIsNotNone(featured["matches"][0]["lambda_home"])

    def test_cotes_completes_a_la_demande(self):
        markets = load("event-odds-ucl-2026-10-20.json")
        fake = FakeSportApi({"/event/16938793/odds/1/all": markets["16938793"]})
        client = self.client(fake)
        self.assertIsNone(client.cached_event_odds(KEY, 16938793))
        result = client.event_odds(KEY, 16938793)
        self.assertEqual(result["odds"]["1N"], 1.5)
        self.assertEqual(result["odds"]["htN"], 2.75)
        self.assertEqual(len(result["odds"]), 19)
        self.assertEqual(client.cached_event_odds(KEY, 16938793), result["odds"])
        client.event_odds(KEY, 16938793)
        self.assertEqual(len(fake.calls), 1)
        with self.assertRaises(app.ApiError) as missing:
            client.event_odds(KEY, 1)
        self.assertEqual(missing.exception.status, 404)

    def test_cache_disque_partage_avec_node(self):
        fake = FakeSportApi(real_routes())
        first = self.client(fake).load_matches(KEY, "today", TODAY)
        entry = json.loads((self.dir / FEATURED_CACHE_FILE).read_text(encoding="utf-8"))
        self.assertEqual(entry["storedAt"], int(NOW * 1000))
        self.assertIn("featuredEvents", entry["value"])
        paid = len(fake.calls)
        # Nouveau client, même dossier : aucune requête, quota relu sur disque.
        second = self.client(fake, NOW + 1800).load_matches(KEY, "today", TODAY)
        self.assertEqual(len(fake.calls), paid)
        self.assertEqual(len(second["matches"]), len(first["matches"]))
        self.assertEqual(second["quota"], first["quota"])

    def test_match_commence_exclu(self):
        fake = FakeSportApi(real_routes())
        self.client(fake).load_matches(KEY, "today", TODAY)
        at17 = NOW + 3 * 3600
        result = self.client(fake, at17).load_matches(KEY, "today", TODAY)
        self.assertEqual(len(result["matches"]), 7)
        self.assertTrue(all(m["match_date"] > "2026-10-13T17:00" for m in result["matches"]))

    def test_renouvellement_du_quota(self):
        def fetch(url, headers, timeout):
            return 200, {"featuredEvents": []}, {"X-RateLimit-Requests-Limit": "50",
                                                 "X-RateLimit-Requests-Remaining": "44",
                                                 "X-RateLimit-Requests-Reset": "86400"}

        result = self.client(fetch).load_matches(KEY, "today", TODAY)
        self.assertEqual(result["quota"], {"current": 6, "limit_day": 50, "resetAt": "2026-10-14T14:00:00Z"})
        self.assertEqual(result["matches"], [])

    def test_erreurs_explicites(self):
        with self.assertRaises(app.ApiError) as refused:
            self.client(FakeSportApi({FEATURED_PATH: 403})).load_matches(KEY, "today", TODAY)
        self.assertEqual(refused.exception.status, 401)
        with self.assertRaises(app.ApiError) as exhausted:
            self.client(FakeSportApi({FEATURED_PATH: 429})).load_matches(KEY, "today", TODAY)
        self.assertEqual(exhausted.exception.status, 429)

    def test_direct_jamais_sur_disque(self):
        live = {"events": [
            {"id": 1, "startTimestamp": int(NOW) - 1800, "status": {"type": "inprogress"}, "homeTeam": {"id": 1, "name": "Petit"},
             "awayTeam": {"id": 2, "name": "Club"}, "homeScore": {"current": 0}, "awayScore": {"current": 1},
             "tournament": {"priority": 1, "uniqueTournament": {"id": 9}}},
            {"id": 2, "startTimestamp": int(NOW) - 900, "status": {"type": "inprogress"}, "homeTeam": {"id": 3, "name": "Grand"},
             "awayTeam": {"id": 4, "name": "Club"}, "homeScore": {"current": 2}, "awayScore": {"current": 2},
             "tournament": {"priority": 500, "uniqueTournament": {"id": 8}}},
        ]}
        fake = FakeSportApi({LIVE_PATH: live})
        result = self.client(fake).load_matches(KEY, "live", TODAY)
        self.assertEqual([m["fixture_id"] for m in result["matches"]], [2, 1])
        self.assertEqual(result["matches"][0]["status"], "LIVE")
        self.assertEqual(result["matches"][0]["live_goals"], {"home": 2, "away": 2})
        self.client(fake).load_matches(KEY, "live", TODAY)
        self.assertEqual(fake.calls.count(LIVE_PATH), 2)


class ProviderChoiceTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()

    def tearDown(self):
        self._tmp.cleanup()

    def facade(self, subscribed):
        calls = []
        sportapi = FakeSportApi(real_routes())

        def fetch(url, headers, timeout):
            calls.append(url)
            if url.startswith(app.SPORTAPI_BASE_URL):
                return sportapi(url, headers, timeout)
            if url.endswith("/status") and "rapidapi" in url:
                return (200, {"response": {"account": {"firstname": "Ada"}}}, {}) if subscribed else (403, {}, {})
            return 404, {}, {}

        disk = app.DiskCache(self._tmp.name, clock=lambda: NOW)
        return app.FootballDataClient(fetch, clock=lambda: NOW, disk=disk), calls

    def test_cle_rapidapi_sans_api_football(self):
        client, calls = self.facade(subscribed=False)
        result = client.load_matches(f" {KEY} ", "today", TODAY)
        self.assertEqual(result["provider"], "sportapi")
        client.load_matches(KEY, "today", TODAY)
        self.assertEqual(sum(u.endswith("/v3/status") for u in calls), 1)

    def test_cle_rapidapi_abonnee_a_api_football(self):
        client, calls = self.facade(subscribed=True)
        with mock.patch.object(client.api_football, "load_matches", return_value={"provider": "api-football"}) as af:
            result = client.load_matches(KEY, "today", TODAY)
        self.assertEqual(result["provider"], "api-football")
        af.assert_called_once()
        self.assertFalse(any(u.startswith(app.SPORTAPI_BASE_URL) for u in calls))

    def test_competition_et_cotes_completes(self):
        client, calls = self.facade(subscribed=False)
        with mock.patch.object(client.sportapi, "load_matches", return_value={"provider": "sportapi"}) as sport:
            client.load_matches(KEY, "next", TODAY, "ucl")
        sport.assert_called_once_with(KEY, "next", TODAY, "ucl")
        with mock.patch.object(client.sportapi, "event_odds", return_value={"odds": {"1N": 1.5}}) as odds:
            self.assertEqual(client.event_odds(KEY, 16938793)["odds"]["1N"], 1.5)
        odds.assert_called_once()
        subscribed, _ = self.facade(subscribed=True)
        with self.assertRaises(app.ApiError) as refused:
            subscribed.event_odds(KEY, 1)
        self.assertEqual(refused.exception.status, 400)

    def test_cle_api_sports(self):
        client, calls = self.facade(subscribed=False)
        with mock.patch.object(client.api_football, "load_matches", return_value={"provider": "api-football"}):
            client.load_matches(APISPORTS_KEY, "today", TODAY)
        self.assertEqual(calls, [])

    def test_cle_configuree(self):
        with tempfile.TemporaryDirectory() as folder:
            env = Path(folder) / ".env"
            env.write_text('# commentaire\nRAPIDAPI_KEY="cle-du-fichier"\nAUTRE=1\n', encoding="utf-8")
            self.assertEqual(app._read_env_file(env), {"RAPIDAPI_KEY": "cle-du-fichier", "AUTRE": "1"})
        with mock.patch.dict(os.environ, {"API_FOOTBALL_KEY": "", "RAPIDAPI_KEY": " cle-env ", "SPORTAPI_KEY": ""}):
            with mock.patch.object(app, "_read_env_file", return_value={}):
                self.assertEqual(app.configured_football_key(), "cle-env")
        with mock.patch.dict(os.environ, {"API_FOOTBALL_KEY": "", "RAPIDAPI_KEY": "", "SPORTAPI_KEY": ""}):
            with mock.patch.object(app, "_read_env_file", return_value={"SPORTAPI_KEY": "cle-fichier"}):
                self.assertEqual(app.configured_football_key(), "cle-fichier")

    def test_libelles_des_paris(self):
        match = {"home_team": "PSG", "away_team": "Barça"}
        self.assertEqual(app.selection_label("1N", match), "PSG gagne ou match nul")
        self.assertEqual(app.selection_label("htN", match), "Match nul à la mi-temps")
        self.assertEqual(sorted(app.selection_label(k, match) and k for k, _ in app.SELECTIONS),
                         sorted(k for k, _ in app.SELECTIONS))
        self.assertEqual(app.format_decimal(1.3), "1,30")


if __name__ == "__main__":
    unittest.main()
