import React, { memo, useMemo, useState } from "react";
import { CircleCheck, CircleMinus, Clock, Info, ListFilter } from "lucide-react";
import type { MatchEvaluation, MatchStatus } from "../../utils/betting";
import { STATUS_META, betLabel } from "../../lib/labels";
import { formatKickoff, formatOdds, formatSignedPct } from "../../lib/format";
import { Badge, Card, Disclosure, EmptyState, cx } from "../ui";
import { ProbabilityBar } from "./ProbabilityBar";
import { MatchDetails } from "./MatchDetails";

type Filter = "all" | "recommended" | "no_edge" | "other";

const FILTERS: Array<{ value: Filter; label: string; test: (status: MatchStatus) => boolean }> = [
  { value: "all", label: "Tous", test: () => true },
  { value: "recommended", label: "Recommandés", test: (s) => s === "retenu" },
  { value: "no_edge", label: "Sans avantage", test: (s) => s === "rejete" },
  { value: "other", label: "Indisponibles", test: (s) => s !== "retenu" && s !== "rejete" },
];

const STATUS_ICONS: Record<MatchStatus, React.ComponentType<{ className?: string }>> = {
  retenu: CircleCheck,
  rejete: CircleMinus,
  cotes_indisponibles: Info,
  modele_indisponible: Info,
  match_commence: Clock,
};

export const MatchList = memo(function MatchList({ evaluations }: { evaluations: MatchEvaluation[] }) {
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
        <div className="grid gap-3">
          {visible.map((e) => (
            <MatchCard key={e.match.fixtureId} evaluation={e} />
          ))}
        </div>
      )}
    </section>
  );
});

const MatchCard = memo(function MatchCard({ evaluation }: { evaluation: MatchEvaluation; key?: string | number }) {
  const { match, model, best, status } = evaluation;
  const meta = STATUS_META[status];
  const context = [match.league, match.country, formatKickoff(match.matchDate)].filter(Boolean).join(" · ");
  const live = status === "match_commence";

  return (
    <Card className="p-4" as="article">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {context && <p className="truncate text-xs text-ink-3">{context}</p>}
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
        {model ? (
          <ProbabilityBar
            home={model.markets.home}
            draw={model.markets.draw}
            away={model.markets.away}
            homeTeam={match.homeTeam}
            awayTeam={match.awayTeam}
          />
        ) : (
          <p className="text-sm text-ink-2">{meta.description}</p>
        )}
      </div>

      {best && !live && (
        <p className="mt-3 text-sm text-ink-2">
          Meilleure option : <strong className="font-semibold text-ink">{betLabel(best, match)}</strong> à{" "}
          {formatOdds(best.odds)}, avantage{" "}
          <strong className={cx("font-semibold", best.ev > 0 ? "text-good-text" : "text-bad-text")}>
            {formatSignedPct(best.ev)}
          </strong>
          .
        </p>
      )}

      <Disclosure summary="Voir le détail du match" className="mt-2 border-t border-line pt-1">
        <MatchDetails evaluation={evaluation} />
      </Disclosure>
    </Card>
  );
});
