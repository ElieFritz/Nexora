import React, { useMemo, useState } from "react";
import { CalendarSearch, CloudOff, KeyRound, RefreshCw } from "lucide-react";
import type { FootballSyncState } from "../hooks/useFootballSync";
import type { FootballAnalysis } from "../hooks/useFootballAnalysis";
import type { FootballMatch } from "../types";
import { Button, Card, CardHeader, EmptyState, PageHeader } from "./ui";
import { DataSourcePanel } from "./football/DataSourcePanel";
import { SummaryTiles } from "./football/SummaryTiles";
import { RecommendedBets } from "./football/RecommendedBets";
import { ComboSection } from "./football/ComboSection";
import { TicketsSection } from "./football/TicketsSection";
import { MatchList } from "./football/MatchList";
import { ExposureCard, HowToRead } from "./football/ExposureCard";
import { BankrollSettings } from "./settings/BankrollSettings";

interface FootballTabProps {
  sync: FootballSyncState;
  analysis: FootballAnalysis;
  bankrollTotal: number;
  setBankrollTotal: (value: number) => void;
  fractionalKellyC: number;
  setFractionalKellyC: (value: number) => void;
}

/**
 * Onglet Football, organisé autour d'une question : que jouer aujourd'hui ?
 * Uniquement des matchs et des cotes réels : sans source connectée, la page explique
 * comment en ajouter une au lieu d'afficher des données inventées.
 */
export const FootballTab: React.FC<FootballTabProps> = ({
  sync, analysis, bankrollTotal, setBankrollTotal, fractionalKellyC, setFractionalKellyC,
}: FootballTabProps) => {
  const [sourceOpen, setSourceOpen] = useState(false);
  const matchesById = useMemo(
    () => new Map<number, FootballMatch>(analysis.evaluations.map((e) => [e.match.fixtureId, e.match])),
    [analysis.evaluations],
  );

  const settings = (className: string) => (
    <BankrollSettings
      bankroll={bankrollTotal}
      setBankroll={setBankrollTotal}
      kellyC={fractionalKellyC}
      setKellyC={setFractionalKellyC}
      className={className}
    />
  );

  let content: React.ReactNode;
  if (sync.connection === "needs-key") {
    content = <Onboarding />;
  } else if (sync.connection === "error") {
    content = (
      <EmptyState
        icon={CloudOff}
        title="Impossible de charger les matchs"
        action={
          <Button variant="primary" icon={RefreshCw} loading={sync.isSyncing} onClick={() => void sync.sync()}>
            Réessayer
          </Button>
        }
      >
        Vérifiez votre connexion et votre clé API, puis réessayez.
      </EmptyState>
    );
  } else if (sync.connection !== "ready") {
    content = <LoadingMatches />;
  } else if (sync.matches.length === 0) {
    content = (
      <EmptyState
        icon={CalendarSearch}
        title="Aucun match à analyser"
        action={
          sync.syncMode !== "next" ? (
            <Button variant="primary" loading={sync.isSyncing} onClick={() => void sync.sync({ mode: "next" })}>
              Voir les matchs à venir
            </Button>
          ) : undefined
        }
      >
        {sync.sourceStatus.message || "La source n'a renvoyé aucun match pour cette période."}
      </EmptyState>
    );
  } else {
    content = (
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          <SummaryTiles evaluations={analysis.evaluations} tickets={analysis.tickets} bankroll={bankrollTotal} markets={analysis.markets} />
          <ComboSection
            matches={sync.matches}
            markets={analysis.markets}
            canLoadEventOdds={sync.canLoadEventOdds}
            eventOdds={sync.eventOdds}
            onLoadEventOdds={sync.loadEventOdds}
          />
          {settings("lg:hidden")}
          <RecommendedBets evaluations={analysis.evaluations} competition={sync.competition} />
          <TicketsSection tickets={analysis.tickets} matchesById={matchesById} />
          <MatchList
            evaluations={analysis.evaluations}
            markets={analysis.markets}
            canLoadEventOdds={sync.canLoadEventOdds}
            eventOdds={sync.eventOdds}
            onLoadEventOdds={sync.loadEventOdds}
          />
        </div>

        <aside className="space-y-6" aria-label="Capital et aide">
          {settings("hidden lg:block")}
          <ExposureCard evaluations={analysis.evaluations} tickets={analysis.tickets} bankroll={bankrollTotal} />
          <HowToRead />
        </aside>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Football"
        subtitle="Les vrais matchs analysés pari par pari : le combiné qui a le plus de chances de passer, et les paris qui valent vraiment leur cote."
      />
      <DataSourcePanel sync={sync} open={sourceOpen} onOpenChange={setSourceOpen} />
      {content}
    </div>
  );
};

/** Première visite sans clé : trois étapes pour connecter une source de données réelle. */
function Onboarding() {
  const steps = [
    {
      title: "Créez un compte gratuit sur RapidAPI",
      text: "Le même compte donne accès aux deux sources de données prises en charge.",
    },
    {
      title: "Abonnez-vous à une offre gratuite",
      text: "API-Football est la plus complète, avec 100 requêtes par jour. SportAPI offre 50 requêtes par mois.",
    },
    {
      title: "Collez votre clé dans le champ ci-dessus",
      text: "Ou ajoutez RAPIDAPI_KEY au fichier .env du serveur : la clé ne passe alors jamais par le navigateur.",
    },
  ];
  return (
    <Card className="p-4 sm:p-5">
      <CardHeader
        icon={KeyRound}
        title="Analysez les vrais matchs en trois étapes"
        subtitle="QuantBet n'affiche aucune donnée inventée : les matchs et les cotes viennent de votre fournisseur."
      />
      <ol className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
        {steps.map((step, index) => (
          <li key={step.title} className="rounded-xl bg-surface-2 p-3">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand text-sm font-semibold text-on-brand">
              {index + 1}
            </span>
            <p className="mt-2 text-sm font-semibold text-ink">{step.title}</p>
            <p className="mt-0.5 text-sm text-ink-2">{step.text}</p>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-sm text-ink-2">
        Page de l'offre API-Football :{" "}
        <a
          href="https://rapidapi.com/api-sports/api/api-football"
          target="_blank"
          rel="noreferrer"
          className="font-medium text-brand-text underline-offset-2 hover:underline"
        >
          rapidapi.com/api-sports/api/api-football
        </a>
      </p>
    </Card>
  );
}

/** Squelette pendant le premier chargement, à la forme des cartes de match. */
function LoadingMatches() {
  return (
    <div className="space-y-3" role="status" aria-label="Chargement des matchs">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-24 animate-pulse rounded-2xl bg-surface" />
        ))}
      </div>
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-32 animate-pulse rounded-2xl bg-surface" />
      ))}
    </div>
  );
}
