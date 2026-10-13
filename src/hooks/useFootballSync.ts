import { useCallback, useEffect, useRef, useState } from "react";
import type { FootballMatch } from "../types";
import { DEMO_MATCHES } from "../data/demoMatches";

export type SyncMode = "today" | "live" | "next";

export interface SourceStatus {
  source: string;
  message: string;
  isLive: boolean;
}

export interface Quota {
  current: number;
  limit_day: number;
}

export interface SyncRequest {
  apiKey?: string;
  mode?: SyncMode;
}

export interface FootballSyncState {
  matches: FootballMatch[];
  sourceStatus: SourceStatus;
  quota: Quota | null;
  lastSyncTime: string;
  syncError: string | null;
  isSyncing: boolean;
  syncMode: SyncMode;
  autoRefresh: boolean;
  apiKey: string;
  sync: (request?: SyncRequest) => Promise<void>;
  setAutoRefresh: (value: boolean) => void;
  clearApiKey: () => void;
}

const STORAGE_KEY = "quantbet_api_football_key";
const AUTO_REFRESH_MS = 60_000;

function readStoredKey(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

/**
 * État de synchronisation API-Football, porté par App pour survivre aux changements
 * d'onglet. `sync` est stable : l'auto-actualisation n'est pas réarmée à chaque frappe,
 * et une réponse arrivée après une requête plus récente est ignorée.
 */
export function useFootballSync(): FootballSyncState {
  const [apiKey, setApiKey] = useState<string>(readStoredKey);
  const [syncMode, setSyncMode] = useState<SyncMode>("today");
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState("");
  const [quota, setQuota] = useState<Quota | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [matches, setMatches] = useState<FootballMatch[]>(DEMO_MATCHES);
  const [sourceStatus, setSourceStatus] = useState<SourceStatus>({
    source: "Mode Démonstration",
    message: "Affiches et cotes de démonstration. Sans historique, λ et μ sont déduits des cotes : aucune valeur n'est attendue.",
    isLive: false,
  });

  const latest = useRef({ apiKey, syncMode });
  const requestId = useRef(0);

  const sync = useCallback(async (request: SyncRequest = {}) => {
    if (request.mode) {
      latest.current.syncMode = request.mode;
      setSyncMode(request.mode);
    }
    if (request.apiKey !== undefined) {
      latest.current.apiKey = request.apiKey.trim();
      setApiKey(latest.current.apiKey);
    }
    const { apiKey: key, syncMode: mode } = latest.current;
    const id = ++requestId.current;
    setIsSyncing(true);
    setSyncError(null);

    try {
      const response = await fetch("/api/football/fixtures", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: key, mode }),
      });
      const data = await response.json();
      if (id !== requestId.current) return;
      if (!response.ok || !data.success) {
        throw new Error(data.details || data.error || "Erreur de synchronisation avec API-Football");
      }
      if (Array.isArray(data.matches) && data.matches.length > 0) {
        setMatches(data.matches);
        setSourceStatus({
          source: data.source || "API-Football",
          message: data.message || `${data.matches.length} rencontres synchronisées.`,
          isLive: Boolean(data.isLive),
        });
      } else {
        setSourceStatus({
          source: data.source || "API-Football",
          message: "Aucun match sur ce filtre. Les rencontres précédentes sont conservées.",
          isLive: Boolean(data.isLive),
        });
      }
      if (data.quota) setQuota(data.quota);
      setLastSyncTime(new Date().toLocaleTimeString("fr-FR"));
      if (key) {
        try {
          localStorage.setItem(STORAGE_KEY, key);
        } catch {
          // Stockage indisponible : la clé reste valable pour la session.
        }
      }
    } catch (err) {
      if (id !== requestId.current) return;
      const message = err instanceof Error ? err.message : "Vérifiez votre clé API et vos quotas.";
      setSyncError(message);
      setSourceStatus({ source: "Erreur de connexion", message, isLive: false });
    } finally {
      if (id === requestId.current) setIsSyncing(false);
    }
  }, []);

  const clearApiKey = useCallback(() => {
    latest.current.apiKey = "";
    setApiKey("");
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Rien à effacer.
    }
  }, []);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => void sync(), AUTO_REFRESH_MS);
    return () => clearInterval(timer);
  }, [autoRefresh, sync]);

  return {
    matches, sourceStatus, quota, lastSyncTime, syncError, isSyncing, syncMode, autoRefresh, apiKey,
    sync, setAutoRefresh, clearApiKey,
  };
}
