import React, { memo } from "react";
import { Layers } from "lucide-react";
import type { MatchEvaluation } from "../../utils/betting";
import { DISPLAY_GRID } from "../../utils/poisson";

interface MatrixInspectorProps {
  evaluations: MatchEvaluation[];
  open: boolean;
  onToggle: () => void;
  selectedIndex: number;
  onSelect: (index: number) => void;
}

const AXIS = Array.from({ length: DISPLAY_GRID }, (_, i) => i);

export const MatrixInspector = memo(function MatrixInspector({
  evaluations, open, onToggle, selectedIndex, onSelect,
}: MatrixInspectorProps) {
  const index = Math.min(selectedIndex, Math.max(0, evaluations.length - 1));
  const selected = evaluations[index];
  const model = selected?.model ?? null;

  return (
    <div className="border border-slate-800 rounded-xl overflow-hidden bg-slate-900/50">
      <button
        onClick={onToggle}
        className="w-full p-3.5 flex items-center justify-between text-xs font-bold text-slate-300 hover:text-slate-100 hover:bg-slate-800/40 transition"
      >
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-emerald-400" />
          <span>Matrice Stochastique Bivariée & Dépendance Dixon-Coles</span>
        </div>
        <span className="text-[11px] text-emerald-400">{open ? "Masquer ▲" : "Afficher l'Inspecteur ▼"}</span>
      </button>

      {open && selected && (
        <div className="p-4 border-t border-slate-800 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="text-xs text-slate-300">
              Match inspecté :{" "}
              <span className="font-bold text-emerald-400">
                {selected.match.homeTeam} vs {selected.match.awayTeam}
              </span>
              {model && (
                <span className="block text-[10px] text-slate-500 mt-0.5">
                  Calcul sur une grille {model.gridSize}×{model.gridSize}, masse hors grille {model.tailMass.toExponential(1)}.
                  Seul le coin {DISPLAY_GRID}×{DISPLAY_GRID} est affiché.
                </span>
              )}
            </div>
            <div className="flex gap-1.5 flex-wrap">
              {evaluations.map((e, idx) => (
                <button
                  key={`${e.match.fixtureId}-${idx}`}
                  onClick={() => onSelect(idx)}
                  className={`px-2 py-1 rounded text-[11px] transition ${
                    index === idx ? "bg-emerald-600 text-white font-bold" : "bg-slate-800 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {e.match.homeTeam.split(" ")[0]}
                </button>
              ))}
            </div>
          </div>

          {model ? (
            <div className="overflow-x-auto">
              <table className="text-center text-xs border-collapse mx-auto font-mono">
                <thead>
                  <tr>
                    <th className="p-1 text-slate-500 text-[10px]">Dom \ Ext</th>
                    {AXIS.map((y) => (
                      <th key={y} className="p-1.5 w-11 text-slate-400 font-semibold">{y}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {AXIS.map((x) => (
                    <tr key={x}>
                      <td className="p-1 text-slate-400 font-semibold">{x}</td>
                      {AXIS.map((y) => {
                        const prob = (model.displayMatrix[x]?.[y] ?? 0) * 100;
                        const opacity = Math.min(1, prob / 10);
                        return (
                          <td
                            key={y}
                            className={`p-1.5 border border-slate-800 text-[11px] ${x === y ? "ring-1 ring-amber-400/40" : ""}`}
                            style={{ backgroundColor: `rgba(16, 185, 129, ${opacity})`, color: opacity > 0.4 ? "#ffffff" : "#94a3b8" }}
                            title={`Score exact ${x}-${y} : ${prob.toFixed(2)}%`}
                          >
                            {prob.toFixed(1)}%
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-slate-400">{selected.match.modelSource}</p>
          )}
        </div>
      )}
    </div>
  );
});
