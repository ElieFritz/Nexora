import { createHash } from "node:crypto";
import path from "node:path";
import { DiskCache } from "./diskCache";
import { TtlCache } from "./ttlCache";
import { ApiError, nodeFetch, type HttpFetch, type Quota, type SyncMode, type SyncResult } from "./apiFootball";
import { predictFromStandings, ratingsFromStandings, MIN_STANDINGS_MATCHES, type StandingsRatings } from "../src/utils/standingsModel";
import { competitionLabel, type CompetitionKey } from "../src/lib/competitions";
import type { FootballMatch, KnownOdds, SelectionKey } from "../src/types";

/**
 * Données football réelles via SportAPI (RapidAPI). L'offre gratuite est limitée à
 * 50 requêtes par mois, d'où une conception économe :
 * - une synchronisation coûte 2 requêtes : les 20 matchs les plus suivis des trois
 *   prochains jours, ou la prochaine journée d'une compétition, puis les cotes 1N2 de
 *   tous les matchs d'une date en un seul lot ;
 * - le modèle indépendant s'appuie sur le classement d'une ligue, 2 requêtes gardées
 *   plusieurs jours, seulement pour une compétition choisie et quand la journée en
 *   cours le rend exploitable ;
 * - toutes les cotes d'un match, 1 requête, ne sont chargées qu'à la demande ;
 * - toutes les réponses sont gardées sur disque et survivent aux redémarrages.
 */

/** Identifiants SportAPI des compétitions proposées. */
export const SPORTAPI_TOURNAMENTS: Record<Exclude<CompetitionKey, "featured">, number> = {
  ucl: 7,
  uel: 679,
  uecl: 17015,
  epl: 17,
  laliga: 8,
  seriea: 23,
  bundesliga: 35,
  ligue1: 34,
};

const BASE_URL = "https://sportapi7.p.rapidapi.com/api/v1";
const HOST = "sportapi7.p.rapidapi.com";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const TTL = {
  featured: 6 * HOUR,
  /** Calendrier d'une compétition : il change rarement, les matchs commencés sont écartés à la lecture. */
  schedule: 12 * HOUR,
  oddsByDate: 6 * HOUR,
  live: 60_000,
  seasons: 30 * DAY,
  standings: 3 * DAY,
};
/** Les cotes arrivent en un seul lot par date : afficher toute la liste ne coûte rien de plus. */
const MAX_MATCHES = 20;
const MAX_ODDS_DATES = 3;
const BOOKMAKER = "bet365";

/** Réponse JSON externe, non typée par l'API. */
type Json = any;

interface Fetched {
  body: Json;
  fetchedAt: number;
}

/** « 9/10 » -> 1,9 ; une cote déjà décimale est conservée. */
export function fractionalToDecimal(value: unknown): number | null {
  if (typeof value === "number") return value > 1 ? value : null;
  if (typeof value !== "string") return null;
  const match = value.trim().match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (match) {
    const num = Number(match[1]);
    const den = Number(match[2]);
    return num > 0 && den > 0 ? 1 + num / den : null;
  }
  const decimal = Number(value);
  return Number.isFinite(decimal) && decimal > 1 ? decimal : null;
}

function utcDate(timestampSeconds: number): string {
  return new Date(timestampSeconds * 1000).toISOString().slice(0, 10);
}

function mapStatus(type: string | undefined): string {
  switch (type) {
    case "notstarted":
      return "NS";
    case "inprogress":
      return "LIVE";
    case "finished":
      return "FT";
    case "postponed":
      return "PST";
    case "canceled":
      return "CANC";
    default:
      return type ? type.toUpperCase() : "NS";
  }
}

const kickoffDay = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" });

const THREE_WAY_NAMES = ["1", "X", "2"];
const GOAL_LINES: Record<string, Partial<Record<"Over" | "Under", SelectionKey>>> = {
  "0.5": { Over: "over05" },
  "1.5": { Over: "over15", Under: "under15" },
  "2.5": { Over: "over25", Under: "under25" },
  "3.5": { Over: "over35", Under: "under35" },
  "4.5": { Under: "under45" },
};

/**
 * Cotes réelles de tous les marchés d'un match (/event/{id}/odds/1/all), par pari.
 * Les noms des choix sont parfois faux dans la réponse (deux « X » dans le 1N2 de la
 * mi-temps) : pour un marché en trois issues, l'ordre domicile, nul, extérieur fait foi
 * dès que les noms ne sont pas exactement 1, X et 2.
 */
