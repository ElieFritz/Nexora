import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FootballMatch, KnownOdds } from "../types";
import { isCompetitionKey, type CompetitionKey } from "../lib/competitions";

export type SyncMode = "today" | "live" | "next";
export type Provider = "api-football" | "sportapi";
/** needs-key : aucune clé ; loading : premier chargement ; ready : données réelles chargées ; error : échec. */
export type ConnectionState = "checking" | "needs-key" | "loading" | "ready" | "error";

export interface SourceStatus {
  source: string;
  message: string;
  isLive: boolean;
}

export interface Quota {
  current: number;
  limit_day: number;
  /** Date de renouvellement du quota, quand le fournisseur l'indique (ISO 8601). */
  resetAt?: string;
}

export interface SyncRequest {
  apiKey?: string;
  mode?: SyncMode;
  competition?: CompetitionKey;
}

/** Chargement à la demande de toutes les cotes d'un match. */
export interface EventOddsState {
  loading: boolean;
  error: string | null;
  fetchedAt: string | null;
}

export interface FootballSyncState {
  matches: FootballMatch[];
  sourceStatus: SourceStatus;
  connection: ConnectionState;
  provider: Provider | null;
  quota: Quota | null;
  quotaPeriod: "jour" | "mois" | null;
  dataFetchedAt: string | null;
  lastSyncTime: string;
  syncError: string | null;
  isSyncing: boolean;
  syncMode: SyncMode;
  competition: CompetitionKey;
  autoRefresh: boolean;
  /** SportAPI compte ses requêtes au mois : l'actualisation automatique y est désactivée. */
  canAutoRefresh: boolean;
  /** Avec SportAPI, toutes les cotes d'un match se chargent à la demande, 1 requête par match. */
  canLoadEventOdds: boolean;
  eventOdds: Record<number, EventOddsState>;
  loadEventOdds: (fixtureId: number) => Promise<void>;
  apiKey: string;
  sync: (request?: SyncRequest) => Promise<void>;
  setAutoRefresh: (value: boolean) => void;
  clearApiKey: () => void;
}

const STORAGE_KEY = "quantbet_api_football_key";
const COMPETITION_KEY = "quantbet_competition";
const AUTO_REFRESH_MS = 60_000;

function readStored(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Stockage indisponible : la valeur reste valable pour la session.
  }
}

function readStoredCompetition(): CompetitionKey {
  const value = readStored(COMPETITION_KEY);
  return isCompetitionKey(value) ? value : "featured";
}

/**
 * Synchronisation des matchs réels, portée par App pour survivre aux changements d'onglet.
 * Au démarrage, elle se lance seule si le serveur a une clé configurée ou si une clé est
 * mémorisée sur l'appareil ; sinon l'interface invite à connecter une source de données.
 */
