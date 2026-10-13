import React, { Suspense, lazy, useMemo } from "react";
import { FootballTab } from "./components/FootballTab";
import { AppFooter, AppHeader, BottomNav, TAB_IDS, type TabId } from "./components/layout/AppShell";
import type { SimulatedPortfolio } from "./components/BankrollTab";
import { useFootballSync } from "./hooks/useFootballSync";
import { useFootballAnalysis } from "./hooks/useFootballAnalysis";
import { useHashTab } from "./hooks/useHashTab";
import { usePersistentNumber } from "./hooks/usePersistentNumber";
import { useTheme } from "./hooks/useTheme";
import { betLabel } from "./lib/labels";
import { EXAMPLE_PORTFOLIO, type SimulatedBet } from "./utils/monteCarlo";

// Onglets secondaires chargés à la demande : Recharts n'est téléchargé que pour la bankroll.
const PMUCTab = lazy(() => import("./components/PMUCTab").then((m) => ({ default: m.PMUCTab })));
const BankrollTab = lazy(() => import("./components/BankrollTab").then((m) => ({ default: m.BankrollTab })));
const PythonTab = lazy(() => import("./components/PythonTab").then((m) => ({ default: m.PythonTab })));

const TICKET_NAMES = { securite: "Combiné sûr", valeur: "Combiné valeur" } as const;

export default function App() {
  const [tab, selectTab] = useHashTab<TabId>(TAB_IDS, "football");
  const { theme, toggle } = useTheme();
  const [bankrollTotal, setBankrollTotal] = usePersistentNumber("quantbet_bankroll", 10000, (v) => v >= 500);
  const [fractionalKellyC, setFractionalKellyC] = usePersistentNumber("quantbet_kelly_c", 0.25, (v) => v > 0 && v <= 1);

  // Données et analyse portées ici : changer d'onglet ne perd ni la synchronisation ni les calculs.
  const sync = useFootballSync();
  const analysis = useFootballAnalysis(sync.matches, bankrollTotal, fractionalKellyC);

  // Le risque simulé est celui des paris réellement conseillés ; à défaut, un exemple signalé comme tel.
  const portfolio = useMemo<SimulatedPortfolio>(() => {
    const bets: SimulatedBet[] = [];
    for (const evaluation of analysis.evaluations) {
      if (evaluation.status === "retenu" && evaluation.best && evaluation.stake > 0) {
        bets.push({
          name: betLabel(evaluation.best, evaluation.match),
          prob: evaluation.best.prob,
          odds: evaluation.best.odds,
          kellyStakePct: evaluation.kellyFraction * 100,
        });
      }
    }
    for (const ticket of analysis.tickets) {
      if (ticket.playable) {
        bets.push({
          name: TICKET_NAMES[ticket.kind],
          prob: ticket.jointProb,
          odds: ticket.cumOdds,
          kellyStakePct: ticket.kellyFraction * 100,
        });
      }
    }
    if (bets.length > 0) return { bets, isExample: false };
    return {
      bets: EXAMPLE_PORTFOLIO.map((bet) => ({ ...bet, kellyStakePct: bet.kellyStakePct * (fractionalKellyC / 0.25) })),
      isExample: true,
    };
  }, [analysis, fractionalKellyC]);

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <button
        type="button"
        onClick={() => document.getElementById("contenu")?.focus()}
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2"
      >
        Aller au contenu
      </button>

      <AppHeader
        activeTab={tab}
        onSelectTab={selectTab}
        bankroll={bankrollTotal}
        isLive={sync.sourceStatus.isLive}
        theme={theme}
        onToggleTheme={toggle}
      />

      <main id="contenu" tabIndex={-1} className="mx-auto max-w-6xl px-4 pb-8 pt-6 outline-none sm:px-6 sm:pt-8">
        {tab === "football" && (
          <FootballTab
            sync={sync}
            analysis={analysis}
            bankrollTotal={bankrollTotal}
            setBankrollTotal={setBankrollTotal}
            fractionalKellyC={fractionalKellyC}
            setFractionalKellyC={setFractionalKellyC}
          />
        )}
        <Suspense fallback={<div className="h-64 animate-pulse rounded-2xl bg-surface" />}>
          {tab === "pmu" && <PMUCTab />}
          {tab === "bankroll" && (
            <BankrollTab
              bankrollTotal={bankrollTotal}
              setBankrollTotal={setBankrollTotal}
              fractionalKellyC={fractionalKellyC}
              setFractionalKellyC={setFractionalKellyC}
              portfolio={portfolio}
            />
          )}
          {tab === "python" && <PythonTab />}
        </Suspense>
      </main>

      <AppFooter />
      <BottomNav activeTab={tab} onSelectTab={selectTab} />
    </div>
  );
}
