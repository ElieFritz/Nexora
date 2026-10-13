"""Tests du moteur Python d'app.py : invariants, parité avec le moteur TypeScript, performance."""

import json
import math
import subprocess
import sys
import time
import unittest
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import app  # noqa: E402

FIXTURES = ROOT / "tests" / "fixtures"


def load(name):
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


def to_py_match(m):
    return {
        "fixture_id": m["fixtureId"], "home_team": m["homeTeam"], "away_team": m["awayTeam"],
        "status": m.get("status"), "lambda_home": m["lambda"], "mu_away": m["mu"], "rho": m["rho"],
        "odds_1": m["odds1"], "odds_N": m["oddsN"], "odds_2": m["odds2"], "odds_over25": m["oddsOver25"],
        "odds_over35": m["oddsOver35"], "odds_btts": m["oddsBtts"],
        "odds_handicap_minus2": m["oddsHandicapMinus2"], "odds_source": m.get("oddsSource"),
    }


def to_py_selection(s):
    return {"key": s["key"], "label": s["label"], "match_label": s["matchLabel"], "fixture_id": s["fixtureId"],
            "prob": s["prob"], "odds": s["odds"], "ev": s["ev"]}


class ScoreModelTests(unittest.TestCase):
    RATES = [(0.4, 0.3, -0.06), (1.3, 1.1, -0.1), (2.7, 1.7, -0.06), (4.8, 2.1, 0.05), (7.4, 0.3, -0.06)]

    def test_masse_totale_sans_renormalisation(self):
        for lam, mu, rho in self.RATES:
            model = app.score_model(lam, mu, rho)
            self.assertLess(model["tail_mass"], 1e-11)
            m = model["markets"]
            self.assertAlmostEqual(m["home"] + m["draw"] + m["away"], 1.0, delta=1e-11)

    def test_grille_adaptative(self):
        model = app.score_model(7.4, 0.3, -0.06)
        self.assertGreater(model["grid_size"], 20)
        self.assertEqual(model["display_matrix"].shape, (8, 8))

    def test_formes_fermees(self):
        for lam, mu, rho in self.RATES:
            m = app.score_model(lam, mu, rho)["markets"]
            e, t = math.exp(-(lam + mu)), lam + mu
            p0 = e * (1 - lam * mu * rho)
            p1 = e * (mu * (1 + lam * rho) + lam * (1 + mu * rho))
            p2 = e * (t * t / 2 - rho * lam * mu)
            self.assertAlmostEqual(m["over25"], 1 - p0 - p1 - p2, delta=1e-11)
            self.assertAlmostEqual(m["over35"], 1 - e * (1 + t + t * t / 2 + t ** 3 / 6), delta=1e-11)
            btts = (1 - math.exp(-lam)) * (1 - math.exp(-mu)) - rho * lam * mu * e
            self.assertAlmostEqual(m["bttsYes"], btts, delta=1e-11)

    def test_parite_reference_independante(self):
        for case in load("parity_markets.json"):
            markets = app.score_model(case["lambda"], case["mu"], case["rho"])["markets"]
            for key, expected in case["markets"].items():
                self.assertAlmostEqual(markets[key], expected, delta=1e-11, msg=key)

    def test_rho_borne(self):
        low, high = app.rho_bounds(3, 2)
        self.assertEqual(app.score_model(3, 2, -5)["rho"], low)
        self.assertEqual(app.score_model(3, 2, 5)["rho"], high)


