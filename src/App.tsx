import React, { useState } from "react";
import { Header } from "./components/Header";
import { FootballTab } from "./components/FootballTab";
import { PMUCTab } from "./components/PMUCTab";
import { BankrollTab } from "./components/BankrollTab";
import { CodeExportTab } from "./components/CodeExportTab";

export default function App() {
  const [activeTab, setActiveTab] = useState<string>("football");
  const [bankrollTotal, setBankrollTotal] = useState<number>(10000); // 10 000 FCFA par défaut
  const [fractionalKellyC, setFractionalKellyC] = useState<number>(0.25); // Quart de Kelly

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-emerald-500 selection:text-slate-950">
      {/* Navigation & Header */}
      <Header
        bankrollTotal={bankrollTotal}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
      />

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        {activeTab === "football" && (
          <FootballTab
            bankrollTotal={bankrollTotal}
            setBankrollTotal={setBankrollTotal}
            fractionalKellyC={fractionalKellyC}
          />
        )}

        {activeTab === "pmuc" && (
          <PMUCTab
            bankrollTotal={bankrollTotal}
          />
        )}

        {activeTab === "bankroll" && (
          <BankrollTab
            bankrollTotal={bankrollTotal}
            setBankrollTotal={setBankrollTotal}
            fractionalKellyC={fractionalKellyC}
            setFractionalKellyC={setFractionalKellyC}
          />
        )}

        {activeTab === "code" && (
          <CodeExportTab />
        )}
      </main>

      {/* Footer Institutionnel */}
      <footer className="border-t border-slate-900 bg-slate-950 py-4 text-xs text-slate-500">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
            <span>QuantBet Stochastic Engine v2.4 • Modélisation Bivariée & Ordinale</span>
          </div>
          <div className="flex items-center gap-4 text-[11px]">
            <span>Loi de Poisson & Dixon-Coles</span>
            <span>Plackett-Luce & Henery</span>
            <span>Fractional Kelly c=0.25</span>
            <span>Monte-Carlo 10k</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
