import React, { useState, useMemo } from "react";
import { runMonteCarlo, SimulatedBet } from "../utils/monteCarlo";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  BarChart,
  Bar,
  CartesianGrid
} from "recharts";
import {
  DollarSign,
  TrendingUp,
  AlertOctagon,
  Shield,
  Percent,
  Play,
  Activity
} from "lucide-react";

interface BankrollTabProps {
  bankrollTotal: number;
  setBankrollTotal: (val: number) => void;
  fractionalKellyC: number;
  setFractionalKellyC: (val: number) => void;
}

export const BankrollTab: React.FC<BankrollTabProps> = ({
  bankrollTotal,
  setBankrollTotal,
  fractionalKellyC,
  setFractionalKellyC
}) => {
  const [numSteps, setNumSteps] = useState(50);
  const [numSims, setNumSims] = useState(10000);
  const [randomSeed, setRandomSeed] = useState(1);

  // Portefeuille de paris stochastiques sous filtre strict
  const betsPortfolio: SimulatedBet[] = useMemo(
    () => [
      { name: "Pari Football A (Value Bet 1N2)", prob: 0.72, odds: 1.50, kellyStakePct: 3.8 * (fractionalKellyC / 0.25) },
      { name: "Pari Football B (Value Bet Over)", prob: 0.78, odds: 1.38, kellyStakePct: 5.2 * (fractionalKellyC / 0.25) },
      { name: "Pari PMUC Tiercé (Base Sécurisée)", prob: 0.70, odds: 1.62, kellyStakePct: 3.2 * (fractionalKellyC / 0.25) }
    ],
    [fractionalKellyC]
  );

  // Simulation Monte-Carlo (10 000 tirages)
  const mcResults = useMemo(() => {
    return runMonteCarlo(bankrollTotal, betsPortfolio, numSims, numSteps);
  }, [bankrollTotal, betsPortfolio, numSims, numSteps, randomSeed]);

  // Données pour le graphique des trajectoires pas à pas
  const chartTrajectoryData = useMemo(() => {
    const data: any[] = [];
    for (let t = 0; t <= numSteps; t++) {
      const point: any = {
        step: t,
        median: Math.round(mcResults.percentileMedianPath[t]),
        p5: Math.round(mcResults.percentileP5Path[t]),
        p95: Math.round(mcResults.percentileP95Path[t])
      };
      // Échantillon de 5 trajectoires individuelles
      for (let s = 0; s < 5; s++) {
        point[`traj_${s}`] = Math.round(mcResults.trajectoriesSample[s]?.[t] || bankrollTotal);
      }
      data.push(point);
    }
    return data;
  }, [mcResults, numSteps, bankrollTotal]);

  const medianReturnPct = ((mcResults.medianFinal - bankrollTotal) / bankrollTotal) * 100;
  const p5ReturnPct = ((mcResults.p5VaR95 - bankrollTotal) / bankrollTotal) * 100;

  return (
    <div className="space-y-6">
      {/* Contrôles de Trésorerie & Kelly */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
              <span>📊</span> Gestion de Bankroll & Simulation de Monte-Carlo
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              10 000 trajectoires stochastiques simulées en FCFA sous Critère de Kelly Fractionnel (c = {fractionalKellyC.toFixed(2)}).
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setRandomSeed((prev) => prev + 1)}
              className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Relancer 10 000 Tirages
            </button>
          </div>
        </div>

        {/* Sliders et Inputs */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4 pt-4 border-t border-slate-800 text-xs">
          {/* Capital en FCFA */}
          <div className="space-y-1.5">
            <label className="font-semibold text-slate-300 flex items-center justify-between">
              <span>Capital Total Disponible (FCFA)</span>
              <span className="text-emerald-400 font-mono font-bold">
                {bankrollTotal.toLocaleString("fr-FR")} FCFA
              </span>
            </label>
            <div className="flex gap-1.5 flex-wrap">
              {[100000, 250000, 500000, 1000000, 5000000].map((val) => (
                <button
                  key={val}
                  onClick={() => setBankrollTotal(val)}
                  className={`px-2 py-1 rounded text-[11px] font-mono font-semibold transition ${
                    bankrollTotal === val
                      ? "bg-emerald-600 text-white"
                      : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                  }`}
                >
                  {val >= 1000000 ? `${val / 1000000}M` : `${val / 1000}k`}
                </button>
              ))}
            </div>
          </div>

          {/* Coefficient Kelly */}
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

          {/* Nombre de paris dans l'horizon de simulation */}
          <div className="space-y-1.5">
            <label className="font-semibold text-slate-300 flex items-center justify-between">
              <span>Horizon de Paris Similés :</span>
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
      </div>

      {/* Cartes KPIs Stochastiques */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {/* Capital Médian */}
        <div className="bg-slate-900 border border-slate-800 p-3.5 rounded-xl">
          <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold block">
            Capital Médian Final
          </span>
          <div className="text-lg font-mono font-bold text-emerald-400 mt-1">
            {Math.round(mcResults.medianFinal).toLocaleString("fr-FR")} FCFA
          </div>
          <span className={`text-[11px] font-mono block ${medianReturnPct >= 0 ? "text-emerald-400" : "text-red-400"}`}>
            {medianReturnPct >= 0 ? `+${medianReturnPct.toFixed(1)}%` : `${medianReturnPct.toFixed(1)}%`}
          </span>
        </div>

        {/* VaR 95% */}
        <div className="bg-slate-900 border border-slate-800 p-3.5 rounded-xl">
          <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold block">
            Value at Risk (VaR 95%)
          </span>
          <div className="text-lg font-mono font-bold text-amber-400 mt-1">
            {Math.round(mcResults.p5VaR95).toLocaleString("fr-FR")} FCFA
          </div>
          <span className="text-[11px] font-mono text-slate-400 block">
            Pire 5% : {p5ReturnPct.toFixed(1)}%
          </span>
        </div>

        {/* Probabilité de Profit */}
        <div className="bg-slate-900 border border-slate-800 p-3.5 rounded-xl">
          <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold block">
            Probabilité de Profit
          </span>
          <div className="text-lg font-mono font-bold text-slate-100 mt-1">
            {mcResults.probProfit.toFixed(1)}%
          </div>
          <span className="text-[11px] font-mono text-emerald-400 block">
            Capital Final &gt; Initial
          </span>
        </div>

        {/* Risque de Ruine */}
        <div className="bg-slate-900 border border-slate-800 p-3.5 rounded-xl">
          <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold block">
            Risque de Ruine (&lt;20%)
          </span>
          <div className={`text-lg font-mono font-bold mt-1 ${mcResults.probRuin > 1.0 ? "text-red-400" : "text-emerald-400"}`}>
            {mcResults.probRuin.toFixed(2)}%
          </div>
          <span className="text-[11px] font-mono text-slate-400 block">
            Protection Kelly active
          </span>
        </div>

        {/* Sharpe Ratio */}
        <div className="bg-slate-900 border border-slate-800 p-3.5 rounded-xl col-span-2 lg:col-span-1">
          <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold block">
            Sharpe Ratio Estimé
          </span>
          <div className="text-lg font-mono font-bold text-blue-400 mt-1">
            {mcResults.sharpeRatio.toFixed(2)}
          </div>
          <span className="text-[11px] font-mono text-slate-400 block">
            Rendement / Volatilité
          </span>
        </div>
      </div>

      {/* Graphiques Stochastiques */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Fan Chart des Trajectoires */}
        <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                Trajectoires Stochastiques de Bankroll ({numSteps} Paris)
              </h3>
              <p className="text-[11px] text-slate-400">
                Échantillon aléatoire avec courbes Percentile 95%, Médiane (50%) et VaR (5%).
              </p>
            </div>
          </div>

          <div className="h-[320px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartTrajectoryData} margin={{ top: 10, right: 10, left: 10, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="step" stroke="#64748b" fontSize={11} tickLine={false} />
                <YAxis
                  stroke="#64748b"
                  fontSize={11}
                  tickLine={false}
                  tickFormatter={(val) => `${(val / 1000).toFixed(0)}k`}
                />
                <Tooltip
                  contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", fontSize: "11px" }}
                  formatter={(val: any) => [`${Number(val).toLocaleString("fr-FR")} FCFA`]}
                />
                {/* 5 Trajectoires individuelles d'échantillon */}
                <Line type="monotone" dataKey="traj_0" stroke="#38bdf8" strokeWidth={1} dot={false} strokeOpacity={0.25} />
                <Line type="monotone" dataKey="traj_1" stroke="#38bdf8" strokeWidth={1} dot={false} strokeOpacity={0.25} />
                <Line type="monotone" dataKey="traj_2" stroke="#38bdf8" strokeWidth={1} dot={false} strokeOpacity={0.25} />
                <Line type="monotone" dataKey="traj_3" stroke="#38bdf8" strokeWidth={1} dot={false} strokeOpacity={0.25} />
                <Line type="monotone" dataKey="traj_4" stroke="#38bdf8" strokeWidth={1} dot={false} strokeOpacity={0.25} />

                {/* Médiane, P95, P5 */}
                <Line type="monotone" dataKey="p95" stroke="#60a5fa" strokeWidth={2} strokeDasharray="4 4" dot={false} name="P95 (Optimiste)" />
                <Line type="monotone" dataKey="median" stroke="#10b981" strokeWidth={3} dot={false} name="Médiane (50%)" />
                <Line type="monotone" dataKey="p5" stroke="#ef4444" strokeWidth={2} strokeDasharray="4 4" dot={false} name="P5 (VaR 95%)" />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="flex items-center justify-center gap-6 mt-2 text-[11px] font-medium text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-emerald-500 inline-block" /> Médiane
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-blue-400 inline-block border-dashed border-b" /> Percentile 95%
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-red-500 inline-block border-dashed border-b" /> VaR 95% (Percentile 5%)
            </span>
          </div>
        </div>

        {/* Histogramme de Distribution Finale */}
        <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                Distribution du Capital Final (10 000 tirages)
              </h3>
              <p className="text-[11px] text-slate-400">
                Fréquence des capitaux terminaux en FCFA
              </p>
            </div>
          </div>

          <div className="h-[320px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={mcResults.finalHistogram} margin={{ top: 10, right: 10, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="bin" stroke="#64748b" fontSize={10} tickLine={false} />
                <YAxis stroke="#64748b" fontSize={10} tickLine={false} />
                <Tooltip
                  contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", fontSize: "11px" }}
                  formatter={(val: any) => [`${val} simulations`, "Fréquence"]}
                />
                <Bar dataKey="count" fill="#6366f1" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-2 text-center text-[11px] text-slate-400">
            Capital Initial repère : <span className="font-mono text-amber-400 font-bold">{bankrollTotal.toLocaleString("fr-FR")} FCFA</span>
          </div>
        </div>
      </div>
    </div>
  );
};