class BettingTests(unittest.TestCase):
    def base_match(self, **overrides):
        match = {"fixture_id": 1, "home_team": "Dom", "away_team": "Ext", "status": "NS",
                 "lambda_home": 1.6, "mu_away": 1.0, "rho": -0.06, "odds_1": 2.1, "odds_N": 3.4, "odds_2": 3.6,
                 "odds_over25": 1.9, "odds_over35": 3.2, "odds_btts": 1.85, "odds_handicap_minus2": 7.5}
        match.update(overrides)
        return match

    def test_kelly_et_arrondi(self):
        self.assertAlmostEqual(app.kelly_fraction(0.6, 2.0), 0.2, delta=1e-15)
        self.assertEqual(app.kelly_fraction(0.4, 2.0), 0.0)
        self.assertEqual(app.floor_stake(299.99), 200)
        self.assertEqual(app.floor_stake(300), 300)
        self.assertEqual(app.floor_stake(99), 0)

    def test_aucune_cote_inventee(self):
        empty = {k: None for k in ("odds_1", "odds_N", "odds_2", "odds_over25", "odds_over35", "odds_btts",
                                   "odds_handicap_minus2")}
        self.assertEqual(app.evaluate_match(self.base_match(**empty), 10000, 0.25)["status"], "cotes_indisponibles")

    def test_statuts(self):
        self.assertEqual(app.evaluate_match(self.base_match(lambda_home=None), 10000, 0.25)["status"],
                         "modele_indisponible")
        live = app.evaluate_match(self.base_match(status="2H"), 10000, 0.25)
        self.assertEqual(live["status"], "match_commence")
        self.assertEqual(live["stake"], 0)

    def test_handicap_moins_deux(self):
        result = app.evaluate_match(self.base_match(), 10000, 0.25)
        handicap = next(o for o in result["options"] if o["key"] == "homeMinus2")
        self.assertEqual(handicap["prob"], app.score_model(1.6, 1.0, -0.06)["markets"]["homeMinus2"])

    def test_regles_identiques(self):
        rules = load("parity_betting.json")["rules"]
        mapping = {"minViableProb": "min_viable_prob", "minRetainedProb": "min_retained_prob",
                   "minRetainedEv": "min_retained_ev", "comboKellyFactor": "combo_kelly_factor",
                   "maxTicketFraction": "max_ticket_fraction", "maxTicketsTotalFraction": "max_tickets_total_fraction",
                   "maxLegsPerTicket": "max_legs_per_ticket", "stakeUnit": "stake_unit"}
        self.assertEqual({py: rules[camel] for camel, py in mapping.items()}, app.RULES)

    def test_decisions_vecteurs(self):
        for i, case in enumerate(load("parity_betting.json")["decisions"]):
            result = app.evaluate_match(to_py_match(case["match"]), case["bankroll"], case["kellyC"])
            expected = case["expected"]
            self.assertEqual(result["status"], expected["status"], i)
            self.assertEqual(result["best"]["key"] if result["best"] else None, expected["bestKey"], i)
            self.assertAlmostEqual(result["kelly_fraction"], expected["kellyFraction"], delta=1e-12)
            self.assertEqual(result["stake"], expected["stake"], i)

    def test_tickets_vecteurs(self):
        for i, case in enumerate(load("parity_betting.json")["tickets"]):
            tickets = app.build_tickets([to_py_selection(s) for s in case["selections"]], case["bankroll"],
                                        case["kellyC"])
            self.assertEqual(len(tickets), len(case["expected"]), i)
            for ticket, expected in zip(tickets, case["expected"]):
                self.assertEqual(ticket["kind"], expected["kind"])
                self.assertEqual([s["fixture_id"] for s in ticket["selections"]], expected["fixtureIds"])
                self.assertEqual(ticket["stake"], expected["stake"])
                self.assertEqual(ticket["playable"], expected["playable"])

    def test_tickets_plafonds_sans_plancher(self):
        selections = [{"key": "home", "label": f"S{i}", "match_label": f"M{i}", "fixture_id": i, "prob": p,
                       "odds": o, "ev": p * o - 1} for i, (p, o) in enumerate([(0.9, 1.6), (0.88, 1.7), (0.86, 1.75)])]
        for bankroll in (500, 1_000_000):
            tickets = app.build_tickets(selections, bankroll, 1.0)
            self.assertLessEqual(sum(t["kelly_fraction"] for t in tickets), app.RULES["max_tickets_total_fraction"] + 1e-12)
            for ticket in tickets:
                self.assertLessEqual(ticket["stake"], bankroll * ticket["kelly_fraction"] + 1e-9)


