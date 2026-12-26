/** Cotes décimales du bookmaker, indexées par identifiant de marché (voir markets.ts). */
export type Odds = Record<string, number>;

export interface Match {
  id: string;
  home: string;
  away: string;
  league: string;
  country?: string;
  /** Coup d'envoi, ISO UTC. */
  kickoff: string;
  odds: Odds;
  status: "scheduled" | "live" | "finished";
  elapsed?: number;
  score?: [number, number];
}

export interface Pick {
  market: string;
  prob: number;
  odds: number;
  /** Vrai si la cote est déduite des autres marchés, et non lue chez le bookmaker. */
  estimated: boolean;
}

export interface Leg extends Pick {
  matchId: string;
  home: string;
  away: string;
  league: string;
  kickoff: string;
}
