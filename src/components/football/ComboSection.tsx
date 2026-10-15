import React, { memo, useMemo, useState } from "react";
import { Download, Layers } from "lucide-react";
import type { FootballMatch } from "../../types";
import type { EventOddsState } from "../../hooks/useFootballSync";
import type { MarketAnalysis } from "../../utils/marketModel";
import { SELECTION_FAMILIES, type SelectionFamily } from "../../utils/selections";
import { legKey, mostProbableCombo, type ComboLeg } from "../../utils/combo";
import { usePersistentNumber } from "../../hooks/usePersistentNumber";
import { FAMILY_LABELS, selectionLabel, selectionMarket } from "../../lib/labels";
import { formatKickoff, formatOdds, formatPct, formatSignedPct } from "../../lib/format";
import { Button, Callout, Card, Segmented, cx } from "../ui";

interface ComboSectionProps {
  matches: FootballMatch[];
  markets: Map<number, MarketAnalysis>;
  canLoadEventOdds: boolean;
  eventOdds: Record<number, EventOddsState>;
  onLoadEventOdds: (fixtureId: number) => Promise<void>;
}

const LEG_OPTIONS = [2, 3, 4, 5, 6].map((value) => ({ value, label: String(value) }));
const MIN_ODDS_OPTIONS = [1.2, 1.3, 1.5, 1.8].map((value) => ({ value, label: formatOdds(value) }));

/**
 * Combiné le plus probable : pour un nombre de matchs et une cote minimale par pari, les
 * paris qui ont ensemble la plus grande chance de passer, un par match.
 */
