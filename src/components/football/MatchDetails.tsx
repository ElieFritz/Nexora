import React from "react";
import type { MatchEvaluation } from "../../utils/betting";
import type { ScoreModel } from "../../types";
import { DISPLAY_GRID } from "../../utils/poisson";
import { STATUS_META, betLabel } from "../../lib/labels";
import { formatOdds, formatPct, formatSignedPct, impliedProbability } from "../../lib/format";
import { Disclosure, cx } from "../ui";

const decimal = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Détail d'un match : buts attendus, toutes les options évaluées, scores les plus probables. */
export function MatchDetails({ evaluation }: { evaluation: MatchEvaluation }) {
  const { match, model, options, best, status } = evaluation;

  if (!model) {
    return (
      <p className="text-sm text-ink-2">
        {STATUS_META[status].description} <span className="text-ink-3">({match.modelSource})</span>
      </p>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h4 className="text-sm font-semibold text-ink">Buts attendus</h4>
        <p className="mt-0.5 text-xs text-ink-3">Nombre moyen de buts que chaque équipe devrait marquer selon le modèle.</p>
        <dl className="mt-2 grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-surface-2 p-3">
            <dt className="truncate text-xs text-ink-3">{match.homeTeam}</dt>
            <dd className="text-lg font-semibold text-ink">{decimal.format(model.lambda)}</dd>
          </div>
          <div className="rounded-xl bg-surface-2 p-3">
            <dt className="truncate text-xs text-ink-3">{match.awayTeam}</dt>
            <dd className="text-lg font-semibold text-ink">{decimal.format(model.mu)}</dd>
          </div>
        </dl>
      </div>

      <div>
        <h4 className="text-sm font-semibold text-ink">Paris évalués</h4>
        {options.length === 0 ? (
          <p className="mt-1 text-sm text-ink-2">Aucune cote disponible pour ce match.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
            {options.map((option) => {
              const isBest = best !== null && option.key === best.key;
              return (
                <li key={option.key} className={cx("p-3", isBest && "bg-brand-soft/60")}>
                  <p className="flex items-center justify-between gap-2 text-sm font-medium text-ink">
                    <span>{betLabel(option, match)}</span>
                    {isBest && <span className="shrink-0 text-xs font-medium text-brand-text">Meilleure option</span>}
                  </p>
                  <dl className="mt-1.5 grid grid-cols-4 gap-2 text-xs">
                    <div>
                      <dt className="text-ink-3">Cote</dt>
                      <dd className="tabular font-semibold text-ink">{formatOdds(option.odds)}</dd>
                    </div>
                    <div>
                      <dt className="text-ink-3">Estimation</dt>
                      <dd className="tabular font-semibold text-ink">{formatPct(option.prob, 0)}</dd>
                    </div>
                    <div>
                      <dt className="text-ink-3">Selon la cote</dt>
                      <dd className="tabular font-semibold text-ink-2">{formatPct(impliedProbability(option.odds), 0)}</dd>
                    </div>
                    <div>
                      <dt className="text-ink-3">Avantage</dt>
                      <dd className={cx("tabular font-semibold", option.ev > 0 ? "text-good-text" : "text-bad-text")}>
                        {formatSignedPct(option.ev)}
                      </dd>
                    </div>
                  </dl>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <TopScores model={model} />

      <Disclosure summary="Voir la grille complète des scores">
        <ScoreHeatmap model={model} homeTeam={match.homeTeam} awayTeam={match.awayTeam} />
      </Disclosure>

      <div className="space-y-0.5 text-xs text-ink-3">
        <p>Source des estimations : {match.modelSource}</p>
        <p>Source des cotes : {match.oddsSource ?? "aucune cote publiée"}</p>
      </div>
    </div>
  );
}

function TopScores({ model }: { model: ScoreModel }) {
  const scores: Array<{ home: number; away: number; p: number }> = [];
  model.displayMatrix.forEach((row, x) => row.forEach((p, y) => scores.push({ home: x, away: y, p })));
  scores.sort((a, b) => b.p - a.p);
  const top = scores.slice(0, 5);
  const max = top[0]?.p || 1;
  return (
    <div>
      <h4 className="text-sm font-semibold text-ink">Scores les plus probables</h4>
      <ul className="mt-2 space-y-1.5">
        {top.map((s) => (
          <li key={`${s.home}-${s.away}`} className="grid grid-cols-[3.5rem_1fr_3.5rem] items-center gap-3 text-sm">
            <span className="tabular font-semibold text-ink">
              {s.home} – {s.away}
            </span>
            <span className="h-2 rounded-r-[4px] bg-series-1" style={{ width: `${(s.p / max) * 100}%` }} aria-hidden="true" />
            <span className="tabular text-right text-ink-2">{formatPct(s.p)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const AXIS = Array.from({ length: DISPLAY_GRID }, (_, i) => i);

/**
 * Grille des scores exacts, rampe séquentielle d'une seule teinte : la cellule tend vers
 * la surface quand la probabilité tend vers zéro, dans les deux thèmes. L'intensité est
 * plafonnée à 70 % pour garder le texte lisible.
 */
function ScoreHeatmap({ model, homeTeam, awayTeam }: { model: ScoreModel; homeTeam: string; awayTeam: string }) {
  const max = Math.max(...model.displayMatrix.flat());
  return (
    <div className="overflow-x-auto">
      <table className="tabular mx-auto border-separate border-spacing-0.5 text-xs">
        <caption className="pb-2 text-left text-xs text-ink-3">
          Lignes : buts de {homeTeam}. Colonnes : buts de {awayTeam}. Probabilité de chaque score exact, en %.
        </caption>
        <thead>
          <tr>
            <th scope="col" className="p-1 text-ink-3">
              <span className="sr-only">Buts de {homeTeam}</span>
            </th>
            {AXIS.map((y) => (
              <th key={y} scope="col" className="w-11 p-1 font-medium text-ink-3">
                {y}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {AXIS.map((x) => (
            <tr key={x}>
              <th scope="row" className="p-1 font-medium text-ink-3">
                {x}
              </th>
              {AXIS.map((y) => {
                const p = model.displayMatrix[x]?.[y] ?? 0;
                const intensity = Math.round((0.7 * p * 100) / max);
                return (
                  <td
                    key={y}
                    title={`${homeTeam} ${x} – ${y} ${awayTeam} : ${formatPct(p, 2)}`}
                    className="h-9 w-11 rounded-md text-center text-ink"
                    style={{ backgroundColor: `color-mix(in oklab, var(--series-1) ${intensity}%, var(--surface-2))` }}
                  >
                    {p >= 0.005 ? decimal.format(p * 100) : ""}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
