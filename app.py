"""
QuantBet Engine - Algorithme prédictif football et tickets combinés.

Application Streamlit autonome : ce fichier unique est téléchargeable et s'exécute avec
`streamlit run app.py`. Le moteur de calcul n'importe que NumPy, ce qui le rend testable
sans Streamlit (`python -m unittest discover -s tests`).

Le moteur reproduit à l'identique la spécification de `src/utils/*.ts` du front React :
loi des scores Dixon-Coles exacte, règles de sélection et de mise, ajustement par maximum
de vraisemblance. La parité entre les deux langages est vérifiée par les tests.
"""

from __future__ import annotations

import hashlib
import html
import math
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from functools import lru_cache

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


def parse_bookmaker_odds(item: dict) -> dict:
    """Cotes réelles du premier bookmaker ; une cote absente reste None."""
    odds = {"odds_1": None, "odds_N": None, "odds_2": None, "odds_over25": None,
            "odds_over35": None, "odds_btts": None, "odds_handicap_minus2": None, "odds_source": None}
    bookmakers = item.get("bookmakers") or []
    if not bookmakers:
        return odds
    bookmaker = bookmakers[0]
    odds["odds_source"] = bookmaker.get("name") or "Bookmaker"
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


def _quota_from_headers(headers) -> dict | None:
    if not headers:
        return None
    lowered = {str(k).lower(): v for k, v in dict(headers).items()}
    try:
        limit = int(lowered["x-ratelimit-requests-limit"])
        remaining = int(lowered["x-ratelimit-requests-remaining"])
    except (KeyError, TypeError, ValueError):
        return None
    return {"current": max(0, limit - remaining), "limit_day": limit}