export function parseEventOdds(body: Json): KnownOdds {
  const odds: KnownOdds = {};
  const set = (key: SelectionKey | undefined, value: unknown) => {
    const decimal = fractionalToDecimal(value);
    if (key && decimal !== null) odds[key] = decimal;
  };
  for (const market of body?.markets ?? []) {
    if (market?.isLive || market?.suspended) continue;
    const choices: Json[] = Array.isArray(market?.choices) ? market.choices : [];
    const names = choices.map((c) => String(c?.name ?? "").trim());
    const group = String(market?.marketGroup ?? "");
    const period = String(market?.marketPeriod ?? "");
    const threeWay = (keys: [SelectionKey, SelectionKey, SelectionKey]) => {
      const byName = names.length === 3 && THREE_WAY_NAMES.every((n) => names.includes(n));
      choices.forEach((c, i) => set(byName ? keys[THREE_WAY_NAMES.indexOf(names[i])] : keys[i], c?.fractionalValue));
    };
    if (choices.length === 3 && group === "1X2" && period === "Full-time") {
      threeWay(["1", "N", "2"]);
    } else if (choices.length === 3 && group === "1X2" && period === "1st half") {
      threeWay(["ht1", "htN", "ht2"]);
    } else if (group === "Double chance" && period === "Full-time") {
      const keys: Record<string, SelectionKey> = { "1X": "1N", X2: "N2", "12": "12" };
      choices.forEach((c, i) => set(keys[names[i]], c?.fractionalValue));
    } else if (group === "Both teams to score" && period === "Full-time") {
      const keys: Record<string, SelectionKey> = { Yes: "bttsYes", No: "bttsNo" };
      choices.forEach((c, i) => set(keys[names[i]], c?.fractionalValue));
    } else if (group === "Match goals" && period === "Full-time") {
      const line = GOAL_LINES[String(market?.choiceGroup ?? "")];
      if (line) choices.forEach((c, i) => set(line[names[i] as "Over" | "Under"], c?.fractionalValue));
    }
  }
  return odds;
}

/** Cotes 1N2 d'un événement dans la réponse groupée par date. */
function parseFullTimeOdds(entry: Json): Pick<FootballMatch, "odds1" | "oddsN" | "odds2"> {
  const odds = { odds1: null as number | null, oddsN: null as number | null, odds2: null as number | null };
  if (!entry || !Array.isArray(entry.choices)) return odds;
  for (const choice of entry.choices) {
    const value = fractionalToDecimal(choice.fractionalValue);
    if (choice.name === "1") odds.odds1 = value;
    else if (choice.name === "X") odds.oddsN = value;
    else if (choice.name === "2") odds.odds2 = value;
  }
  return odds;
}

interface LeaguePlan {
  id: number;
  name: string;
  round: number | null;
  cup: boolean;
}

export class SportApiService {
  private readonly memory = new TtlCache<Fetched | null>(500);
  /** Quota par clé : une clé saisie par un utilisateur ne voit jamais le quota d'une autre. */
  private readonly quotas = new Map<string, Quota>();

  constructor(
    private readonly http: HttpFetch = nodeFetch,
    private readonly disk = new DiskCache(path.join(process.cwd(), ".cache", "sportapi")),
    private readonly now: () => number = Date.now,
  ) {}

  private keyId(apiKey: string): string {
    return createHash("sha256").update(apiKey).digest("hex").slice(0, 16);
  }

  private async loadQuota(apiKey: string): Promise<void> {
    const id = this.keyId(apiKey);
    if (this.quotas.has(id)) return;
    const stored = await this.disk.read<Quota>(`quota:${id}`, 40 * DAY);
    if (stored && !this.quotas.has(id)) this.quotas.set(id, stored.value);
  }

