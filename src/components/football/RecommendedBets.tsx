import React, { memo } from "react";
import { CircleCheck, Target } from "lucide-react";
import type { MatchEvaluation } from "../../utils/betting";
import type { CompetitionKey } from "../../lib/competitions";
import { betLabel, marketName } from "../../lib/labels";
import { formatFcfa, formatKickoff, formatOdds, formatPct, formatSignedPct, impliedProbability } from "../../lib/format";
import { Badge, Card, EmptyState } from "../ui";

interface RecommendedBetsProps {
  evaluations: MatchEvaluation[];
  competition: CompetitionKey;
}

export const RecommendedBets = memo(function RecommendedBets({ evaluations, competition }: RecommendedBetsProps) {
  const recommended = evaluations
    .filter((e) => e.status === "retenu" && e.best)
    .sort((a, b) => (b.best?.ev ?? 0) - (a.best?.ev ?? 0));
  const comparable = evaluations.filter((e) => e.model && e.options.length > 0).length;

  return (
    <section aria-labelledby="recommended-title" className="space-y-3">
      <div className="flex items-end justify-between gap-3">
        <h2 id="recommended-title" className="text-lg font-semibold text-ink">
          Paris recommandés
        </h2>
        {recommended.length > 0 && <span className="text-sm text-ink-3">{recommended.length} pari(s)</span>}
      </div>

      {recommended.length === 0 ? (
        <EmptyState icon={Target} title="Aucun pari recommandé pour le moment">
          {comparable > 0
            ? "Aucun pari ne dépasse le seuil d'avantage. C'est fréquent : le modèle ne conseille que les écarts nets avec le marché."
            : competition === "featured"
              ? "Un avantage se mesure en comparant notre modèle, tiré du classement, aux cotes. Choisissez un championnat comme la Premier League ou la Liga pour le calculer ; le combiné ci-dessus reste disponible pour tous les matchs."
              : "Notre modèle tiré du classement ne s'applique pas encore : il faut au moins six journées jouées. Le combiné ci-dessus reste disponible pour tous les matchs."}
        </EmptyState>
      ) : (
        <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-2">
          {recommended.map((e) => (
            <RecommendationCard key={e.match.fixtureId} evaluation={e} />
          ))}
        </div>
      )}
    </section>
  );
});

function RecommendationCard({ evaluation }: { evaluation: MatchEvaluation; key?: string | number }) {
  const { match, best, stake } = evaluation;
  if (!best) return null;
  const context = [match.league, formatKickoff(match.matchDate)].filter(Boolean).join(" · ");
  return (
    <Card className="p-4" as="article">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {context && <p className="text-xs text-ink-3">{context}</p>}
          <h3 className="mt-0.5 font-semibold text-ink">
            {match.homeTeam} <span className="font-normal text-ink-3">–</span> {match.awayTeam}
          </h3>
        </div>
        <Badge tone="good" icon={CircleCheck}>Recommandé</Badge>
      </div>

      <div className="mt-3 rounded-xl bg-surface-2 p-3">
        <p className="text-xs text-ink-3">Pari conseillé</p>
        <p className="mt-0.5 text-base font-semibold text-ink">{betLabel(best, match)}</p>
        <p className="mt-0.5 text-xs text-ink-3">
          {marketName(best)} · cote {formatOdds(best.odds)}
        </p>
      </div>

      <dl className="mt-3 grid grid-cols-3 gap-2">
        <div>
          <dt className="text-xs text-ink-3">Notre estimation</dt>
          <dd className="text-base font-semibold text-ink">{formatPct(best.prob, 0)}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-3">Selon la cote</dt>
          <dd className="text-base font-semibold text-ink-2">{formatPct(impliedProbability(best.odds), 0)}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-3">Avantage</dt>
          <dd className="text-base font-semibold text-good-text">{formatSignedPct(best.ev)}</dd>
        </div>
      </dl>

      <div className="mt-3 flex items-center justify-between gap-3 border-t border-line pt-3">
        <div>
          <p className="text-xs text-ink-3">Mise conseillée</p>
          <p className="text-lg font-semibold text-ink">{stake > 0 ? formatFcfa(stake) : "Moins de 100 F"}</p>
        </div>
        {stake > 0 && (
          <p className="text-right text-xs text-ink-3">
            Gain possible
            <span className="block text-sm font-semibold text-ink">{formatFcfa(stake * best.odds)}</span>
          </p>
        )}
      </div>
    </Card>
  );
}
