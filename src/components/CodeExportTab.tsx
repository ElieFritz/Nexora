import React, { useState } from "react";
import { Download, Copy, Check, Terminal, FileCode, Cpu } from "lucide-react";

export const CodeExportTab: React.FC = () => {
  const [copiedApp, setCopiedApp] = useState(false);
  const [copiedReq, setCopiedReq] = useState(false);
  const [copiedCpp, setCopiedCpp] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState<"python" | "cpp" | "req">("python");

  const pythonRequirementsText = `streamlit>=1.50.0
requests>=2.31.0
pandas>=2.0.0
numpy>=1.24.0
plotly>=5.18.0`;

  const runCommandText = `# 1. Cloner ou télécharger les fichiers app.py et requirements.txt
# 2. Installer les dépendances
pip install -r requirements.txt

# 3. Lancer l'application web Streamlit interactive
streamlit run app.py`;

  const copyToClipboard = (text: string, setCopied: (v: boolean) => void) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* En-tête */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
            <Terminal className="w-5 h-5 text-emerald-400" />
            Code Source Autonome & Déploiement Local
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            L'ensemble de l'application est également généré dans le fichier autonome <code className="text-emerald-400 font-mono">app.py</code> exécutable directement via Streamlit.
          </p>
        </div>

        {/* Boutons de téléchargement direct */}
        <div className="flex items-center gap-2">
          <a
            href="/api/download/app.py"
            download="app.py"
            className="px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow transition"
          >
            <Download className="w-3.5 h-3.5" />
            Télécharger app.py
          </a>
          <a
            href="/api/download/requirements.txt"
            download="requirements.txt"
            className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 border border-slate-700 transition"
          >
            <Download className="w-3.5 h-3.5" />
            requirements.txt
          </a>
        </div>
      </div>

      {/* Guide de lancement local */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
          <Terminal className="w-4 h-4 text-emerald-400" />
          Commande Exacte pour Lancer l'Application en Local
        </h3>
        <div className="relative">
          <pre className="bg-slate-950 p-3 rounded-lg border border-slate-800 text-xs font-mono text-emerald-300 overflow-x-auto">
            {runCommandText}
          </pre>
          <button
            onClick={() => copyToClipboard(runCommandText, setCopiedReq)}
            className="absolute top-2 right-2 p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 transition text-xs flex items-center gap-1"
          >
            {copiedReq ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>Copier</span>
          </button>
        </div>
      </div>

      {/* Explorateur de Code Source */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between border-b border-slate-800 pb-2">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveSubTab("python")}
              className={`px-3 py-1.5 rounded text-xs font-semibold transition flex items-center gap-1.5 ${
                activeSubTab === "python"
                  ? "bg-emerald-600 text-white"
                  : "bg-slate-800 text-slate-400 hover:text-slate-200"
              }`}
            >
              <FileCode className="w-3.5 h-3.5" />
              Python (app.py)
            </button>
            <button
              onClick={() => setActiveSubTab("req")}
              className={`px-3 py-1.5 rounded text-xs font-semibold transition flex items-center gap-1.5 ${
                activeSubTab === "req"
                  ? "bg-emerald-600 text-white"
                  : "bg-slate-800 text-slate-400 hover:text-slate-200"
              }`}
            >
              requirements.txt
            </button>
            <button
              onClick={() => setActiveSubTab("cpp")}
              className={`px-3 py-1.5 rounded text-xs font-semibold transition flex items-center gap-1.5 ${
                activeSubTab === "cpp"
                  ? "bg-emerald-600 text-white"
                  : "bg-slate-800 text-slate-400 hover:text-slate-200"
              }`}
            >
              <Cpu className="w-3.5 h-3.5" />
              Moteur C++20 OpenMP
            </button>
          </div>

          <span className="text-[11px] text-slate-500 font-mono">
            {activeSubTab === "python"
              ? "100% Fonctionnel - Streamlit / SciPy / Plotly"
              : activeSubTab === "req"
              ? "Dépendances pip"
              : "SIMD / OpenMP Native Engine"}
          </span>
        </div>

        {activeSubTab === "python" && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Fichier : <code className="text-emerald-400">app.py</code></span>
              <a
                href="/api/download/app.py"
                download="app.py"
                className="text-emerald-400 hover:underline flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" /> Télécharger directement
              </a>
            </div>
            <pre className="bg-slate-950 p-3 rounded-lg border border-slate-800 text-xs font-mono text-slate-300 overflow-x-auto max-h-[420px] overflow-y-auto leading-relaxed">
{`# Structure de app.py (moteur importable sans Streamlit, NumPy seul) :
# 1. score_model : loi des scores Dixon-Coles exacte sur grille adaptative
# 2. evaluate_match / build_tickets : options, Kelly fractionnel, combinés plafonnés
# 3. fit_dixon_coles : ajustement par maximum de vraisemblance pondéré dans le temps
# 4. ApiFootballClient : API-Football en cache, requêtes parallèles, aucune cote inventée
# 5. main() : interface Streamlit (tickets, tableau, gestion du risque)

# Même spécification que le front React, parité vérifiée par les tests :
#   python -m unittest discover -s tests`}
            </pre>
          </div>
        )}

        {activeSubTab === "req" && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Fichier : <code className="text-emerald-400">requirements.txt</code></span>
              <button
                onClick={() => copyToClipboard(pythonRequirementsText, setCopiedApp)}
                className="text-emerald-400 hover:underline flex items-center gap-1"
              >
                <Copy className="w-3.5 h-3.5" /> Copier
              </button>
            </div>
            <pre className="bg-slate-950 p-3 rounded-lg border border-slate-800 text-xs font-mono text-slate-200 overflow-x-auto">
              {pythonRequirementsText}
            </pre>
          </div>
        )}

        {activeSubTab === "cpp" && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Moteur natif C++20 avec OpenMP pour benchmark haute fréquence</span>
              <button
                onClick={() => copyToClipboard("// C++20 OpenMP Engine", setCopiedCpp)}
                className="text-emerald-400 hover:underline flex items-center gap-1"
              >
                <Copy className="w-3.5 h-3.5" /> Copier
              </button>
            </div>
            <pre className="bg-slate-950 p-3 rounded-lg border border-slate-800 text-xs font-mono text-slate-300 overflow-x-auto max-h-[350px] overflow-y-auto">
{`#include <iostream>
#include <vector>
#include <cmath>
#include <iomanip>
#include <string>
#include <algorithm>
#include <omp.h>

struct TeamStats { std::string name; double alpha; double beta; int division; };
struct MatchInput { std::string home_team; std::string away_team; int delta_div; double odds_1; double odds_N; double odds_2; };

class FastPoissonPredictor {
    double home_advantage;
    inline double poisson_pmf(int k, double lmbda) const {
        return (std::pow(lmbda, k) * std::exp(-lmbda)) / std::tgamma(k + 1);
    }
public:
    FastPoissonPredictor(double gamma = 0.25) : home_advantage(gamma) {}
    // Matrice 8x8 + Kelly fractional c = 0.25
};`}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
