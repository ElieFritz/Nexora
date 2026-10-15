import { useCallback, useEffect, useState } from "react";
import type { PmuReunion, PmuRunner } from "../types";

/** Date à Paris, décalée de `offsetDays` jours, au format AAAA-MM-JJ : le PMU suit l'heure française. */
export function parisDate(offsetDays = 0, now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(now.getTime() + offsetDays * 86_400_000));
}

interface Loaded<T> {
  key: string;
  data: T | null;
  error: string | null;
  loading: boolean;
  fetchedAt: number | null;
}

async function getJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.error || `Erreur HTTP ${response.status}`);
  return body as T;
}

/**
 * Charge une ressource à chaque changement d'URL ; seule la réponse de la dernière URL est
 * gardée. Pendant le chargement d'une nouvelle URL, les données précédentes ne sont pas
 * présentées comme les siennes.
 */
function useResource<T>(url: string | null) {
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState<Loaded<T>>({ key: "", data: null, error: null, loading: false, fetchedAt: null });

  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    setState((prev) => ({ key: url, data: prev.key === url ? prev.data : null, error: null, loading: true, fetchedAt: prev.key === url ? prev.fetchedAt : null }));
    getJson<T>(url, controller.signal)
      .then((data) => setState({ key: url, data, error: null, loading: false, fetchedAt: Date.now() }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setState({ key: url, data: null, error: err instanceof Error ? err.message : String(err), loading: false, fetchedAt: null });
      });
    return () => controller.abort();
  }, [url, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const current = state.key === url;
  return {
    data: current ? state.data : null,
    error: current ? state.error : null,
    loading: Boolean(url) && (!current || state.loading),
    fetchedAt: current ? state.fetchedAt : null,
    reload,
  };
}

/** Programme PMU d'une journée : réunions et courses. */
export function usePmuProgramme(date: string) {
  const resource = useResource<{ date: string; reunions: PmuReunion[] }>(`/api/pmu/programme?date=${date}`);
  return { ...resource, reunions: resource.data?.reunions ?? [] };
}

/** Partants d'une course avec leurs cotes PMU ; rien n'est chargé sans course choisie. */
export function usePmuRace(date: string, reunion: number | null, course: number | null) {
  const url = reunion !== null && course !== null ? `/api/pmu/course?date=${date}&reunion=${reunion}&course=${course}` : null;
  const resource = useResource<{ partants: PmuRunner[] }>(url);
  return { ...resource, runners: resource.data?.partants ?? null };
}
