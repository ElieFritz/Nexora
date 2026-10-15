"""
QuantBet Engine - Algorithme prédictif football et tickets combinés.

Application Streamlit autonome : ce fichier unique est téléchargeable et s'exécute avec
`streamlit run app.py`. Le moteur de calcul n'importe que NumPy, ce qui le rend testable
sans Streamlit (`python -m unittest discover -s tests`).

Le moteur reproduit à l'identique la spécification de `src/utils/*.ts` du front React :
loi des scores Dixon-Coles exacte, règles de sélection et de mise, ajustement par maximum
de vraisemblance, modèle de Poisson sur le classement. La parité entre les deux langages
est vérifiée par les tests.

Aucune donnée inventée : les matchs et les cotes viennent d'API-Football ou de SportAPI
(RapidAPI). La clé se saisit dans la barre latérale ou se lit dans `RAPIDAPI_KEY`, depuis
l'environnement ou un fichier `.env` voisin.
"""

from __future__ import annotations

import hashlib
import html
import json
import math
import os
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path

import numpy as np

# ==============================================================================
# LOI DES SCORES DIXON-COLES (grille adaptative exacte)
# ==============================================================================
DISPLAY_GRID = 8
TAIL_EPSILON = 1e-12
MAX_GRID = 64
MIN_RATE = 0.05
MAX_RATE = 10.0


def clamp_rate(rate: float) -> float:
    if rate is None or not math.isfinite(rate):
        return MIN_RATE
    return min(MAX_RATE, max(MIN_RATE, float(rate)))


def poisson_vector(lam: float, n: int) -> np.ndarray:
    """Loi de Poisson P(X = k) pour k = 0..n-1, par récurrence p(k) = p(k-1)·λ/k. Coût O(n)."""
    p = math.exp(-lam)
    values = [p]
    for k in range(1, n):  # flottants Python : bien plus rapide qu'une écriture NumPy par élément
        p = p * lam / k
        values.append(p)
    return np.array(values)


def grid_size_for(lam: float, epsilon: float = TAIL_EPSILON) -> int:
    """Plus petite taille n telle que P(X >= n) < epsilon."""
    p = math.exp(-lam)
    cdf = p
    k = 0
    while 1.0 - cdf >= epsilon and k < MAX_GRID - 1:
        k += 1
        p = p * lam / k
        cdf += p
    return k + 1


def rho_bounds(lam: float, mu: float) -> tuple[float, float]:
    """Intervalle de ρ qui garde les quatre facteurs τ de Dixon-Coles positifs."""
    return max(-1.0 / lam, -1.0 / mu), min(1.0 / (lam * mu), 1.0)


@lru_cache(maxsize=64)
def _score_indices(n: int):
    x, y = np.indices((n, n))
    return (x - y).ravel() + (n - 1), (x + y).ravel()


def score_model(lam: float, mu: float, rho: float) -> dict:
    """
    Loi jointe des scores de Dixon & Coles (1997) et marchés dérivés.

    La correction τ ne touche que 0-0, 0-1, 1-0 et 1-1 et conserve exactement la masse
    totale : la grille est dimensionnée pour que la masse hors grille soit négligeable,
    et aucune renormalisation n'est appliquée. Coût O(n²) vectorisé, n adaptatif.
    """
    lam = clamp_rate(lam)
    mu = clamp_rate(mu)
    low, high = rho_bounds(lam, mu)
    rho = min(high, max(low, rho if rho is not None and math.isfinite(rho) else 0.0))

    n = max(DISPLAY_GRID, grid_size_for(lam), grid_size_for(mu))
    matrix = np.outer(poisson_vector(lam, n), poisson_vector(mu, n))
    matrix[0, 0] *= 1.0 - lam * mu * rho
    matrix[0, 1] *= 1.0 + lam * rho
    matrix[1, 0] *= 1.0 + mu * rho
    matrix[1, 1] *= 1.0 - rho

    # Deux passages vectorisés donnent les lois de l'écart x - y et du total x + y ;
    # les marchés en sont des sommes partielles, faites sur des listes (pas d'appel NumPy par marché).
    flat = matrix.ravel()
    diff_index, goals = _score_indices(n)
    by_diff = np.bincount(diff_index, weights=flat, minlength=2 * n - 1).tolist()
    by_goals = np.bincount(goals, weights=flat, minlength=2 * n - 1).tolist()
    c = n - 1  # indice de l'écart nul
    markets = {
        "home": sum(by_diff[c + 1:]),
        "draw": by_diff[c],
        "away": sum(by_diff[:c]),
        "over15": sum(by_goals[2:]),
        "over25": sum(by_goals[3:]),
        "over35": sum(by_goals[4:]),
        "bttsYes": float(matrix[1:, 1:].sum()),
        "homeMinus1": sum(by_diff[c + 2:]),
        "homeMinus2": sum(by_diff[c + 3:]),
        "awayMinus1": sum(by_diff[:c - 1]),
        "awayMinus2": sum(by_diff[:c - 2]),
    }
    return {
        "lambda": lam,
        "mu": mu,
        "rho": rho,
        "grid_size": n,
        "tail_mass": max(0.0, 1.0 - sum(by_goals)),
        "display_matrix": matrix[:DISPLAY_GRID, :DISPLAY_GRID].copy(),
        "markets": markets,
    }


# ==============================================================================
# RÈGLES DE SÉLECTION ET DE MISE (identiques à src/utils/betting.ts)
# ==============================================================================
RULES = {
    "min_viable_prob": 0.45,
    "min_retained_prob": 0.55,
    "min_retained_ev": 0.04,
    "combo_kelly_factor": 0.6,
    "max_ticket_fraction": 0.05,
    "max_tickets_total_fraction": 0.10,
    "max_legs_per_ticket": 3,
    "stake_unit": 100,
}

STATUS_LABELS = {
    "retenu": "Retenu",
    "rejete": "Rejeté",
    "cotes_indisponibles": "Cotes indisponibles",
    "modele_indisponible": "Modèle indisponible",
    "match_commence": "Match commencé",
}


def kelly_fraction(prob: float, odds: float) -> float:
    """Fraction de Kelly complète f* = (b·p - q) / b, bornée à 0."""
    b = odds - 1.0
    if not b > 0:
        return 0.0
    return max(0.0, (b * prob - (1.0 - prob)) / b)


def floor_stake(amount: float) -> int:
    """Arrondi inférieur à l'unité de mise : la mise ne dépasse jamais la fraction Kelly."""
    if not amount > 0:
        return 0
    unit = RULES["stake_unit"]
    return int(math.floor(amount / unit + 1e-9)) * unit


def is_pre_match(status: str | None) -> bool:
    return not status or status in ("NS", "TBD")


def build_options(match: dict, markets: dict) -> list[dict]:
    """Options évaluables : uniquement celles dont la cote du bookmaker est connue."""
    home, away = match["home_team"], match["away_team"]
    match_label = f"{home} vs {away}"
    candidates = [
        ("home", f"Victoire {home}", markets["home"], match.get("odds_1")),
        ("away", f"Victoire {away}", markets["away"], match.get("odds_2")),
        ("over25", "Over 2.5 Buts", markets["over25"], match.get("odds_over25")),
        ("over35", "Over 3.5 Buts", markets["over35"], match.get("odds_over35")),
        ("bttsYes", "Les deux équipes marquent", markets["bttsYes"], match.get("odds_btts")),
        ("homeMinus2", f"{home} -2 (Handicap)", markets["homeMinus2"], match.get("odds_handicap_minus2")),
    ]
    options = []
    for key, label, prob, odds in candidates:
        if odds is None or not odds > 1:
            continue
        odds = float(odds)
        options.append({
            "key": key, "label": label, "match_label": match_label,
            "fixture_id": match["fixture_id"], "prob": prob, "odds": odds, "ev": prob * odds - 1.0,
        })
    return options


def pick_best(options: list[dict]) -> dict | None:
    """Meilleure espérance parmi les options assez probables ; à égalité, la première gagne."""
    if not options:
        return None
    viable = [o for o in options if o["prob"] >= RULES["min_viable_prob"]]
    pool = viable or options
    best = pool[0]
    for option in pool:
        if option["ev"] > best["ev"]:
            best = option
    return best


def evaluate_match(match: dict, bankroll: float, kelly_c: float) -> dict:
    has_model = match.get("lambda_home") is not None and match.get("mu_away") is not None
    model = score_model(match["lambda_home"], match["mu_away"], match.get("rho", 0.0)) if has_model else None
    options = build_options(match, model["markets"]) if model else []
    best = pick_best(options)
    base = {"match": match, "model": model, "options": options, "best": best, "kelly_fraction": 0.0, "stake": 0}

    if not is_pre_match(match.get("status")):
        return {**base, "status": "match_commence"}
    if model is None:
        return {**base, "status": "modele_indisponible"}
    if best is None:
        return {**base, "status": "cotes_indisponibles"}
    retained = best["ev"] > RULES["min_retained_ev"] and best["prob"] >= RULES["min_retained_prob"]
    if not retained:
        return {**base, "status": "rejete"}
    fraction = kelly_c * kelly_fraction(best["prob"], best["odds"])
    return {**base, "status": "retenu", "kelly_fraction": fraction, "stake": floor_stake(bankroll * fraction)}


def _same_selections(a: list[dict], b: list[dict]) -> bool:
    return len(a) == len(b) and all(
        any(y["fixture_id"] == x["fixture_id"] and y["key"] == x["key"] for y in b) for x in a
    )


def build_tickets(selections: list[dict], bankroll: float, kelly_c: float) -> list[dict]:
    """
    Tickets combinés de 2 à 3 sélections, une seule par match.
    « Sécurité » maximise la probabilité jointe et « Valeur » l'espérance jointe
    Π(1 + EV) - 1 : un tri en O(n log n) suffit dans les deux cas.
    Kelly fractionnel prudent, plafonné par ticket et en cumul, sans mise plancher.
    """
    by_match: dict = {}
    for selection in selections:
        previous = by_match.get(selection["fixture_id"])
        if previous is None or selection["ev"] > previous["ev"]:
            by_match[selection["fixture_id"]] = selection
    pool = list(by_match.values())
    if len(pool) < 2:
        return []

    legs = min(RULES["max_legs_per_ticket"], len(pool))
    safety = sorted(pool, key=lambda s: (-s["prob"], -s["ev"]))[:legs]
    value = sorted(pool, key=lambda s: (-s["ev"], -s["prob"]))[:legs]
    definitions = [("securite", "Ticket Combiné #1 (Sécurité & Haute Probabilité)", safety)]
    if not _same_selections(safety, value):
        definitions.append(("valeur", "Ticket Combiné #2 (Valeur & Espérance Maximale)", value))

    drafts = []
    for kind, title, ticket_legs in definitions:
        cum_odds = 1.0
        joint_prob = 1.0
        for leg in ticket_legs:
            cum_odds *= leg["odds"]
            joint_prob *= leg["prob"]
        fraction = min(
            RULES["max_ticket_fraction"],
            kelly_c * RULES["combo_kelly_factor"] * kelly_fraction(joint_prob, cum_odds),
        )
        drafts.append((kind, title, ticket_legs, cum_odds, joint_prob, fraction))

    total_fraction = sum(d[5] for d in drafts)
    cap = RULES["max_tickets_total_fraction"]
    scale = cap / total_fraction if total_fraction > cap else 1.0

    tickets = []
    for index, (kind, title, ticket_legs, cum_odds, joint_prob, fraction) in enumerate(drafts):
        fraction *= scale
        stake = floor_stake(bankroll * fraction)
        tickets.append({
            "id": index + 1, "kind": kind, "title": title, "selections": ticket_legs,
            "cum_odds": cum_odds, "joint_prob": joint_prob, "ev_global": joint_prob * cum_odds - 1.0,
            "kelly_fraction": fraction, "stake": stake, "potential_win": stake * cum_odds,
            "playable": stake > 0,
        })
    return tickets


# ==============================================================================
# AJUSTEMENT DIXON-COLES PAR MAXIMUM DE VRAISEMBLANCE (identique à dixonColesFit.ts)
# ==============================================================================
DEFAULT_XI_PER_DAY = 0.0019
DEFAULT_PRIOR_STRENGTH = 2.0
MIN_EFFECTIVE_MATCHES = 3.0
DAY_MS = 86_400_000


def _usable(r: dict) -> bool:
    try:
        return (
            r["home"] != r["away"]
            and math.isfinite(r["homeGoals"]) and r["homeGoals"] >= 0
            and math.isfinite(r["awayGoals"]) and r["awayGoals"] >= 0
            and math.isfinite(r["timestamp"])
        )
    except (KeyError, TypeError):
        return False


