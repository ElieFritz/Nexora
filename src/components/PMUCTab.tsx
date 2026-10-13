import React, { useState, useMemo } from "react";
import type { HorseRunner } from "../types";
import { analyzePMUCHenery, HENERY_THETA, MAX_RUNNERS } from "../utils/pmuc";
import { Trophy, Plus, Trash2, Award, Zap, HelpCircle } from "lucide-react";

interface PMUCTabProps {
  bankrollTotal: number;
}

const DEFAULT_HORSES: HorseRunner[] = [
  { id: 1, num: 1, nom: "Idao de Tillard", cote: 2.40, redKm: 68.2, musique: "1a1a2a", jockey: "C. Duvaldestin" },
  { id: 2, num: 2, nom: "Hohneck", cote: 4.80, redKm: 69.1, musique: "3a1a4a", jockey: "G. Gelormini" },
  { id: 3, num: 3, nom: "Go On Boy", cote: 6.50, redKm: 68.8, musique: "2a2a1a", jockey: "R. Derieux" },
  { id: 4, num: 4, nom: "Hooker Berry", cote: 9.20, redKm: 70.0, musique: "4a5a2a", jockey: "N. Bazire" },
  { id: 5, num: 5, nom: "Ampia Mede SM", cote: 12.0, redKm: 70.4, musique: "5a3a4a", jockey: "F. Nivard" },
  { id: 6, num: 6, nom: "Emeraude de Bais", cote: 18.0, redKm: 71.2, musique: "6a4a7a", jockey: "F. Ouvrie" },
  { id: 7, num: 7, nom: "Hussard du Landret", cote: 25.0, redKm: 71.9, musique: "0a6a5a", jockey: "B. Robin" },
  { id: 8, num: 8, nom: "San Moteur", cote: 32.0, redKm: 72.5, musique: "7a0a6a", jockey: "B. Goop" }
];

