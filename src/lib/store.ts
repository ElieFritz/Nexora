import { useEffect, useState } from "react";
import { wins } from "../engine/markets";
import type { Leg } from "../engine/types";

export interface SavedTicket {
  id: string;
  createdAt: string;
  stake: number;
  odds: number;
  prob: number;
  legs: Array<Leg & { score?: [number, number] }>;
}

export function useStored<T>(key: string, initial: T) {
  const [value, set] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* stockage plein ou bloqué */ }
  }, [key, value]);
  return [value, set] as const;
}

export type Outcome = "won" | "lost" | "pending";

export const legOutcome = (l: SavedTicket["legs"][number]): Outcome =>
  !l.score ? "pending" : wins(l.market, ...l.score) ? "won" : "lost";

export function ticketOutcome(t: SavedTicket): Outcome {
  const all = t.legs.map(legOutcome);
  return all.includes("lost") ? "lost" : all.includes("pending") ? "pending" : "won";
}