def fit_dixon_coles(
    results: list[dict],
    xi_per_day: float = DEFAULT_XI_PER_DAY,
    reference_time: float | None = None,
    prior_strength: float = DEFAULT_PRIOR_STRENGTH,
    max_iterations: int = 1000,
    tolerance: float = 1e-10,
) -> dict:
    """
    λ = C·H·A[dom]·B[ext] et μ = C·A[ext]·B[dom], chaque match pondéré par exp(-ξ·âge).
    Montée par blocs avec maxima en forme fermée, a priori Gamma de mode 1 et de force κ
    sur A et B, recalage d'échelle exact à chaque passe. Coût O(N) par itération.
    ρ est ensuite estimé par bisection sur la dérivée de sa log-vraisemblance concave.
    """
    data = [r for r in results if _usable(r)]
    if not data:
        raise ValueError("Aucun résultat exploitable pour l'ajustement Dixon-Coles")

    teams = sorted({r["home"] for r in data} | {r["away"] for r in data})
    index = {team: i for i, team in enumerate(teams)}
    t = len(teams)
    h = np.array([index[r["home"]] for r in data], dtype=np.int64)
    a = np.array([index[r["away"]] for r in data], dtype=np.int64)
    x = np.array([float(r["homeGoals"]) for r in data])
    y = np.array([float(r["awayGoals"]) for r in data])
    stamps = np.array([float(r["timestamp"]) for r in data])
    reference = float(stamps.max()) if reference_time is None else float(reference_time)
    w = np.exp(-xi_per_day * np.maximum(0.0, (reference - stamps) / DAY_MS))
    kappa = prior_strength

    scored = np.bincount(h, w * x, t) + np.bincount(a, w * y, t)
    conceded = np.bincount(h, w * y, t) + np.bincount(a, w * x, t)
    effective = np.bincount(h, w, t) + np.bincount(a, w, t)
    home_goals = float(np.sum(w * x))
    all_goals = float(np.sum(w * (x + y)))
    total_weight = float(np.sum(w))

    attack = np.ones(t)
    defence = np.ones(t)
    home = 1.0
    base = max(1e-6, all_goals / (2.0 * total_weight))
    iterations = 0
    converged = False

    while iterations < max_iterations:
        iterations += 1
        previous_attack, previous_defence = attack.copy(), defence.copy()
        previous_home, previous_base = home, base

        expected = np.bincount(h, w * base * home * defence[a], t) + np.bincount(a, w * base * defence[h], t)
        attack = (scored + kappa) / (expected + kappa)

        expected = np.bincount(h, w * base * attack[a], t) + np.bincount(a, w * base * home * attack[h], t)
        defence = (conceded + kappa) / (expected + kappa)

        denominator = float(np.sum(w * base * attack[h] * defence[a]))
        if denominator > 0 and home_goals > 0:
            home = home_goals / denominator
        denominator = float(np.sum(w * (home * attack[h] * defence[a] + attack[a] * defence[h])))
        if denominator > 0 and all_goals > 0:
            base = all_goals / denominator

        s = t / float(attack.sum())
        u = t / float(defence.sum())
        attack = attack * s
        defence = defence * u
        base /= s * u

        change = max(
            abs(home - previous_home) / previous_home,
            abs(base - previous_base) / previous_base,
            float(np.max(np.abs(attack - previous_attack) / previous_attack)),
            float(np.max(np.abs(defence - previous_defence) / previous_defence)),
        )
        if change < tolerance:
            converged = True
            break

    rho = _estimate_rho(h, a, x, y, w, attack, defence, home, base)
    return {
        "teams": teams,
        "attack": attack.tolist(),
        "defence": defence.tolist(),
        "home_advantage": home,
        "base_rate": base,
        "rho": rho,
        "effective_matches": effective.tolist(),
        "match_count": len(data),
        "iterations": iterations,
        "converged": converged,
    }


def _estimate_rho(h, a, x, y, w, attack, defence, home, base) -> float:
    lam = base * home * attack[h] * defence[a]
    mu = base * attack[a] * defence[h]
    low = float(max(np.max(-1.0 / lam), np.max(-1.0 / mu)))
    high = float(min(1.0, np.min(1.0 / (lam * mu))))
    cells = []
    for gx, gy in ((0, 0), (0, 1), (1, 0), (1, 1)):
        mask = (x == gx) & (y == gy)
        cells.append((w[mask], lam[mask], mu[mask]))
    (w00, l00, m00), (w01, l01, _), (w10, _, m10), (w11, _, _) = cells
    if sum(len(c[0]) for c in cells) == 0:
        return 0.0

    def slope(r: float) -> float:
        g = float(np.sum(w00 * -l00 * m00 / (1.0 - l00 * m00 * r)))
        g += float(np.sum(w01 * l01 / (1.0 + l01 * r)))
        g += float(np.sum(w10 * m10 / (1.0 + m10 * r)))
        g += float(np.sum(-w11 / (1.0 - r)))
        return g

    lo = low + 1e-9
    hi = high - 1e-9
    if not lo < hi:
        return 0.0
    if slope(lo) <= 0:
        return lo
    if slope(hi) >= 0:
        return hi
    iteration = 0
    while iteration < 200 and hi - lo > 1e-13:
        mid = (lo + hi) / 2.0
        if slope(mid) > 0:
            lo = mid
        else:
            hi = mid
        iteration += 1
    return (lo + hi) / 2.0


def predict_rates(fit: dict, home_team: str, away_team: str,
                  min_effective_matches: float = MIN_EFFECTIVE_MATCHES) -> dict | None:
    """Buts attendus d'une affiche, ou None si l'une des équipes a trop peu d'historique."""
    try:
        i = fit["teams"].index(home_team)
        j = fit["teams"].index(away_team)
    except ValueError:
        return None
    effective = fit["effective_matches"]
    if effective[i] < min_effective_matches or effective[j] < min_effective_matches:
        return None
    return {
        "lambda": fit["base_rate"] * fit["home_advantage"] * fit["attack"][i] * fit["defence"][j],
        "mu": fit["base_rate"] * fit["attack"][j] * fit["defence"][i],
        "rho": fit["rho"],
    }


# ==============================================================================
# MODÈLE DE POISSON SUR LE CLASSEMENT (identique à src/utils/standingsModel.ts)
# ==============================================================================
DEFAULT_HOME_ADVANTAGE = 1.25
STANDINGS_PRIOR_MATCHES = 3
MIN_STANDINGS_MATCHES = 6


def ratings_from_standings(rows: list[dict], home_advantage: float = DEFAULT_HOME_ADVANTAGE,
                           prior_matches: float = STANDINGS_PRIOR_MATCHES) -> dict | None:
    """
    Forces relatives à la moyenne de la ligue, tirées d'un classement qui tient en une
    seule requête : attaque = (BM + k·g) / ((J + k)·g), défense = (BE + k·g) / ((J + k)·g),
    avec g les buts par équipe et par match et k des matchs fictifs « moyens ».
    """
    valid = [r for r in rows if r["matches"] > 0 and r["goalsFor"] >= 0 and r["goalsAgainst"] >= 0]
    total_matches = sum(r["matches"] for r in valid)
    total_goals = sum(r["goalsFor"] for r in valid)
    if total_matches == 0 or total_goals == 0:
        return None
    g = total_goals / total_matches
    teams = {}
    for r in valid:
        teams[r["teamId"]] = {
            "attack": (r["goalsFor"] + prior_matches * g) / ((r["matches"] + prior_matches) * g),
            "defence": (r["goalsAgainst"] + prior_matches * g) / ((r["matches"] + prior_matches) * g),
            "matches": r["matches"],
        }
    return {"goals_per_team_match": g, "home_advantage": home_advantage, "teams": teams}


def predict_from_standings(ratings: dict | None, home_id: str, away_id: str,
                           min_matches: int = MIN_STANDINGS_MATCHES) -> dict | None:
    """λ = g·A_dom·D_ext·2H/(1+H), μ = g·A_ext·D_dom·2/(1+H) ; None si une équipe a trop peu joué."""
    if not ratings:
        return None
    home = ratings["teams"].get(home_id)
    away = ratings["teams"].get(away_id)
    if home is None or away is None or home["matches"] < min_matches or away["matches"] < min_matches:
        return None
    g, h = ratings["goals_per_team_match"], ratings["home_advantage"]
    return {
        "lambda": g * home["attack"] * away["defence"] * ((2 * h) / (1 + h)),
        "mu": g * away["attack"] * home["defence"] * (2 / (1 + h)),
        "rho": 0.0,
    }


# ==============================================================================
# MODÈLE DU MARCHÉ, PARIS ET COMBINÉ (identiques à src/utils/marketModel.ts,
# selections.ts et combo.ts)
# ==============================================================================
MARKET_RHO = -0.13  # Dixon et Coles (1997), confirmé sur des cotes bet365 réelles
FIT_MAX_ERROR = 0.01
FIRST_HALF_SHARE = 0.44
_FIT_STEP = 1e-5
_FIT_MAX_ITERATIONS = 100
_LOG_MIN_RATE = math.log(MIN_RATE)
_LOG_MAX_RATE = math.log(MAX_RATE)

SELECTIONS = [
    ("1", "resultat"), ("N", "resultat"), ("2", "resultat"),
    ("1N", "resultat"), ("N2", "resultat"), ("12", "resultat"),
    ("over05", "buts"), ("over15", "buts"), ("over25", "buts"), ("over35", "buts"),
    ("under15", "buts"), ("under25", "buts"), ("under35", "buts"), ("under45", "buts"),
    ("bttsYes", "deux_marquent"), ("bttsNo", "deux_marquent"),
    ("ht1", "mi_temps"), ("htN", "mi_temps"), ("ht2", "mi_temps"),
    ("htOver05", "mi_temps"), ("htOver15", "mi_temps"), ("htUnder15", "mi_temps"),
]
SELECTION_FAMILIES = ["resultat", "buts", "deux_marquent", "mi_temps"]
FAMILY_LABELS = {"resultat": "Résultat", "buts": "Nombre de buts", "deux_marquent": "Les deux marquent",
                 "mi_temps": "Mi-temps"}


def shin_probabilities(odds) -> list[float] | None:
    """
    Probabilités sans marge d'un marché complet, méthode de Shin (1993) : la marge pèse
    davantage sur les outsiders. z trouvé par dichotomie pour que les probabilités somment à 1.
    """
    if len(odds) < 2:
        return None
    inverse = []
    for o in odds:
        if o is None or not math.isfinite(o) or not o > 1:
            return None
        inverse.append(1.0 / o)
    booksum = 0.0
    for p in inverse:
        booksum += p
    if booksum <= 1:
        return [p / booksum for p in inverse]

    def at(z):
        return [(math.sqrt(z * z + (4 * (1 - z) * p * p) / booksum) - z) / (2 * (1 - z)) for p in inverse]

    low, high = 0.0, 0.99
    for _ in range(100):
        middle = (low + high) / 2
        total = 0.0
        for p in at(middle):
            total += p
        if total > 1:
            low = middle
        else:
            high = middle
    probs = at((low + high) / 2)
    total = 0.0
    for p in probs:
        total += p
    return [p / total for p in probs]


def market_targets(odds: dict) -> dict | None:
    """Probabilités sans marge du 1N2, et de « plus de 2,5 buts » et « les deux marquent » si connues."""
    result = shin_probabilities([odds.get("1"), odds.get("N"), odds.get("2")])
    if not result:
        return None
    goals = shin_probabilities([odds.get("over25"), odds.get("under25")])
    btts = shin_probabilities([odds.get("bttsYes"), odds.get("bttsNo")])
    return {"home": result[0], "draw": result[1], "away": result[2],
            "over25": goals[0] if goals else None, "bttsYes": btts[0] if btts else None}


def _clamp_log(value: float) -> float:
    return min(_LOG_MAX_RATE, max(_LOG_MIN_RATE, value))


def _market_residuals(x: float, y: float, targets: dict, rho: float) -> list[float]:
    m = score_model(math.exp(x), math.exp(y), rho)["markets"]
    r = [m["home"] - targets["home"], m["away"] - targets["away"]]
    if targets["over25"] is not None:
        r.append(m["over25"] - targets["over25"])
    if targets["bttsYes"] is not None:
        r.append(m["bttsYes"] - targets["bttsYes"])
    return r


def _sum_squares(values) -> float:
    total = 0.0
    for v in values:
        total += v * v
    return total