def _fixtures_path(mode: str, today: str) -> str:
    if mode == "live":
        return "/fixtures?live=all"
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

    def load_matches(self, api_key: str, mode: str, today: str, now_ms: float | None = None) -> dict:
        key = api_key.strip()
        now_ms = self._clock() * 1000.0 if now_ms is None else now_ms
        path = _fixtures_path(mode, today)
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
        if mode == "today":
            prefetched[today] = self._executor.submit(self._odds_for_date, provider, key, today)
        if fixtures_body is None:
            fixtures_body = self._cached(provider, key, path, fixtures_ttl)
        fixtures = list(fixtures_body.get("response") or [])
        fell_back = False
        if mode == "today":
            fixtures = [f for f in fixtures if is_pre_match(_status_short(f))]
            if not fixtures:
                fixtures = list(self._cached(provider, key, "/fixtures?next=15", TTL["fixtures"]).get("response") or [])
                fell_back = True

        candidates = fixtures if mode == "live" else [f for f in fixtures if is_pre_match(_status_short(f))]
        odds_map: dict = {}
        if mode != "live":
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
        if quota:
            message += f" · quota {quota['current']}/{quota['limit_day']}"
        return {
            "success": True,
            "is_live": True,
            "source": "API-Football (RapidAPI)" if provider == "rapidapi" else "API-Football (API-Sports)",
            "message": message,
            "quota": quota,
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
# DONNÉES DE DÉMONSTRATION (identiques à src/data/demoMatches.json)
# ==============================================================================
DEMO_SOURCE = "Mode Démonstration"
DEMO_MESSAGE = (
    "Aucune clé API : affiches et cotes de démonstration. Sans historique de résultats, λ et μ sont "
    "déduits des cotes elles-mêmes : le modèle reproduit alors le marché et ne peut trouver aucune "
    "valeur, ce qui est le comportement attendu."
)
_DEMO_ROWS = [
    # id, domicile, extérieur, ligue, pays, λ, μ, cotes 1, N, 2, Over 2.5, Over 3.5, BTTS, handicap -2
    (101, "Molde FK", "SK Trygg/Lade", "NM Cup", "Norway", 3.37, 0.37, 1.04, 15.5, 39.2, 1.32, 1.85, 2.1, 1.65),
    (102, "Manchester City", "Arsenal", "Premier League", "England", 1.74, 1.18, 1.95, 3.75, 3.9, 1.72, 2.8, 1.68, 5.5),
    (103, "Bayern Munich", "Borussia Dortmund", "Bundesliga", "Germany", 2.32, 1.21, 1.55, 4.8, 5.25, 1.4, 2.05, 1.5, 3.2),
    (104, "Rosenborg BK", "IF Floeya", "NM Cup", "Norway", 2.74, 0.6, 1.15, 7.9, 14.5, 1.45, 2.15, 2.05, 2.05),
    (105, "Paris Saint-Germain", "Olympique de Marseille", "Ligue 1", "France", 2.07, 1.11, 1.62, 4.4, 4.9, 1.55, 2.4, 1.65, 3.9),
    (106, "Inter Milan", "Napoli", "Serie A", "Italy", 1.55, 1.12, 2.05, 3.4, 3.65, 1.88, 3.25, 1.75, 6.2),
]
DEMO_MATCHES: list[dict] = [
    {
        "fixture_id": fid, "home_team": home, "away_team": away, "league": league, "country": country,
        "status": "NS", "status_long": "Non commencé", "elapsed": None, "live_goals": None, "match_date": "",
        "lambda_home": lam, "mu_away": mu, "rho": -0.06,
        "model_source": "Démonstration : λ et μ implicites des cotes",
        "odds_1": o1, "odds_N": on, "odds_2": o2, "odds_over25": o25, "odds_over35": o35, "odds_btts": obtts,
        "odds_handicap_minus2": oh2, "odds_source": "Cotes de démonstration",
    }
    for fid, home, away, league, country, lam, mu, o1, on, o2, o25, o35, obtts, oh2 in _DEMO_ROWS
]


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
    def get_client() -> ApiFootballClient:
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

        return ApiFootballClient(fetch)

    st.title("⚽ QuantBet Engine | Prédictions & Combinés Stochastiques")
    st.caption("Modèle Dixon-Coles ajusté par maximum de vraisemblance, connecté à API-Football.")

    with st.sidebar:
        st.header("⚙️ Configuration & Trésorerie")
        user_api_key = st.text_input(
            "Clé API RapidAPI / API-Football", type="password", placeholder="Collez votre clé API ici...",
            help="Clé RapidAPI ou API-Sports. Sans clé, des données de démonstration sont affichées.",
        )
        stream_mode = st.radio(
            "Flux de Données", options=["Matchs du Jour (📅)", "En Direct (🔴 Live)", "Prochains Matchs (⏳)"],
            index=0, horizontal=True,
        )
        mode_param = "live" if "Live" in stream_mode else ("next" if "Prochains" in stream_mode else "today")
        bankroll = st.number_input("Capital Disponible (Bankroll en FCFA)", min_value=1000, max_value=50_000_000,
                                   value=10_000, step=1000)
        with st.expander("Paramètres du Modèle", expanded=False):
            kelly_c = st.slider("Coefficient Kelly (c)", min_value=0.10, max_value=0.50, value=0.25, step=0.05)
            st.caption("c = 0,25 (quart de Kelly) recommandé pour limiter la variance.")
        if st.button("🚀 Valider l'API & Lancer l'Analyse", type="primary", width="stretch"):
            st.session_state["api_key_stored"] = user_api_key.strip()
            st.session_state["mode_stored"] = mode_param

    # La clé et le mode ne s'appliquent qu'au clic ; capital et Kelly s'appliquent tout de suite.
    api_key = st.session_state.get("api_key_stored", "")
    mode = st.session_state.get("mode_stored", mode_param)

    source, message, matches, error = DEMO_SOURCE, DEMO_MESSAGE, DEMO_MATCHES, None
    if api_key:
        with st.spinner("Synchronisation API-Football et ajustement du modèle..."):
            try:
                today = datetime.now(timezone.utc).date().isoformat()
                result = get_client().load_matches(api_key, mode, today)
                source, message, matches = result["source"], result["message"], result["matches"]
            except ApiError as exc:
                error = str(exc)
            except Exception as exc:  # noqa: BLE001 - erreur réseau affichée, démo conservée
                error = f"Erreur de connexion API ({exc})"

    evaluations = [evaluate_match(m, bankroll, kelly_c) for m in matches]
    selections = [e["best"] for e in evaluations if e["status"] == "retenu"]
    tickets = build_tickets(selections, bankroll, kelly_c)

    if error:
        st.error(f"{error} Les données de démonstration restent affichées.")
    col_info, col_bankroll = st.columns([3, 1])
    col_info.info(f"📡 **Source active :** {source} : {message}")
    col_bankroll.metric(label="Bankroll Utilisateur", value=format_fcfa(bankroll))
    st.markdown("---")

    # SECTION 1 : TICKETS COMBINÉS
    st.subheader("🎯 Section 1 : Tickets Combinés Filtrés (3 Sélections Max par Ticket)")
    st.markdown("Sélections retenues sous filtre d'espérance E(V) > +4 % et probabilité ≥ 55 %, "
                "mises au Kelly fractionnel plafonné.")
    if tickets:
        for column, ticket in zip(st.columns(len(tickets)), tickets):
            column.markdown(ticket_card_html(ticket), unsafe_allow_html=True)
    else:
        st.warning("Aucun ticket combiné : moins de deux sélections franchissent le filtre aujourd'hui.")
    st.markdown("---")

    # SECTION 2 : TABLEAU DES MATCHS
    st.subheader("📋 Section 2 : Tableau Synthétique des Matchs Analysés")
    st.markdown("Probabilités 1/N/2, buts attendus λ et μ du modèle, et statut de rentabilité.")
    rows = []
    for evaluation in evaluations:
        match, model, best = evaluation["match"], evaluation["model"], evaluation["best"]
        markets = model["markets"] if model else None
        if evaluation["status"] == "retenu":
            stake = format_fcfa(evaluation["stake"]) if evaluation["stake"] > 0 else "< 100 FCFA"
        else:
            stake = "—"
        rows.append({
            "Match": f"{match['home_team']} vs {match['away_team']}",
            "Probabilités 1/N/2": (f"{markets['home'] * 100:.1f}% | {markets['draw'] * 100:.1f}% | "
                                   f"{markets['away'] * 100:.1f}%") if markets else "—",
            "Buts attendus λ / μ": f"{model['lambda']:.2f} / {model['mu']:.2f}" if model else "—",
            "Option recommandée": f"{best['label']} (@{best['odds']:.2f})" if best else "—",
            "Espérance E(V)": f"{best['ev'] * 100:+.1f}%" if best else "—",
            "Statut": STATUS_LABELS[evaluation["status"]],
            "Mise suggérée": stake,
            "Modèle": match.get("model_source", ""),
            "Cotes": match.get("odds_source") or "indisponibles",
        })
    st.dataframe(pd.DataFrame(rows), hide_index=True)
    st.markdown("---")

    # SECTION 3 : GESTION DU RISQUE
    st.subheader("📊 Section 3 : Dashboard de Gestion du Risque")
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
