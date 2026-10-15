import { createHash } from "node:crypto";
import { TtlCache } from "./ttlCache";
import { fitDixonColes, predictRates, type DixonColesFit, type HistoricalResult } from "../src/utils/dixonColesFit";
import { isPreMatch } from "../src/utils/betting";
import { competitionLabel, type CompetitionKey } from "../src/lib/competitions";
import type { FootballMatch, KnownOdds, SelectionKey } from "../src/types";

/**
 * Client API-Football (RapidAPI ou API-Sports) côté serveur.
 * Même logique que la classe ApiFootballClient de `app.py` :
 * - fournisseur détecté une fois par clé, sondes en parallèle ;
 * - toutes les réponses en cache à durée limitée, requêtes simultanées regroupées ;
 * - matchs et cotes demandés en parallèle, cotes paginées dans une limite fixe ;
 * - aucune cote inventée : une cote absente reste `null` ;
 * - λ et μ issus d'un ajustement Dixon-Coles sur l'historique de la ligue.
 */

export type Provider = "rapidapi" | "apisports";
export type SyncMode = "today" | "live" | "next";

export const BASE_URLS: Record<Provider, string> = {
  rapidapi: "https://api-football-v1.p.rapidapi.com/v3",
  apisports: "https://v3.football.api-sports.io",
};

const MINUTE = 60_000;
const TTL_MS = {
  provider: 6 * 60 * MINUTE,
  providerMiss: MINUTE,
  fixturesLive: MINUTE,
  fixtures: 10 * MINUTE,
  odds: 15 * MINUTE,
  history: 12 * 60 * MINUTE,
};
const MAX_MATCHES = 12;
const MAX_ODDS_PAGES = 4;
const MAX_ODDS_DATES = 2;
const MAX_HISTORY_LEAGUES = 8;
const PREVIOUS_SEASON_THRESHOLD = 60;
const MIN_FIT_RESULTS = 20;
const BOOKMAKER_ID = 6;
const MAX_CONCURRENT_REQUESTS = 4;
const FINISHED_STATUSES = new Set(["FT", "AET", "PEN"]);
const DAY_MS = 86_400_000;
/** Matchs à venir demandés pour une compétition choisie. */
const COMPETITION_FIXTURES = 20;

/** Identifiants API-Football des compétitions proposées. */
export const API_FOOTBALL_LEAGUES: Record<Exclude<CompetitionKey, "featured">, number> = {
  ucl: 2,
  uel: 3,
  uecl: 848,
  epl: 39,
  laliga: 140,
  seriea: 135,
  bundesliga: 78,
  ligue1: 61,
};

export interface Quota {
  current: number;
  limit_day: number;
  /** Date de renouvellement du quota, quand le fournisseur l'indique (ISO 8601). */
  resetAt?: string;
}

export interface HttpResponse {
  status: number;
  body: unknown;
  headers: Record<string, string>;
}

/** Transport HTTP injectable, pour les tests. */
export type HttpFetch = (url: string, headers: Record<string, string>, timeoutMs: number) => Promise<HttpResponse>;

export const nodeFetch: HttpFetch = async (url, headers, timeoutMs) => {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  const lowered: Record<string, string> = {};
  response.headers.forEach((value, name) => {
    lowered[name.toLowerCase()] = value;
  });
  return { status: response.status, body, headers: lowered };
};

export class ApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

interface ProviderInfo {
  provider: Provider;
  account: string;
  plan: string;
  quota: Quota | null;
}

export interface SyncResult {
  success: true;
  isLive: boolean;
  /** Fournisseur de données réellement utilisé. */
  provider: "api-football" | "sportapi";
  source: string;
  message: string;
  account: string;
  quota: Quota | null;
  /** Période du quota : API-Football compte par jour, SportAPI par mois. */
  quotaPeriod: "jour" | "mois";
  /** Date de récupération des cotes affichées, quand elles viennent du cache. */
  dataFetchedAt: string | null;
  mode: SyncMode;
  timestamp: string;
  matchesCount: number;
  matches: FootballMatch[];
}