class FitTests(unittest.TestCase):
    def test_parite_ajustement(self):
        fixture = load("parity_fit.json")
        fit = app.fit_dixon_coles(fixture["results"], reference_time=fixture["options"]["referenceTime"])
        expected = fixture["expected"]
        self.assertEqual(fit["teams"], expected["teams"])
        self.assertTrue(fit["converged"])
        np.testing.assert_allclose(fit["attack"], expected["attack"], rtol=1e-9)
        np.testing.assert_allclose(fit["defence"], expected["defence"], rtol=1e-9)
        self.assertAlmostEqual(fit["rho"], expected["rho"], delta=1e-9)

    def test_parametres_retrouves(self):
        rng = np.random.default_rng(42)
        n = 20
        attack = np.exp(rng.normal(0, 0.25, n))
        attack /= attack.mean()
        defence = np.exp(rng.normal(0, 0.2, n))
        defence /= defence.mean()
        results = []
        for h in range(n):
            for a in range(n):
                if h != a:
                    results.append({"home": f"T{h:02d}", "away": f"T{a:02d}",
                                    "homeGoals": int(rng.poisson(1.2 * 1.3 * attack[h] * defence[a])),
                                    "awayGoals": int(rng.poisson(1.2 * attack[a] * defence[h])),
                                    "timestamp": float(len(results)) * app.DAY_MS})
        fit = app.fit_dixon_coles(results, xi_per_day=0.0)
        self.assertTrue(fit["converged"])
        self.assertGreater(np.corrcoef(np.log(fit["attack"]), np.log(attack))[0, 1], 0.8)
        self.assertLess(abs(fit["home_advantage"] - 1.3), 0.15)
        total = sum(sum(app.predict_rates(fit, r["home"], r["away"])[k] for k in ("lambda", "mu")) for r in results)
        observed = sum(r["homeGoals"] + r["awayGoals"] for r in results)
        self.assertLess(abs(total - observed) / observed, 0.02)

    def test_historique_insuffisant(self):
        results = [{"home": "A", "away": "B", "homeGoals": 2, "awayGoals": 1, "timestamp": 0},
                   {"home": "B", "away": "A", "homeGoals": 0, "awayGoals": 0, "timestamp": app.DAY_MS}]
        fit = app.fit_dixon_coles(results)
        self.assertIsNone(app.predict_rates(fit, "A", "Z"))
        self.assertIsNone(app.predict_rates(fit, "A", "B"))
        self.assertIsNotNone(app.predict_rates(fit, "A", "B", 1))


class AppTests(unittest.TestCase):
    def test_demo_identique_au_front(self):
        demo_ts = json.loads((ROOT / "src" / "data" / "demoMatches.json").read_text(encoding="utf-8"))
        self.assertEqual(len(demo_ts), len(app.DEMO_MATCHES))
        for ts, py in zip(demo_ts, app.DEMO_MATCHES):
            converted = to_py_match(ts)
            for key, value in converted.items():
                self.assertEqual(py[key], value, key)

    def test_demo_sans_fausse_valeur(self):
        for match in app.DEMO_MATCHES:
            result = app.evaluate_match(match, 10000, 0.25)
            self.assertNotEqual(result["status"], "retenu")
            total = result["model"]["lambda"] + result["model"]["mu"]
            self.assertTrue(2.0 < total < 4.0, total)

    def test_moteur_importable_sans_streamlit(self):
        code = "import sys; sys.path.insert(0, r'%s'); import app; print('streamlit' in sys.modules)" % ROOT
        out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True)
        self.assertEqual(out.stdout.strip(), "False")

    def test_carte_ticket_echappe_le_html(self):
        selection = {"key": "home", "label": "<b>x</b>", "match_label": "A <script> B", "fixture_id": 1,
                     "prob": 0.6, "odds": 1.9, "ev": 0.14}
        ticket = {"title": "T", "selections": [selection], "playable": False, "stake": 0, "cum_odds": 1.9,
                  "joint_prob": 0.6, "ev_global": 0.14, "potential_win": 0}
        rendered = app.ticket_card_html(ticket)
        self.assertNotIn("<script>", rendered)
        self.assertIn("&lt;script&gt;", rendered)

    def test_performance_moteur(self):
        start = time.perf_counter()
        for match in app.DEMO_MATCHES * 2:
            app.evaluate_match(match, 10000, 0.25)
        elapsed = time.perf_counter() - start
        # Avant optimisation : environ 120 ms pour 12 matchs.
        self.assertLess(elapsed, 0.05, f"{elapsed * 1000:.1f} ms pour 12 matchs")


if __name__ == "__main__":
    unittest.main()