export const ComboSection = memo(function ComboSection({
  matches, markets, canLoadEventOdds, eventOdds, onLoadEventOdds,
}: ComboSectionProps) {
  const [legs, setLegs] = usePersistentNumber("quantbet_combo_legs", 3, (v) => v >= 2 && v <= 6);
  const [minOdds, setMinOdds] = usePersistentNumber("quantbet_combo_min_odds", 1.3, (v) => v > 1 && v <= 3);
  const [families, setFamilies] = useState<SelectionFamily[]>(SELECTION_FAMILIES);
  const [loadingAll, setLoadingAll] = useState(false);

  const matchesById = useMemo(() => new Map(matches.map((m) => [m.fixtureId, m])), [matches]);
  const candidates = useMemo(
    () => [...markets.entries()].map(([fixtureId, analysis]) => ({ fixtureId, selections: analysis.selections })),
    [markets],
  );
  const combo = useMemo(
    () => mostProbableCombo(candidates, { legs, minOdds, families }),
    [candidates, legs, minOdds, families],
  );

  const toggleFamily = (family: SelectionFamily) =>
    setFamilies((current) =>
      current.includes(family)
        ? current.length > 1
          ? current.filter((f) => f !== family)
          : current
        : SELECTION_FAMILIES.filter((f) => f === family || current.includes(f)),
    );

  // Paris sur les buts estimés à partir du seul 1N2 : les cotes complètes du match les caleraient.
  const estimatedGoals = combo
    ? combo.legs.filter((leg) => leg.family !== "resultat" && markets.get(leg.fixtureId)?.fit?.usesGoals !== true)
    : [];
  const toLoad: number[] = canLoadEventOdds
    ? Array.from(new Set<number>(estimatedGoals.map((leg) => leg.fixtureId))).filter((id) => !eventOdds[id]?.fetchedAt)
    : [];
  const loadAll = async () => {
    setLoadingAll(true);
    try {
      for (const id of toLoad) await onLoadEventOdds(id);
    } finally {
      setLoadingAll(false);
    }
  };

  const allReal = combo?.odds != null;
  const onceIn = combo ? Math.max(1, Math.round(1 / combo.jointProb)) : 0;

  return (
    <section aria-labelledby="combo-title" className="space-y-3">
      <div>
        <h2 id="combo-title" className="text-lg font-semibold text-ink">
          Combiné le plus probable
        </h2>
        <p className="text-sm text-ink-2">
          Un pari par match, choisi pour que le ticket ait la plus grande chance de passer. Les chances sont tirées des
          cotes du marché, marge du bookmaker retirée.
        </p>
      </div>

      <Card className="p-4 sm:p-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <p className="text-sm font-medium text-ink">Nombre de matchs</p>
            <Segmented label="Nombre de matchs" value={legs} onChange={setLegs} options={LEG_OPTIONS} className="mt-1.5" />
          </div>
          <div>
            <p className="text-sm font-medium text-ink">Cote minimale de chaque pari</p>
            <Segmented label="Cote minimale de chaque pari" value={minOdds} onChange={setMinOdds} options={MIN_ODDS_OPTIONS} className="mt-1.5" />
          </div>
        </div>
        <div className="mt-4">
          <p className="text-sm font-medium text-ink">Types de paris</p>
          <div role="group" aria-label="Types de paris" className="mt-1.5 flex flex-wrap gap-1.5">
            {SELECTION_FAMILIES.map((family) => {
              const active = families.includes(family);
              return (
                <button
                  key={family}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleFamily(family)}
                  className={cx(
                    "h-9 rounded-full px-3 text-sm font-medium transition-colors",
                    active ? "bg-ink text-canvas" : "bg-surface text-ink-2 ring-1 ring-line hover:text-ink",
                  )}
                >
                  {FAMILY_LABELS[family]}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-5 border-t border-line pt-4">
          {!combo ? (
            <p className="text-sm text-ink-2">
              Pas assez de matchs à venir avec un pari à cette cote. Baissez la cote minimale ou ajoutez des types de paris.
            </p>
          ) : (
            <>
              <dl className={cx("grid grid-cols-1 gap-3", combo.ev !== null ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
                <div className="rounded-xl bg-good-soft p-3">
                  <dt className="text-xs text-good-text">Chance que tout passe</dt>
                  <dd className="text-2xl font-semibold tracking-tight text-ink">{formatPct(combo.jointProb, 0)}</dd>
                  <dd className="text-xs text-ink-2">Environ 1 fois sur {onceIn}</dd>
                </div>
                <div className="rounded-xl bg-surface-2 p-3">
                  <dt className="text-xs text-ink-3">{allReal ? "Cote totale bet365" : "Cote totale juste"}</dt>
                  <dd className="text-2xl font-semibold tracking-tight text-ink">{formatOdds(combo.odds ?? combo.fairOdds)}</dd>
                  <dd className="text-xs text-ink-2">
                    {allReal
                      ? `Cote juste : ${formatOdds(combo.fairOdds)}`
                      : "À jouer seulement si votre bookmaker propose plus : en dessous, le ticket perd en moyenne"}
                  </dd>
                </div>
                {combo.ev !== null && (
                  <div className="rounded-xl bg-surface-2 p-3">
                    <dt className="text-xs text-ink-3">Rendement moyen</dt>
                    <dd className={cx("text-2xl font-semibold tracking-tight", combo.ev < 0 ? "text-bad-text" : "text-ink")}>
                      {formatSignedPct(combo.ev)}
                    </dd>
                    <dd className="text-xs text-ink-2">Par franc misé, à la cote bet365</dd>
                  </div>
                )}
              </dl>

              <ol className="mt-4 space-y-2">
                {combo.legs.map((leg, index) => (
                  <LegRow key={legKey(leg)} leg={leg} index={index} match={matchesById.get(leg.fixtureId)} />
                ))}
              </ol>

              {toLoad.length > 0 && (
                <div className="mt-4">
                  <Callout
                    tone="info"
                    title="Caler les paris sur les buts sur le marché"
                    action={
                      <Button size="sm" icon={Download} loading={loadingAll} onClick={() => void loadAll()}>
                        Charger les cotes ({toLoad.length} requête{toLoad.length > 1 ? "s" : ""})
                      </Button>
                    }
                  >
                    Sans les cotes de buts du match, ces chances sont déduites du seul 1N2, à environ 4 points près. Avec
                    toutes les cotes bet365, le calcul reprend aussi le marché des buts.
                  </Callout>
                </div>
              )}

              {combo.bench.length > 0 && (
                <div className="mt-4">
                  <p className="text-sm font-medium text-ink">Remplaçants possibles</p>
                  <ul className="mt-1.5 space-y-1 text-sm text-ink-2">
                    {combo.bench.map((leg) => {
                      const match = matchesById.get(leg.fixtureId);
                      return (
                        <li key={legKey(leg)} className="flex flex-wrap justify-between gap-x-3">
                          <span>
                            {match ? `${match.homeTeam} – ${match.awayTeam} : ` : ""}
                            <span className="font-medium text-ink">{match ? selectionLabel(leg.key, match) : selectionMarket(leg.key)}</span>
                          </span>
                          <span className="tabular">
                            {formatPct(leg.prob, 0)} · cote {leg.odds !== null ? formatOdds(leg.odds) : `juste ${formatOdds(leg.fairOdds)}`}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              <p className="mt-4 text-xs text-ink-3">
                Les matchs sont supposés indépendants. Une cote juste est celle d'un pari équitable : un bookmaker paie toujours
                un peu moins, c'est sa marge. Le plus probable n'est pas le plus rentable : les paris recommandés, plus bas,
                sont ceux où notre modèle voit un avantage sur la cote.
              </p>
            </>
          )}
        </div>
      </Card>
    </section>
  );
});

function LegRow({ leg, index, match }: { leg: ComboLeg; index: number; match: FootballMatch | undefined; key?: string }) {
  const context = match ? [formatKickoff(match.matchDate), match.league].filter(Boolean).join(" · ") : "";
  return (
    <li className="flex flex-col gap-2 rounded-xl bg-surface-2 p-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface text-xs font-semibold text-ink ring-1 ring-line">
          {index + 1}
        </span>
        <div className="min-w-0">
          {context && <p className="truncate text-xs text-ink-3">{context}</p>}
          {match && (
            <p className="text-sm text-ink-2">
              {match.homeTeam} – {match.awayTeam}
            </p>
          )}
          <p className="text-base font-semibold text-ink">{match ? selectionLabel(leg.key, match) : selectionMarket(leg.key)}</p>
          <p className="text-xs text-ink-3">{selectionMarket(leg.key)}</p>
        </div>
      </div>
      <dl className="flex shrink-0 gap-5 pl-10 text-sm sm:pl-0 sm:text-right">
        <div>
          <dt className="text-xs text-ink-3">Chance</dt>
          <dd className="tabular font-semibold text-ink">{formatPct(leg.prob, 0)}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-3">{leg.odds !== null ? "Cote bet365" : "Cote juste"}</dt>
          <dd className="tabular font-semibold text-ink">{formatOdds(leg.odds ?? leg.fairOdds)}</dd>
        </div>
      </dl>
    </li>
  );
}