/** Réponse JSON externe, non typée par l'API. */
type Json = any;

/** Limite le nombre de requêtes simultanées vers l'API (quota par minute). */
class Semaphore {
  private active = 0;
  private readonly waiting: Array<() => void> = [];
  constructor(private readonly slots: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.slots) await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.active++;
    try {
      return await task();
    } finally {
      this.active--;
      this.waiting.shift()?.();
    }
  }
}

const statusShort = (fixture: Json): string | undefined => fixture?.fixture?.status?.short;
const fixtureId = (fixture: Json): number | undefined => fixture?.fixture?.id;
const fixtureDate = (fixture: Json): string => String(fixture?.fixture?.date ?? "").slice(0, 10);
const kickoff = (fixture: Json): number => Number(fixture?.fixture?.timestamp ?? 0);
const teamKey = (team: Json): string => String(team?.id ?? team?.name);

function toOdd(value: unknown): number | null {
  const odd = typeof value === "number" ? value : parseFloat(String(value));
  return Number.isFinite(odd) && odd > 1 ? odd : null;
}

type OddsFields = Pick<
  FootballMatch,
  "odds1" | "oddsN" | "odds2" | "oddsOver25" | "oddsOver35" | "oddsBtts" | "oddsHandicapMinus2" | "oddsSource" | "extraOdds"
>;

/** Choix des marchés complémentaires d'API-Football, par pari du moteur. */
const EXTRA_MARKETS: Array<{ names: string[]; id: number; values: Record<string, SelectionKey> }> = [
  {
    names: ["Goals Over/Under"],
    id: 5,
    values: {
      "Over 0.5": "over05", "Over 1.5": "over15", "Under 1.5": "under15", "Under 2.5": "under25",
      "Under 3.5": "under35", "Under 4.5": "under45",
    },
  },
  { names: ["Both Teams Score"], id: 8, values: { No: "bttsNo" } },
  { names: ["Double Chance"], id: 12, values: { "Home/Draw": "1N", "Draw/Away": "N2", "Home/Away": "12" } },
  { names: ["First Half Winner"], id: 13, values: { Home: "ht1", Draw: "htN", Away: "ht2" } },
  {
    names: ["Goals Over/Under First Half"],
    id: 6,
    values: { "Over 0.5": "htOver05", "Over 1.5": "htOver15", "Under 1.5": "htUnder15" },
  },
];

/** Cotes réelles du premier bookmaker ; une cote absente reste `null`. */
export function parseBookmakerOdds(item: Json): OddsFields {
  const odds: OddsFields = {
    odds1: null, oddsN: null, odds2: null, oddsOver25: null, oddsOver35: null,
    oddsBtts: null, oddsHandicapMinus2: null, oddsSource: null, extraOdds: null,
  };
  const bookmaker = item?.bookmakers?.[0];
  if (!bookmaker) return odds;
  odds.oddsSource = bookmaker.name || "Bookmaker";
  const extra: KnownOdds = {};
  for (const bet of bookmaker.bets ?? []) {
    const values = new Map<string, number | null>();
    for (const v of bet.values ?? []) values.set(String(v.value).trim(), toOdd(v.odd));
    const pick = (label: string) => values.get(label) ?? null;
    if (bet.name === "Match Winner" || bet.id === 1) {
      odds.odds1 = pick("Home");
      odds.oddsN = pick("Draw");
      odds.odds2 = pick("Away");
    } else if (bet.name === "Goals Over/Under" || bet.id === 5) {
      odds.oddsOver25 = pick("Over 2.5");
      odds.oddsOver35 = pick("Over 3.5");
    } else if (bet.name === "Both Teams Score" || bet.id === 8) {
      odds.oddsBtts = pick("Yes");
    } else if (bet.name === "Handicap Result") {
      odds.oddsHandicapMinus2 = pick("Home -2") ?? pick("Home -2.0");
    }
    const market = EXTRA_MARKETS.find((m) => m.names.includes(bet.name) || m.id === bet.id);
    if (market) {
      for (const [label, key] of Object.entries(market.values)) {
        const value = pick(label);
        if (value !== null) extra[key] = value;
      }
    }
  }
  if (Object.keys(extra).length > 0) odds.extraOdds = extra;
  return odds;
}