def fit_market_rates(targets: dict, rho: float = MARKET_RHO) -> dict | None:
    """
    λ et μ (en logarithme) qui reproduisent au mieux les probabilités du marché, par
    Levenberg-Marquardt. Avec le seul 1N2, la solution est exacte. None si les cotes ne
    sont pas reproductibles à un point de probabilité près.
    """
    if not all(0 < targets[k] < 1 for k in ("home", "draw", "away")):
        return None
    start_total = 2.7
    x = _clamp_log(math.log(start_total * (targets["home"] + targets["draw"] / 2)))
    y = _clamp_log(math.log(start_total * (targets["away"] + targets["draw"] / 2)))
    r = _market_residuals(x, y, targets, rho)
    cost = _sum_squares(r)
    damping = 1e-3

    iteration = 0
    while iteration < _FIT_MAX_ITERATIONS and cost > 1e-28:
        iteration += 1
        rxp = _market_residuals(x + _FIT_STEP, y, targets, rho)
        rxm = _market_residuals(x - _FIT_STEP, y, targets, rho)
        ryp = _market_residuals(x, y + _FIT_STEP, targets, rho)
        rym = _market_residuals(x, y - _FIT_STEP, targets, rho)
        a11 = a12 = a22 = g1 = g2 = 0.0
        for i in range(len(r)):
            jx = (rxp[i] - rxm[i]) / (2 * _FIT_STEP)
            jy = (ryp[i] - rym[i]) / (2 * _FIT_STEP)
            a11 += jx * jx
            a12 += jx * jy
            a22 += jy * jy
            g1 += jx * r[i]
            g2 += jy * r[i]

        moved = -1.0
        for _ in range(30):
            b11 = a11 * (1 + damping)
            b22 = a22 * (1 + damping)
            det = b11 * b22 - a12 * a12
            if not det > 0:
                damping *= 10
                continue
            nx = _clamp_log(x - (b22 * g1 - a12 * g2) / det)
            ny = _clamp_log(y - (b11 * g2 - a12 * g1) / det)
            nr = _market_residuals(nx, ny, targets, rho)
            next_cost = _sum_squares(nr)
            if next_cost < cost:
                moved = abs(nx - x) + abs(ny - y)
                x, y, r, cost = nx, ny, nr, next_cost
                damping = max(1e-15, damping / 10)
                break
            damping *= 10
        if moved < 1e-13:
            break

    error = math.sqrt(cost / len(r))
    if not error <= FIT_MAX_ERROR:
        return None
    return {"lambda": math.exp(x), "mu": math.exp(y), "rho": rho, "error": error,
            "uses_goals": targets["over25"] is not None, "uses_btts": targets["bttsYes"] is not None}


def half_time_model(full_time: dict, share: float = FIRST_HALF_SHARE) -> dict:
    """Loi des scores de la 1re mi-temps : buts indépendants, 44 % des buts attendus du match."""
    return score_model(share * full_time["lambda"], share * full_time["mu"], 0.0)


def selection_probabilities(full_time: dict, half_time: dict) -> dict:
    """Probabilité de chaque pari, tirée des lois exactes des scores du match et de la 1re mi-temps."""
    m = full_time["markets"]
    grid = full_time["display_matrix"]
    up_to_four = 0.0
    for x in range(5):
        for y in range(5 - x):
            up_to_four += float(grid[x, y])
    h = half_time["markets"]
    return {
        "1": m["home"], "N": m["draw"], "2": m["away"],
        "1N": m["home"] + m["draw"], "N2": m["draw"] + m["away"], "12": m["home"] + m["away"],
        "over05": 1 - float(grid[0, 0]), "over15": m["over15"], "over25": m["over25"], "over35": m["over35"],
        "under15": 1 - m["over15"], "under25": 1 - m["over25"], "under35": 1 - m["over35"], "under45": up_to_four,
        "bttsYes": m["bttsYes"], "bttsNo": 1 - m["bttsYes"],
        "ht1": h["home"], "htN": h["draw"], "ht2": h["away"],
        "htOver05": 1 - float(half_time["display_matrix"][0, 0]), "htOver15": h["over15"],
        "htUnder15": 1 - h["over15"],
    }


def evaluate_selections(probs: dict, odds: dict) -> list[dict]:
    """Chaque pari avec sa probabilité, sa cote juste et, si elle est connue, sa cote réelle."""
    selections = []
    for key, family in SELECTIONS:
        prob = probs[key]
        real = odds.get(key)
        price = float(real) if real is not None and real > 1 else None
        selections.append({
            "key": key, "family": family, "prob": prob,
            "fair_odds": 1 / prob if prob > 0 else math.inf,
            "odds": price, "ev": prob * price - 1 if price is not None else None,
        })
    return selections


def known_odds(match: dict) -> dict:
    """Cotes réelles connues d'un match : 1N2 et marchés principaux, puis cotes complémentaires."""
    odds = {}

    def put(key, value):
        if value is not None and math.isfinite(value) and value > 1:
            odds[key] = float(value)

    put("1", match.get("odds_1"))
    put("N", match.get("odds_N"))
    put("2", match.get("odds_2"))
    put("over25", match.get("odds_over25"))
    put("over35", match.get("odds_over35"))
    put("bttsYes", match.get("odds_btts"))
    for key, value in (match.get("extra_odds") or {}).items():
        put(key, value)
    return odds


def analyze_markets(match: dict, independent: dict | None) -> dict | None:
    """Probabilités de tous les paris d'un match : cotes du marché d'abord, modèle indépendant sinon."""
    odds = known_odds(match)
    targets = market_targets(odds)
    fit = fit_market_rates(targets) if targets else None
    if fit:
        full_time, source = score_model(fit["lambda"], fit["mu"], fit["rho"]), "marche"
    elif independent:
        full_time, source = independent, "modele"
    else:
        return None
    half_time = half_time_model(full_time)
    return {"source": source, "fit": fit, "full_time": full_time, "half_time": half_time,
            "selections": evaluate_selections(selection_probabilities(full_time, half_time), odds)}


def _leg_price(selection: dict) -> float:
    return selection["odds"] if selection["odds"] is not None else selection["fair_odds"]


def most_probable_combo(candidates: list[dict], legs: int, min_odds: float, families) -> dict | None:
    """
    Combiné le plus probable : un pari par match, cote au moins égale au minimum ; pour
    chaque match le pari éligible le plus probable, puis les matchs où il est le plus sûr.
    """
    picks = []
    for candidate in candidates:
        best = None
        for selection in candidate["selections"]:
            if selection["family"] not in families:
                continue
            if not 0 < selection["prob"] < 1:
                continue
            if not _leg_price(selection) >= min_odds:
                continue
            if (best is None or selection["prob"] > best["prob"]
                    or (selection["prob"] == best["prob"] and _leg_price(selection) > _leg_price(best))):
                best = selection
        if best:
            picks.append({**best, "fixture_id": candidate["fixture_id"]})
    picks.sort(key=lambda leg: (-leg["prob"], leg["fixture_id"]))

    count = max(0, int(legs))
    chosen = picks[:count]
    if len(chosen) < 2:
        return None
    joint, odds = 1.0, 1.0
    for leg in chosen:
        joint *= leg["prob"]
        odds = odds * leg["odds"] if odds is not None and leg["odds"] is not None else None
    return {"legs": chosen, "joint_prob": joint, "fair_odds": 1 / joint, "odds": odds,
            "ev": joint * odds - 1 if odds is not None else None, "bench": picks[count:count + 3]}


# ==============================================================================
# CLIENT API-FOOTBALL (RapidAPI ou API-Sports) : cache, parallélisme, aucune cote inventée
# ==============================================================================
BASE_URLS = {
    "rapidapi": "https://api-football-v1.p.rapidapi.com/v3",
    "apisports": "https://v3.football.api-sports.io",
}
TTL = {
    "provider": 6 * 3600,
    "provider_miss": 60,
    "fixtures_live": 60,
    "fixtures": 600,
    "odds": 900,
    "history": 12 * 3600,
}
MAX_MATCHES = 12
MAX_ODDS_PAGES = 4
MAX_ODDS_DATES = 2
MAX_HISTORY_LEAGUES = 8
PREVIOUS_SEASON_THRESHOLD = 60
MIN_FIT_RESULTS = 20
BOOKMAKER_ID = 6
FINISHED_STATUSES = {"FT", "AET", "PEN"}
_MISSING = object()


class ApiError(Exception):
    def __init__(self, message: str, status: int | None = None):
        super().__init__(message)
        self.status = status


class TtlCache:
    """Cache mémoire à durée de vie limitée, sûr entre threads."""

    def __init__(self, max_entries: int = 1000, clock=time.monotonic):
        self._store: dict = {}
        self._lock = threading.Lock()
        self._max = max_entries
        self._clock = clock

    def get(self, key):
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                return _MISSING
            if entry[1] <= self._clock():
                del self._store[key]
                return _MISSING
            return entry[0]

    def set(self, key, value, ttl: float) -> None:
        with self._lock:
            self._store.pop(key, None)
            self._store[key] = (value, self._clock() + ttl)
            while len(self._store) > self._max:
                self._store.pop(next(iter(self._store)))

    def get_or_load(self, key, ttl: float, loader, ttl_for=None):
        value = self.get(key)
        if value is not _MISSING:
            return value
        value = loader()
        self.set(key, value, ttl_for(value) if ttl_for else ttl)
        return value


def _status_short(fixture: dict) -> str | None:
    return ((fixture.get("fixture") or {}).get("status") or {}).get("short")


def _fixture_id(fixture: dict):
    return (fixture.get("fixture") or {}).get("id")


def _fixture_date(fixture: dict) -> str:
    return str((fixture.get("fixture") or {}).get("date") or "")[:10]


def _kickoff(fixture: dict) -> float:
    return float((fixture.get("fixture") or {}).get("timestamp") or 0)


def _team_key(team: dict) -> str:
    return str(team.get("id") if team.get("id") is not None else team.get("name"))


def _to_odd(value) -> float | None:
    try:
        odd = float(value)
    except (TypeError, ValueError):
        return None
    return odd if odd > 1 else None


_EXTRA_MARKETS = [
    (("Goals Over/Under",), 5, {"Over 0.5": "over05", "Over 1.5": "over15", "Under 1.5": "under15",
                                "Under 2.5": "under25", "Under 3.5": "under35", "Under 4.5": "under45"}),
    (("Both Teams Score",), 8, {"No": "bttsNo"}),
    (("Double Chance",), 12, {"Home/Draw": "1N", "Draw/Away": "N2", "Home/Away": "12"}),
    (("First Half Winner",), 13, {"Home": "ht1", "Draw": "htN", "Away": "ht2"}),
    (("Goals Over/Under First Half",), 6, {"Over 0.5": "htOver05", "Over 1.5": "htOver15", "Under 1.5": "htUnder15"}),
]


def parse_bookmaker_odds(item: dict) -> dict:
    """Cotes réelles du premier bookmaker ; une cote absente reste None."""
    odds = {"odds_1": None, "odds_N": None, "odds_2": None, "odds_over25": None,
            "odds_over35": None, "odds_btts": None, "odds_handicap_minus2": None, "odds_source": None,
            "extra_odds": None}
    bookmakers = item.get("bookmakers") or []
    if not bookmakers:
        return odds
    bookmaker = bookmakers[0]
    odds["odds_source"] = bookmaker.get("name") or "Bookmaker"
    extra = {}
    for bet in bookmaker.get("bets") or []:
        name, bet_id = bet.get("name"), bet.get("id")
        values = {str(v.get("value")).strip(): _to_odd(v.get("odd")) for v in bet.get("values") or []}
        if name == "Match Winner" or bet_id == 1:
            odds["odds_1"], odds["odds_N"], odds["odds_2"] = values.get("Home"), values.get("Draw"), values.get("Away")
        elif name == "Goals Over/Under" or bet_id == 5:
            odds["odds_over25"], odds["odds_over35"] = values.get("Over 2.5"), values.get("Over 3.5")
        elif name == "Both Teams Score" or bet_id == 8:
            odds["odds_btts"] = values.get("Yes")
        elif name == "Handicap Result":
            odds["odds_handicap_minus2"] = values.get("Home -2") or values.get("Home -2.0")
        market = next((m for m in _EXTRA_MARKETS if name in m[0] or bet_id == m[1]), None)
        if market:
            for label, key in market[2].items():
                if values.get(label) is not None:
                    extra[key] = values[label]
    if extra:
        odds["extra_odds"] = extra
    return odds