export const PMUCTab: React.FC<PMUCTabProps> = ({ bankrollTotal }) => {
  const [horses, setHorses] = useState<HorseRunner[]>(DEFAULT_HORSES);
  const [newNom, setNewNom] = useState("");
  const [newCote, setNewCote] = useState(15.0);
  const [newRedKm, setNewRedKm] = useState(71.0);
  const [newMusique, setNewMusique] = useState("3a1a5a");

  // Analyse ordinale Plackett-Luce & Henery
  const analysis = useMemo(() => {
    return analyzePMUCHenery(horses);
  }, [horses]);

  const handleUpdateHorse = (id: number, field: keyof HorseRunner, val: any) => {
    setHorses((prev) =>
      prev.map((h) => (h.id === id ? { ...h, [field]: val } : h))
    );
  };

  const handleAddHorse = () => {
    if (!newNom.trim()) return;
    if (horses.length >= MAX_RUNNERS) {
      alert(`Le modèle exact est limité à ${MAX_RUNNERS} partants.`);
      return;
    }
    const nextNum = horses.length > 0 ? Math.max(...horses.map((h) => h.num)) + 1 : 1;
    const newH: HorseRunner = {
      id: Date.now(),
      num: nextNum,
      nom: newNom.trim(),
      cote: Number(newCote) || 10.0,
      redKm: Number(newRedKm) || 71.0,
      musique: newMusique.trim() || "1a"
    };
    setHorses([...horses, newH]);
    setNewNom("");
  };

  const handleRemoveHorse = (id: number) => {
    if (horses.length <= 4) {
      alert("Il faut au minimum 4 partants pour la modélisation hippique.");
      return;
    }
    setHorses(horses.filter((h) => h.id !== id));
  };

  return (
    <div className="space-y-6">
      {/* En-tête Théorique */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
            <span>🏇</span> Modèle PMUC : Plackett-Luce avec Correction de Henery
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Modélisation ordinale des probabilités d'arrivée de {horses.length} chevaux avec facteur de dégradation gaussien :{" "}
            <span className="font-mono text-emerald-400">
              θ = [{HENERY_THETA.join(", ")}]
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2 bg-slate-950 px-3 py-1.5 rounded-lg border border-slate-800 text-xs text-slate-300">
          <Zap className="w-4 h-4 text-amber-400" />
          <span>Formule : P(2e = j | 1er = i) ∝ s_j^{"θ_2"} / Σ s_k^{"θ_2"}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Liste et Éditeur des Partants */}
        <div className="lg:col-span-6 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
              Grille des Partants PMU ({horses.length} partants)
            </h3>
            <span className="text-[10px] text-slate-500 font-mono">Modifiable en direct</span>
          </div>

          <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 font-semibold text-[11px] sticky top-0 bg-slate-900 z-10">
                  <th className="py-2 px-2 w-10">N°</th>
                  <th className="py-2 px-2">Nom du Cheval</th>
                  <th className="py-2 px-2 w-20">Cote PMU</th>
                  <th className="py-2 px-2 w-24">Réd. Km (s)</th>
                  <th className="py-2 px-2 w-20">Musique</th>
                  <th className="py-2 px-2 w-10 text-center"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono">
                {horses.map((h) => (
                  <tr key={h.id} className="hover:bg-slate-800/40 transition">
                    <td className="py-2 px-2 font-bold text-slate-300">#{h.num}</td>
                    <td className="py-2 px-2 font-sans font-medium text-slate-100">
                      <input
                        type="text"
                        value={h.nom}
                        onChange={(e) => handleUpdateHorse(h.id, "nom", e.target.value)}
                        className="bg-transparent border-b border-transparent hover:border-slate-600 focus:border-emerald-500 outline-none w-full"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <input
                        type="number"
                        step="0.1"
                        value={h.cote}
                        onChange={(e) => handleUpdateHorse(h.id, "cote", parseFloat(e.target.value) || 1.05)}
                        className="bg-slate-950 border border-slate-800 rounded px-1.5 py-0.5 w-16 text-right text-emerald-400 font-bold"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <input
                        type="number"
                        step="0.1"
                        value={h.redKm}
                        onChange={(e) => handleUpdateHorse(h.id, "redKm", parseFloat(e.target.value) || 70)}
                        className="bg-slate-950 border border-slate-800 rounded px-1.5 py-0.5 w-16 text-right text-slate-200"
                        title="Réduction kilométrique en dixièmes de secondes (ex: 68.2)"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <input
                        type="text"
                        value={h.musique}
                        onChange={(e) => handleUpdateHorse(h.id, "musique", e.target.value)}
                        className="bg-slate-950 border border-slate-800 rounded px-1.5 py-0.5 w-16 text-center text-slate-300 uppercase text-[11px]"
                      />
                    </td>
                    <td className="py-2 px-2 text-center">
                      <button
                        onClick={() => handleRemoveHorse(h.id)}
                        className="text-slate-500 hover:text-red-400 p-1"
                        title="Supprimer ce partant"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Formulaire d'ajout rapide de cheval */}
          <div className="pt-3 border-t border-slate-800 flex items-center gap-2">
            <input
              type="text"
              placeholder="Nouveau cheval..."
              value={newNom}
              onChange={(e) => setNewNom(e.target.value)}
              className="bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100 flex-1 outline-none focus:border-emerald-500"
            />
            <input
              type="number"
              step="0.5"
              placeholder="Cote"
              value={newCote}
              onChange={(e) => setNewCote(parseFloat(e.target.value) || 1.1)}
              className="bg-slate-950 border border-slate-700 rounded px-2 py-1.5 text-xs text-slate-100 w-16 text-right"
              title="Cote PMU"
            />
            <button
              onClick={handleAddHorse}
              className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white rounded text-xs font-semibold flex items-center gap-1 transition"
            >
              <Plus className="w-3.5 h-3.5" />
              Ajouter
            </button>
          </div>
        </div>

        {/* Probabilités Marginales par Rang (Henery) */}
        <div className="lg:col-span-6 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
              Probabilités d'Arrivée par Rang (Ajustement Henery)
            </h3>
            <span className="text-[10px] text-emerald-400 font-mono">Top Placements</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 font-semibold text-[11px]">
                  <th className="py-2 px-2">Partant</th>
                  <th className="py-2 px-2 text-right">1er (Gagnant)</th>
                  <th className="py-2 px-2 text-right">2ème</th>
                  <th className="py-2 px-2 text-right">3ème</th>
                  <th className="py-2 px-2 text-right text-emerald-400">Top 3 (Placé)</th>
                  <th className="py-2 px-2 text-right text-blue-400">Top 5 (Quinté)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono">
                {horses.map((h, i) => {
                  const p1 = (analysis.marginalProbs[i]?.[0] || 0) * 100;
                  const p2 = (analysis.marginalProbs[i]?.[1] || 0) * 100;
                  const p3 = (analysis.marginalProbs[i]?.[2] || 0) * 100;
                  const top3 = p1 + p2 + p3;
                  const top5 = (analysis.marginalProbs[i]?.slice(0, 5).reduce((a, b) => a + b, 0) || 0) * 100;

                  return (
                    <tr key={h.id} className="hover:bg-slate-800/40 transition">
                      <td className="py-2 px-2 font-sans font-medium text-slate-200 flex items-center gap-1.5">
                        <span className="text-[10px] font-mono text-slate-500">#{h.num}</span>
                        {h.nom}
                      </td>
                      <td className="py-2 px-2 text-right font-bold text-slate-100">{p1.toFixed(1)}%</td>
                      <td className="py-2 px-2 text-right text-slate-300">{p2.toFixed(1)}%</td>
                      <td className="py-2 px-2 text-right text-slate-400">{p3.toFixed(1)}%</td>
                      <td className="py-2 px-2 text-right font-bold text-emerald-400">{top3.toFixed(1)}%</td>
                      <td className="py-2 px-2 text-right font-bold text-blue-400">{top5.toFixed(1)}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Grille Combinaisons Tiercé Ordre & Quinté */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Tiercé dans l'ordre les plus probables */}
        <div className="lg:col-span-8 bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
              <Trophy className="w-4 h-4 text-amber-400" />
              Top 10 Combinaisons Tiercé dans l'Ordre (Plackett-Luce Stochastique)
            </h3>
            <span className="text-[10px] text-slate-400">P = P(1er) × P(2e|1er) × P(3e|1er,2e)</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse font-mono">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 font-semibold text-[11px]">
                  <th className="py-2 px-3">Rang</th>
                  <th className="py-2 px-3">Combinaison (Numéros & Noms)</th>
                  <th className="py-2 px-3 text-right">Probabilité dans l'Ordre</th>
                  <th className="py-2 px-3 text-right">Cote Équitable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {analysis.topTierce.slice(0, 10).map((c, idx) => {
                  const probPct = c.probOrdre * 100;
                  return (
                    <tr key={c.horseNums.join("-")} className="hover:bg-slate-800/40 transition">
                      <td className="py-2 px-3 font-bold text-amber-400">#{idx + 1}</td>
                      <td className="py-2 px-3 font-sans font-medium text-slate-200">{c.combination}</td>
                      <td className="py-2 px-3 text-right font-bold text-emerald-400">{probPct.toFixed(2)}%</td>
                      <td className="py-2 px-3 text-right text-slate-300">{c.fairOdds.toFixed(1)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-[11px] text-slate-500">
            Une combinaison n'a de valeur que si le rapport PMU annoncé dépasse sa cote équitable. Sans ce rapport,
            aucune mise de Kelly ne peut être calculée.
          </p>
        </div>

        {/* Quinté Ordre Théorique & Synthèse */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-gradient-to-b from-slate-900 to-slate-950 border border-amber-500/40 rounded-xl p-4 shadow-lg">
            <div className="flex items-center gap-2 mb-3">
              <Award className="w-5 h-5 text-amber-400" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                Quinté Théorique N°1
              </h3>
            </div>

            <p className="text-[11px] text-slate-400 mb-3">
              Base stochastique ordonnée selon la force marginale décroissante sous correction de Henery :
            </p>

            <div className="space-y-2 font-mono">
              {analysis.topQuinte[0]?.combination.split(" - ").map((horseStr, rank) => (
                <div
                  key={rank}
                  className="flex items-center justify-between p-2 rounded bg-slate-900/80 border border-slate-800"
                >
                  <span className="text-xs font-bold text-amber-400">Rang {rank + 1}</span>
                  <span className="text-xs font-sans text-slate-200 font-semibold">{horseStr}</span>
                </div>
              ))}
            </div>

            <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between text-xs">
              <span className="text-slate-400">Cote Théorique Ordre :</span>
              <span className="font-mono font-bold text-emerald-400">
                {analysis.topQuinte[0]?.fairOdds ? `${analysis.topQuinte[0].fairOdds.toFixed(0)} / 1` : "N/A"}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