/** Résultats terminés d'une saison, score à 90 minutes. */
export function parseHistory(body: Json): HistoricalResult[] {
  const results: HistoricalResult[] = [];
  for (const item of body?.response ?? []) {
    if (!FINISHED_STATUSES.has(statusShort(item) ?? "")) continue;
    const fulltime = item?.score?.fulltime ?? {};
    const homeGoals = fulltime.home ?? item?.goals?.home;
    const awayGoals = fulltime.away ?? item?.goals?.away;
    const stamp = item?.fixture?.timestamp;
    if (homeGoals == null || awayGoals == null || stamp == null) continue;
    results.push({
      home: teamKey(item?.teams?.home),
      away: teamKey(item?.teams?.away),
      homeGoals: Number(homeGoals),
      awayGoals: Number(awayGoals),
      timestamp: Number(stamp) * 1000,
    });
  }
  return results;
}

function quotaFromHeaders(headers: Record<string, string>): Quota | null {
  const limit = parseInt(headers["x-ratelimit-requests-limit"], 10);
  const remaining = parseInt(headers["x-ratelimit-requests-remaining"], 10);
  if (!Number.isFinite(limit) || !Number.isFinite(remaining)) return null;
  return { current: Math.max(0, limit - remaining), limit_day: limit };
}

function fixturesPath(mode: SyncMode, today: string, leagueId: number | null): string {
  if (mode === "live") return "/fixtures?live=all";
  if (leagueId !== null) return `/fixtures?league=${leagueId}&next=${COMPETITION_FIXTURES}`;
  if (mode === "next") return "/fixtures?next=15";
  return `/fixtures?date=${today}&timezone=UTC`;
}

function hasErrors(errors: unknown): boolean {
  if (!errors) return false;
  if (Array.isArray(errors)) return errors.length > 0;
  if (typeof errors === "object") return Object.keys(errors as object).length > 0;
  return true;
}

export class ApiFootballService {
  private readonly cache = new TtlCache<unknown>(1000);
  private readonly quotas = new Map<string, Quota>();
  private readonly limiter = new Semaphore(MAX_CONCURRENT_REQUESTS);

  constructor(
    private readonly http: HttpFetch = nodeFetch,
    private readonly now: () => number = Date.now,
  ) {}

  private keyId(apiKey: string): string {
    return createHash("sha256").update(apiKey).digest("hex").slice(0, 16);
  }

  private headers(provider: Provider, apiKey: string): Record<string, string> {
    return provider === "rapidapi"
      ? { "x-rapidapi-key": apiKey, "x-rapidapi-host": "api-football-v1.p.rapidapi.com" }
      : { "x-apisports-key": apiKey };
  }

  private async request(provider: Provider, apiKey: string, path: string, timeoutMs: number): Promise<Json> {
    const response = await this.limiter.run(() => this.http(BASE_URLS[provider] + path, this.headers(provider, apiKey), timeoutMs));
    if (response.status !== 200) throw new ApiError(`HTTP ${response.status}`, response.status);
    const body = (response.body ?? {}) as Json;
    if (hasErrors(body.errors)) throw new ApiError(`Erreur API-Football : ${JSON.stringify(body.errors)}`);
    const quota = quotaFromHeaders(response.headers ?? {});
    if (quota) this.quotas.set(this.keyId(apiKey), quota);
    return body;
  }

  private cached(provider: Provider, apiKey: string, path: string, ttlMs: number, timeoutMs = 9000): Promise<Json> {
    const key = `${provider}:${this.keyId(apiKey)}:${path}`;
    return this.cache.getOrLoad(key, ttlMs, () => this.request(provider, apiKey, path, timeoutMs));
  }