def parse_history(body: dict) -> list[dict]:
    """Résultats terminés d'une saison, score à 90 minutes."""
    results = []
    for item in (body or {}).get("response") or []:
        if _status_short(item) not in FINISHED_STATUSES:
            continue
        teams = item.get("teams") or {}
        fulltime = (item.get("score") or {}).get("fulltime") or {}
        goals = item.get("goals") or {}
        home_goals = fulltime.get("home") if fulltime.get("home") is not None else goals.get("home")
        away_goals = fulltime.get("away") if fulltime.get("away") is not None else goals.get("away")
        stamp = (item.get("fixture") or {}).get("timestamp")
        if home_goals is None or away_goals is None or stamp is None:
            continue
        results.append({
            "home": _team_key(teams.get("home") or {}), "away": _team_key(teams.get("away") or {}),
            "homeGoals": float(home_goals), "awayGoals": float(away_goals), "timestamp": float(stamp) * 1000.0,
        })
    return results


def _quota_from_headers(headers, now: float | None = None) -> dict | None:
    """Quota consommé ; avec `now` (secondes), la date de renouvellement quand l'API l'indique."""
    if not headers:
        return None
    lowered = {str(k).lower(): v for k, v in dict(headers).items()}
    try:
        limit = int(lowered["x-ratelimit-requests-limit"])
        remaining = int(lowered["x-ratelimit-requests-remaining"])
    except (KeyError, TypeError, ValueError):
        return None
    quota = {"current": max(0, limit - remaining), "limit_day": limit}
    try:
        reset = int(lowered["x-ratelimit-requests-reset"])
    except (KeyError, TypeError, ValueError):
        reset = None
    if now is not None and reset is not None:
        quota["resetAt"] = datetime.fromtimestamp(now + reset, tz=timezone.utc).isoformat().replace("+00:00", "Z")
    return quota


def _fixtures_path(mode: str, today: str, league_id=None) -> str:
    if mode == "live":
        return "/fixtures?live=all"
    if league_id is not None:
        return f"/fixtures?league={league_id}&next=20"
    if mode == "next":
        return "/fixtures?next=15"
    return f"/fixtures?date={today}&timezone=UTC"


class ApiFootballClient:
    """
    Client API-Football indépendant de la bibliothèque HTTP.
    `fetch(url, headers, timeout)` renvoie (code HTTP, corps JSON, en-têtes).
    Toutes les réponses passent par un cache à durée limitée, partagé entre sessions.
    """

    def __init__(self, fetch, cache: TtlCache | None = None, max_workers: int = 4, clock=time.time):
        self._fetch = fetch
        self._cache = cache or TtlCache()
        self._executor = ThreadPoolExecutor(max_workers=max_workers)
        self._clock = clock
        self._quota: dict = {}

    @staticmethod
    def _key_id(api_key: str) -> str:
        return hashlib.sha256(api_key.encode("utf-8")).hexdigest()[:16]

    @staticmethod
    def _headers(provider: str, api_key: str) -> dict:
        if provider == "rapidapi":
            return {"x-rapidapi-key": api_key, "x-rapidapi-host": "api-football-v1.p.rapidapi.com"}
        return {"x-apisports-key": api_key}

    def _request(self, provider: str, api_key: str, path: str, timeout: float) -> dict:
        status, body, headers = self._fetch(BASE_URLS[provider] + path, self._headers(provider, api_key), timeout)
        if status != 200:
            raise ApiError(f"HTTP {status}", status)
        errors = (body or {}).get("errors")
        if errors and (len(errors) if isinstance(errors, (list, dict)) else True):
            raise ApiError(f"Erreur API-Football : {errors}")
        quota = _quota_from_headers(headers)
        if quota:
            self._quota[self._key_id(api_key)] = quota
        return body or {}

    def _cached(self, provider: str, api_key: str, path: str, ttl: float, timeout: float = 9.0) -> dict:
        key = f"{provider}:{self._key_id(api_key)}:{path}"
        return self._cache.get_or_load(key, ttl, lambda: self._request(provider, api_key, path, timeout))

    def _first_success(self, calls):
        """Lance les sondes en parallèle et rend la première réussite, sans attendre les autres."""
        futures = [self._executor.submit(call) for call in calls]
        for future in as_completed(futures):
            try:
                result = future.result()
            except Exception:  # noqa: BLE001 - une sonde qui échoue est un résultat attendu
                continue
            if result is not None:
                return result
        return None

    def detect_provider(self, api_key: str) -> dict | None:
        """Sondes /status des deux fournisseurs en parallèle, résultat mémorisé par clé."""
        def probe(provider: str):
            def call():
                body = self._request(provider, api_key, "/status", 6.0)
                response = body.get("response") or {}
                account = response.get("account") if isinstance(response, dict) else None
                if not account:
                    return None
                name = f"{account.get('firstname', '')} {account.get('lastname', '')}".strip()
                requests_info = response.get("requests") or {}
                return {
                    "provider": provider,
                    "account": name or account.get("email") or "Utilisateur",
                    "plan": (response.get("subscription") or {}).get("plan") or provider,
                    "quota": {"current": requests_info.get("current", 0), "limit_day": requests_info.get("limit_day", 100)},
                }
            return call

        return self._cache.get_or_load(
            f"provider:{self._key_id(api_key)}", TTL["provider"],
            lambda: self._first_success([probe("rapidapi"), probe("apisports")]),
            ttl_for=lambda info: TTL["provider"] if info else TTL["provider_miss"],
        )

    def _odds_for_date(self, provider: str, api_key: str, day: str) -> dict:
        first = self._cached(provider, api_key, f"/odds?date={day}&bookmaker={BOOKMAKER_ID}&page=1", TTL["odds"])
        pages = [first]
        total = int(((first.get("paging") or {}).get("total")) or 1)
        extra = [
            self._executor.submit(self._cached, provider, api_key,
                                  f"/odds?date={day}&bookmaker={BOOKMAKER_ID}&page={page}", TTL["odds"])
            for page in range(2, min(total, MAX_ODDS_PAGES) + 1)
        ]
        for future in extra:
            try:
                pages.append(future.result())
            except Exception:  # noqa: BLE001 - une page manquante ne bloque pas l'analyse
                continue
        odds_map = {}
        for page in pages:
            for item in page.get("response") or []:
                fixture_id = (item.get("fixture") or {}).get("id")
                if fixture_id is not None:
                    odds_map[fixture_id] = item
        return odds_map

    def _odds_for_league(self, provider: str, api_key: str, league_id, season) -> dict:
        """Cotes d'une compétition pour une saison, pages bornées : plus sûr que par date un jour chargé."""
        def page_path(page):
            return f"/odds?league={league_id}&season={season}&bookmaker={BOOKMAKER_ID}&page={page}"

        first = self._cached(provider, api_key, page_path(1), TTL["odds"])
        pages = [first]
        total = int(((first.get("paging") or {}).get("total")) or 1)
        for page in range(2, min(total, MAX_ODDS_PAGES) + 1):
            try:
                pages.append(self._cached(provider, api_key, page_path(page), TTL["odds"]))
            except Exception:  # noqa: BLE001 - une page manquante ne bloque pas l'analyse
                continue
        odds_map = {}
        for body in pages:
            for item in body.get("response") or []:
                fixture_id = (item.get("fixture") or {}).get("id")
                if fixture_id is not None:
                    odds_map[fixture_id] = item
        return odds_map

    def _history(self, provider: str, api_key: str, league_id, season) -> list[dict]:
        body = self._cached(provider, api_key, f"/fixtures?league={league_id}&season={season}", TTL["history"], 12.0)
        return parse_history(body)

    def _league_model(self, provider: str, api_key: str, league_id, season, now_ms: float):
        results = self._history(provider, api_key, league_id, season)
        if len(results) < PREVIOUS_SEASON_THRESHOLD:
            try:
                results = results + self._history(provider, api_key, league_id, int(season) - 1)
            except Exception:  # noqa: BLE001 - la saison précédente est un complément facultatif
                pass
        if len(results) < MIN_FIT_RESULTS:
            return None
        last = max(r["timestamp"] for r in results)
        cache_key = f"fit:{league_id}:{season}:{len(results)}:{last}:{int(now_ms // DAY_MS)}"
        return self._cache.get_or_load(
            cache_key, TTL["history"], lambda: fit_dixon_coles(results, reference_time=now_ms)
        )

    def load_matches(self, api_key: str, mode: str, today: str, now_ms: float | None = None,
                     competition: str = "featured") -> dict:
        key = api_key.strip()
        now_ms = self._clock() * 1000.0 if now_ms is None else now_ms
        league_id = None if competition == "featured" else API_FOOTBALL_LEAGUES[competition]
        path = _fixtures_path(mode, today, league_id)
        fixtures_ttl = TTL["fixtures_live"] if mode == "live" else TTL["fixtures"]

        info = self.detect_provider(key)
        fixtures_body = None
        if info is None:
            # Statut masqué sur certains comptes : la requête des matchs sert de sonde,
            # et sa réponse est réutilisée au lieu d'être redemandée.
            def probe(provider: str):
                return lambda: (provider, self._cached(provider, key, path, fixtures_ttl))
            found = self._first_success([probe("rapidapi"), probe("apisports")])
            if found is None:
                raise ApiError("Clé API non reconnue ou quota épuisé.", 401)
            info = {"provider": found[0], "account": "", "plan": found[0], "quota": None}
            fixtures_body = found[1]
            self._cache.set(f"provider:{self._key_id(key)}", info, TTL["provider"])
        provider = info["provider"]

        prefetched = {}
        if mode == "today" and league_id is None:
            prefetched[today] = self._executor.submit(self._odds_for_date, provider, key, today)
        if fixtures_body is None:
            fixtures_body = self._cached(provider, key, path, fixtures_ttl)
        fixtures = list(fixtures_body.get("response") or [])
        if league_id is not None and mode == "live":
            fixtures = [f for f in fixtures if (f.get("league") or {}).get("id") == league_id]
        fell_back = False
        if mode == "today" and league_id is None:
            fixtures = [f for f in fixtures if is_pre_match(_status_short(f))]
            if not fixtures:
                fixtures = list(self._cached(provider, key, "/fixtures?next=15", TTL["fixtures"]).get("response") or [])
                fell_back = True
        upcoming_in_competition = ([f for f in fixtures if is_pre_match(_status_short(f))]
                                   if league_id is not None and mode != "live" else [])
        if league_id is not None and mode == "today":
            fixtures = [f for f in fixtures if _fixture_date(f) == today]

        candidates = fixtures if mode == "live" else [f for f in fixtures if is_pre_match(_status_short(f))]
        odds_map: dict = {}
        if mode != "live" and league_id is not None:
            season = (candidates[0].get("league") or {}).get("season") if candidates else None
            if season is not None:
                try:
                    odds_map.update(self._odds_for_league(provider, key, league_id, season))
                except Exception:  # noqa: BLE001 - sans cotes, les matchs restent affichés
                    pass
        elif mode != "live":
            dates = sorted({_fixture_date(f) for f in candidates if _fixture_date(f)})[:MAX_ODDS_DATES]
            futures = {d: prefetched.get(d) or self._executor.submit(self._odds_for_date, provider, key, d) for d in dates}
            for future in futures.values():
                try:
                    odds_map.update(future.result())
                except Exception:  # noqa: BLE001 - sans cotes, les matchs restent affichés
                    continue

        if mode == "live":
            selected = candidates[:MAX_MATCHES]
        else:
            with_odds = sorted((f for f in candidates if _fixture_id(f) in odds_map), key=_kickoff)
            without = sorted((f for f in candidates if _fixture_id(f) not in odds_map), key=_kickoff)
            selected = (with_odds + without)[:MAX_MATCHES]

        models: dict = {}
        if mode != "live":
            leagues = []
            for fixture in selected:
                league = fixture.get("league") or {}
                pair = (league.get("id"), league.get("season"))
                if pair[0] is not None and pair[1] is not None and pair not in leagues:
                    leagues.append(pair)
            leagues = leagues[:MAX_HISTORY_LEAGUES]
            futures = {
                pair: self._executor.submit(self._league_model, provider, key, pair[0], pair[1], now_ms)
                for pair in leagues
            }
            for pair, future in futures.items():
                try:
                    models[pair] = future.result()
                except Exception:  # noqa: BLE001 - une ligue sans historique n'empêche pas les autres
                    models[pair] = None

        matches = [self._to_match(f, odds_map.get(_fixture_id(f)), models, mode) for f in selected]
        with_odds_count = sum(1 for m in matches if m["odds_source"])
        modelled = sum(1 for m in matches if m["lambda_home"] is not None)
        quota = self._quota.get(self._key_id(key)) or info.get("quota")
        message = f"{len(matches)} rencontres, {with_odds_count} avec cotes, {modelled} modélisées"
        if fell_back:
            message += " (plus de match à venir aujourd'hui : prochains matchs affichés)"
        if league_id is not None:
            label = COMPETITIONS[competition]
            message = f"{label} : {message}"
            if mode == "today" and not matches:
                message = (f"Pas de match de {label} aujourd'hui. Choisissez « Prochains Matchs » pour la prochaine journée."
                           if upcoming_in_competition else f"Aucun match de {label} à venir pour le moment.")
        return {
            "success": True,
            "is_live": True,
            "provider": "api-football",
            "source": "API-Football (RapidAPI)" if provider == "rapidapi" else "API-Football (API-Sports)",
            "message": message,
            "quota": quota,
            "quota_period": "jour",
            "data_fetched_at": None,
            "matches": matches,
        }

    @staticmethod
    def _to_match(fixture: dict, odds_item: dict | None, models: dict, mode: str) -> dict:
        info = fixture.get("fixture") or {}
        league = fixture.get("league") or {}
        teams = fixture.get("teams") or {}
        goals = fixture.get("goals") or {}
        home, away = teams.get("home") or {}, teams.get("away") or {}
        odds = parse_bookmaker_odds(odds_item) if odds_item else parse_bookmaker_odds({})
        pair = (league.get("id"), league.get("season"))
        fit = models.get(pair)
        rates = predict_rates(fit, _team_key(home), _team_key(away)) if fit else None
        if mode == "live":
            model_source = "Non calculé en direct"
        elif rates:
            model_source = f"Dixon-Coles MLE · {league.get('name', 'Ligue')} ({fit['match_count']} matchs)"
        elif fit:
            model_source = "Modèle indisponible : historique d'équipe insuffisant"
        else:
            model_source = "Modèle indisponible : historique de ligue absent"
        live_goals = None
        if goals.get("home") is not None and goals.get("away") is not None:
            live_goals = {"home": goals["home"], "away": goals["away"]}
        status = info.get("status") or {}
        return {
            "fixture_id": info.get("id"),
            "home_team": home.get("name") or "Domicile",
            "away_team": away.get("name") or "Extérieur",
            "league": league.get("name") or "Championnat",
            "country": league.get("country") or "",
            "status": status.get("short") or "NS",
            "status_long": status.get("long") or "",
            "elapsed": status.get("elapsed"),
            "live_goals": live_goals,
            "match_date": info.get("date") or "",
            "lambda_home": rates["lambda"] if rates else None,
            "mu_away": rates["mu"] if rates else None,
            "rho": rates["rho"] if rates else 0.0,
            "model_source": model_source,
            **odds,
        }


