"""Tests du client API-Football d'app.py avec un faux transport HTTP."""

import sys
import threading
import time
import unittest
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import app  # noqa: E402

TODAY = "2026-10-13"
NOW_MS = 1_791_882_000_000.0


def fixture(fid, home, away, short, league=39):
    return {
        "fixture": {"id": fid, "date": f"{TODAY}T18:00:00+00:00", "timestamp": NOW_MS / 1000 + fid,
                    "status": {"short": short, "long": short, "elapsed": None if short == "NS" else 55}},
        "league": {"id": league, "season": 2026, "name": "Premier League", "country": "England"},
        "teams": {"home": {"id": home, "name": f"Equipe {home:02d}"}, "away": {"id": away, "name": f"Equipe {away:02d}"}},
        "goals": {"home": None if short == "NS" else 1, "away": None if short == "NS" else 0},
    }


def history_body():
    rng = np.random.default_rng(5)
    attack = np.exp(rng.normal(0, 0.25, 20))
    defence = np.exp(rng.normal(0, 0.2, 20))
    items = []
    for h in range(1, 21):
        for a in range(1, 21):
            if h == a:
                continue
            hg = int(rng.poisson(1.2 * 1.3 * attack[h - 1] * defence[a - 1]))
            ag = int(rng.poisson(1.2 * attack[a - 1] * defence[h - 1]))
            items.append({"fixture": {"id": 90000 + len(items), "timestamp": NOW_MS / 1000 - 86400 * (len(items) % 200),
                                      "status": {"short": "FT"}},
                          "teams": {"home": {"id": h, "name": f"Equipe {h:02d}"}, "away": {"id": a, "name": f"Equipe {a:02d}"}},
                          "goals": {"home": hg, "away": ag}, "score": {"fulltime": {"home": hg, "away": ag}}})
    return {"response": items}


ODDS_ITEM = {"fixture": {"id": 1}, "bookmakers": [{"name": "Bet365", "bets": [
    {"id": 1, "name": "Match Winner", "values": [{"value": "Home", "odd": "1.80"}, {"value": "Draw", "odd": "3.60"},
                                                  {"value": "Away", "odd": "4.50"}]},
    {"id": 5, "name": "Goals Over/Under", "values": [{"value": "Over 2.5", "odd": "1.90"}]},
    {"id": 8, "name": "Both Teams Score", "values": [{"value": "Yes", "odd": "1.75"}]},
]}]}


class FakeApi:
    def __init__(self, handler):
        self.handler = handler
        self.calls = []
        self.in_flight = 0
        self.max_in_flight = 0
        self.lock = threading.Lock()

    def __call__(self, url, headers, timeout):
        with self.lock:
            self.calls.append(url)
            self.in_flight += 1
            self.max_in_flight = max(self.max_in_flight, self.in_flight)
        time.sleep(0.01)
        with self.lock:
            self.in_flight -= 1
        return self.handler(url)


def standard_handler(url):
    if "rapidapi" in url and url.endswith("/status"):
        return 403, {}, {}
    if url.endswith("/status"):
        return 200, {"response": {"account": {"firstname": "Ada"}, "requests": {"current": 3, "limit_day": 100}}}, {}
    if f"/fixtures?date={TODAY}" in url:
        return 200, {"response": [fixture(2, 3, 4, "NS"), fixture(1, 1, 2, "NS"), fixture(3, 5, 6, "FT")]}, {}
    if "/odds?" in url:
        return 200, {"paging": {"total": 1}, "response": [ODDS_ITEM]}, {
            "X-RateLimit-Requests-Limit": "100", "X-RateLimit-Requests-Remaining": "90"}
    if "/fixtures?league=39&season=2026" in url:
        return 200, HISTORY, {}
    if "/fixtures?live=all" in url:
        return 200, {"response": [fixture(7, 1, 2, "1H"), fixture(8, 3, 4, "2H")]}, {}
    return 404, {}, {}


HISTORY = history_body()


class ApiClientTests(unittest.TestCase):
    def client(self, handler=standard_handler):
        fake = FakeApi(handler)
        return app.ApiFootballClient(fake, clock=lambda: NOW_MS / 1000), fake

    def test_chargement_du_jour(self):
        client, fake = self.client()
        result = client.load_matches("cle", "today", TODAY)
        matches = result["matches"]
        self.assertEqual([m["fixture_id"] for m in matches], [1, 2])
        self.assertEqual(matches[0]["odds_1"], 1.8)
        self.assertIsNone(matches[0]["odds_over35"])
        for key in ("odds_1", "odds_N", "odds_2", "odds_over25", "odds_over35", "odds_btts", "odds_handicap_minus2"):
            self.assertIsNone(matches[1][key])
        for match in matches:
            self.assertIsNotNone(match["lambda_home"], match["model_source"])
            self.assertIn("Dixon-Coles MLE", match["model_source"])
        self.assertEqual(result["quota"], {"current": 10, "limit_day": 100})
        self.assertGreaterEqual(fake.max_in_flight, 2)

    def test_cache_seconde_synchronisation(self):
        client, fake = self.client()
        client.load_matches("cle", "today", TODAY)
        before = len(fake.calls)
        client.load_matches("cle", "today", TODAY)
        self.assertEqual(len(fake.calls), before)

    def test_mode_live_sans_cotes_ni_historique(self):
        client, fake = self.client()
        result = client.load_matches("cle", "live", TODAY)
        self.assertEqual(len(result["matches"]), 2)
        self.assertFalse(any("/odds" in u or "league=" in u for u in fake.calls))
        for match in result["matches"]:
            self.assertIsNone(match["lambda_home"])
            self.assertEqual(app.evaluate_match(match, 10000, 0.25)["status"], "match_commence")

    def test_statut_masque_sans_doublon(self):
        def handler(url):
            if url.endswith("/status") or "rapidapi" in url:
                return 403, {}, {}
            return standard_handler(url)

        client, fake = self.client(handler)
        result = client.load_matches("cle", "today", TODAY)
        self.assertEqual(result["source"], "API-Football (API-Sports)")
        self.assertEqual(sum("api-sports.io/fixtures?date=" in u for u in fake.calls), 1)

    def test_cle_invalide(self):
        client, fake = self.client(lambda url: (403, {}, {}))
        with self.assertRaises(app.ApiError) as ctx:
            client.load_matches("mauvaise", "today", TODAY)
        self.assertEqual(ctx.exception.status, 401)

    def test_champ_errors(self):
        client, _ = self.client(lambda url: (200, {"errors": {"requests": "limit"}, "response": []}, {}))
        with self.assertRaises(app.ApiError):
            client.load_matches("cle", "today", TODAY)

    def test_cache_expiration(self):
        clock = [0.0]
        cache = app.TtlCache(clock=lambda: clock[0])
        cache.set("k", 1, 10)
        clock[0] = 9.9
        self.assertEqual(cache.get("k"), 1)
        clock[0] = 10.0
        self.assertIs(cache.get("k"), app._MISSING)


if __name__ == "__main__":
    unittest.main()
