import React, { useCallback, useState } from "react";
import type { FootballSyncState } from "../hooks/useFootballSync";
import type { FootballAnalysis } from "../hooks/useFootballAnalysis";
import { ConfigPanel } from "./football/ConfigPanel";
import { TicketsSection } from "./football/TicketsSection";
import { MatchesTable } from "./football/MatchesTable";
import { RiskDashboard } from "./football/RiskDashboard";
import { MatrixInspector } from "./football/MatrixInspector";

interface FootballTabProps {
  sync: FootballSyncState;
  analysis: FootballAnalysis;
  bankrollTotal: number;
  setBankrollTotal: (val: number) => void;
}

/**
 * Onglet Football. Les données et l'analyse sont portées par App ; chaque section est
 * mémoïsée et ne se redessine que si ses propres données changent.
 */
export const FootballTab: React.FC<FootballTabProps> = ({ sync, analysis, bankrollTotal, setBankrollTotal }) => {
  const [showMatrix, setShowMatrix] = useState(false);
  const [selectedMatch, setSelectedMatch] = useState(0);

  const inspect = useCallback((index: number) => {
    setSelectedMatch(index);
    setShowMatrix(true);
  }, []);
  const toggleMatrix = useCallback(() => setShowMatrix((open) => !open), []);

  return (
    <div className="space-y-6">
      <ConfigPanel sync={sync} bankrollTotal={bankrollTotal} setBankrollTotal={setBankrollTotal} />
      <TicketsSection tickets={analysis.tickets} />
      <MatchesTable evaluations={analysis.evaluations} onInspect={inspect} />
      <RiskDashboard tickets={analysis.tickets} bankrollTotal={bankrollTotal} />
      <MatrixInspector
        evaluations={analysis.evaluations}
        open={showMatrix}
        onToggle={toggleMatrix}
        selectedIndex={selectedMatch}
        onSelect={setSelectedMatch}
      />
    </div>
  );
};