  /** Lecture en cache mémoire puis disque ; une requête réseau seulement si les deux sont périmés. */
  private get(apiKey: string, apiPath: string, ttlMs: number, persist = true): Promise<Fetched | null> {
    const cacheKey = `${this.keyId(apiKey)}:${apiPath}`;
    return this.memory.getOrLoad(
      cacheKey,
      ttlMs,
      async () => {
        if (persist) {
          const stored = await this.disk.read<Json>(cacheKey, ttlMs);
          if (stored) return { body: stored.value, fetchedAt: stored.storedAt };
        }
        const response = await this.http(`${BASE_URL}${apiPath}`, { "x-rapidapi-key": apiKey, "x-rapidapi-host": HOST }, 12000);
        const limit = parseInt(response.headers["x-ratelimit-requests-limit"], 10);
        const remaining = parseInt(response.headers["x-ratelimit-requests-remaining"], 10);
        // Secondes avant le renouvellement : l'offre gratuite se renouvelle à la date d'abonnement.
        const reset = parseInt(response.headers["x-ratelimit-requests-reset"], 10);
        if (Number.isFinite(limit) && Number.isFinite(remaining)) {
          const quota: Quota = { current: Math.max(0, limit - remaining), limit_day: limit };
          if (Number.isFinite(reset)) quota.resetAt = new Date(this.now() + reset * 1000).toISOString();
          this.quotas.set(this.keyId(apiKey), quota);
          await this.disk.write(`quota:${this.keyId(apiKey)}`, quota);
        }
        if (response.status === 404) return null;
        if (response.status === 401 || response.status === 403) {
          throw new ApiError("Clé RapidAPI non abonnée à SportAPI.", 401);
        }
        if (response.status === 429) throw new ApiError("Quota SportAPI épuisé pour ce mois-ci.", 429);
        if (response.status !== 200) throw new ApiError(`SportAPI : HTTP ${response.status}`, response.status);
        const fetched = { body: response.body, fetchedAt: this.now() };
        if (persist) await this.disk.write(cacheKey, response.body, fetched.fetchedAt);
        return fetched;
      },
      (value) => (value ? Math.max(1000, ttlMs - (this.now() - value.fetchedAt)) : ttlMs),
    );
  }

  private async isCached(apiKey: string, apiPath: string, ttlMs: number): Promise<boolean> {
    const cacheKey = `${this.keyId(apiKey)}:${apiPath}`;
    return this.memory.get(cacheKey) !== undefined || (await this.disk.read(cacheKey, ttlMs)) !== undefined;
  }

  private async leagueRatings(apiKey: string, leagueId: number): Promise<StandingsRatings | null> {
    const seasons = await this.get(apiKey, `/unique-tournament/${leagueId}/seasons`, TTL.seasons);
    const seasonId = seasons?.body?.seasons?.[0]?.id;
    if (seasonId == null) return null;
    const standings = await this.get(apiKey, `/unique-tournament/${leagueId}/season/${seasonId}/standings/total`, TTL.standings);
    const rows = (standings?.body?.standings ?? []).flatMap((table: Json) => table?.rows ?? []);
    return ratingsFromStandings(
      rows.map((row: Json) => ({
        teamId: String(row?.team?.id),
        matches: Number(row?.matches ?? 0),
        goalsFor: Number(row?.scoresFor ?? 0),
        goalsAgainst: Number(row?.scoresAgainst ?? 0),
      })),
    );
  }

  /** Toutes les cotes bet365 d'un match : 1 requête, gardée 6 h. */
  async eventOdds(rawKey: string, eventId: number): Promise<{ odds: KnownOdds; fetchedAt: string; quota: Quota | null }> {
    const apiKey = rawKey.trim();
    await this.loadQuota(apiKey);
    const fetched = await this.get(apiKey, `/event/${eventId}/odds/1/all`, TTL.oddsByDate);
    if (!fetched) throw new ApiError("Aucune cote détaillée pour ce match.", 404);
    return {
      odds: parseEventOdds(fetched.body),
      fetchedAt: new Date(fetched.fetchedAt).toISOString(),
      quota: this.quotas.get(this.keyId(apiKey)) ?? null,
    };
  }