# ==============================================================================
# CACHE DISQUE PARTAGÉ AVEC LE SERVEUR NODE (même format que server/diskCache.ts)
# ==============================================================================
CACHE_DIR = Path(__file__).resolve().parent / ".cache" / "sportapi"


class DiskCache:
    """
    Cache JSON sur disque : un fichier sha1(clé).json contenant {"storedAt": ms, "value": ...}.
    Le serveur Node utilise le même format et le même dossier : une réponse déjà payée par
    l'un n'est pas redemandée par l'autre, ce qui compte avec 50 requêtes par mois.
    """

    def __init__(self, directory, clock=time.time):
        self._dir = Path(directory)
        self._clock = clock

    def _file(self, key: str) -> Path:
        return self._dir / f"{hashlib.sha1(key.encode('utf-8')).hexdigest()}.json"

    def read(self, key: str, ttl: float) -> dict | None:
        try:
            entry = json.loads(self._file(key).read_text(encoding="utf-8"))
            stored_at = float(entry["storedAt"])
        except (OSError, ValueError, KeyError, TypeError):
            return None
        if self._clock() * 1000.0 - stored_at >= ttl * 1000.0:
            return None
        return {"value": entry.get("value"), "stored_at": stored_at}

    def write(self, key: str, value, stored_at: float | None = None) -> None:
        stamp = int(self._clock() * 1000) if stored_at is None else stored_at
        target = self._file(key)
        temporary = target.with_name(f"{target.name}.{os.getpid()}.{threading.get_ident()}.tmp")
        try:
            self._dir.mkdir(parents=True, exist_ok=True)
            temporary.write_text(json.dumps({"storedAt": stamp, "value": value}, ensure_ascii=False,
                                            separators=(",", ":")), encoding="utf-8")
            os.replace(temporary, target)  # remplacement atomique : jamais de fichier à moitié écrit
        except (OSError, TypeError, ValueError):
            try:
                temporary.unlink(missing_ok=True)
            except OSError:
                pass


# ==============================================================================
# CLIENT SPORTAPI (RapidAPI) : 50 requêtes par mois, d'où un cache disque systématique
# ==============================================================================
SPORTAPI_BASE_URL = "https://sportapi7.p.rapidapi.com/api/v1"
SPORTAPI_HOST = "sportapi7.p.rapidapi.com"
SPORTAPI_TTL = {
    "featured": 6 * 3600,
    "schedule": 12 * 3600,  # calendrier d'une compétition : il change rarement
    "odds": 6 * 3600,
    "live": 60,
    "seasons": 30 * 86400,
    "standings": 3 * 86400,
}
SPORTAPI_MAX_MATCHES = 20
SPORTAPI_MAX_ODDS_DATES = 3
SPORTAPI_BOOKMAKER = "bet365"
# Compétitions proposées (identiques à src/lib/competitions.ts) et leurs identifiants par fournisseur.
COMPETITIONS = {
    "featured": "Les plus suivis", "ucl": "Ligue des champions", "uel": "Ligue Europa",
    "uecl": "Ligue Conférence", "epl": "Premier League", "laliga": "LaLiga", "seriea": "Serie A",
    "bundesliga": "Bundesliga", "ligue1": "Ligue 1",
}
SPORTAPI_TOURNAMENTS = {"ucl": 7, "uel": 679, "uecl": 17015, "epl": 17, "laliga": 8, "seriea": 23,
                        "bundesliga": 35, "ligue1": 34}
API_FOOTBALL_LEAGUES = {"ucl": 2, "uel": 3, "uecl": 848, "epl": 39, "laliga": 140, "seriea": 135,
                        "bundesliga": 78, "ligue1": 61}
DAYS_FR = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
_GOAL_LINES = {"0.5": {"Over": "over05"}, "1.5": {"Over": "over15", "Under": "under15"},
               "2.5": {"Over": "over25", "Under": "under25"}, "3.5": {"Over": "over35", "Under": "under35"},
               "4.5": {"Under": "under45"}}
_SPORTAPI_STATUS = {"notstarted": "NS", "inprogress": "LIVE", "finished": "FT", "postponed": "PST",
                    "canceled": "CANC"}
_FRACTION = re.compile(r"(\d+(?:\.\d+)?)\s*/\s*(\d+(?:\.\d+)?)")


def fractional_to_decimal(value) -> float | None:
    """« 9/10 » -> 1,9 ; une cote déjà décimale est conservée, une cote sans valeur devient None."""
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value) if value > 1 else None
    if not isinstance(value, str):
        return None
    match = _FRACTION.fullmatch(value.strip())
    if match:
        num, den = float(match.group(1)), float(match.group(2))
        return 1 + num / den if num > 0 and den > 0 else None
    try:
        decimal = float(value)
    except ValueError:
        return None
    return decimal if math.isfinite(decimal) and decimal > 1 else None


def parse_event_odds(body: dict) -> dict:
    """
    Cotes réelles de tous les marchés d'un match (/event/{id}/odds/1/all), par pari. Les noms
    des choix sont parfois faux : pour un marché en trois issues, l'ordre domicile, nul,
    extérieur fait foi dès que les noms ne sont pas exactement 1, X et 2.
    """
    odds = {}

    def put(key, value):
        decimal = fractional_to_decimal(value)
        if key and decimal is not None:
            odds[key] = decimal

    for market in (body or {}).get("markets") or []:
        if market.get("isLive") or market.get("suspended"):
            continue
        choices = market.get("choices") if isinstance(market.get("choices"), list) else []
        names = [str(c.get("name") or "").strip() for c in choices]
        group, period = str(market.get("marketGroup") or ""), str(market.get("marketPeriod") or "")

        def three_way(keys):
            by_name = len(names) == 3 and all(n in names for n in ("1", "X", "2"))
            for i, choice in enumerate(choices):
                put(keys[("1", "X", "2").index(names[i])] if by_name else keys[i], choice.get("fractionalValue"))

        if len(choices) == 3 and group == "1X2" and period == "Full-time":
            three_way(("1", "N", "2"))
        elif len(choices) == 3 and group == "1X2" and period == "1st half":
            three_way(("ht1", "htN", "ht2"))
        elif group == "Double chance" and period == "Full-time":
            for i, choice in enumerate(choices):
                put({"1X": "1N", "X2": "N2", "12": "12"}.get(names[i]), choice.get("fractionalValue"))
        elif group == "Both teams to score" and period == "Full-time":
            for i, choice in enumerate(choices):
                put({"Yes": "bttsYes", "No": "bttsNo"}.get(names[i]), choice.get("fractionalValue"))
        elif group == "Match goals" and period == "Full-time":
            line = _GOAL_LINES.get(str(market.get("choiceGroup") or ""))
            if line:
                for i, choice in enumerate(choices):
                    put(line.get(names[i]), choice.get("fractionalValue"))
    return odds


def _utc_date(timestamp_seconds) -> str:
    return datetime.fromtimestamp(float(timestamp_seconds), tz=timezone.utc).date().isoformat()


def _number(value) -> float:
    try:
        return float(value) if value is not None else 0.0
    except (TypeError, ValueError):
        return 0.0


