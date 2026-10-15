import { useMemo } from "react";
import type { FootballMatch } from "../types";
import { buildTickets, evaluateMatch, isPreMatch, type BetOption, type MatchEvaluation, type Ticket } from "../utils/betting";
import { analyzeMarkets, type MarketAnalysis } from "../utils/marketModel";
import { scoreModel } from "../utils/poisson";

export interface FootballAnalysis {
  evaluations: MatchEvaluation[];
  tickets: Ticket[];
  /** Probabilités de tous les paris des matchs pas encore commencés, par identifiant de match. */
  markets: Map<number, MarketAnalysis>;
}

/**
 * Analyse en étages mémoïsés : les lois de scores et le modèle du marché ne dépendent que
 * des matchs, donc changer la bankroll ou le coefficient Kelly ne recalcule que les mises.
 */
export function useFootballAnalysis(matches: FootballMatch[], bankroll: number, kellyC: number): FootballAnalysis {
  const models = useMemo(
    () => matches.map((m) => (m.lambda !== null && m.mu !== null ? scoreModel(m.lambda, m.mu, m.rho) : null)),
    [matches],
  );
  const markets = useMemo(() => {
    const byId = new Map<number, MarketAnalysis>();
    matches.forEach((match, i) => {
      if (!isPreMatch(match.status)) return;
      const analysis = analyzeMarkets(match, models[i]);
      if (analysis) byId.set(match.fixtureId, analysis);
    });
    return byId;
  }, [matches, models]);
  const evaluations = useMemo(
    () => matches.map((m, i) => evaluateMatch(m, bankroll, kellyC, models[i])),
    [matches, models, bankroll, kellyC],
  );
  const tickets = useMemo(() => {
    const selections = evaluations
      .filter((e) => e.status === "retenu" && e.best !== null)
      .map((e) => e.best as BetOption);
    return buildTickets(selections, bankroll, kellyC);
  }, [evaluations, bankroll, kellyC]);
  return useMemo(() => ({ evaluations, tickets, markets }), [evaluations, tickets, markets]);
}
