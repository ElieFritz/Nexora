import React, { Suspense, lazy, memo, useMemo } from "react";
import type { Ticket } from "../../utils/betting";

// Recharts n'est chargé qu'à l'affichage des graphiques, hors du bundle initial.
const RiskCharts = lazy(() => import("./RiskCharts"));

export interface PieSlice {
  name: string;
  value: number;
  color: string;
}

export interface BarPoint {
  name: string;
  mise: number;
  gainNet: number;
}

interface RiskDashboardProps {
  tickets: Ticket[];
  bankrollTotal: number;
}

export const RiskDashboard = memo(function RiskDashboard({ tickets, bankrollTotal }: RiskDashboardProps) {
  const playable = useMemo(() => tickets.filter((t) => t.playable), [tickets]);
  const totalStaked = playable.reduce((sum, t) => sum + t.stake, 0);
  const reservedCash = Math.max(0, bankrollTotal - totalStaked);
  const exposure = bankrollTotal > 0 ? (totalStaked / bankrollTotal) * 100 : 0;
  const meanEv = playable.length > 0 ? playable.reduce((a, t) => a + t.evGlobal, 0) / playable.length : 0;

  const pieData = useMemo<PieSlice[]>(
    () => [
      { name: "Réserve Sécurisée (Cash Libre)", value: reservedCash, color: "#1e293b" },
      ...playable.map((t, i) => ({
        name: `Ticket #${t.id} (${t.title.split("(")[1]?.replace(")", "") || ""})`,
        value: t.stake,
        color: i === 0 ? "#10b981" : "#38bdf8",
      })),
    ],
    [playable, reservedCash],
  );
  const barData = useMemo<BarPoint[]>(
    () => playable.map((t) => ({ name: `Ticket #${t.id}`, mise: t.stake, gainNet: Math.round(t.potentialWin - t.stake) })),
    [playable],
  );

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-lg space-y-4">
      <div className="flex items-center justify-between border-b border-slate-800 pb-2">
        <div className="flex items-center gap-2">
          <div className="w-2.5 h-2.5 rounded-full bg-amber-400" />
          <h3 className="text-sm font-bold text-slate-100 uppercase tracking-wider">
            Section 3 : Dashboard de Gestion du Risque
          </h3>
        </div>
        <span className="text-xs text-slate-400 font-mono">Exposition globale du capital : {exposure.toFixed(1)}%</span>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Kpi label="Capital Total" value={`${bankrollTotal.toLocaleString("fr-FR")} FCFA`} hint="100% de la trésorerie" color="text-slate-100" />
        <Kpi
          label="Total Mises Engagées"
          value={`${totalStaked.toLocaleString("fr-FR")} FCFA`}
          hint={`${exposure.toFixed(1)}% du capital total`}
          color="text-amber-400"
        />
        <Kpi label="Réserve de Sécurité (Cash)" value={`${reservedCash.toLocaleString("fr-FR")} FCFA`} hint="Capital libre non exposé" color="text-emerald-400" />
        <Kpi
          label="Espérance Moyenne"
          value={playable.length > 0 ? `+${(meanEv * 100).toFixed(1)}%` : "0.0%"}
          hint="Sur les coupons jouables"
          color="text-sky-400"
        />
      </div>

      <Suspense fallback={<div className="h-[260px] rounded-xl bg-slate-950 border border-slate-800 animate-pulse" />}>
        <RiskCharts pieData={pieData} barData={barData} />
      </Suspense>
    </div>
  );
});

function Kpi({ label, value, hint, color }: { label: string; value: string; hint: string; color: string }) {
  return (
    <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
      <span className="text-[10px] text-slate-400 block uppercase font-semibold">{label}</span>
      <div className={`text-base font-mono font-bold mt-0.5 ${color}`}>{value}</div>
      <span className="text-[10px] text-slate-500">{hint}</span>
    </div>
  );
}
