import React, { memo } from "react";
import { Ticket as TicketIcon } from "lucide-react";
import type { FootballMatch } from "../../types";
import type { Ticket } from "../../utils/betting";
import { RULES } from "../../utils/betting";
import { betLabel } from "../../lib/labels";
import { formatFcfa, formatOdds, formatPct, formatSignedPct } from "../../lib/format";
import { Badge, Card } from "../ui";

interface TicketsSectionProps {
  tickets: Ticket[];
  matchesById: Map<number, FootballMatch>;
}

const KIND_TEXT = {
  securite: { title: "Combiné sûr", badge: "Plus grande chance de passer" },
  valeur: { title: "Combiné valeur", badge: "Plus grand avantage" },
} as const;

export const TicketsSection = memo(function TicketsSection({ tickets, matchesById }: TicketsSectionProps) {
  if (tickets.length === 0) return null;
  return (
    <section aria-labelledby="tickets-title" className="space-y-3">
      <div>
        <h2 id="tickets-title" className="text-lg font-semibold text-ink">
          Combinés suggérés
        </h2>
        <p className="text-sm text-ink-2">
          Plusieurs paris recommandés sur un seul ticket : le gain possible monte, la chance de passer baisse.
        </p>
      </div>
      <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2">
        {tickets.map((ticket) => (
          <TicketCard key={ticket.id} ticket={ticket} matchesById={matchesById} />
        ))}
      </div>
    </section>
  );
});

function TicketCard({ ticket, matchesById }: { ticket: Ticket; matchesById: Map<number, FootballMatch>; key?: number }) {
  const text = KIND_TEXT[ticket.kind];
  return (
    <Card className="p-4" as="article">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold text-ink">
          <TicketIcon className="h-4 w-4 text-brand-text" aria-hidden="true" />
          {text.title}
        </h3>
        <Badge tone="brand">{text.badge}</Badge>
      </div>

      <ol className="mt-3 space-y-2">
        {ticket.selections.map((leg) => {
          const match = matchesById.get(leg.fixtureId);
          return (
            <li key={`${leg.fixtureId}-${leg.key}`} className="flex items-start justify-between gap-3 rounded-xl bg-surface-2 p-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink">{match ? betLabel(leg, match) : leg.label}</p>
                <p className="truncate text-xs text-ink-3">{leg.matchLabel.replace(" vs ", " – ")}</p>
              </div>
              <span className="tabular shrink-0 text-sm font-semibold text-ink">{formatOdds(leg.odds)}</span>
            </li>
          );
        })}
      </ol>

      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div>
          <dt className="text-xs text-ink-3">Cote totale</dt>
          <dd className="font-semibold text-ink">{formatOdds(ticket.cumOdds)}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-3">Chance de passer</dt>
          <dd className="font-semibold text-ink">{formatPct(ticket.jointProb, 0)}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-3">Avantage</dt>
          <dd className="font-semibold text-good-text">{formatSignedPct(ticket.evGlobal)}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-3">Mise conseillée</dt>
          <dd className="font-semibold text-ink">{ticket.playable ? formatFcfa(ticket.stake) : "—"}</dd>
        </div>
      </dl>

      <p className="mt-3 border-t border-line pt-3 text-sm text-ink-2">
        {ticket.playable ? (
          <>
            Gain possible : <strong className="font-semibold text-ink">{formatFcfa(ticket.potentialWin)}</strong>
          </>
        ) : (
          `Capital trop faible pour ce combiné : la mise conseillée serait inférieure à ${RULES.stakeUnit} F.`
        )}
      </p>
    </Card>
  );
}