  async loadMatches(rawKey: string, mode: SyncMode, today: string, competition: CompetitionKey = "featured"): Promise<SyncResult> {
    const apiKey = rawKey.trim();
    await this.loadQuota(apiKey);
    const tournamentId = competition === "featured" ? null : SPORTAPI_TOURNAMENTS[competition];
    const label = competitionLabel(competition);
    const byKickoff = (a: Json, b: Json) => Number(a.startTimestamp) - Number(b.startTimestamp);

    if (mode === "live") {
      const live = await this.get(apiKey, "/sport/football/events/live", TTL.live, false);
      const events: Json[] = [...(live?.body?.events ?? [])]
        .filter((e) => tournamentId === null || e?.tournament?.uniqueTournament?.id === tournamentId)
        .sort((a, b) => (b?.tournament?.priority ?? 0) - (a?.tournament?.priority ?? 0))
        .slice(0, MAX_MATCHES);
      const matches = events.map((e) => this.toMatch(e, null, null, "Non calculé en direct"));
      const prefix = tournamentId === null ? "" : `${label} : `;
      return this.result(apiKey, matches, mode, `${prefix}${matches.length} matchs en cours`, live?.fetchedAt);
    }

    // La liste peut venir du cache : un match commencé depuis n'est plus un pari d'avant-match.
    const nowSeconds = this.now() / 1000;
    const upcoming = (e: Json) => e?.status?.type === "notstarted" && Number(e?.startTimestamp) > nowSeconds;
    let events: Json[];
    let round: number | null = null;
    if (tournamentId === null) {
      const featured = await this.get(apiKey, "/odds/1/featured-events-by-popularity/football", TTL.featured);
      events = (featured?.body?.featuredEvents ?? []).filter(upcoming);
    } else {
      const seasons = await this.get(apiKey, `/unique-tournament/${tournamentId}/seasons`, TTL.seasons);
      const seasonId = seasons?.body?.seasons?.[0]?.id;
      if (seasonId == null) return this.result(apiKey, [], mode, `${label} : saison introuvable chez SportAPI.`);
      const next = await this.get(apiKey, `/unique-tournament/${tournamentId}/season/${seasonId}/events/next/0`, TTL.schedule);
      const scheduled: Json[] = (next?.body?.events ?? []).filter(upcoming).sort(byKickoff);
      // Prochaine journée : le numéro de journée et la phase du premier match à venir.
      const first = scheduled[0];
      round = typeof first?.roundInfo?.round === "number" ? first.roundInfo.round : null;
      const phase = first?.roundInfo?.cupRoundType ?? null;
      events = round === null
        ? scheduled
        : scheduled.filter((e) => e?.roundInfo?.round === round && (e?.roundInfo?.cupRoundType ?? null) === phase);
    }
    const nextRound = [...events].sort(byKickoff);
    if (mode === "today") events = events.filter((e) => utcDate(e.startTimestamp) === today);

    const dates = [...new Set(events.map((e) => utcDate(e.startTimestamp)))].sort().slice(0, MAX_ODDS_DATES);
    const oddsMap = new Map<string, Json>();
    let oddsFetchedAt: number | undefined;
    for (const day of dates) {
      const odds = await this.get(apiKey, `/sport/football/odds/1/${day}`, TTL.oddsByDate);
      if (!odds) continue;
      oddsFetchedAt = Math.min(oddsFetchedAt ?? Infinity, odds.fetchedAt);
      for (const [id, entry] of Object.entries(odds.body?.odds ?? {})) oddsMap.set(id, entry);
    }

    // Matchs avec cotes d'abord, chaque groupe dans l'ordre des coups d'envoi.
    const withOdds = events.filter((e) => oddsMap.has(String(e.id))).sort(byKickoff);
    const without = events.filter((e) => !oddsMap.has(String(e.id))).sort(byKickoff);
    const selected = [...withOdds, ...without].slice(0, MAX_MATCHES);

    // Modèle : uniquement pour les ligues où le classement est exploitable.
    const plans = new Map<number, LeaguePlan>();
    for (const e of selected) {
      const league = e?.tournament?.uniqueTournament;
      if (league?.id == null || plans.has(league.id)) continue;
      plans.set(league.id, {
        id: league.id,
        name: league.name ?? "Ligue",
        round: typeof e?.roundInfo?.round === "number" ? e.roundInfo.round : null,
        cup: e?.roundInfo?.cupRoundType != null,
      });
    }
    const ratings = new Map<number, StandingsRatings | null>();
    const reasons = new Map<number, string>();
    for (const plan of plans.values()) {
      if (plan.cup) {
        reasons.set(plan.id, "Phase à élimination directe : pas de classement exploitable");
        continue;
      }
      if (plan.round === null || plan.round - 1 < MIN_STANDINGS_MATCHES) {
        reasons.set(plan.id, `Début de compétition (journée ${plan.round ?? "?"}) : trop peu de matchs joués`);
        continue;
      }
      // On ne paie une ligue que si elle n'est pas déjà en cache : pour une compétition
      // choisie, dans la limite par synchronisation ; parmi les plus suivis, jamais.
      const seasonsPath = `/unique-tournament/${plan.id}/seasons`;
      let cached = false;
      if (await this.isCached(apiKey, seasonsPath, TTL.seasons)) {
        const seasons = await this.get(apiKey, seasonsPath, TTL.seasons);
        const seasonId = seasons?.body?.seasons?.[0]?.id;
        cached = seasonId != null && (await this.isCached(apiKey, `/unique-tournament/${plan.id}/season/${seasonId}/standings/total`, TTL.standings));
      }
      if (!cached && tournamentId === null) {
        reasons.set(plan.id, "Classement non chargé : choisissez cette compétition pour l'analyser");
        continue;
      }
      try {
        ratings.set(plan.id, await this.leagueRatings(apiKey, plan.id));
      } catch (err) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 429)) throw err;
        reasons.set(plan.id, "Classement indisponible");
      }
    }

    const matches = selected.map((e) => {
      const leagueId = e?.tournament?.uniqueTournament?.id;
      return this.toMatch(e, oddsMap.get(String(e.id)) ?? null, ratings.get(leagueId) ?? null, reasons.get(leagueId) ?? null);
    });
    const withOddsCount = matches.filter((m) => m.oddsSource).length;
    const modelled = matches.filter((m) => m.lambda !== null).length;
    let message: string;
    if (tournamentId === null) {
      message = `${matches.length} matchs importants, ${withOddsCount} avec cotes, ${modelled} modélisés`;
      if (mode === "today" && matches.length === 0) message = "Aucun match important à venir aujourd'hui. Essayez « À venir ».";
    } else if (nextRound.length === 0) {
      message = `Aucun match de ${label} à venir pour le moment.`;
    } else if (matches.length === 0) {
      const day = kickoffDay.format(new Date(Number(nextRound[0].startTimestamp) * 1000));
      message = `Pas de match de ${label} aujourd'hui : la prochaine journée commence le ${day}. Choisissez « À venir ».`;
    } else {
      const roundText = round !== null ? ` · journée ${round}` : "";
      message = `${label}${roundText} : ${matches.length} matchs, ${withOddsCount} avec cotes, ${modelled} modélisés par le classement`;
    }
    return this.result(apiKey, matches, mode, message, oddsFetchedAt);
  }

  private result(apiKey: string, matches: FootballMatch[], mode: SyncMode, message: string, fetchedAt?: number): SyncResult {
    return {
      success: true,
      isLive: true,
      provider: "sportapi",
      source: "SportAPI (RapidAPI)",
      message,
      account: "",
      quota: this.quotas.get(this.keyId(apiKey)) ?? null,
      quotaPeriod: "mois",
      dataFetchedAt: fetchedAt !== undefined && Number.isFinite(fetchedAt) ? new Date(fetchedAt).toISOString() : null,
      mode,
      timestamp: new Date(this.now()).toISOString(),
      matchesCount: matches.length,
      matches,
    };
  }

  private toMatch(event: Json, oddsEntry: Json | null, ratings: StandingsRatings | null, reason: string | null): FootballMatch {
    const league = event?.tournament?.uniqueTournament;
    const status = event?.status?.type;
    const rates = ratings ? predictFromStandings(ratings, String(event?.homeTeam?.id), String(event?.awayTeam?.id)) : null;
    let modelSource: string;
    if (rates) modelSource = `Poisson sur le classement · ${league?.name ?? "Ligue"}`;
    else if (reason) modelSource = reason;
    else if (ratings) modelSource = `Pas assez de matchs joués par ces équipes (minimum ${MIN_STANDINGS_MATCHES})`;
    else modelSource = "Classement indisponible";
    const odds = parseFullTimeOdds(oddsEntry);
    const hasOdds = odds.odds1 !== null || odds.odds2 !== null;
    return {
      fixtureId: Number(event?.id),
      homeTeam: event?.homeTeam?.name ?? "Domicile",
      awayTeam: event?.awayTeam?.name ?? "Extérieur",
      league: league?.name ?? event?.tournament?.name ?? "Compétition",
      country: event?.tournament?.category?.name ?? "",
      status: mapStatus(status),
      statusLong: event?.status?.description ?? "",
      elapsed: null,
      liveGoals:
        status === "inprogress" && event?.homeScore?.current != null && event?.awayScore?.current != null
          ? { home: event.homeScore.current, away: event.awayScore.current }
          : null,
      matchDate: event?.startTimestamp ? new Date(event.startTimestamp * 1000).toISOString() : "",
      lambda: rates ? rates.lambda : null,
      mu: rates ? rates.mu : null,
      rho: rates ? rates.rho : 0,
      modelSource,
      ...odds,
      oddsOver25: null,
      oddsOver35: null,
      oddsBtts: null,
      oddsHandicapMinus2: null,
      oddsSource: hasOdds ? `${BOOKMAKER} via SportAPI` : null,
    };
  }
}
