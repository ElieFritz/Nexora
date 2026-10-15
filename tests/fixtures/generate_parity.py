"""
Génère les vecteurs de référence partagés par les tests Python et TypeScript.

- parity_markets.json : probabilités de marché calculées par une référence indépendante
  (grille 120×120, factorielles par lgamma, aucune optimisation).
- parity_betting.json : règles, décisions par match et tickets produits par app.py.
- parity_fit.json : championnat synthétique et paramètres Dixon-Coles ajustés par app.py.
- parity_standings.json : classement synthétique, forces et buts attendus du modèle de
  Poisson sur le classement (données SportAPI) calculés par app.py.
- parity_market.json : cotes bet365 réelles (fixtures sportapi), lecture des marchés,
  probabilités de Shin, buts attendus déduits des cotes, chance de chaque pari et
  combinés les plus probables, calculés par app.py.

À relancer uniquement après un changement volontaire de spécification :
    python tests/fixtures/generate_parity.py           # tous les fichiers
    python tests/fixtures/generate_parity.py market    # seulement parity_market.json
"""

import json
import math
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
import app  # noqa: E402

OUT = Path(__file__).resolve().parent


def reference_markets(lam, mu, rho, n=120):
    def pmf(k, r):
        return math.exp(k * math.log(r) - r - math.lgamma(k + 1))

    out = dict.fromkeys(
        ["home", "draw", "away", "over15", "over25", "over35", "bttsYes",
         "homeMinus1", "homeMinus2", "awayMinus1", "awayMinus2"], 0.0)
    for x in range(n):
        for y in range(n):
            p = pmf(x, lam) * pmf(y, mu)
            if x == 0 and y == 0:
                p *= 1 - lam * mu * rho
            elif x == 0 and y == 1:
                p *= 1 + lam * rho
            elif x == 1 and y == 0:
                p *= 1 + mu * rho
            elif x == 1 and y == 1:
                p *= 1 - rho
            d, s = x - y, x + y
            out["home"] += p if d > 0 else 0.0
            out["draw"] += p if d == 0 else 0.0
            out["away"] += p if d < 0 else 0.0
            out["over15"] += p if s >= 2 else 0.0
            out["over25"] += p if s >= 3 else 0.0
            out["over35"] += p if s >= 4 else 0.0
            out["bttsYes"] += p if x > 0 and y > 0 else 0.0
            out["homeMinus1"] += p if d >= 2 else 0.0
            out["homeMinus2"] += p if d >= 3 else 0.0
            out["awayMinus1"] += p if d <= -2 else 0.0
            out["awayMinus2"] += p if d <= -3 else 0.0
    return out


def to_camel_match(m):
    return {
        "fixtureId": m["fixture_id"], "homeTeam": m["home_team"], "awayTeam": m["away_team"],
        "status": m["status"], "lambda": m["lambda_home"], "mu": m["mu_away"], "rho": m["rho"],
        "modelSource": "parité", "odds1": m["odds_1"], "oddsN": m["odds_N"], "odds2": m["odds_2"],
        "oddsOver25": m["odds_over25"], "oddsOver35": m["odds_over35"], "oddsBtts": m["odds_btts"],
        "oddsHandicapMinus2": m["odds_handicap_minus2"], "oddsSource": "parité",
    }