  /** Sondes /status des deux fournisseurs en parallèle, résultat mémorisé par clé. */
  detectProvider(apiKey: string): Promise<ProviderInfo | null> {
    const probe = async (provider: Provider): Promise<ProviderInfo> => {
      const body = await this.request(provider, apiKey, "/status", 6000);
      const account = body?.response?.account;
      if (!account) throw new ApiError("Compte introuvable");
      const name = `${account.firstname ?? ""} ${account.lastname ?? ""}`.trim();
      return {
        provider,
        account: name || account.email || "Utilisateur",
        plan: body.response.subscription?.plan ?? provider,
        quota: body.response.requests
          ? { current: body.response.requests.current ?? 0, limit_day: body.response.requests.limit_day ?? 100 }
          : null,
      };
    };
    return this.cache.getOrLoad(
      `provider:${this.keyId(apiKey)}`,
      TTL_MS.provider,
      () => Promise.any([probe("rapidapi"), probe("apisports")]).catch(() => null),
      (info) => (info ? TTL_MS.provider : TTL_MS.providerMiss),
    ) as Promise<ProviderInfo | null>;
  }

  private async oddsForDate(provider: Provider, apiKey: string, day: string): Promise<Map<number, Json>> {
    const pagePath = (page: number) => `/odds?date=${day}&bookmaker=${BOOKMAKER_ID}&page=${page}`;
    const first = await this.cached(provider, apiKey, pagePath(1), TTL_MS.odds);
    const total = Number(first?.paging?.total ?? 1);
    const extra = await Promise.allSettled(
      Array.from({ length: Math.max(0, Math.min(total, MAX_ODDS_PAGES) - 1) }, (_, i) =>
        this.cached(provider, apiKey, pagePath(i + 2), TTL_MS.odds),
      ),
    );
    const pages = [first, ...extra.filter((r) => r.status === "fulfilled").map((r) => (r as PromiseFulfilledResult<Json>).value)];
    const odds = new Map<number, Json>();
    for (const page of pages) {
      for (const item of page?.response ?? []) {
        const id = item?.fixture?.id;
        if (id != null) odds.set(id, item);
      }
    }
    return odds;
  }

  /** Cotes d'une compétition pour une saison, pages bornées : plus sûr que par date un jour chargé. */
  private async oddsForLeague(provider: Provider, apiKey: string, leagueId: number, season: number): Promise<Map<number, Json>> {
    const pagePath = (page: number) => `/odds?league=${leagueId}&season=${season}&bookmaker=${BOOKMAKER_ID}&page=${page}`;
    const first = await this.cached(provider, apiKey, pagePath(1), TTL_MS.odds);
    const total = Number(first?.paging?.total ?? 1);
    const extra = await Promise.allSettled(
      Array.from({ length: Math.max(0, Math.min(total, MAX_ODDS_PAGES) - 1) }, (_, i) =>
        this.cached(provider, apiKey, pagePath(i + 2), TTL_MS.odds),
      ),
    );
    const odds = new Map<number, Json>();
    for (const page of [first, ...extra.filter((r) => r.status === "fulfilled").map((r) => (r as PromiseFulfilledResult<Json>).value)]) {
      for (const item of page?.response ?? []) {
        const id = item?.fixture?.id;
        if (id != null) odds.set(id, item);
      }
    }
    return odds;
  }

  private async history(provider: Provider, apiKey: string, leagueId: number, season: number): Promise<HistoricalResult[]> {
    const body = await this.cached(provider, apiKey, `/fixtures?league=${leagueId}&season=${season}`, TTL_MS.history, 12000);
    return parseHistory(body);
  }

  private async leagueModel(provider: Provider, apiKey: string, leagueId: number, season: number, nowMs: number) {
    let results = await this.history(provider, apiKey, leagueId, season);
    if (results.length < PREVIOUS_SEASON_THRESHOLD) {
      try {
        results = results.concat(await this.history(provider, apiKey, leagueId, season - 1));
      } catch {
        // La saison précédente est un complément facultatif.
      }
    }
    if (results.length < MIN_FIT_RESULTS) return null;
    const last = Math.max(...results.map((r) => r.timestamp));
    const key = `fit:${leagueId}:${season}:${results.length}:${last}:${Math.floor(nowMs / DAY_MS)}`;
    return this.cache.getOrLoad(key, TTL_MS.history, async () => fitDixonColes(results, { referenceTime: nowMs })) as Promise<DixonColesFit>;
  }

