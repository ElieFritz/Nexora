import React, { memo, useMemo, useState } from "react";
import { CircleCheck, CircleMinus, Clock, Info, ListFilter } from "lucide-react";
import type { MatchEvaluation, MatchStatus } from "../../utils/betting";
import type { MarketAnalysis } from "../../utils/marketModel";
import type { EventOddsState } from "../../hooks/useFootballSync";
import { STATUS_META, betLabel, selectionLabel } from "../../lib/labels";
import { formatKickoff, formatOdds, formatPct, formatSignedPct } from "../../lib/format";
import { Badge, Card, Disclosure, EmptyState, cx } from "../ui";
import { ProbabilityBar } from "./ProbabilityBar";
import { MatchDetails } from "./MatchDetails";

type Filter = "all" | "recommended" | "no_edge" | "other";

const FILTERS: Array<{ value: Filter; label: string; test: (status: MatchStatus) => boolean }> = [
  { value: "all", label: "Tous", test: () => true },
  { value: "recommended", label: "Recommandés", test: (s) => s === "retenu" },
  { value: "no_edge", label: "Sans avantage", test: (s) => s === "rejete" },
  { value: "other", label: "Sans modèle", test: (s) => s !== "retenu" && s !== "rejete" },
];

const STATUS_ICONS: Record<MatchStatus, React.ComponentType<{ className?: string }>> = {
  retenu: CircleCheck,
  rejete: CircleMinus,
  cotes_indisponibles: Info,
  modele_indisponible: Info,
  match_commence: Clock,
};

/** Cote minimale des paris cités comme « les plus probables » : en dessous, ils ne rapportent presque rien. */
const HIGHLIGHT_MIN_ODDS = 1.2;

interface MatchListProps {
  evaluations: MatchEvaluation[];
  markets: Map<number, MarketAnalysis>;
  canLoadEventOdds: boolean;
  eventOdds: Record<number, EventOddsState>;
  onLoadEventOdds: (fixtureId: number) => Promise<void>;
}

export const MatchList = memo(function MatchList({ evaluations, markets, canLoadEventOdds, eventOdds, onLoadEventOdds }: MatchListProps) {
  const [filter, setFilter] = useState<Filter>("all");
  const counts = useMemo(
    () => Object.fromEntries(FILTERS.map((f) => [f.value, evaluations.filter((e) => f.test(e.status)).length])) as Record<Filter, number>,
    [evaluations],
  );
  const active = FILTERS.find((f) => f.value === filter) ?? FILTERS[0];
  const visible = evaluations.filter((e) => active.test(e.status));

  return (
    <section aria-labelledby="matches-title" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="matches-title" className="text-lg font-semibold text-ink">
          Tous les matchs
        </h2>
        <div role="group" aria-label="Filtrer les matchs" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 sm:pb-0">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              aria-pressed={filter === f.value}
              onClick={() => setFilter(f.value)}
              className={cx(
                "h-9 shrink-0 whitespace-nowrap rounded-full px-3 text-sm font-medium transition-colors",
                filter === f.value ? "bg-ink text-canvas" : "bg-surface text-ink-2 ring-1 ring-line hover:text-ink",
              )}
            >
              {f.label} <span className="tabular opacity-70">{counts[f.value]}</span>
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <EmptyState icon={ListFilter} title="Aucun match dans ce filtre" />
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {visible.map((e) => (
            <MatchCard
              key={e.match.fixtureId}
              evaluation={e}
              analysis={markets.get(e.match.fixtureId)}
              canLoadEventOdds={canLoadEventOdds}
              eventOdds={eventOdds[e.match.fixtureId]}
              onLoadEventOdds={onLoadEventOdds}
            />
          ))}
        </div>
      )}
    </section>
  );
});

interface MatchCardProps {
  evaluation: MatchEvaluation;
  analysis: MarketAnalysis | undefined;
  canLoadEventOdds: boolean;
  eventOdds: EventOddsState | undefined;
  onLoadEventOdds: (fixtureId: number) => Promise<void>;
  key?: string | number;
}

