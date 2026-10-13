import React, { memo, useState } from "react";
import { Activity, AlertCircle, Clock, Key, Radio, RefreshCw } from "lucide-react";
import type { FootballSyncState, SyncMode } from "../../hooks/useFootballSync";

interface ConfigPanelProps {
  sync: FootballSyncState;
  bankrollTotal: number;
  setBankrollTotal: (value: number) => void;
}

const MODES: Array<{ mode: SyncMode; label: React.ReactNode; active: string }> = [
  { mode: "today", label: <span>📅 Jour</span>, active: "bg-emerald-600 text-white shadow-sm" },
  {
    mode: "live",
    label: (
      <>
        <Radio className="w-2.5 h-2.5" />
        <span>Live</span>
      </>
    ),
    active: "bg-red-600 text-white shadow-sm",
  },
  { mode: "next", label: <span>⏳ À venir</span>, active: "bg-sky-600 text-white shadow-sm" },
];

/**
 * Configuration API et trésorerie. La clé en cours de saisie reste locale au panneau :
 * une frappe ne redessine plus les tableaux et graphiques de l'onglet.
 */
export const ConfigPanel = memo(function ConfigPanel({ sync, bankrollTotal, setBankrollTotal }: ConfigPanelProps) {
  const [draftKey, setDraftKey] = useState(sync.apiKey);
  const { sourceStatus, quota, syncError, isSyncing, syncMode, autoRefresh, lastSyncTime } = sync;

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-lg space-y-4">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
            <Key className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-100 uppercase tracking-wider">
              Configuration API & Paramètres de Trésorerie
            </h2>
            <p className="text-xs text-slate-400">
              Connectez vos données API-Football ou explorez le moteur en mode démonstration.
            </p>
          </div>
        </div>

        <div className="text-xs flex items-center gap-1.5 font-medium text-slate-300">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          <span>Dixon-Coles ajusté par maximum de vraisemblance</span>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
        <div className="md:col-span-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
            <label htmlFor="api-key" className="flex items-center gap-1.5">
              <span>Clé API RapidAPI / API-Football :</span>
            </label>
            {draftKey && (
              <button
                onClick={() => {
                  setDraftKey("");
                  sync.clearApiKey();
                }}
                className="text-[10px] text-slate-500 hover:text-red-400"
              >
                Effacer
              </button>
            )}
          </div>
          <input
            id="api-key"
            type="password"
            value={draftKey}
            onChange={(e) => setDraftKey(e.target.value)}
            placeholder="Ex: 8f4e2b... ou clé RapidAPI"
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-emerald-500 transition font-mono"
          />
        </div>

        <div className="md:col-span-3 space-y-1.5">
          <label className="text-xs font-semibold text-slate-300 flex items-center justify-between">
            <span>Flux d'Analyse :</span>
            {sourceStatus.isLive && (
              <span className="text-[10px] text-emerald-400 font-mono font-bold flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                LIVE
              </span>
            )}
          </label>
          <div className="grid grid-cols-3 gap-1 bg-slate-950 border border-slate-700 rounded-lg p-1">
            {MODES.map(({ mode, label, active }) => (
              <button
                key={mode}
                type="button"
                onClick={() => void sync.sync({ apiKey: draftKey, mode })}
                className={`text-[10px] py-1 rounded font-bold transition flex items-center justify-center gap-1 ${
                  syncMode === mode ? active : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="md:col-span-3 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
            <label htmlFor="bankroll">Capital (FCFA) :</label>
            <div className="flex gap-1">
              {[10000, 25000, 50000].map((v) => (
                <button
                  key={v}
                  onClick={() => setBankrollTotal(v)}
                  className={`text-[9px] px-1 py-0.5 rounded transition ${
                    bankrollTotal === v
                      ? "bg-emerald-600 text-white font-bold"
                      : "bg-slate-800 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {v / 1000}k
                </button>
              ))}
            </div>
          </div>
          <div className="relative">
            <input
              id="bankroll"
              type="number"
              step="1000"
              min="500"
              value={bankrollTotal}
              onChange={(e) => setBankrollTotal(Math.max(500, parseInt(e.target.value) || 10000))}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-emerald-400 font-mono font-bold outline-none focus:border-emerald-500"
            />
            <span className="absolute right-3 top-2 text-xs text-slate-400 font-medium pointer-events-none">FCFA</span>
          </div>
        </div>

        <div className="md:col-span-2 space-y-1">
          <button
            onClick={() => void sync.sync({ apiKey: draftKey })}
            disabled={isSyncing}
            className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold rounded-lg shadow-md hover:shadow-emerald-900/30 transition flex items-center justify-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? "animate-spin" : ""}`} />
            <span>{isSyncing ? "Sync..." : "Synchroniser"}</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/80 text-xs">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => sync.setAutoRefresh(!autoRefresh)}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition border ${
              autoRefresh
                ? "bg-emerald-950/80 border-emerald-600 text-emerald-300"
                : "bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-300"
            }`}
          >
            <Activity className={`w-3.5 h-3.5 ${autoRefresh ? "text-emerald-400 animate-pulse" : "text-slate-500"}`} />
            <span>Auto-Actualisation (60s) :</span>
            <strong className={autoRefresh ? "text-emerald-400" : "text-slate-500"}>{autoRefresh ? "ACTIF" : "OFF"}</strong>
          </button>

          {lastSyncTime && (
            <span className="text-[11px] text-slate-400 flex items-center gap-1 font-mono">
              <Clock className="w-3 h-3 text-slate-500" />
              Dernière sync : <strong>{lastSyncTime}</strong>
            </span>
          )}
        </div>

        {quota && (
          <div className="flex items-center gap-2 text-[11px] text-slate-400 font-mono bg-slate-950 px-2.5 py-1 rounded border border-slate-800">
            <span>Quota API :</span>
            <strong className="text-emerald-400">
              {quota.current} / {quota.limit_day} req.
            </strong>
          </div>
        )}
      </div>

      {syncError && (
        <div className="p-3 rounded-lg bg-red-950/40 border border-red-800/70 text-red-300 text-xs flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          <div className="flex-1">
            <strong className="font-bold">Erreur de connexion API : </strong>
            <span>{syncError}</span>
            <div className="mt-1 text-[11px] text-red-400/80">
              Les dernières rencontres chargées restent affichées pour poursuivre l'analyse.
            </div>
          </div>
        </div>
      )}

      <div className="p-2.5 rounded-lg bg-slate-950/60 border border-slate-800 flex items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-slate-300">
          <span className={`w-2 h-2 shrink-0 rounded-full ${sourceStatus.isLive ? "bg-emerald-400 animate-pulse" : "bg-amber-400"}`} />
          <span className="font-semibold whitespace-nowrap">{sourceStatus.source} :</span>
          <span className="text-slate-400">{sourceStatus.message}</span>
        </div>
        <div className="text-[11px] text-slate-400 font-mono whitespace-nowrap">
          Bankroll : <strong className="text-emerald-400">{bankrollTotal.toLocaleString("fr-FR")} FCFA</strong>
        </div>
      </div>
    </div>
  );
});
