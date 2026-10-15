import { createHash } from "node:crypto";
import { TtlCache } from "./ttlCache";
import { ApiError, ApiFootballService, nodeFetch, type HttpFetch, type Quota, type SyncMode, type SyncResult } from "./apiFootball";
import { SportApiService } from "./sportApi";
import type { CompetitionKey } from "../src/lib/competitions";
import type { KnownOdds } from "../src/types";

/**
 * Choix du fournisseur de données football selon la clé :
 * - clé RapidAPI abonnée à API-Football : API-Football (100 requêtes par jour en gratuit,
 *   historique complet d'une saison en une requête, donc le meilleur modèle) ;
 * - clé RapidAPI non abonnée à API-Football : SportAPI ;
 * - clé API-Sports : API-Football en direct.
 * La vérification d'abonnement interroge /status, qui n'entame aucun quota.
 */
export function isRapidApiKey(key: string): boolean {
  return /msh/i.test(key) && /jsn/i.test(key);
}

export class FootballDataService {
  private readonly subscriptions = new TtlCache<boolean>(100);

  constructor(
    private readonly apiFootball = new ApiFootballService(),
    private readonly sportApi = new SportApiService(),
    private readonly http: HttpFetch = nodeFetch,
  ) {}

  private async hasApiFootballOnRapidApi(key: string): Promise<boolean> {
    const id = createHash("sha256").update(key).digest("hex").slice(0, 16);
    return this.subscriptions.getOrLoad(`af:${id}`, 6 * 3_600_000, async () => {
      try {
        const response = await this.http(
          "https://api-football-v1.p.rapidapi.com/v3/status",
          { "x-rapidapi-key": key, "x-rapidapi-host": "api-football-v1.p.rapidapi.com" },
          6000,
        );
        return response.status === 200 && Boolean((response.body as { response?: { account?: unknown } })?.response?.account);
      } catch {
        return false;
      }
    });
  }

  private async usesSportApi(key: string): Promise<boolean> {
    return isRapidApiKey(key) && !(await this.hasApiFootballOnRapidApi(key));
  }

  async loadMatches(rawKey: string, mode: SyncMode, today: string, competition: CompetitionKey = "featured"): Promise<SyncResult> {
    const key = rawKey.trim();
    if (await this.usesSportApi(key)) return this.sportApi.loadMatches(key, mode, today, competition);
    return this.apiFootball.loadMatches(key, mode, today, competition);
  }

  /**
   * Toutes les cotes d'un match, à la demande : utile avec SportAPI, dont la synchronisation
   * ne donne que le 1N2. Avec API-Football, les autres marchés arrivent déjà avec les matchs.
   */
  async eventOdds(rawKey: string, eventId: number): Promise<{ odds: KnownOdds; fetchedAt: string; quota: Quota | null }> {
    const key = rawKey.trim();
    if (await this.usesSportApi(key)) return this.sportApi.eventOdds(key, eventId);
    throw new ApiError("Avec API-Football, toutes les cotes disponibles arrivent déjà avec les matchs.", 400);
  }
}
