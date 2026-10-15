import React, { useEffect, useId, useState } from "react";
import { Database, Eye, EyeOff, RefreshCw, Wifi } from "lucide-react";
import type { FootballSyncState, SyncMode } from "../../hooks/useFootballSync";
import { COMPETITIONS, isCompetitionKey } from "../../lib/competitions";
import { Button, Callout, Card, Segmented, Switch, cx } from "../ui";

const MODES = [
  { value: "today" as SyncMode, label: "Aujourd'hui" },
  { value: "live" as SyncMode, label: "En direct" },
  { value: "next" as SyncMode, label: "À venir" },
];

const timeFormat = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });
const resetFormat = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long" });

interface DataSourcePanelProps {
  sync: FootballSyncState;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Source des données réelles : un résumé d'une ligne, et la clé et les réglages à la demande. */
export function DataSourcePanel({ sync, open, onOpenChange }: DataSourcePanelProps) {
  const [draftKey, setDraftKey] = useState(sync.apiKey);
  const [showKey, setShowKey] = useState(false);
  const keyId = useId();
  const panelId = useId();
  const competitionId = useId();
  const { sourceStatus, isSyncing, syncError, syncMode, competition, autoRefresh, canAutoRefresh, lastSyncTime, quota, quotaPeriod, dataFetchedAt, connection } = sync;
  const featured = competition === "featured";
  const connected = connection === "ready";
  const needsKey = connection === "needs-key";

  // Sans source connectée, les réglages restent ouverts : c'est la première étape.
  useEffect(() => {
    if (needsKey) onOpenChange(true);
  }, [needsKey, onOpenChange]);

  const remaining = quota ? Math.max(0, quota.limit_day - quota.current) : null;
  const lowQuota = remaining !== null && quota !== null && remaining <= Math.max(5, quota.limit_day * 0.15);
  const resetDate = quota?.resetAt ? new Date(quota.resetAt) : null;
  const period =
    quotaPeriod === "mois"
      ? resetDate && !Number.isNaN(resetDate.getTime())
        ? `jusqu'au ${resetFormat.format(resetDate)}`
        : "ce mois-ci"
      : "aujourd'hui";

  return (
    <Card className="p-4 sm:p-5" as="section">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className={cx(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
              connected ? "bg-good-soft text-good-text" : "bg-warn-soft text-warn-text",
            )}
          >
            {connected ? <Wifi className="h-[18px] w-[18px]" aria-hidden="true" /> : <Database className="h-[18px] w-[18px]" aria-hidden="true" />}
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-ink">
              {connected ? sourceStatus.source : connection === "loading" || connection === "checking" ? "Connexion aux données..." : "Connectez vos données"}
            </h2>
            <p className="text-sm text-ink-2">
              {connected
                ? sourceStatus.message
                : needsKey
                  ? "Ajoutez une clé API pour analyser les vrais matchs du jour avec leurs cotes réelles."
                  : connection === "error"
                    ? "Les données n'ont pas pu être chargées."
                    : "Récupération des matchs et des cotes en cours."}
            </p>
            {connected && (
              <p className="mt-0.5 text-xs text-ink-3">
                {lastSyncTime && `Synchronisé à ${lastSyncTime}`}
                {dataFetchedAt && ` · cotes récupérées à ${timeFormat.format(new Date(dataFetchedAt))}`}
              </p>
            )}
          </div>
        </div>
        <Button
          variant={connected ? "secondary" : "primary"}
          onClick={() => onOpenChange(!open)}
          ariaExpanded={open}
          ariaControls={panelId}
          className="w-full sm:w-auto"
        >
          {open ? "Fermer" : connected ? "Réglages des données" : "Ajouter une clé API"}
        </Button>
      </div>

      {connection !== "needs-key" && (
        <div className="mt-3 flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
          <label htmlFor={competitionId} className="text-sm font-medium text-ink">
            Compétition
          </label>
          <select
            id={competitionId}
            value={competition}
            disabled={isSyncing}
            onChange={(e: { target: { value: string } }) => {
              const next = e.target.value;
              if (!isCompetitionKey(next)) return;
              // Une compétition choisie s'ouvre sur sa prochaine journée, même dans plus de trois jours.
              void sync.sync({ competition: next, mode: next !== "featured" && syncMode === "today" ? "next" : syncMode });
            }}
            className="h-11 w-full rounded-xl border border-line-strong bg-surface px-3 text-sm text-ink outline-none focus:border-brand disabled:opacity-60 sm:w-64"
          >
            {COMPETITIONS.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
          <span className="text-xs text-ink-3">
            {featured ? "Les matchs les plus suivis des trois prochains jours." : "La prochaine journée, même dans plus de trois jours."}
          </span>
        </div>
      )}

      {quota && remaining !== null && (
        <div className={cx("mt-3 flex flex-wrap items-center gap-x-2 text-sm", lowQuota ? "text-warn-text" : "text-ink-2")}>
          <strong className="font-semibold">
            {remaining} requête{remaining > 1 ? "s" : ""} restante{remaining > 1 ? "s" : ""} {period}
          </strong>{" "}
          <span className="text-ink-3">sur {quota.limit_day} de votre abonnement.</span>
          {lowQuota && <span>Synchronisez seulement quand c'est utile.</span>}
        </div>
      )}

      {syncError && (
        <div className="mt-4">
          <Callout tone="bad" role="alert" title="La synchronisation a échoué">
            {syncError}
          </Callout>
        </div>
      )}

      {open && (
        <div id={panelId} className="mt-4 grid grid-cols-1 gap-5 border-t border-line pt-4 md:grid-cols-2">
          <div>
            <label htmlFor={keyId} className="text-sm font-medium text-ink">
              Clé API
            </label>
            <div className="relative mt-1.5">
              <input
                id={keyId}
                type={showKey ? "text" : "password"}
                value={draftKey}
                autoComplete="off"
                spellCheck={false}
                onChange={(e: { target: { value: string } }) => setDraftKey(e.target.value)}
                placeholder="Clé RapidAPI ou API-Sports"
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
              Laissez vide si la clé est configurée sur le serveur (fichier .env). Une clé saisie ici reste sur cet appareil.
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
            <div className="mt-3 rounded-xl bg-surface-2 p-3 text-xs text-ink-2">
              <p className="font-medium text-ink">Sources prises en charge</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                <li>API-Football sur RapidAPI ou API-Sports : 100 requêtes par jour en gratuit, modèle le plus complet.</li>
                <li>
                  SportAPI sur RapidAPI : 50 requêtes par mois en gratuit, 2 à 3 par synchronisation, 1 de plus pour
                  toutes les cotes d'un match.
                </li>
              </ul>
            </div>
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
              <p className="mt-1.5 text-xs text-ink-3">
                {syncMode === "live"
                  ? "En direct, les matchs sont affichés sans conseil : l'analyse d'avant-match ne s'applique plus."
                  : syncMode === "next"
                    ? featured
                      ? "Les matchs les plus importants des trois prochains jours."
                      : "La prochaine journée de la compétition choisie."
                    : featured
                      ? "Les matchs les plus importants d'aujourd'hui."
                      : "Les matchs de la compétition choisie qui ont lieu aujourd'hui."}
              </p>
            </div>
            <Button
              variant="primary"
              icon={RefreshCw}
              loading={isSyncing}
              onClick={() => void sync.sync({ apiKey: draftKey })}
              className="w-full"
            >
              {isSyncing ? "Synchronisation..." : connected ? "Synchroniser maintenant" : "Connecter et synchroniser"}
            </Button>
            {canAutoRefresh ? (
              <Switch
                checked={autoRefresh}
                onChange={sync.setAutoRefresh}
                label="Actualiser automatiquement"
                description="Nouvelle synchronisation toutes les 60 secondes."
              />
            ) : (
              <p className="text-xs text-ink-3">
                Actualisation automatique désactivée avec SportAPI, pour préserver votre quota mensuel. Les réponses sont
                gardées en cache plusieurs heures : synchroniser à nouveau ne coûte rien tant qu'elles sont fraîches.
              </p>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
