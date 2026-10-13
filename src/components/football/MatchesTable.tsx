import React, { memo } from "react";
import type { MatchEvaluation, MatchStatus } from "../../utils/betting";

const STATUS_BADGES: Record<MatchStatus, { label: string; className: string }> = {
  retenu: { label: "Retenu", className: "bg-emerald-950 text-emerald-400 border-emerald-800" },
  rejete: { label: "Rejeté", className: "bg-red-950 text-red-400 border-red-900" },
  cotes_indisponibles: { label: "Cotes indisponibles", className: "bg-slate-800 text-slate-300 border-slate-700" },
  modele_indisponible: { label: "Modèle indisponible", className: "bg-slate-800 text-slate-300 border-slate-700" },
  match_commence: { label: "Match commencé", className: "bg-amber-950 text-amber-400 border-amber-800" },
};

interface MatchesTableProps {
  evaluations: MatchEvaluation[];
  onInspect: (index: number) => void;
}

export const MatchesTable = memo(function MatchesTable({ evaluations, onInspect }: MatchesTableProps) {
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-lg space-y-3">
      <div className="flex items-center justify-between border-b border-slate-800 pb-2">
        <div className="flex items-center gap-2">
          <div className="w-2.5 h-2.5 rounded-full bg-blue-400" />
          <h3 className="text-sm font-bold text-slate-100 uppercase tracking-wider">
            Section 2 : Tableau Synthétique des Matchs Analysés
          </h3>
        </div>
        <span className="text-xs text-slate-400 font-mono">
          {evaluations.filter((e) => e.model).length} / {evaluations.length} rencontres modélisées
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400 font-semibold text-[11px]">
              <th className="py-2.5 px-3">Match</th>
              <th className="py-2.5 px-3">Probabilités 1 / N / 2</th>
              <th className="py-2.5 px-3">Buts attendus (λ / μ)</th>
              <th className="py-2.5 px-3">Option Recommandée</th>
              <th className="py-2.5 px-3 text-right">Espérance E(V)</th>
              <th className="py-2.5 px-3 text-center">Statut</th>
              <th className="py-2.5 px-3 text-right">Mise Suggérée</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60 font-mono">
            {evaluations.map((row, idx) => (
              <MatchRow key={`${row.match.fixtureId}-${idx}`} row={row} index={idx} onInspect={onInspect} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
});

const MatchRow: React.FC<{ row: MatchEvaluation; index: number; onInspect: (index: number) => void }> = ({
  row, index, onInspect,
}) => {
  const { match, model, best, status, stake } = row;
  const badge = STATUS_BADGES[status];
  let stakeLabel = "—";
  if (status === "retenu") stakeLabel = stake > 0 ? `${stake.toLocaleString("fr-FR")} F` : "< 100 F";

  return (
    <tr
      className="hover:bg-slate-800/40 transition cursor-pointer"
      onClick={() => onInspect(index)}
      title="Cliquez pour inspecter la matrice des scores"
    >
      <td className="py-2.5 px-3 font-sans">
        <div className="flex items-center gap-2">
          <span className="font-medium text-slate-200">
            {match.homeTeam} <span className="text-slate-500">vs</span> {match.awayTeam}
          </span>
          {match.elapsed ? (
            <span className="px-1.5 py-0.5 rounded bg-red-950 text-red-400 border border-red-800 text-[10px] font-bold flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-ping" />
              {match.elapsed}' ({match.liveGoals ? `${match.liveGoals.home}-${match.liveGoals.away}` : "En cours"})
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-400 mt-0.5">
          <span>{match.league || "Ligue"}</span>
          {match.country && <span>• {match.country}</span>}
          <span className="text-[9px] text-emerald-400/80 bg-emerald-950/40 px-1 rounded border border-emerald-900/50">
            {match.oddsSource ?? "Cotes indisponibles"}
          </span>
          <span className="text-[9px] text-sky-300/80">{match.modelSource}</span>
        </div>
      </td>
      <td className="py-2.5 px-3 text-slate-300">
        {model ? (
          <>
            <span className="text-emerald-400 font-bold">{(model.markets.home * 100).toFixed(0)}%</span> /{" "}
            <span className="text-slate-400">{(model.markets.draw * 100).toFixed(0)}%</span> /{" "}
            <span className="text-sky-400 font-bold">{(model.markets.away * 100).toFixed(0)}%</span>
          </>
        ) : (
          "—"
        )}
      </td>
      <td className="py-2.5 px-3 text-slate-300">
        {model ? (
          <>
            λ: <strong className="text-emerald-400">{model.lambda.toFixed(2)}</strong> / μ:{" "}
            <strong className="text-sky-400">{model.mu.toFixed(2)}</strong>
          </>
        ) : (
          "—"
        )}
      </td>
      <td className="py-2.5 px-3 font-sans text-slate-100">
        {best ? (
          <>
            <span className="font-semibold text-amber-300">{best.label}</span>{" "}
            <span className="text-slate-400 font-mono">(@{best.odds.toFixed(2)})</span>
          </>
        ) : (
          "—"
        )}
      </td>
      <td className={`py-2.5 px-3 text-right font-bold ${best && best.ev > 0 ? "text-emerald-400" : "text-red-400"}`}>
        {best ? `${best.ev > 0 ? "+" : ""}${(best.ev * 100).toFixed(1)}%` : "—"}
      </td>
      <td className="py-2.5 px-3 text-center font-sans">
        <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold whitespace-nowrap ${badge.className}`}>
          {badge.label}
        </span>
      </td>
      <td className="py-2.5 px-3 text-right font-bold text-slate-200">{stakeLabel}</td>
    </tr>
  );
};