class SportApiClient:
    """
    Données football réelles via SportAPI, pour une clé RapidAPI non abonnée à API-Football.
    Une synchronisation coûte 2 requêtes : les matchs les plus suivis des trois prochains
    jours, puis les cotes 1N2 de toute une date en un lot. Le modèle s'appuie sur le
    classement de chaque ligue, gardé plusieurs jours, quand la journée le rend exploitable.
    """

    def __init__(self, fetch, disk: DiskCache | None = None, clock=time.time):
        self._fetch = fetch
        self._clock = clock
        self._disk = disk or DiskCache(CACHE_DIR, clock)
        self._memory = TtlCache(500, clock=clock)
        self._quota: dict = {}

    @staticmethod
    def _key_id(api_key: str) -> str:
        return hashlib.sha256(api_key.encode("utf-8")).hexdigest()[:16]

    def _get(self, api_key: str, path: str, ttl: float, persist: bool = True) -> dict | None:
        """Cache mémoire, puis disque ; une requête réseau seulement si les deux sont périmés."""
        key_id = self._key_id(api_key)
        cache_key = f"{key_id}:{path}"

        def load():
            if persist:
                stored = self._disk.read(cache_key, ttl)
                if stored is not None:
                    return {"body": stored["value"], "fetched_at": stored["stored_at"]}
            status, body, headers = self._fetch(
                SPORTAPI_BASE_URL + path, {"x-rapidapi-key": api_key, "x-rapidapi-host": SPORTAPI_HOST}, 12.0)
            quota = _quota_from_headers(headers, now=self._clock())
            if quota:
                self._quota[key_id] = quota
                self._disk.write(f"quota:{key_id}", quota)
            if status == 404:
                return None
            if status in (401, 403):
                raise ApiError("Clé RapidAPI non abonnée à SportAPI.", 401)
            if status == 429:
                raise ApiError("Quota SportAPI épuisé pour ce mois-ci.", 429)
            if status != 200:
                raise ApiError(f"SportAPI : HTTP {status}", status)
            fetched = {"body": body, "fetched_at": int(self._clock() * 1000)}
            if persist:
                self._disk.write(cache_key, body, fetched["fetched_at"])
            return fetched

        def ttl_for(value):
            if not value:
                return ttl
            return max(1.0, ttl - (self._clock() - value["fetched_at"] / 1000.0))

        return self._memory.get_or_load(cache_key, ttl, load, ttl_for=ttl_for)

    def _is_cached(self, api_key: str, path: str, ttl: float) -> bool:
        cache_key = f"{self._key_id(api_key)}:{path}"
        return self._memory.get(cache_key) is not _MISSING or self._disk.read(cache_key, ttl) is not None

    def _load_quota(self, api_key: str) -> None:
        key_id = self._key_id(api_key)
        if key_id in self._quota:
            return
        stored = self._disk.read(f"quota:{key_id}", 40 * 86400)
        if stored and isinstance(stored["value"], dict):
            self._quota[key_id] = stored["value"]

    @staticmethod
    def _season_id(seasons: dict | None):
        season_list = ((seasons or {}).get("body") or {}).get("seasons") or []
        return (season_list[0] or {}).get("id") if season_list else None

    def _league_ratings(self, api_key: str, league_id) -> dict | None:
        seasons = self._get(api_key, f"/unique-tournament/{league_id}/seasons", SPORTAPI_TTL["seasons"])
        season_id = self._season_id(seasons)
        if season_id is None:
            return None
        standings = self._get(api_key, f"/unique-tournament/{league_id}/season/{season_id}/standings/total",
                              SPORTAPI_TTL["standings"])
        rows = []
        for table in ((standings or {}).get("body") or {}).get("standings") or []:
            for row in (table or {}).get("rows") or []:
                rows.append({
                    "teamId": str((row.get("team") or {}).get("id")),
                    "matches": _number(row.get("matches")),
                    "goalsFor": _number(row.get("scoresFor")),
                    "goalsAgainst": _number(row.get("scoresAgainst")),
                })
        return ratings_from_standings(rows)

    def event_odds(self, api_key: str, event_id: int) -> dict:
        """Toutes les cotes bet365 d'un match : 1 requête, gardée 6 h et partagée avec le serveur."""
        key = api_key.strip()
        self._load_quota(key)
        fetched = self._get(key, f"/event/{int(event_id)}/odds/1/all", SPORTAPI_TTL["odds"])
        if not fetched:
            raise ApiError("Aucune cote détaillée pour ce match.", 404)
        return {"odds": parse_event_odds(fetched["body"]),
                "fetched_at": datetime.fromtimestamp(fetched["fetched_at"] / 1000.0, tz=timezone.utc).isoformat(),
                "quota": self._quota.get(self._key_id(key))}

    def cached_event_odds(self, api_key: str, event_id: int) -> dict | None:
        """Cotes complètes déjà payées, par l'application web ou par celle-ci ; jamais de requête."""
        path = f"/event/{int(event_id)}/odds/1/all"
        if not self._is_cached(api_key.strip(), path, SPORTAPI_TTL["odds"]):
            return None
        fetched = self._get(api_key.strip(), path, SPORTAPI_TTL["odds"])
        return parse_event_odds(fetched["body"]) if fetched else None

    def load_matches(self, api_key: str, mode: str, today: str, competition: str = "featured") -> dict:
        key = api_key.strip()
        self._load_quota(key)
        tournament_id = None if competition == "featured" else SPORTAPI_TOURNAMENTS[competition]
        label = COMPETITIONS.get(competition, competition)

        def kickoff(event):
            return _number(event.get("startTimestamp"))

        if mode == "live":
            live = self._get(key, "/sport/football/events/live", SPORTAPI_TTL["live"], persist=False)
            events = [e for e in ((live or {}).get("body") or {}).get("events") or []
                      if tournament_id is None
                      or ((e.get("tournament") or {}).get("uniqueTournament") or {}).get("id") == tournament_id]
            events.sort(key=lambda e: -_number((e.get("tournament") or {}).get("priority")))
            matches = [self._to_match(e, None, None, "Non calculé en direct") for e in events[:SPORTAPI_MAX_MATCHES]]
            prefix = "" if tournament_id is None else f"{label} : "
            return self._result(key, matches, f"{prefix}{len(matches)} matchs en cours", (live or {}).get("fetched_at"))

        # La liste peut venir du cache : un match commencé depuis n'est plus un pari d'avant-match.
        now = self._clock()

        def upcoming(event):
            return (event.get("status") or {}).get("type") == "notstarted" and _number(event.get("startTimestamp")) > now

        round_number = None
        if tournament_id is None:
            featured = self._get(key, "/odds/1/featured-events-by-popularity/football", SPORTAPI_TTL["featured"])
            events = [e for e in ((featured or {}).get("body") or {}).get("featuredEvents") or [] if upcoming(e)]
        else:
            season_id = self._season_id(self._get(key, f"/unique-tournament/{tournament_id}/seasons",
                                                  SPORTAPI_TTL["seasons"]))
            if season_id is None:
                return self._result(key, [], f"{label} : saison introuvable chez SportAPI.", None)
            following = self._get(key, f"/unique-tournament/{tournament_id}/season/{season_id}/events/next/0",
                                  SPORTAPI_TTL["schedule"])
            scheduled = sorted((e for e in ((following or {}).get("body") or {}).get("events") or [] if upcoming(e)),
                               key=kickoff)
            # Prochaine journée : le numéro de journée et la phase du premier match à venir.
            first_round = (scheduled[0].get("roundInfo") or {}) if scheduled else {}
            round_number = first_round.get("round") if isinstance(first_round.get("round"), int) else None
            phase = first_round.get("cupRoundType")
            events = scheduled if round_number is None else [
                e for e in scheduled
                if (e.get("roundInfo") or {}).get("round") == round_number
                and (e.get("roundInfo") or {}).get("cupRoundType") == phase]
        next_round = sorted(events, key=kickoff)
        if mode == "today":
            events = [e for e in events if _utc_date(e["startTimestamp"]) == today]

        odds_map: dict = {}
        fetched_at = None
        for day in sorted({_utc_date(e["startTimestamp"]) for e in events})[:SPORTAPI_MAX_ODDS_DATES]:
            odds = self._get(key, f"/sport/football/odds/1/{day}", SPORTAPI_TTL["odds"])
            if not odds:
                continue
            fetched_at = odds["fetched_at"] if fetched_at is None else min(fetched_at, odds["fetched_at"])
            for event_id, entry in ((odds.get("body") or {}).get("odds") or {}).items():
                odds_map[str(event_id)] = entry

        # Matchs avec cotes d'abord, chaque groupe dans l'ordre des coups d'envoi.
        with_odds = sorted((e for e in events if str(e.get("id")) in odds_map), key=kickoff)
        without = sorted((e for e in events if str(e.get("id")) not in odds_map), key=kickoff)
        selected = (with_odds + without)[:SPORTAPI_MAX_MATCHES]

        # Modèle : uniquement pour les ligues où le classement est exploitable.
        plans: dict = {}
        for event in selected:
            league = (event.get("tournament") or {}).get("uniqueTournament") or {}
            league_id = league.get("id")
            if league_id is None or league_id in plans:
                continue
            round_info = event.get("roundInfo") or {}
            round_number = round_info.get("round")
            if isinstance(round_number, bool) or not isinstance(round_number, (int, float)):
                round_number = None
            plans[league_id] = {"round": round_number, "cup": round_info.get("cupRoundType") is not None}

        ratings: dict = {}
        reasons: dict = {}
        for league_id, plan in plans.items():
            if plan["cup"]:
                reasons[league_id] = "Phase à élimination directe : pas de classement exploitable"
                continue
            if plan["round"] is None or plan["round"] - 1 < MIN_STANDINGS_MATCHES:
                shown = plan["round"] if plan["round"] is not None else "?"
                reasons[league_id] = f"Début de compétition (journée {shown}) : trop peu de matchs joués"
                continue
            # Une ligue n'est payée que pour une compétition choisie ; parmi les plus suivis,
            # seul un classement déjà en cache sert.
            seasons_path = f"/unique-tournament/{league_id}/seasons"
            cached = False
            if self._is_cached(key, seasons_path, SPORTAPI_TTL["seasons"]):
                season_id = self._season_id(self._get(key, seasons_path, SPORTAPI_TTL["seasons"]))
                cached = season_id is not None and self._is_cached(
                    key, f"/unique-tournament/{league_id}/season/{season_id}/standings/total", SPORTAPI_TTL["standings"])
            if not cached and tournament_id is None:
                reasons[league_id] = "Classement non chargé : choisissez cette compétition pour l'analyser"
                continue
            try:
                ratings[league_id] = self._league_ratings(key, league_id)
            except ApiError as exc:
                if exc.status in (401, 429):
                    raise
                reasons[league_id] = "Classement indisponible"
            except Exception:  # noqa: BLE001 - une ligue sans classement n'empêche pas les autres
                reasons[league_id] = "Classement indisponible"

        matches = []
        for event in selected:
            league_id = ((event.get("tournament") or {}).get("uniqueTournament") or {}).get("id")
            matches.append(self._to_match(event, odds_map.get(str(event.get("id"))), ratings.get(league_id),
                                          reasons.get(league_id)))
        with_odds_count = sum(1 for m in matches if m["odds_source"])
        modelled = sum(1 for m in matches if m["lambda_home"] is not None)
        if tournament_id is None:
            message = f"{len(matches)} matchs importants, {with_odds_count} avec cotes, {modelled} modélisés"
            if mode == "today" and not matches:
                message = "Aucun match important à venir aujourd'hui. Essayez « Prochains Matchs »."
        elif not next_round:
            message = f"Aucun match de {label} à venir pour le moment."
        elif not matches:
            start = datetime.fromtimestamp(kickoff(next_round[0]), tz=timezone.utc)
            day = f"{DAYS_FR[start.weekday()]} {start.day} {MONTHS_FR[start.month - 1]}"
            message = (f"Pas de match de {label} aujourd'hui : la prochaine journée commence le {day}. "
                       "Choisissez « Prochains Matchs ».")
        else:
            round_text = f" · journée {round_number}" if round_number is not None else ""
            message = (f"{label}{round_text} : {len(matches)} matchs, {with_odds_count} avec cotes, "
                       f"{modelled} modélisés par le classement")
        return self._result(key, matches, message, fetched_at)

    def _result(self, api_key: str, matches: list[dict], message: str, fetched_at) -> dict:
        fetched = (datetime.fromtimestamp(fetched_at / 1000.0, tz=timezone.utc).isoformat()
                   if fetched_at is not None else None)
        return {
            "success": True,
            "is_live": True,
            "provider": "sportapi",
            "source": "SportAPI (RapidAPI)",
            "message": message,
            "quota": self._quota.get(self._key_id(api_key)),
            "quota_period": "mois",
            "data_fetched_at": fetched,
            "matches": matches,
        }

    @staticmethod
    def _to_match(event: dict, odds_entry: dict | None, ratings: dict | None, reason: str | None) -> dict:
        tournament = event.get("tournament") or {}
        league = tournament.get("uniqueTournament") or {}
        status = event.get("status") or {}
        status_type = status.get("type")
        home, away = event.get("homeTeam") or {}, event.get("awayTeam") or {}
        rates = predict_from_standings(ratings, str(home.get("id")), str(away.get("id"))) if ratings else None
        if rates:
            model_source = f"Poisson sur le classement · {league.get('name') or 'Ligue'}"
        elif reason:
            model_source = reason
        elif ratings:
            model_source = f"Pas assez de matchs joués par ces équipes (minimum {MIN_STANDINGS_MATCHES})"
        else:
            model_source = "Classement indisponible"
        odds = {"odds_1": None, "odds_N": None, "odds_2": None}
        choices = (odds_entry or {}).get("choices")
        for choice in choices if isinstance(choices, list) else []:
            value = fractional_to_decimal((choice or {}).get("fractionalValue"))
            name = (choice or {}).get("name")
            if name == "1":
                odds["odds_1"] = value
            elif name == "X":
                odds["odds_N"] = value
            elif name == "2":
                odds["odds_2"] = value
        has_odds = odds["odds_1"] is not None or odds["odds_2"] is not None
        home_score = (event.get("homeScore") or {}).get("current")
        away_score = (event.get("awayScore") or {}).get("current")
        start = event.get("startTimestamp")
        return {
            "fixture_id": event.get("id"),
            "home_team": home.get("name") or "Domicile",
            "away_team": away.get("name") or "Extérieur",
            "league": league.get("name") or tournament.get("name") or "Compétition",
            "country": (tournament.get("category") or {}).get("name") or "",
            "status": _SPORTAPI_STATUS.get(status_type, status_type.upper() if status_type else "NS"),
            "status_long": status.get("description") or "",
            "elapsed": None,
            "live_goals": ({"home": home_score, "away": away_score}
                           if status_type == "inprogress" and home_score is not None and away_score is not None
                           else None),
            "match_date": datetime.fromtimestamp(float(start), tz=timezone.utc).isoformat() if start else "",
            "lambda_home": rates["lambda"] if rates else None,
            "mu_away": rates["mu"] if rates else None,
            "rho": rates["rho"] if rates else 0.0,
            "model_source": model_source,
            **odds,
            "odds_over25": None,
            "odds_over35": None,
            "odds_btts": None,
            "odds_handicap_minus2": None,
            "odds_source": f"{SPORTAPI_BOOKMAKER} via SportAPI" if has_odds else None,
            "extra_odds": None,
        }


# ==============================================================================
# CHOIX DU FOURNISSEUR ET CLÉ CONFIGURÉE HORS DE L'INTERFACE
# ==============================================================================
def is_rapidapi_key(key: str) -> bool:
    lowered = key.lower()
    return "msh" in lowered and "jsn" in lowered


