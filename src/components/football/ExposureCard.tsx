import React, { memo } from "react";
import { Gauge, Lightbulb } from "lucide-react";
import { RULES, type MatchEvaluation, type Ticket } from "../../utils/betting";
import { formatFcfa, formatPct, formatSignedPct } from "../../lib/format";
import { Callout, Card, CardHeader, Meter } from "../ui";

interface ExposureCardProps {
  evaluations: MatchEvaluation[];
  tickets: Ticket[];
  bankroll: number;
}

/** Part du capital engagée si l'on suit tous les conseils du jour : une jauge, pas un camembert. */
export const ExposureCard = memo(function ExposureCard({ evaluations, tickets, bankroll }: ExposureCardProps) {
  const singles = evaluations.filter((e) => e.status === "retenu").reduce((s, e) => s + e.stake, 0);
  const combos = tickets.filter((t) => t.playable).reduce((s, t) => s + t.stake, 0);
  const total = singles + combos;
  const share = bankroll > 0 ? total / bankroll : 0;
  const tone = share > 0.2 ? "bad" : share > 0.1 ? "warn" : "brand";

  return (
    <Card className="p-4 sm:p-5">
      <CardHeader icon={Gauge} title="Exposition du capital" subtitle="Part engagée si vous suivez tous les conseils du jour." level={3} />
      <div className="mt-4 flex items-baseline justify-between gap-3">
        <span className="text-3xl font-semibold tracking-tight text-ink">{formatPct(share)}</span>
        <span className="text-sm text-ink-2">
          {formatFcfa(total)} sur {formatFcfa(bankroll)}
        </span>
      </div>
      <div className="mt-2">
        <Meter value={share} tone={tone} label="Part du capital engagée" />
      </div>
      <dl className="mt-4 grid grid-cols-3 gap-2 text-sm">
        <div>
          <dt className="text-xs text-ink-3">Paris simples</dt>
          <dd className="font-semibold text-ink">{formatFcfa(singles)}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-3">Combinés</dt>
          <dd className="font-semibold text-ink">{formatFcfa(combos)}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-3">Reste libre</dt>
          <dd className="font-semibold text-ink">{formatFcfa(Math.max(0, bankroll - total))}</dd>
        </div>
      </dl>
      {share > 0.2 && (
        <div className="mt-4">
          <Callout tone="warn" title="Exposition élevée">
            Plus de 20 % de votre capital serait engagé aujourd'hui. Passez à un niveau de prudence plus bas pour réduire les mises.
          </Callout>
        </div>
      )}
    </Card>
  );
});

export function HowToRead() {
  return (
    <Card className="p-4 sm:p-5">
      <CardHeader icon={Lightbulb} title="Comment lire les conseils" level={3} />
      <dl className="mt-3 space-y-3 text-sm">
        <div>
          <dt className="font-medium text-ink">Notre estimation</dt>
          <dd className="text-ink-2">La probabilité calculée par le modèle à partir des résultats passés des deux équipes.</dd>
        </div>
        <div>
          <dt className="font-medium text-ink">Selon la cote</dt>
          <dd className="text-ink-2">La probabilité que suppose la cote du bookmaker : 1 divisé par la cote.</dd>
        </div>
        <div>
          <dt className="font-medium text-ink">Avantage</dt>
          <dd className="text-ink-2">
            Gain moyen espéré par franc misé si notre estimation est juste. Un pari est recommandé au-delà de{" "}
            {formatSignedPct(RULES.minRetainedEv, 0)} avec au moins {formatPct(RULES.minRetainedProb, 0)} de chances.
          </dd>
        </div>
        <div>
          <dt className="font-medium text-ink">Mise conseillée</dt>
          <dd className="text-ink-2">Calculée avec la méthode de Kelly, puis réduite selon votre niveau de prudence.</dd>
        </div>
      </dl>
    </Card>
  );
}