  async loadMatches(rawKey: string, mode: SyncMode, today: string, competition: CompetitionKey = "featured"): Promise<SyncResult> {
    const apiKey = rawKey.trim();
    const nowMs = this.now();
    const leagueId = competition === "featured" ? null : API_FOOTBALL_LEAGUES[competition];
    const path = fixturesPath(mode, today, leagueId);
    const fixturesTtl = mode === "live" ? TTL_MS.fixturesLive : TTL_MS.fixtures;

    let info = await this.detectProvider(apiKey);
    let fixturesBody: Json | null = null;
    if (!info) {
      // Statut masqué sur certains comptes : la requête des matchs sert de sonde,
      // et sa réponse est réutilisée au lieu d'être redemandée.
      const probe = async (provider: Provider) => ({ provider, body: await this.cached(provider, apiKey, path, fixturesTtl) });
      const found = await Promise.any([probe("rapidapi"), probe("apisports")]).catch(() => null);
      if (!found) throw new ApiError("Clé API non reconnue ou quota épuisé.", 401);
      info = { provider: found.provider, account: "", plan: found.provider, quota: null };
      fixturesBody = found.body;
      this.cache.set(`provider:${this.keyId(apiKey)}`, info, TTL_MS.provider);
    }
    const provider = info.provider;

    const prefetched = new Map<string, Promise<Map<number, Json>>>();
    if (mode === "today" && leagueId === null) prefetched.set(today, this.oddsForDate(provider, apiKey, today));
    // Évite un rejet non géré si la page de cotes échoue avant d'être attendue.
    for (const pending of prefetched.values()) pending.catch(() => undefined);

    if (!fixturesBody) fixturesBody = await this.cached(provider, apiKey, path, fixturesTtl);
    let fixtures: Json[] = Array.isArray(fixturesBody?.response) ? fixturesBody.response : [];
    if (leagueId !== null && mode === "live") fixtures = fixtures.filter((f) => f?.league?.id === leagueId);
    let fellBack = false;
    if (mode === "today" && leagueId === null) {
      fixtures = fixtures.filter((f) => isPreMatch(statusShort(f)));
      if (fixtures.length === 0) {
        const next = await this.cached(provider, apiKey, "/fixtures?next=15", TTL_MS.fixtures);
        fixtures = Array.isArray(next?.response) ? next.response : [];
        fellBack = true;
      }
    }
    const upcomingInCompetition = leagueId !== null && mode !== "live" ? fixtures.filter((f) => isPreMatch(statusShort(f))) : [];
    if (leagueId !== null && mode === "today") fixtures = fixtures.filter((f) => fixtureDate(f) === today);

    const candidates = mode === "live" ? fixtures : fixtures.filter((f) => isPreMatch(statusShort(f)));
    const oddsMap = new Map<number, Json>();
    if (mode !== "live" && leagueId !== null) {
      const season = Number(candidates[0]?.league?.season);
      if (Number.isFinite(season)) {
        try {
          for (const [id, item] of await this.oddsForLeague(provider, apiKey, leagueId, season)) oddsMap.set(id, item);
        } catch {
          // Sans cotes, les matchs restent affichés.
        }
      }
    } else if (mode !== "live") {
      const dates = [...new Set(candidates.map(fixtureDate).filter(Boolean))].sort().slice(0, MAX_ODDS_DATES);
      const settled = await Promise.allSettled(
        dates.map((day) => prefetched.get(day) ?? this.oddsForDate(provider, apiKey, day)),
      );
      for (const result of settled) {
        if (result.status === "fulfilled") for (const [id, item] of result.value) oddsMap.set(id, item);
      }
    }

    let selected: Json[];
    if (mode === "live") {
      selected = candidates.slice(0, MAX_MATCHES);
    } else {
      const byKickoff = (a: Json, b: Json) => kickoff(a) - kickoff(b);
      const withOdds = candidates.filter((f) => oddsMap.has(fixtureId(f) as number)).sort(byKickoff);
      const without = candidates.filter((f) => !oddsMap.has(fixtureId(f) as number)).sort(byKickoff);
      selected = [...withOdds, ...without].slice(0, MAX_MATCHES);
    }

    const models = new Map<string, DixonColesFit | null>();
    if (mode !== "live") {
      const leagues: Array<[number, number]> = [];
      for (const fixture of selected) {
        const id = fixture?.league?.id;
        const season = fixture?.league?.season;
        if (id == null || season == null) continue;
        if (!leagues.some(([l, s]) => l === id && s === season)) leagues.push([id, season]);
      }
      const fits = await Promise.allSettled(
        leagues.slice(0, MAX_HISTORY_LEAGUES).map(([id, season]) => this.leagueModel(provider, apiKey, id, season, nowMs)),
      );
      leagues.slice(0, MAX_HISTORY_LEAGUES).forEach(([id, season], i) => {
        const result = fits[i];
        models.set(`${id}:${season}`, result.status === "fulfilled" ? result.value : null);
      });
    }

    const matches = selected.map((f) => this.toMatch(f, oddsMap.get(fixtureId(f) as number), models, mode));
    const withOddsCount = matches.filter((m) => m.oddsSource).length;
    const modelled = matches.filter((m) => m.lambda !== null).length;
    const quota = this.quotas.get(this.keyId(apiKey)) ?? info.quota;
    let message = `${matches.length} rencontres, ${withOddsCount} avec cotes, ${modelled} modélisées`;
    if (fellBack) message += " (plus de match à venir aujourd'hui : prochains matchs affichés)";
    if (leagueId !== null) {
      const label = competitionLabel(competition);
      message = `${label} : ${message}`;
      if (mode === "today" && matches.length === 0) {
        message = upcomingInCompetition.length > 0
          ? `Pas de match de ${label} aujourd'hui. Choisissez « À venir » pour la prochaine journée.`
          : `Aucun match de ${label} à venir pour le moment.`;
      }
    }

    return {
      success: true,
      isLive: true,
      provider: "api-football",
      source: provider === "rapidapi" ? "API-Football (RapidAPI)" : "API-Football (API-Sports)",
      message,
      account: info.account,
      quota,
      quotaPeriod: "jour",
      dataFetchedAt: null,
      mode,
      timestamp: new Date(nowMs).toISOString(),
      matchesCount: matches.length,
      matches,
    };
  }

