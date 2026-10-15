import React, { memo } from "react";
import { RULES, type MatchEvaluation, type Ticket } from "../../utils/betting";
import type { MarketAnalysis } from "../../utils/marketModel";
import { formatFcfa, formatPct, formatSignedPct } from "../../lib/format";
import { StatTile } from "../ui";

interface SummaryTilesProps {
  evaluations: MatchEvaluation[];
  tickets: Ticket[];
  bankroll: number;
  markets: Map<number, MarketAnalysis>;
}

/** Les quatre chiffres de la journée, en tête de page. */
export const SummaryTiles = memo(function SummaryTiles({ evaluations, tickets, bankroll, markets }: SummaryTilesProps) {
  const modelled = evaluations.filter((e) => e.model).length;
  const fromOdds = [...markets.values()].filter((a) => a.source === "marche").length;
  const recommended = evaluations.filter((e) => e.status === "retenu");
  const total = recommended.reduce((s, e) => s + e.stake, 0) + tickets.filter((t) => t.playable).reduce((s, t) => s + t.stake, 0);
  const share = bankroll > 0 ? total / bankroll : 0;

  let best: MatchEvaluation | null = null;
  for (const e of evaluations) {
    if ((e.status === "retenu" || e.status === "rejete") && e.best && (!best || e.best.ev > (best.best?.ev ?? -Infinity))) best = e;
  }
  const bestEv = best?.best?.ev ?? null;
  const threshold = RULES.minRetainedEv;

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatTile
        label="Matchs analysés"
        value={evaluations.length}
        detail={`${fromOdds} estimés par les cotes, ${modelled} par notre modèle`}
      />
      <StatTile
        label="Paris recommandés"
        value={recommended.length}
        detail={recommended.length > 0 ? `Avantage d'au moins ${formatSignedPct(threshold, 0)}` : "Aucun ne passe le seuil"}
        tone={recommended.length > 0 ? "good" : undefined}
      />
      <StatTile
        label="À miser au total"
        value={formatFcfa(total)}
        detail={`${formatPct(share)} de votre capital`}
        tone={share > 0.2 ? "warn" : undefined}
      />
      <StatTile
        label="Meilleure opportunité"
        value={bestEv === null ? "—" : formatSignedPct(bestEv)}
        detail={
          bestEv === null
            ? modelled === 0
              ? "Aucun match estimé par le modèle"
              : "Aucune cote exploitable"
            : bestEv > threshold
              ? `${best?.match.homeTeam} – ${best?.match.awayTeam}`
              : `Seuil de recommandation : ${formatSignedPct(threshold, 0)}`
        }
        tone={bestEv !== null && bestEv > threshold ? "good" : undefined}
      />
    </div>
  );
});
