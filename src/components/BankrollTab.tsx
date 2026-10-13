import React, { memo, useMemo, useState } from "react";
import { BarChart, Bar, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Play } from "lucide-react";
import { confidenceHalfWidth, type SimulatedBet } from "../utils/monteCarlo";
import type { MonteCarloSummary } from "../types";
import { useMonteCarlo } from "../hooks/useMonteCarlo";

export interface SimulatedPortfolio {
  bets: SimulatedBet[];
  /** Vrai quand aucun pari n'est retenu : un portefeuille d'exemple est simulé. */
  isExample: boolean;
}

interface BankrollTabProps {
  bankrollTotal: number;
  setBankrollTotal: (val: number) => void;
  fractionalKellyC: number;
  setFractionalKellyC: (val: number) => void;
  portfolio: SimulatedPortfolio;
}

const NUM_SIMULATIONS = 10000;
const TOOLTIP_STYLE = { backgroundColor: "#0f172a", borderColor: "#334155", fontSize: "11px" };

export const BankrollTab: React.FC<BankrollTabProps> = ({
  bankrollTotal,
  setBankrollTotal,
  fractionalKellyC,
  setFractionalKellyC,
  portfolio,
}) => {
  const [numSteps, setNumSteps] = useState(50);
  const [seed, setSeed] = useState(1);

  // Simulation de Monte-Carlo (10 000 tirages) dans un Web Worker, résultats reproductibles par graine.
  const { result: mc, running } = useMonteCarlo({
    bankroll: bankrollTotal,
    bets: portfolio.bets,
    numSimulations: NUM_SIMULATIONS,
    numSteps,
    seed,
  });

  const chartTrajectoryData = useMemo(() => {
    if (!mc) return [];
    const steps = mc.percentileMedianPath.length;
    return Array.from({ length: steps }, (_, t) => {
      const point: Record<string, number> = {
        step: t,
        median: Math.round(mc.percentileMedianPath[t]),
        p5: Math.round(mc.percentileP5Path[t]),
        p95: Math.round(mc.percentileP95Path[t]),
      };
      for (let s = 0; s < 5; s++) point[`traj_${s}`] = Math.round(mc.trajectoriesSample[s]?.[t] ?? bankrollTotal);
      return point;
    });
  }, [mc, bankrollTotal]);

  const medianReturnPct = mc ? ((mc.medianFinal - bankrollTotal) / bankrollTotal) * 100 : 0;
  const p5ReturnPct = mc ? ((mc.p5VaR95 - bankrollTotal) / bankrollTotal) * 100 : 0;
  const ci = (pct: number) => `± ${confidenceHalfWidth(pct, mc?.numSimulations ?? NUM_SIMULATIONS).toFixed(1)} pt`;

  return (
    <div className="space-y-6">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
              <span>📊</span> Gestion de Bankroll & Simulation de Monte-Carlo
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {NUM_SIMULATIONS.toLocaleString("fr-FR")} trajectoires simulées en FCFA sous Kelly fractionnel
              (c = {fractionalKellyC.toFixed(2)}), graine n°{seed}.
            </p>
          </div>

          <button
            onClick={() => setSeed((prev) => prev + 1)}
            className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            Relancer avec une nouvelle graine
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4 pt-4 border-t border-slate-800 text-xs">
          <div className="space-y-1.5">
            <label className="font-semibold text-slate-300 flex items-center justify-between">
              <span>Capital Total Disponible (FCFA)</span>
              <span className="text-emerald-400 font-mono font-bold">{bankrollTotal.toLocaleString("fr-FR")} FCFA</span>
            </label>
            <div className="flex gap-1.5 flex-wrap">
              {[100000, 250000, 500000, 1000000, 5000000].map((val) => (
                <button
                  key={val}
                  onClick={() => setBankrollTotal(val)}
                  className={`px-2 py-1 rounded text-[11px] font-mono font-semibold transition ${
                    bankrollTotal === val ? "bg-emerald-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                  }`}
                >
                  {val >= 1000000 ? `${val / 1000000}M` : `${val / 1000}k`}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="font-semibold text-slate-300 flex items-center justify-between">
              <span>Fractional Kelly (c) :</span>
              <span className="text-emerald-400 font-mono font-bold">
                {fractionalKellyC.toFixed(2)} ({(fractionalKellyC * 100).toFixed(0)}% de Kelly)
              </span>
            </label>
            <input
              type="range"
              min="0.05"
              max="1.00"
              step="0.05"
              value={fractionalKellyC}
              onChange={(e) => setFractionalKellyC(parseFloat(e.target.value))}
              className="w-full accent-emerald-500 cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-slate-500 font-mono">
              <span>0.10 (Ultra Prudent)</span>
              <span>0.25 (Quart de Kelly)</span>
              <span>1.00 (Full Kelly)</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="font-semibold text-slate-300 flex items-center justify-between">
              <span>Horizon de Paris Simulés :</span>
              <span className="text-slate-100 font-mono font-bold">{numSteps} paris</span>
            </label>
            <input
              type="range"
              min="10"
              max="150"
              step="10"
              value={numSteps}
              onChange={(e) => setNumSteps(parseInt(e.target.value))}
              className="w-full accent-emerald-500 cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-slate-500 font-mono">
              <span>10 paris</span>
              <span>50 paris</span>
              <span>150 paris</span>
            </div>
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-slate-800 text-[11px] text-slate-400 space-y-1">
          <div className="font-semibold text-slate-300">
            {portfolio.isExample
              ? "Portefeuille d'exemple : aucun pari n'est retenu dans l'onglet Football."
              : `Portefeuille simulé : les ${portfolio.bets.length} paris retenus aujourd'hui, rejoués en boucle.`}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {portfolio.bets.map((bet, i) => (
              <span key={`${i}-${bet.name}`} className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 font-mono">
                {bet.name} · p {(bet.prob * 100).toFixed(0)}% · @{bet.odds.toFixed(2)} · mise {bet.kellyStakePct.toFixed(2)}%
              </span>
            ))}
          </div>
        </div>
      </div>

      {!mc ? (
        <div className="h-[420px] rounded-xl bg-slate-900 border border-slate-800 animate-pulse flex items-center justify-center text-xs text-slate-500">
          Simulation en cours...
        </div>
      ) : (
        <>
          <div className={`grid grid-cols-2 lg:grid-cols-5 gap-4 transition-opacity ${running ? "opacity-60" : ""}`}>
            <Kpi label="Capital Médian Final" value={`${Math.round(mc.medianFinal).toLocaleString("fr-FR")} FCFA`} color="text-emerald-400">
              <span className={medianReturnPct >= 0 ? "text-emerald-400" : "text-red-400"}>
                {medianReturnPct >= 0 ? `+${medianReturnPct.toFixed(1)}%` : `${medianReturnPct.toFixed(1)}%`}
              </span>
            </Kpi>
            <Kpi label="Value at Risk (VaR 95%)" value={`${Math.round(mc.p5VaR95).toLocaleString("fr-FR")} FCFA`} color="text-amber-400">
              Pire 5% : {p5ReturnPct.toFixed(1)}%
            </Kpi>
            <Kpi label="Probabilité de Profit" value={`${mc.probProfit.toFixed(1)}%`} color="text-slate-100">
              {ci(mc.probProfit)} (IC 95 %)
            </Kpi>
            <Kpi
              label="Risque de Ruine (< 20 % en fin d'horizon)"
              value={`${mc.probRuin.toFixed(2)}%`}
              color={mc.probRuin > 1.0 ? "text-red-400" : "text-emerald-400"}
            >
              Drawdown 20 % atteint : {mc.probDrawdown20.toFixed(1)}%
            </Kpi>
            <Kpi label="Ratio Rendement / Risque" value={mc.returnToRisk.toFixed(2)} color="text-blue-400" wide>
              Moyenne / écart-type du rendement final
            </Kpi>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-xl p-4">
              <div className="mb-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                  Trajectoires Stochastiques de Bankroll ({mc.percentileMedianPath.length - 1} Paris)
                </h3>
                <p className="text-[11px] text-slate-400">
                  Échantillon de trajectoires avec percentiles 95 %, médiane et VaR 5 % à chaque pas.
                </p>
              </div>

              <TrajectoryChart data={chartTrajectoryData} />

              <div className="flex items-center justify-center gap-6 mt-2 text-[11px] font-medium text-slate-400">
                <span className="flex items-center gap-1.5"><span className="w-3 h-0.5 bg-emerald-500 inline-block" /> Médiane</span>
                <span className="flex items-center gap-1.5"><span className="w-3 h-0.5 bg-blue-400 inline-block border-dashed border-b" /> Percentile 95%</span>
                <span className="flex items-center gap-1.5"><span className="w-3 h-0.5 bg-red-500 inline-block border-dashed border-b" /> VaR 95% (Percentile 5%)</span>
              </div>
            </div>

            <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-xl p-4">
              <div className="mb-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                  Distribution du Capital Final ({mc.numSimulations.toLocaleString("fr-FR")} tirages)
                </h3>
                <p className="text-[11px] text-slate-400">Fréquence des capitaux terminaux en FCFA</p>
              </div>

              <HistogramChart data={mc.finalHistogram} />

              <div className="mt-2 text-center text-[11px] text-slate-400">
                Capital Initial repère : <span className="font-mono text-amber-400 font-bold">{bankrollTotal.toLocaleString("fr-FR")} FCFA</span>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

function Kpi({
  label, value, color, wide, children,
}: { label: string; value: string; color: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={`bg-slate-900 border border-slate-800 p-3.5 rounded-xl ${wide ? "col-span-2 lg:col-span-1" : ""}`}>
      <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold block">{label}</span>
      <div className={`text-lg font-mono font-bold mt-1 ${color}`}>{value}</div>
      <span className="text-[11px] font-mono text-slate-400 block">{children}</span>
    </div>
  );
}

/** Graphiques mémoïsés : glisser un curseur ne les redessine pas tant que la simulation n'a pas changé. */
const TrajectoryChart = memo(function TrajectoryChart({ data }: { data: Array<Record<string, number>> }) {
  return (
    <div className="h-[320px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 10, right: 10, left: 10, bottom: 5 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
          <XAxis dataKey="step" stroke="#64748b" fontSize={11} tickLine={false} />
          <YAxis stroke="#64748b" fontSize={11} tickLine={false} tickFormatter={(val) => `${(val / 1000).toFixed(0)}k`} />
          <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(val: unknown) => [`${Number(val).toLocaleString("fr-FR")} FCFA`]} />
          {[0, 1, 2, 3, 4].map((s) => (
            <Line key={s} type="monotone" dataKey={`traj_${s}`} stroke="#38bdf8" strokeWidth={1} dot={false} strokeOpacity={0.25} isAnimationActive={false} />
          ))}
          <Line type="monotone" dataKey="p95" stroke="#60a5fa" strokeWidth={2} strokeDasharray="4 4" dot={false} name="P95 (Optimiste)" isAnimationActive={false} />
          <Line type="monotone" dataKey="median" stroke="#10b981" strokeWidth={3} dot={false} name="Médiane (50%)" isAnimationActive={false} />
          <Line type="monotone" dataKey="p5" stroke="#ef4444" strokeWidth={2} strokeDasharray="4 4" dot={false} name="P5 (VaR 95%)" isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
});

const HistogramChart = memo(function HistogramChart({ data }: { data: MonteCarloSummary["finalHistogram"] }) {
  return (
    <div className="h-[320px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 10, left: 0, bottom: 5 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
          <XAxis dataKey="bin" stroke="#64748b" fontSize={10} tickLine={false} />
          <YAxis stroke="#64748b" fontSize={10} tickLine={false} />
          <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(val: unknown) => [`${val} simulations`, "Fréquence"]} />
          <Bar dataKey="count" fill="#6366f1" radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
});