  private toMatch(fixture: Json, oddsItem: Json | undefined, models: Map<string, DixonColesFit | null>, mode: SyncMode): FootballMatch {
    const info = fixture?.fixture ?? {};
    const league = fixture?.league ?? {};
    const home = fixture?.teams?.home ?? {};
    const away = fixture?.teams?.away ?? {};
    const goals = fixture?.goals ?? {};
    const fit = models.get(`${league.id}:${league.season}`) ?? null;
    const rates = fit ? predictRates(fit, teamKey(home), teamKey(away)) : null;
    let modelSource: string;
    if (mode === "live") modelSource = "Non calculé en direct";
    else if (rates && fit) modelSource = `Dixon-Coles MLE · ${league.name ?? "Ligue"} (${fit.matchCount} matchs)`;
    else if (fit) modelSource = "Modèle indisponible : historique d'équipe insuffisant";
    else modelSource = "Modèle indisponible : historique de ligue absent";

    return {
      fixtureId: info.id,
      homeTeam: home.name || "Domicile",
      awayTeam: away.name || "Extérieur",
      league: league.name || "Championnat",
      country: league.country || "",
      status: info.status?.short || "NS",
      statusLong: info.status?.long || "",
      elapsed: info.status?.elapsed ?? null,
      liveGoals: goals.home != null && goals.away != null ? { home: goals.home, away: goals.away } : null,
      matchDate: info.date || "",
      lambda: rates ? rates.lambda : null,
      mu: rates ? rates.mu : null,
      rho: rates ? rates.rho : 0,
      modelSource,
      ...parseBookmakerOdds(oddsItem ?? {}),
    };
  }
}
