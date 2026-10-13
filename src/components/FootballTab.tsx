import React, { useCallback, useMemo, useRef, useState } from "react";
import type { FootballSyncState } from "../hooks/useFootballSync";
import type { FootballAnalysis } from "../hooks/useFootballAnalysis";
import type { FootballMatch } from "../types";
import { PageHeader } from "./ui";
import { DataSourcePanel } from "./football/DataSourcePanel";
import { SummaryTiles } from "./football/SummaryTiles";
import { RecommendedBets } from "./football/RecommendedBets";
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
 * Résumé, puis paris recommandés, combinés, et enfin tous les matchs avec leur détail.
 */
export const FootballTab: React.FC<FootballTabProps> = ({
  sync, analysis, bankrollTotal, setBankrollTotal, fractionalKellyC, setFractionalKellyC,
}: FootballTabProps) => {
  const [sourceOpen, setSourceOpen] = useState(false);
  const sourceRef = useRef<HTMLDivElement | null>(null);
  const matchesById = useMemo(
    () => new Map<number, FootballMatch>(analysis.evaluations.map((e) => [e.match.fixtureId, e.match])),
    [analysis.evaluations],
  );
  const openSource = useCallback(() => {
    setSourceOpen(true);
    sourceRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const settings = (className: string) => (
    <BankrollSettings
      bankroll={bankrollTotal}
      setBankroll={setBankrollTotal}
      kellyC={fractionalKellyC}
      setKellyC={setFractionalKellyC}
      className={className}
    />
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Football"
        subtitle="Les matchs analysés par notre modèle, et seulement les paris qui valent vraiment leur cote."
      />

      <div ref={sourceRef} className="scroll-mt-24">
        <DataSourcePanel sync={sync} open={sourceOpen} onOpenChange={setSourceOpen} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          <SummaryTiles evaluations={analysis.evaluations} tickets={analysis.tickets} bankroll={bankrollTotal} />
          {settings("lg:hidden")}
          <RecommendedBets evaluations={analysis.evaluations} isLive={sync.sourceStatus.isLive} onConnect={openSource} />
          <TicketsSection tickets={analysis.tickets} matchesById={matchesById} />
          <MatchList evaluations={analysis.evaluations} />
        </div>

        <aside className="space-y-6" aria-label="Capital et aide">
          {settings("hidden lg:block")}
          <ExposureCard evaluations={analysis.evaluations} tickets={analysis.tickets} bankroll={bankrollTotal} />
          <HowToRead />
        </aside>
      </div>
    </div>
  );
};