def main():
    rng = np.random.default_rng(20261013)

    # 1. Marchés
    cases = [(0.4, 0.3, -0.06), (1.3, 1.1, -0.1), (2.7, 1.7, -0.06), (4.8, 2.1, 0.05), (7.4, 0.3, -0.06)]
    for _ in range(15):
        lam = round(float(rng.uniform(0.2, 4.5)), 4)
        mu = round(float(rng.uniform(0.2, 3.0)), 4)
        low, high = max(-1 / lam, -1 / mu), min(1 / (lam * mu), 1.0)
        rho = min(round(float(rng.uniform(-0.15, 0.08)), 4), round(high, 4) - 1e-4)
        cases.append((lam, mu, max(rho, low)))
    markets = [{"lambda": lam, "mu": mu, "rho": rho, "markets": reference_markets(lam, mu, rho)}
               for lam, mu, rho in cases]
    (OUT / "parity_markets.json").write_text(json.dumps(markets, separators=(",", ":")), encoding="utf-8")

    # 2. Décisions par match
    keys = ["odds_1", "odds_N", "odds_2", "odds_over25", "odds_over35", "odds_btts", "odds_handicap_minus2"]
    market_for = {"odds_1": "home", "odds_N": "draw", "odds_2": "away", "odds_over25": "over25",
                  "odds_over35": "over35", "odds_btts": "bttsYes", "odds_handicap_minus2": "homeMinus2"}
    decisions = []
    for i in range(240):
        lam = round(float(rng.uniform(0.3, 3.6)), 3)
        mu = round(float(rng.uniform(0.3, 2.6)), 3)
        rho = round(float(rng.uniform(-0.15, 0.05)), 3)
        probs = app.score_model(lam, mu, rho)["markets"]
        match = {"fixture_id": 1000 + i, "home_team": f"Dom{i}", "away_team": f"Ext{i}",
                 "status": "NS" if rng.random() > 0.1 else "2H",
                 "lambda_home": lam if rng.random() > 0.05 else None, "mu_away": mu, "rho": rho}
        no_odds = rng.random() < 0.06
        for key in keys:
            p = max(probs[market_for[key]], 0.01)
            missing = no_odds or rng.random() < 0.15
            match[key] = None if missing else round(float(1 / p * rng.uniform(0.85, 1.2)), 2)
        bankroll = float(rng.choice([500, 10_000, 250_000, 5_000_000]))
        kelly_c = float(rng.choice([0.1, 0.25, 0.5]))
        result = app.evaluate_match(match, bankroll, kelly_c)
        decisions.append({
            "match": to_camel_match(match), "bankroll": bankroll, "kellyC": kelly_c,
            "expected": {
                "status": result["status"],
                "bestKey": result["best"]["key"] if result["best"] else None,
                "bestEv": result["best"]["ev"] if result["best"] else None,
                "kellyFraction": result["kelly_fraction"],
                "stake": result["stake"],
            },
        })

    # 3. Tickets
    ticket_cases = []
    for i in range(120):
        count = int(rng.integers(0, 9))
        selections = []
        for j in range(count):
            prob = round(float(rng.uniform(0.55, 0.92)), 4)
            odds = round(float((1 + rng.uniform(0.04, 0.35)) / prob), 2)
            fixture = int(rng.integers(1, 7))  # doublons de match volontaires
            selections.append({"key": "home", "label": f"S{j}", "matchLabel": f"M{fixture}",
                                "fixtureId": fixture, "prob": prob, "odds": odds, "ev": prob * odds - 1})
        bankroll = float(rng.choice([500, 10_000, 250_000, 5_000_000]))
        kelly_c = float(rng.choice([0.1, 0.25, 0.5, 1.0]))
        py_selections = [{"key": s["key"], "label": s["label"], "match_label": s["matchLabel"],
                          "fixture_id": s["fixtureId"], "prob": s["prob"], "odds": s["odds"], "ev": s["ev"]}
                         for s in selections]
        tickets = app.build_tickets(py_selections, bankroll, kelly_c)
        ticket_cases.append({
            "selections": selections, "bankroll": bankroll, "kellyC": kelly_c,
            "expected": [{
                "kind": t["kind"], "fixtureIds": [s["fixture_id"] for s in t["selections"]],
                "labels": [s["label"] for s in t["selections"]], "cumOdds": t["cum_odds"],
                "jointProb": t["joint_prob"], "kellyFraction": t["kelly_fraction"], "stake": t["stake"],
                "playable": t["playable"],
            } for t in tickets],
        })

    rules = {
        "minViableProb": app.RULES["min_viable_prob"], "minRetainedProb": app.RULES["min_retained_prob"],
        "minRetainedEv": app.RULES["min_retained_ev"], "comboKellyFactor": app.RULES["combo_kelly_factor"],
        "maxTicketFraction": app.RULES["max_ticket_fraction"],
        "maxTicketsTotalFraction": app.RULES["max_tickets_total_fraction"],
        "maxLegsPerTicket": app.RULES["max_legs_per_ticket"], "stakeUnit": app.RULES["stake_unit"],
    }
    (OUT / "parity_betting.json").write_text(
        json.dumps({"rules": rules, "decisions": decisions, "tickets": ticket_cases}, separators=(",", ":")), encoding="utf-8")

    # 4. Ajustement Dixon-Coles
    teams = [f"Club {chr(65 + i)}" for i in range(16)]
    attack = np.exp(rng.normal(0, 0.25, len(teams)))
    defence = np.exp(rng.normal(0, 0.2, len(teams)))
    start = 1_754_006_400_000  # 1er août 2025
    results = []
    day = 0
    for h in range(len(teams)):
        for a in range(len(teams)):
            if h == a:
                continue
            lam = 1.25 * 1.3 * attack[h] * defence[a]
            mu = 1.25 * attack[a] * defence[h]
            results.append({"home": teams[h], "away": teams[a], "homeGoals": int(rng.poisson(lam)),
                            "awayGoals": int(rng.poisson(mu)), "timestamp": start + (day % 250) * app.DAY_MS})
            day += 1
    reference_time = start + 260 * app.DAY_MS
    fit = app.fit_dixon_coles(results, reference_time=reference_time)
    pairs = [(teams[0], teams[1]), (teams[5], teams[2]), (teams[15], teams[7]), (teams[9], teams[12])]
    predictions = []
    for home, away in pairs:
        rates = app.predict_rates(fit, home, away)
        predictions.append({"home": home, "away": away, "lambda": rates["lambda"], "mu": rates["mu"]})
    (OUT / "parity_fit.json").write_text(json.dumps({
        "results": results, "options": {"referenceTime": reference_time},
        "expected": {
            "teams": fit["teams"], "attack": fit["attack"], "defence": fit["defence"],
            "homeAdvantage": fit["home_advantage"], "baseRate": fit["base_rate"], "rho": fit["rho"],
            "converged": fit["converged"], "predictions": predictions,
        },
    }, separators=(",", ":")), encoding="utf-8")

    # 5. Modèle de Poisson sur le classement (tirages après ceux des sections précédentes,
    #    qui restent donc inchangées)
    standing_rows = []
    for i in range(18):
        played = int(rng.integers(0, 35))
        standing_rows.append({
            "teamId": f"T{i:02d}", "matches": played,
            "goalsFor": int(rng.poisson(1.35 * played)), "goalsAgainst": int(rng.poisson(1.35 * played)),
        })
    ratings = app.ratings_from_standings(standing_rows)
    standing_predictions = []
    for h in range(0, 18, 2):
        for a in range(1, 18, 3):
            if h == a:
                continue
            home, away = f"T{h:02d}", f"T{a:02d}"
            standing_predictions.append({"home": home, "away": away,
                                         "rates": app.predict_from_standings(ratings, home, away)})
    (OUT / "parity_standings.json").write_text(json.dumps({
        "rows": standing_rows,
        "ratings": {
            "goalsPerTeamMatch": ratings["goals_per_team_match"],
            "homeAdvantage": ratings["home_advantage"],
            "teams": {team: {"attack": v["attack"], "defence": v["defence"]} for team, v in ratings["teams"].items()},
        },
        "predictions": standing_predictions,
    }, separators=(",", ":")), encoding="utf-8")
    market_vectors()
    print("vecteurs de parité écrits dans", OUT)


