import React, { Suspense, lazy, useMemo, useState } from "react";
import { Header } from "./components/Header";
import { FootballTab } from "./components/FootballTab";
import { useFootballSync } from "./hooks/useFootballSync";
import { useFootballAnalysis } from "./hooks/useFootballAnalysis";
import { EXAMPLE_PORTFOLIO, type SimulatedBet } from "./utils/monteCarlo";
import type { SimulatedPortfolio } from "./components/BankrollTab";

// Onglets secondaires chargés à la demande : ils sortent du bundle initial.
const PMUCTab = lazy(() => import("./components/PMUCTab").then((m) => ({ default: m.PMUCTab })));
const BankrollTab = lazy(() => import("./components/BankrollTab").then((m) => ({ default: m.BankrollTab })));
const CodeExportTab = lazy(() => import("./components/CodeExportTab").then((m) => ({ default: m.CodeExportTab })));

export default function App() {
  const [activeTab, setActiveTab] = useState<string>("football");
  const [bankrollTotal, setBankrollTotal] = useState<number>(10000); // 10 000 FCFA par défaut
  const [fractionalKellyC, setFractionalKellyC] = useState<number>(0.25); // Quart de Kelly

  // Données et analyse portées ici : changer d'onglet ne perd plus la synchronisation.
  const sync = useFootballSync();
  const analysis = useFootballAnalysis(sync.matches, bankrollTotal, fractionalKellyC);

  // Le risque simulé est celui des paris réellement retenus, à défaut un exemple signalé comme tel.
  const portfolio = useMemo<SimulatedPortfolio>(() => {
    const bets: SimulatedBet[] = [];
    for (const evaluation of analysis.evaluations) {
      if (evaluation.status === "retenu" && evaluation.best && evaluation.stake > 0) {
        bets.push({
          name: `${evaluation.best.label} (${evaluation.best.matchLabel})`,
          prob: evaluation.best.prob,
          odds: evaluation.best.odds,
          kellyStakePct: evaluation.kellyFraction * 100,
        });
      }
    }
    for (const ticket of analysis.tickets) {
      if (ticket.playable) {
        bets.push({ name: ticket.title, prob: ticket.jointProb, odds: ticket.cumOdds, kellyStakePct: ticket.kellyFraction * 100 });
      }
    }
    if (bets.length > 0) return { bets, isExample: false };
    return {
      bets: EXAMPLE_PORTFOLIO.map((bet) => ({ ...bet, kellyStakePct: bet.kellyStakePct * (fractionalKellyC / 0.25) })),
      isExample: true,
    };
  }, [analysis, fractionalKellyC]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-emerald-500 selection:text-slate-950">
      <Header bankrollTotal={bankrollTotal} activeTab={activeTab} setActiveTab={setActiveTab} />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        {activeTab === "football" && (
          <FootballTab
            sync={sync}
            analysis={analysis}
            bankrollTotal={bankrollTotal}
            setBankrollTotal={setBankrollTotal}
          />
        )}

        <Suspense fallback={<div className="h-64 rounded-xl bg-slate-900 border border-slate-800 animate-pulse" />}>
          {activeTab === "pmuc" && <PMUCTab bankrollTotal={bankrollTotal} />}

          {activeTab === "bankroll" && (
            <BankrollTab
              bankrollTotal={bankrollTotal}
              setBankrollTotal={setBankrollTotal}
              fractionalKellyC={fractionalKellyC}
              setFractionalKellyC={setFractionalKellyC}
              portfolio={portfolio}
            />
          )}

          {activeTab === "code" && <CodeExportTab />}
        </Suspense>
      </main>

      <footer className="border-t border-slate-900 bg-slate-950 py-4 text-xs text-slate-500">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
            <span>QuantBet Stochastic Engine v2.5 • Modélisation Bivariée & Ordinale</span>
          </div>
          <div className="flex items-center gap-4 text-[11px]">
            <span>Dixon-Coles par maximum de vraisemblance</span>
            <span>Plackett-Luce & Henery</span>
            <span>Fractional Kelly c={fractionalKellyC.toFixed(2)}</span>
            <span>Monte-Carlo 10k</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