const MatchCard = memo(function MatchCard({ evaluation, analysis, canLoadEventOdds, eventOdds, onLoadEventOdds }: MatchCardProps) {
  const { match, model, best, status } = evaluation;
  // Sans modèle indépendant, les cotes donnent tout de même l'avis du marché, marge retirée.
  const marketOnly = !model && analysis?.source === "marche";
  const meta = marketOnly
    ? { label: "Selon les cotes", tone: "info" as const, description: "" }
    : STATUS_META[status];
  // L'heure passe en premier : sur un écran étroit, seule la compétition est tronquée.
  const kickoff = formatKickoff(match.matchDate);
  const competition = [match.league, match.country].filter(Boolean).join(" · ");
  const live = status === "match_commence";
  const bar = model?.markets ?? (marketOnly ? analysis?.fullTime.markets : undefined);
  const likely = analysis
    ? analysis.selections
        .filter((s) => (s.odds ?? s.fairOdds) >= HIGHLIGHT_MIN_ODDS)
        .sort((a, b) => b.prob - a.prob)
        .slice(0, 3)
    : [];

  return (
    <Card className="p-4" as="article">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {(kickoff || competition) && (
            <p className="flex min-w-0 gap-1 text-xs text-ink-3">
              {kickoff && <span className="shrink-0">{kickoff}</span>}
              {kickoff && competition && <span aria-hidden="true">·</span>}
              {competition && <span className="truncate">{competition}</span>}
            </p>
          )}
          <h3 className="mt-0.5 font-semibold text-ink">
            {match.homeTeam} <span className="font-normal text-ink-3">–</span> {match.awayTeam}
          </h3>
          {live && (
            <p className="mt-0.5 text-xs font-medium text-warn-text">
              {match.elapsed ? `${match.elapsed}e minute` : "En cours"}
              {match.liveGoals ? ` · ${match.liveGoals.home} – ${match.liveGoals.away}` : ""}
            </p>
          )}
        </div>
        <Badge tone={meta.tone} icon={STATUS_ICONS[status]}>
          {meta.label}
        </Badge>
      </div>

      <div className="mt-3">
        {bar ? (
          <ProbabilityBar
            home={bar.home}
            draw={bar.draw}
            away={bar.away}
            homeTeam={match.homeTeam}
            awayTeam={match.awayTeam}
            source={model ? "model" : "market"}
          />
        ) : (
          <p className="text-sm text-ink-2">
            {meta.description}
            {status === "modele_indisponible" && <span className="text-ink-3"> {match.modelSource}.</span>}
          </p>
        )}
      </div>

      {likely.length > 0 && !live && (
        <div className="mt-3">
          <p className="text-xs text-ink-3">Paris les plus probables</p>
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {likely.map((s) => (
              <li key={s.key} className="rounded-lg bg-surface-2 px-2.5 py-1 text-xs text-ink-2">
                <span className="font-medium text-ink">{selectionLabel(s.key, match)}</span> · {formatPct(s.prob, 0)} · cote{" "}
                {s.odds !== null ? formatOdds(s.odds) : `juste ${formatOdds(s.fairOdds)}`}
              </li>
            ))}
          </ul>
        </div>
      )}

      {best && !live && (
        <p className="mt-3 text-sm text-ink-2">
          Notre modèle : <strong className="font-semibold text-ink">{betLabel(best, match)}</strong> à{" "}
          {formatOdds(best.odds)}, avantage{" "}
          <strong className={cx("font-semibold", best.ev > 0 ? "text-good-text" : "text-bad-text")}>
            {formatSignedPct(best.ev)}
          </strong>
          .
        </p>
      )}

      <Disclosure summary="Voir le détail du match" className="mt-2 border-t border-line pt-1">
        <MatchDetails
          evaluation={evaluation}
          analysis={analysis}
          canLoadEventOdds={canLoadEventOdds}
          eventOdds={eventOdds}
          onLoadEventOdds={() => void onLoadEventOdds(match.fixtureId)}
        />
      </Disclosure>
    </Card>
  );
});
