import React from "react";
import { formatPct } from "../../lib/format";

interface ProbabilityBarProps {
  home: number;
  draw: number;
  away: number;
  homeTeam: string;
  awayTeam: string;
  /** « model » : estimation du modèle ; « market » : déduite des cotes, marge retirée. */
  source?: "model" | "market";
}

/**
 * Répartition 1 / N / 2 en barre empilée : domicile en bleu, nul en gris neutre,
 * extérieur en orange, séparés par un espace de 2 px. Les valeurs sont toujours écrites
 * à côté, en couleur de texte : l'identité ne repose jamais sur la couleur seule.
 */
export function ProbabilityBar({ home, draw, away, homeTeam, awayTeam, source = "model" }: ProbabilityBarProps) {
  const prefix = source === "market" ? "Chances selon les cotes du marché" : "Chances estimées";
  const items = [
    { key: "home", label: homeTeam, value: home, swatch: "bg-series-1" },
    { key: "draw", label: "Match nul", value: draw, swatch: "bg-neutral-mark" },
    { key: "away", label: awayTeam, value: away, swatch: "bg-series-2" },
  ];
  return (
    <div>
      <div
        className="flex h-2.5 w-full gap-0.5"
        role="img"
        aria-label={`${prefix} : ${homeTeam} ${formatPct(home, 0)}, match nul ${formatPct(draw, 0)}, ${awayTeam} ${formatPct(away, 0)}`}
      >
        {items.map((item, i) => (
          <div
            key={item.key}
            className={`${item.swatch} h-full ${i === 0 ? "rounded-l-[4px]" : ""} ${i === items.length - 1 ? "rounded-r-[4px]" : ""}`}
            style={{ width: `${item.value * 100}%` }}
          />
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-hidden="true">
        {items.map((item) => (
          <li key={item.key} className="flex items-center gap-1.5">
            <span className={`h-2 w-2 shrink-0 rounded-full ${item.swatch}`} />
            <span className="text-ink-2">{item.label}</span>
            <span className="tabular font-semibold text-ink">{formatPct(item.value, 0)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