class FootballDataClient:
    """
    Choix du fournisseur selon la clé, comme server/footballData.ts :
    - clé RapidAPI abonnée à API-Football : API-Football (historique complet, meilleur modèle) ;
    - clé RapidAPI non abonnée à API-Football : SportAPI ;
    - clé API-Sports : API-Football en direct.
    La vérification d'abonnement interroge /status, qui n'entame aucun quota.
    """

    def __init__(self, fetch, clock=time.time, disk: DiskCache | None = None):
        self._fetch = fetch
        self.api_football = ApiFootballClient(fetch, clock=clock)
        self.sportapi = SportApiClient(fetch, disk=disk, clock=clock)
        self._subscriptions = TtlCache(100)

    def _has_api_football_on_rapidapi(self, key: str) -> bool:
        def probe() -> bool:
            try:
                status, body, _ = self._fetch(
                    BASE_URLS["rapidapi"] + "/status",
                    {"x-rapidapi-key": key, "x-rapidapi-host": "api-football-v1.p.rapidapi.com"}, 6.0)
            except Exception:  # noqa: BLE001 - une sonde qui échoue vaut « non abonné »
                return False
            response = body.get("response") if isinstance(body, dict) else None
            return status == 200 and isinstance(response, dict) and bool(response.get("account"))

        key_id = hashlib.sha256(key.encode("utf-8")).hexdigest()[:16]
        return self._subscriptions.get_or_load(f"af:{key_id}", 6 * 3600, probe)

    def uses_sportapi(self, api_key: str) -> bool:
        key = api_key.strip()
        return is_rapidapi_key(key) and not self._has_api_football_on_rapidapi(key)

    def load_matches(self, api_key: str, mode: str, today: str, competition: str = "featured") -> dict:
        key = api_key.strip()
        if self.uses_sportapi(key):
            return self.sportapi.load_matches(key, mode, today, competition)
        return self.api_football.load_matches(key, mode, today, competition=competition)

    def event_odds(self, api_key: str, event_id: int) -> dict:
        """Toutes les cotes d'un match, à la demande : avec API-Football, elles arrivent déjà avec les matchs."""
        if self.uses_sportapi(api_key):
            return self.sportapi.event_odds(api_key, event_id)
        raise ApiError("Avec API-Football, toutes les cotes disponibles arrivent déjà avec les matchs.", 400)


def _read_env_file(path: Path) -> dict:
    values = {}
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except OSError:
        return values
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        name, value = line.split("=", 1)
        values[name.strip()] = value.strip().strip('"').strip("'")
    return values


def configured_football_key() -> str:
    """Clé football hors interface : variables d'environnement, puis fichier .env voisin d'app.py."""
    env_file = _read_env_file(Path(__file__).resolve().parent / ".env")
    for name in ("API_FOOTBALL_KEY", "RAPIDAPI_KEY", "SPORTAPI_KEY"):
        value = (os.environ.get(name) or env_file.get(name) or "").strip()
        if value:
            return value
    return ""


def selection_label(key: str, match: dict) -> str:
    """Pari en langage courant (identique à src/lib/labels.ts)."""
    home, away = match.get("home_team", "Domicile"), match.get("away_team", "Extérieur")
    labels = {
        "1": f"{home} gagne", "N": "Match nul", "2": f"{away} gagne",
        "1N": f"{home} gagne ou match nul", "N2": f"{away} gagne ou match nul", "12": "Pas de match nul",
        "over05": "Au moins 1 but dans le match", "over15": "Au moins 2 buts dans le match",
        "over25": "Au moins 3 buts dans le match", "over35": "Au moins 4 buts dans le match",
        "under15": "Au plus 1 but dans le match", "under25": "Au plus 2 buts dans le match",
        "under35": "Au plus 3 buts dans le match", "under45": "Au plus 4 buts dans le match",
        "bttsYes": "Les deux équipes marquent", "bttsNo": "Au moins une équipe ne marque pas",
        "ht1": f"{home} mène à la mi-temps", "htN": "Match nul à la mi-temps", "ht2": f"{away} mène à la mi-temps",
        "htOver05": "Au moins 1 but en 1re mi-temps", "htOver15": "Au moins 2 buts en 1re mi-temps",
        "htUnder15": "Au plus 1 but en 1re mi-temps",
    }
    return labels[key]


def format_decimal(value: float, digits: int = 2) -> str:
    return f"{value:.{digits}f}".replace(".", ",")


# ==============================================================================
# INTERFACE STREAMLIT
# ==============================================================================
STYLE = """
<style>
    .stApp { background-color: #0b1120; color: #f8fafc;
             font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    .ticket-card { background: linear-gradient(145deg, #1e293b, #0f172a); border: 1px solid #334155;
                   border-radius: 12px; padding: 20px; margin-bottom: 20px; box-shadow: 0 4px 14px rgba(0,0,0,.4); }
    .ticket-header { display: flex; justify-content: space-between; align-items: center;
                     border-bottom: 1px solid #334155; padding-bottom: 12px; margin-bottom: 14px; }
    .ticket-title { font-size: 1.05rem; font-weight: 700; color: #38bdf8; }
    .selection-row { display: flex; justify-content: space-between; align-items: center; padding: 8px 12px;
                     margin-bottom: 8px; background-color: #090e17; border-left: 4px solid #10b981; border-radius: 6px; }
    .selection-tag { background-color: #064e3b; color: #34d399; font-weight: 700; padding: 3px 8px;
                     border-radius: 4px; font-size: 0.82rem; }
    .badge-green { background-color: #064e3b; color: #34d399; padding: 4px 12px; border-radius: 9999px;
                   font-weight: 700; font-size: 0.8rem; }
    .badge-amber { background-color: #451a03; color: #fbbf24; padding: 4px 12px; border-radius: 9999px;
                   font-weight: 700; font-size: 0.8rem; }
    .metric-grid { margin-top: 14px; padding-top: 10px; border-top: 1px dashed #334155; display: grid;
                   grid-template-columns: 1fr 1fr; gap: 8px; }
    .metric-pill { background-color: #1e293b; border: 1px solid #334155; border-radius: 8px; padding: 10px; text-align: center; }
    .metric-label { font-size: 0.72rem; color: #94a3b8; }
    .metric-value { font-size: 1.1rem; font-weight: 700; }
</style>
"""


MONTHS_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre",
             "novembre", "décembre"]


def format_fcfa(amount: float) -> str:
    return f"{amount:,.0f} FCFA".replace(",", " ")


def ticket_card_html(ticket: dict) -> str:
    """Carte complète en un seul bloc HTML, noms d'équipes échappés."""
    rows = "".join(
        f"""<div class="selection-row"><div>
              <div style="font-weight:600;font-size:.88rem;">{html.escape(sel['match_label'])}</div>
              <span class="selection-tag">{html.escape(sel['label'])}</span></div>
            <div style="text-align:right;"><span style="font-weight:700;color:#38bdf8;">@{sel['odds']:.2f}</span>
              <div style="font-size:.75rem;color:#94a3b8;">{sel['prob'] * 100:.1f}% prob</div></div></div>"""
        for sel in ticket["selections"]
    )
    badge = ('<span class="badge-green">Jouable</span>' if ticket["playable"]
             else '<span class="badge-amber">Mise Kelly &lt; 100 FCFA</span>')
    stake = format_fcfa(ticket["stake"]) if ticket["playable"] else "Non jouable"
    return f"""
    <div class="ticket-card">
      <div class="ticket-header"><span class="ticket-title">{html.escape(ticket['title'])}</span>{badge}</div>
      {rows}
      <div class="metric-grid">
        <div class="metric-pill"><div class="metric-label">COTE CUMULÉE</div>
          <div class="metric-value" style="color:#f59e0b;">{ticket['cum_odds']:.2f}</div></div>
        <div class="metric-pill"><div class="metric-label">PROB. CONJOINTE</div>
          <div class="metric-value" style="color:#10b981;">{ticket['joint_prob'] * 100:.1f}%</div></div>
        <div class="metric-pill"><div class="metric-label">ESPÉRANCE E(V)</div>
          <div class="metric-value" style="color:#34d399;">{ticket['ev_global'] * 100:+.1f}%</div></div>
        <div class="metric-pill"><div class="metric-label">MISE KELLY</div>
          <div class="metric-value" style="color:#38bdf8;">{stake}</div></div>
      </div>
      <div style="margin-top:10px;text-align:center;font-size:.85rem;color:#cbd5e1;">
        Gain potentiel : <strong style="color:#34d399;">{format_fcfa(ticket['potential_win'])}</strong>
      </div>
    </div>"""


