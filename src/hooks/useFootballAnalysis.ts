import { useMemo } from "react";
import type { FootballMatch } from "../types";
import { buildTickets, evaluateMatch, type BetOption, type MatchEvaluation, type Ticket } from "../utils/betting";
import { scoreModel } from "../utils/poisson";

export interface FootballAnalysis {
  evaluations: MatchEvaluation[];
  tickets: Ticket[];
}

/**
 * Analyse en trois étages mémoïsés : les lois de scores ne dépendent que des matchs,
 * donc changer la bankroll ou le coefficient Kelly ne recalcule que les mises.
 */
export function useFootballAnalysis(matches: FootballMatch[], bankroll: number, kellyC: number): FootballAnalysis {
  const models = useMemo(
    () => matches.map((m) => (m.lambda !== null && m.mu !== null ? scoreModel(m.lambda, m.mu, m.rho) : null)),
    [matches],
  );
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
  return useMemo(() => ({ evaluations, tickets }), [evaluations, tickets]);
}
