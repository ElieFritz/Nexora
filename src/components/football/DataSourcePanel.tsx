import React, { useId, useState } from "react";
import { Database, Eye, EyeOff, RefreshCw, Wifi } from "lucide-react";
import type { FootballSyncState, SyncMode } from "../../hooks/useFootballSync";
import { Button, Callout, Card, Segmented, Switch, cx } from "../ui";

const MODES = [
  { value: "today" as SyncMode, label: "Aujourd'hui" },
  { value: "live" as SyncMode, label: "En direct" },
  { value: "next" as SyncMode, label: "À venir" },
];

interface DataSourcePanelProps {
  sync: FootballSyncState;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Source des données : un résumé d'une ligne, et les réglages API-Football à la demande. */
export function DataSourcePanel({ sync, open, onOpenChange }: DataSourcePanelProps) {
  const [draftKey, setDraftKey] = useState(sync.apiKey);
  const [showKey, setShowKey] = useState(false);
  const keyId = useId();
  const panelId = useId();
  const { sourceStatus, isSyncing, syncError, syncMode, autoRefresh, lastSyncTime, quota } = sync;
  const live = sourceStatus.isLive;

  return (
    <Card className="p-4 sm:p-5" as="section">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className={cx(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
              live ? "bg-good-soft text-good-text" : "bg-warn-soft text-warn-text",
            )}
          >
            {live ? <Wifi className="h-[18px] w-[18px]" aria-hidden="true" /> : <Database className="h-[18px] w-[18px]" aria-hidden="true" />}
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-ink">{live ? sourceStatus.source : "Mode démo"}</h2>
            <p className="text-sm text-ink-2">
              {live
                ? sourceStatus.message
                : "Matchs et cotes d'exemple. Ici, le modèle reprend les cotes du marché : il ne trouve donc pas d'avantage, c'est normal."}
            </p>
            {lastSyncTime && <p className="mt-0.5 text-xs text-ink-3">Mis à jour à {lastSyncTime}</p>}
          </div>
        </div>
        <Button
          variant={live ? "secondary" : "primary"}
          onClick={() => onOpenChange(!open)}
          ariaExpanded={open}
          ariaControls={panelId}
          className="w-full sm:w-auto"
        >
          {open ? "Fermer" : live ? "Réglages des données" : "Connecter API-Football"}
        </Button>
      </div>

      {syncError && (
        <div className="mt-4">
          <Callout tone="bad" role="alert" title="La synchronisation a échoué">
            {syncError} Les derniers matchs chargés restent affichés.
          </Callout>
        </div>
      )}

      {open && (
        <div id={panelId} className="mt-4 grid gap-5 border-t border-line pt-4 md:grid-cols-2">
          <div>
            <label htmlFor={keyId} className="text-sm font-medium text-ink">
              Clé API-Football
            </label>
            <div className="relative mt-1.5">
              <input
                id={keyId}
                type={showKey ? "text" : "password"}
                value={draftKey}
                autoComplete="off"
                spellCheck={false}
                onChange={(e: { target: { value: string } }) => setDraftKey(e.target.value)}
                placeholder="Collez votre clé RapidAPI ou API-Sports"
                className="h-11 w-full rounded-xl border border-line-strong bg-surface px-3 pr-12 font-mono text-sm text-ink outline-none placeholder:font-sans placeholder:text-ink-3 focus:border-brand"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                aria-label={showKey ? "Masquer la clé" : "Afficher la clé"}
                className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-ink-3 hover:text-ink"
              >
                {showKey ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
              </button>
            </div>
            <p className="mt-1.5 text-xs text-ink-3">
              Clé gratuite sur api-football.com ou RapidAPI. Elle reste enregistrée sur cet appareil.
            </p>
            {draftKey && (
              <button
                type="button"
                onClick={() => {
                  setDraftKey("");
                  sync.clearApiKey();
                }}
                className="mt-2 text-sm font-medium text-bad-text hover:underline"
              >
                Effacer la clé
              </button>
            )}
          </div>

          <div className="space-y-4">
            <div>
              <p className="text-sm font-medium text-ink">Matchs à analyser</p>
              <Segmented
                label="Matchs à analyser"
                value={syncMode}
                onChange={(mode) => void sync.sync({ apiKey: draftKey, mode })}
                options={MODES}
                className="mt-1.5"
              />
              {syncMode === "live" && (
                <p className="mt-1.5 text-xs text-ink-3">
                  En direct, les matchs sont affichés sans conseil : l'analyse d'avant-match ne s'applique plus.
                </p>
              )}
            </div>
            <Button
              variant="primary"
              icon={RefreshCw}
              loading={isSyncing}
              onClick={() => void sync.sync({ apiKey: draftKey })}
              className="w-full"
            >
              {isSyncing ? "Synchronisation..." : "Synchroniser maintenant"}
            </Button>
            <Switch
              checked={autoRefresh}
              onChange={sync.setAutoRefresh}
              label="Actualiser automatiquement"
              description="Nouvelle synchronisation toutes les 60 secondes."
            />
            {quota && (
              <p className="text-xs text-ink-3">
                Quota API utilisé aujourd'hui : {quota.current} sur {quota.limit_day} requêtes.
              </p>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
