import React, { useEffect, useState } from "react";
import { ShieldCheck, Activity, Download, Terminal, Cpu, Database } from "lucide-react";

interface HeaderProps {
  bankrollTotal: number;
  activeTab: string;
  setActiveTab: (tab: string) => void;
}

export const Header: React.FC<HeaderProps> = ({ bankrollTotal, activeTab, setActiveTab }) => {
  const [serverStatus, setServerStatus] = useState<{ status: string; hasGeminiKey: boolean } | null>(null);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((data) => setServerStatus(data))
      .catch(() => setServerStatus(null));
  }, []);

  return (
    <header className="border-b border-slate-800 bg-slate-950/80 backdrop-blur sticky top-0 z-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        {/* Logo & Brand */}
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shadow-inner">
            <Cpu className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold text-slate-100 tracking-tight flex items-center gap-1.5">
                QuantBet <span className="text-emerald-400 font-mono text-sm px-1.5 py-0.5 rounded bg-emerald-950/80 border border-emerald-800/60">STOCHASTIC ENGINE</span>
              </h1>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-medium border border-slate-700 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Dixon-Coles & Henery
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Modélisation stochastique, arbitrage financier & Kelly Fractionnel
            </p>
          </div>
        </div>

        {/* Global Bankroll & Server Stats */}
        <div className="flex items-center gap-3 flex-wrap">
          <div className="bg-slate-900 border border-slate-800 px-3 py-1.5 rounded-lg flex items-center gap-2 text-xs">
            <Database className="w-3.5 h-3.5 text-slate-400" />
            <span className="text-slate-400">Trésorerie Active :</span>
            <span className="font-mono font-bold text-emerald-400">
              {bankrollTotal.toLocaleString("fr-FR")} FCFA
            </span>
          </div>

          <div className="bg-slate-900 border border-slate-800 px-3 py-1.5 rounded-lg flex items-center gap-2 text-xs">
            <Activity className="w-3.5 h-3.5 text-emerald-400" />
            <span className="text-slate-300">
              API Vision : {serverStatus?.hasGeminiKey ? "Gemini Actif" : "Mode Autonome"}
            </span>
          </div>

          <a
            href="/api/download/app.py"
            download="app.py"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700/80 hover:bg-emerald-600 text-slate-100 text-xs font-semibold transition border border-emerald-600 shadow-sm"
            title="Télécharger l'exécutable Python Streamlit"
          >
            <Download className="w-3.5 h-3.5" />
            <span>app.py (Streamlit)</span>
          </a>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 flex gap-2 border-t border-slate-900 pt-1">
        <button
          onClick={() => setActiveTab("football")}
          className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition flex items-center gap-2 ${
            activeTab === "football"
              ? "border-emerald-500 text-emerald-400 bg-emerald-950/20"
              : "border-transparent text-slate-400 hover:text-slate-200 hover:border-slate-700"
          }`}
        >
          <span className="text-sm">⚽</span>
          Football (Poisson & Dixon-Coles 8x8)
        </button>

        <button
          onClick={() => setActiveTab("pmuc")}
          className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition flex items-center gap-2 ${
            activeTab === "pmuc"
              ? "border-emerald-500 text-emerald-400 bg-emerald-950/20"
              : "border-transparent text-slate-400 hover:text-slate-200 hover:border-slate-700"
          }`}
        >
          <span className="text-sm">🏇</span>
          PMUC Hippisme (Plackett-Luce & Henery)
        </button>

        <button
          onClick={() => setActiveTab("bankroll")}
          className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition flex items-center gap-2 ${
            activeTab === "bankroll"
              ? "border-emerald-500 text-emerald-400 bg-emerald-950/20"
              : "border-transparent text-slate-400 hover:text-slate-200 hover:border-slate-700"
          }`}
        >
          <span className="text-sm">📊</span>
          Bankroll (FCFA) & Monte-Carlo (10k)
        </button>

        <button
          onClick={() => setActiveTab("code")}
          className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition flex items-center gap-2 ${
            activeTab === "code"
              ? "border-emerald-500 text-emerald-400 bg-emerald-950/20"
              : "border-transparent text-slate-400 hover:text-slate-200 hover:border-slate-700"
          }`}
        >
          <Terminal className="w-3.5 h-3.5" />
          Code Streamlit & C++ Engine
        </button>
      </div>
    </header>
  );
};