def market_vectors():
    """Modèle du marché sur de vraies cotes bet365 : aucune donnée tirée au hasard."""
    sportapi = OUT / "sportapi"
    events = json.loads((sportapi / "event-odds-ucl-2026-10-20.json").read_text(encoding="utf-8"))
    bulk = json.loads((sportapi / "odds-2026-10-13.json").read_text(encoding="utf-8"))["odds"]

    parsed = {event_id: app.parse_event_odds(body) for event_id, body in sorted(events.items())}
    cases = []
    for event_id, odds in parsed.items():
        cases.append({"id": f"{event_id}-1n2", "odds": {k: odds[k] for k in ("1", "N", "2")}})
        cases.append({"id": f"{event_id}-complet", "odds": odds})
    for event_id, entry in sorted(bulk.items()):
        triple = {c["name"]: app.fractional_to_decimal(c["fractionalValue"]) for c in entry["choices"]}
        cases.append({"id": f"{event_id}-13oct", "odds": {"1": triple["1"], "N": triple["X"], "2": triple["2"]}})

    shin_inputs = [[1.25, 6.5, 11.0], [1.9, 1.9], [2.0, 2.0], [1.01, 21.0, 41.0], [3.1, 3.3, 2.4]]
    shin = [{"odds": o, "probs": app.shin_probabilities(o)} for o in shin_inputs]

    analyses = []
    for case in cases:
        match = {"fixture_id": len(analyses) + 1, "home_team": "Domicile", "away_team": "Extérieur", "status": "NS",
                 "extra_odds": case["odds"]}
        analysis = app.analyze_markets(match, None)
        targets = app.market_targets(case["odds"])
        analyses.append({
            "id": case["id"], "fixtureId": match["fixture_id"], "odds": case["odds"],
            "targets": targets,
            "fit": {k: analysis["fit"][k] for k in ("lambda", "mu", "rho", "error")} if analysis["fit"] else None,
            "probs": {s["key"]: s["prob"] for s in analysis["selections"]},
            "selections": analysis["selections"],
        })

    candidates = [{"fixture_id": a["fixtureId"], "selections": a["selections"]} for a in analyses]
    option_sets = [
        {"legs": 3, "minOdds": 1.3, "families": app.SELECTION_FAMILIES},
        {"legs": 4, "minOdds": 1.2, "families": ["buts"]},
        {"legs": 2, "minOdds": 1.5, "families": ["resultat", "mi_temps"]},
        {"legs": 6, "minOdds": 1.8, "families": app.SELECTION_FAMILIES},
        {"legs": 5, "minOdds": 1.25, "families": ["resultat", "deux_marquent"]},
    ]
    combos = []
    for options in option_sets:
        combo = app.most_probable_combo(candidates, options["legs"], options["minOdds"], options["families"])
        combos.append({
            "options": options,
            "expected": None if combo is None else {
                "legs": [[leg["fixture_id"], leg["key"]] for leg in combo["legs"]],
                "jointProb": combo["joint_prob"], "odds": combo["odds"],
                "bench": [[leg["fixture_id"], leg["key"]] for leg in combo["bench"]],
            },
        })

    (OUT / "parity_market.json").write_text(json.dumps({
        "rho": app.MARKET_RHO, "firstHalfShare": app.FIRST_HALF_SHARE,
        "parsedEvents": parsed, "shin": shin,
        "analyses": [{k: v for k, v in a.items() if k != "selections"} for a in analyses],
        "combos": combos,
    }, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    if sys.argv[1:] == ["market"]:
        market_vectors()
        print("parity_market.json écrit dans", OUT)
    else:
        main()