def main() -> None:
    import pandas as pd
    import plotly.graph_objects as go
    import requests
    import streamlit as st

    st.set_page_config(
        page_title="QuantBet | Moteur Prédictif Football & Combinés",
        page_icon="⚽",
        layout="wide",
        initial_sidebar_state="expanded",
    )
    st.markdown(STYLE, unsafe_allow_html=True)

    @st.cache_resource
    def get_client() -> FootballDataClient:
        local = threading.local()

        def fetch(url: str, headers: dict, timeout: float):
            session = getattr(local, "session", None)
            if session is None:
                session = local.session = requests.Session()
            response = session.get(url, headers=headers, timeout=timeout)
            try:
                body = response.json()
            except ValueError:
                body = None
            return response.status_code, body, dict(response.headers)

        return FootballDataClient(fetch)

    st.title("⚽ QuantBet Engine | Prédictions & Combinés Stochastiques")
    st.caption("Matchs et cotes réels via API-Football ou SportAPI, modèle Dixon-Coles ou Poisson sur le classement.")

    configured_key = configured_football_key()
    with st.sidebar:
        st.header("⚙️ Configuration & Trésorerie")
        user_api_key = st.text_input(
            "Clé API (RapidAPI ou API-Sports)", type="password",
            placeholder="Clé configurée dans .env" if configured_key else "Collez votre clé API ici...",
            help="Clé RapidAPI (API-Football ou SportAPI) ou API-Sports. Laissez vide si RAPIDAPI_KEY est "
                 "défini dans le fichier .env ou l'environnement.",
        )
        stream_mode = st.radio(
            "Flux de Données", options=["Matchs du Jour (📅)", "En Direct (🔴 Live)", "Prochains Matchs (⏳)"],
            index=0, horizontal=True,
        )
        mode_param = "live" if "Live" in stream_mode else ("next" if "Prochains" in stream_mode else "today")
        competition_param = st.selectbox(
            "Compétition", options=list(COMPETITIONS), format_func=COMPETITIONS.get,
            help="« Les plus suivis » : les matchs phares des trois prochains jours. Une compétition : sa "
                 "prochaine journée avec « Prochains Matchs », même dans plus de trois jours.",
        )
        bankroll = st.number_input("Capital Disponible (Bankroll en FCFA)", min_value=1000, max_value=50_000_000,
                                   value=10_000, step=1000)
        with st.expander("Paramètres du Modèle", expanded=False):
            kelly_c = st.slider("Coefficient Kelly (c)", min_value=0.10, max_value=0.50, value=0.25, step=0.05)
            st.caption("c = 0,25 (quart de Kelly) recommandé pour limiter la variance.")
        if st.button("🚀 Valider l'API & Lancer l'Analyse", type="primary", width="stretch"):
            st.session_state["api_key_stored"] = user_api_key.strip()
            st.session_state["mode_stored"] = mode_param
            st.session_state["competition_stored"] = competition_param

    # La clé saisie, le mode et la compétition ne s'appliquent qu'au clic ; capital et Kelly tout de suite.
    api_key = st.session_state.get("api_key_stored") or configured_key
    mode = st.session_state.get("mode_stored", mode_param)
    competition = st.session_state.get("competition_stored", competition_param)

    if not api_key:
        st.info(
            "**Aucune clé API configurée.** QuantBet n'affiche que des matchs et des cotes réels.\n\n"
            "1. Créez un compte gratuit sur RapidAPI.\n"
            "2. Abonnez-vous à l'offre gratuite d'API-Football (100 requêtes par jour, modèle le plus complet) "
            "ou de SportAPI (50 requêtes par mois).\n"
            "3. Collez la clé dans la barre latérale, ou ajoutez `RAPIDAPI_KEY=votre_clé` au fichier `.env` "
            "voisin d'app.py."
        )
        return

    client = get_client()
    with st.spinner("Synchronisation des matchs réels et ajustement du modèle..."):
        try:
            today = datetime.now(timezone.utc).date().isoformat()
            result = client.load_matches(api_key, mode, today, competition)
        except ApiError as exc:
            st.error(f"{exc} Vérifiez votre clé, son abonnement et votre quota.")
            return
        except Exception as exc:  # noqa: BLE001 - erreur réseau affichée telle quelle
            st.error(f"Erreur de connexion API ({exc})")
            return
    source, message, matches = result["source"], result["message"], result["matches"]
    uses_sportapi = result.get("provider") == "sportapi"

    evaluations = [evaluate_match(m, bankroll, kelly_c) for m in matches]
    selections = [e["best"] for e in evaluations if e["status"] == "retenu"]
    tickets = build_tickets(selections, bankroll, kelly_c)

    # Probabilités de tous les paris : cotes du marché d'abord, en réutilisant gratuitement les
    # cotes complètes déjà chargées (par cette application ou par l'application web).
    analyses = {}
    for evaluation in evaluations:
        match = evaluation["match"]
        if not is_pre_match(match.get("status")):
            continue
        if uses_sportapi:
            cached = client.sportapi.cached_event_odds(api_key, match["fixture_id"])
            if cached:
                match = {**match, "extra_odds": {**(match.get("extra_odds") or {}), **cached}}
        analysis = analyze_markets(match, evaluation["model"])
        if analysis:
            analyses[match["fixture_id"]] = (match, analysis)

    col_info, col_bankroll = st.columns([3, 1])
    col_info.info(f"📡 **Source active :** {source} : {message}")
    quota = result.get("quota")
    if quota:
        remaining = max(0, quota["limit_day"] - quota["current"])
        period = "ce mois-ci" if result.get("quota_period") == "mois" else "aujourd'hui"
        if quota.get("resetAt"):
            try:
                reset = datetime.fromisoformat(quota["resetAt"].replace("Z", "+00:00"))
                period = f"jusqu'au {reset.day} {MONTHS_FR[reset.month - 1]}"
            except ValueError:
                pass
        col_info.caption(f"{remaining} requêtes restantes {period}, sur {quota['limit_day']}. "
                         "Les réponses sont gardées en cache : resynchroniser ne coûte rien tant qu'elles sont fraîches.")
    col_bankroll.metric(label="Bankroll Utilisateur", value=format_fcfa(bankroll))
    st.markdown("---")
    if not matches:
        st.warning(message)
        return

    # SECTION 1 : COMBINÉ LE PLUS PROBABLE
    st.subheader("🎯 Section 1 : Combiné le plus probable")
    st.markdown("Un pari par match, choisi pour que le ticket ait la plus grande chance de passer. Les chances "
                "sont tirées des cotes du marché, marge du bookmaker retirée.")
    col_legs, col_odds, col_families = st.columns([1, 1, 2])
    legs = col_legs.slider("Nombre de matchs", min_value=2, max_value=6, value=3)
    min_odds = col_odds.selectbox("Cote minimale de chaque pari", options=[1.2, 1.3, 1.5, 1.8], index=1,
                                  format_func=format_decimal)
    families = col_families.multiselect("Types de paris", options=SELECTION_FAMILIES, default=SELECTION_FAMILIES,
                                        format_func=FAMILY_LABELS.get)
    candidates = [{"fixture_id": fixture_id, "selections": analysis["selections"]}
                  for fixture_id, (_, analysis) in analyses.items()]
    combo = most_probable_combo(candidates, legs, min_odds, families or SELECTION_FAMILIES)
    if not combo:
        st.warning("Pas assez de matchs à venir avec un pari à cette cote. Baissez la cote minimale ou ajoutez "
                   "des types de paris.")
    else:
        c1, c2, c3 = st.columns(3)
        c1.metric("Chance que tout passe", f"{combo['joint_prob'] * 100:.0f} %",
                  f"environ 1 fois sur {max(1, round(1 / combo['joint_prob']))}", delta_color="off")
        c2.metric("Cote totale bet365" if combo["odds"] is not None else "Cote totale juste",
                  format_decimal(combo["odds"] if combo["odds"] is not None else combo["fair_odds"]))
        if combo["ev"] is not None:
            c3.metric("Rendement moyen", f"{combo['ev'] * 100:+.1f} %".replace(".", ","))
        else:
            c3.metric("À jouer si la cote totale dépasse", format_decimal(combo["fair_odds"]))
        leg_rows = []
        for leg in combo["legs"]:
            match = analyses[leg["fixture_id"]][0]
            leg_rows.append({
                "Match": f"{match['home_team']} – {match['away_team']}",
                "Pari": selection_label(leg["key"], match),
                "Chance": f"{leg['prob'] * 100:.0f} %",
                "Cote": (f"{format_decimal(leg['odds'])} (bet365)" if leg["odds"] is not None
                         else f"{format_decimal(leg['fair_odds'])} (juste)"),
            })
        st.dataframe(pd.DataFrame(leg_rows), hide_index=True)
        if combo["bench"]:
            bench = [f"{analyses[leg['fixture_id']][0]['home_team']} – {analyses[leg['fixture_id']][0]['away_team']} : "
                     f"{selection_label(leg['key'], analyses[leg['fixture_id']][0])} ({leg['prob'] * 100:.0f} %)"
                     for leg in combo["bench"]]
            st.caption("Remplaçants possibles : " + " · ".join(bench))
        estimated = sorted({leg["fixture_id"] for leg in combo["legs"]
                            if leg["family"] != "resultat"
                            and not (analyses[leg["fixture_id"]][1]["fit"] or {}).get("uses_goals")})
        if uses_sportapi and estimated:
            st.info("Sans les cotes de buts du match, ces chances sont déduites du seul 1N2, à environ 4 points près. "
                    "Avec toutes les cotes bet365, le calcul reprend aussi le marché des buts.")
            plural = "s" if len(estimated) > 1 else ""
            if st.button(f"Charger toutes les cotes de ces matchs ({len(estimated)} requête{plural})"):
                for fixture_id in estimated:
                    try:
                        client.event_odds(api_key, fixture_id)
                    except ApiError as exc:
                        st.error(str(exc))
                st.rerun()
        st.caption("Les matchs sont supposés indépendants. Une cote juste est celle d'un pari équitable : un "
                   "bookmaker paie toujours un peu moins. Le plus probable n'est pas le plus rentable.")
    st.markdown("---")

    # SECTION 2 : TICKETS À AVANTAGE
    st.subheader("💡 Section 2 : Tickets à avantage (notre modèle contre les cotes)")
    st.markdown("Sélections retenues sous filtre d'espérance E(V) > +4 % et probabilité ≥ 55 %, "
                "mises au Kelly fractionnel plafonné.")
    if tickets:
        for column, ticket in zip(st.columns(len(tickets)), tickets):
            column.markdown(ticket_card_html(ticket), unsafe_allow_html=True)
    else:
        st.warning("Aucun ticket à avantage : moins de deux sélections franchissent le filtre. Choisissez un "
                   "championnat pour que notre modèle tiré du classement compare ses chances aux cotes.")
    st.markdown("---")

    # SECTION 3 : TABLEAU DES MATCHS ET DÉTAIL PAR PARI
    st.subheader("📋 Section 3 : Matchs analysés")
    st.markdown("Probabilités 1/N/2, buts attendus, et statut de rentabilité selon notre modèle.")
    rows = []
    for evaluation in evaluations:
        match, model, best = evaluation["match"], evaluation["model"], evaluation["best"]
        analysis = analyses.get(match["fixture_id"], (None, None))[1]
        scores = model or (analysis["full_time"] if analysis else None)
        if evaluation["status"] == "retenu":
            stake = format_fcfa(evaluation["stake"]) if evaluation["stake"] > 0 else "< 100 FCFA"
        else:
            stake = "—"
        if scores:
            m = scores["markets"]
            suffix = "" if model else " (marché)"
            probabilities = f"{m['home'] * 100:.1f}% | {m['draw'] * 100:.1f}% | {m['away'] * 100:.1f}%{suffix}"
        else:
            probabilities = "—"
        rows.append({
            "Match": f"{match['home_team']} vs {match['away_team']}",
            "Probabilités 1/N/2": probabilities,
            "Buts attendus λ / μ": f"{scores['lambda']:.2f} / {scores['mu']:.2f}" if scores else "—",
            "Option recommandée": f"{best['label']} (@{best['odds']:.2f})" if best else "—",
            "Espérance E(V)": f"{best['ev'] * 100:+.1f}%" if best else "—",
            "Statut": STATUS_LABELS[evaluation["status"]],
            "Mise suggérée": stake,
            "Modèle": match.get("model_source", ""),
            "Cotes": match.get("odds_source") or "indisponibles",
        })
    st.dataframe(pd.DataFrame(rows), hide_index=True)

    if analyses:
        names = {fixture_id: f"{m['home_team']} – {m['away_team']}" for fixture_id, (m, _) in analyses.items()}
        chosen = st.selectbox("Chance de chaque pari pour le match", options=list(names), format_func=names.get)
        match, analysis = analyses[chosen]
        detail = [{
            "Type": FAMILY_LABELS[s["family"]],
            "Pari": selection_label(s["key"], match),
            "Chance": f"{s['prob'] * 100:.0f} %",
            "Cote juste": format_decimal(s["fair_odds"]),
            "Cote bet365": format_decimal(s["odds"]) if s["odds"] is not None else "—",
        } for s in analysis["selections"]]
        st.dataframe(pd.DataFrame(detail), hide_index=True)
        if analysis["source"] == "marche":
            calibrated = (analysis["fit"] or {}).get("uses_goals")
            st.caption("Selon toutes les cotes bet365 du match, marge retirée." if calibrated else
                       "Selon les cotes 1N2, marge retirée ; les paris sur les buts sont estimés à environ 4 points près.")
        else:
            st.caption("Selon notre modèle : aucune cote 1N2 n'est publiée pour ce match.")
    st.markdown("---")

    # SECTION 4 : GESTION DU RISQUE
    st.subheader("📊 Section 4 : Dashboard de Gestion du Risque")
    playable = [t for t in tickets if t["playable"]]
    total_staked = sum(t["stake"] for t in playable)
    reserved = max(0.0, bankroll - total_staked)
    exposure = total_staked / bankroll * 100 if bankroll > 0 else 0.0
    c1, c2, c3, c4 = st.columns(4)
    c1.metric("Capital Total", format_fcfa(bankroll))
    c2.metric("Total Mises Engagées", format_fcfa(total_staked), f"{exposure:.1f}% du capital")
    c3.metric("Réserve de Sécurité (Cash)", format_fcfa(reserved))
    c4.metric("Espérance Moyenne",
              f"{np.mean([t['ev_global'] for t in playable]) * 100:+.1f}%" if playable else "0.0%")

    labels = ["Réserve de Sécurité (Cash Libre)"] + [f"Mise {t['title'].split('(')[0].strip()}" for t in playable]
    values = [reserved] + [t["stake"] for t in playable]
    palette = ["#1e293b", "#10b981", "#38bdf8", "#818cf8", "#f59e0b"]
    chart_left, chart_right = st.columns([3, 2])
    with chart_left:
        pie = go.Figure(data=[go.Pie(labels=labels, values=values, hole=0.45,
                                     marker=dict(colors=palette[:len(values)]), textinfo="label+percent")])
        pie.update_layout(title="Ventilation du Portefeuille de Paris (FCFA)", paper_bgcolor="rgba(0,0,0,0)",
                          plot_bgcolor="rgba(0,0,0,0)", font=dict(color="#e2e8f0", size=12),
                          margin=dict(t=40, b=10, l=10, r=10), legend=dict(orientation="h", y=-0.1))
        st.plotly_chart(pie)
    with chart_right:
        names = [f"T{t['id']}" for t in playable]
        bars = go.Figure(data=[
            go.Bar(name="Mise Allouée", x=names, y=[t["stake"] for t in playable], marker_color="#38bdf8"),
            go.Bar(name="Profit Net Potentiel", x=names, y=[t["potential_win"] - t["stake"] for t in playable],
                   marker_color="#10b981"),
        ])
        bars.update_layout(title="Mises vs Profit Potentiel par Ticket (FCFA)", barmode="stack",
                           paper_bgcolor="rgba(0,0,0,0)", plot_bgcolor="rgba(0,0,0,0)",
                           font=dict(color="#e2e8f0", size=12), margin=dict(t=40, b=10, l=10, r=10),
                           yaxis=dict(title="FCFA", gridcolor="#1e293b"), legend=dict(orientation="h", y=-0.1))
        st.plotly_chart(bars)

    st.caption("QuantBet Engine © 2026 • Modélisation Dixon-Coles & Loi de Poisson • Tous droits réservés.")


if __name__ == "__main__":
    main()