export function useFootballSync(): FootballSyncState {
  const [apiKey, setApiKey] = useState<string>(() => readStored(STORAGE_KEY));
  const [competition, setCompetition] = useState<CompetitionKey>(readStoredCompetition);
  // Une compétition mémorisée s'ouvre sur sa prochaine journée, souvent dans plus d'un jour.
  const [syncMode, setSyncMode] = useState<SyncMode>(() => (competition === "featured" ? "today" : "next"));
  const [extraOdds, setExtraOdds] = useState<Record<number, KnownOdds>>({});
  const [eventOdds, setEventOdds] = useState<Record<number, EventOddsState>>({});
  const [autoRefresh, setAutoRefreshState] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState("");
  const [quota, setQuota] = useState<Quota | null>(null);
  const [quotaPeriod, setQuotaPeriod] = useState<"jour" | "mois" | null>(null);
  const [dataFetchedAt, setDataFetchedAt] = useState<string | null>(null);
  const [provider, setProvider] = useState<Provider | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [connection, setConnection] = useState<ConnectionState>("checking");
  const [matches, setMatches] = useState<FootballMatch[]>([]);
  const [sourceStatus, setSourceStatus] = useState<SourceStatus>({ source: "Aucune source connectée", message: "", isLive: false });

  const latest = useRef({ apiKey, syncMode, competition });
  const requestId = useRef(0);
  const hasData = useRef(false);

  const sync = useCallback(async (request: SyncRequest = {}) => {
    if (request.mode) {
      latest.current.syncMode = request.mode;
      setSyncMode(request.mode);
    }
    if (request.competition) {
      latest.current.competition = request.competition;
      setCompetition(request.competition);
      store(COMPETITION_KEY, request.competition);
    }
    if (request.apiKey !== undefined) {
      latest.current.apiKey = request.apiKey.trim();
      setApiKey(latest.current.apiKey);
    }
    const { apiKey: key, syncMode: mode, competition: chosen } = latest.current;
    const id = ++requestId.current;
    setIsSyncing(true);
    setSyncError(null);
    if (!hasData.current) setConnection("loading");

    try {
      const response = await fetch("/api/football/fixtures", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: key, mode, competition: chosen, date: new Date().toISOString().slice(0, 10) }),
      });
      const data = await response.json();
      if (id !== requestId.current) return;
      if (data.code === "NO_API_KEY") {
        setConnection("needs-key");
        return;
      }
      if (!response.ok || !data.success) {
        throw new Error([data.error, data.details].filter(Boolean).join(" ") || "Erreur de synchronisation.");
      }
      setMatches(Array.isArray(data.matches) ? data.matches : []);
      hasData.current = true;
      setConnection("ready");
      setProvider(data.provider ?? null);
      setQuota(data.quota ?? null);
      setQuotaPeriod(data.quotaPeriod ?? null);
      setDataFetchedAt(data.dataFetchedAt ?? null);
      setSourceStatus({ source: data.source || "Données réelles", message: data.message || "", isLive: true });
      if (data.provider === "sportapi") setAutoRefreshState(false);
      setLastSyncTime(new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }));
      if (key) store(STORAGE_KEY, key);
    } catch (err) {
      if (id !== requestId.current) return;
      setSyncError(err instanceof Error ? err.message : "Vérifiez votre clé API et votre quota.");
      if (!hasData.current) setConnection("error");
    } finally {
      if (id === requestId.current) setIsSyncing(false);
    }
  }, []);

  // Premier chargement : synchronisation automatique si une clé est disponible.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let configured = false;
      try {
        const health = await (await fetch("/api/health")).json();
        configured = Boolean(health?.footballConfigured);
      } catch {
        configured = false;
      }
      if (cancelled) return;
      if (configured || latest.current.apiKey) void sync();
      else setConnection("needs-key");
    })();
    return () => {
      cancelled = true;
    };
  }, [sync]);

  const clearApiKey = useCallback(() => {
    latest.current.apiKey = "";
    setApiKey("");
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Rien à effacer.
    }
  }, []);

  const canAutoRefresh = provider !== "sportapi";
  const canLoadEventOdds = provider === "sportapi";
  const setAutoRefresh = useCallback((value: boolean) => setAutoRefreshState(value), []);

  useEffect(() => {
    if (!autoRefresh || !canAutoRefresh) return;
    const timer = setInterval(() => void sync(), AUTO_REFRESH_MS);
    return () => clearInterval(timer);
  }, [autoRefresh, canAutoRefresh, sync]);

  /** Toutes les cotes d'un match : 1 requête, gardée 6 h par le serveur. */
  const loadEventOdds = useCallback(async (fixtureId: number) => {
    setEventOdds((prev) => ({ ...prev, [fixtureId]: { loading: true, error: null, fetchedAt: prev[fixtureId]?.fetchedAt ?? null } }));
    try {
      const response = await fetch("/api/football/event-odds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: latest.current.apiKey, eventId: fixtureId }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || "Cotes indisponibles.");
      setExtraOdds((prev) => ({ ...prev, [fixtureId]: data.odds ?? {} }));
      if (data.quota) setQuota(data.quota);
      setEventOdds((prev) => ({ ...prev, [fixtureId]: { loading: false, error: null, fetchedAt: data.fetchedAt ?? null } }));
    } catch (err) {
      const error = err instanceof Error ? err.message : "Cotes indisponibles.";
      setEventOdds((prev) => ({ ...prev, [fixtureId]: { loading: false, error, fetchedAt: prev[fixtureId]?.fetchedAt ?? null } }));
    }
  }, []);

  // Les cotes complètes chargées à la demande complètent celles de la synchronisation.
  const mergedMatches = useMemo(
    () =>
      matches.map((match) =>
        extraOdds[match.fixtureId] ? { ...match, extraOdds: { ...(match.extraOdds ?? {}), ...extraOdds[match.fixtureId] } } : match,
      ),
    [matches, extraOdds],
  );

  return {
    matches: mergedMatches, sourceStatus, connection, provider, quota, quotaPeriod, dataFetchedAt, lastSyncTime, syncError,
    isSyncing, syncMode, competition, autoRefresh, canAutoRefresh, canLoadEventOdds, eventOdds, loadEventOdds,
    apiKey, sync, setAutoRefresh, clearApiKey,
  };
}
