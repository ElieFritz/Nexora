import React, { useMemo, useState } from "react";
import { BookOpen, ChartColumn, ChartLine, Loader2, RotateCcw, Wallet } from "lucide-react";
import { confidenceHalfWidth, type SimulatedBet } from "../utils/monteCarlo";
import { useMonteCarlo } from "../hooks/useMonteCarlo";
import { formatFcfa, formatOdds, formatPct, formatSignedPct } from "../lib/format";
import { BankrollSettings } from "./settings/BankrollSettings";
import { Button, Card, CardHeader, Disclosure, EmptyState, PageHeader, Segmented, StatTile, ViewToggle, cx } from "./ui";
import { FanChart, FanLegend, FanTable, Histogram, HistogramTable, buildFanData, buildHistogram } from "./bankroll/Charts";

interface BankrollTabProps {
  bankrollTotal: number;
  setBankrollTotal: (val: number) => void;
  fractionalKellyC: number;
  setFractionalKellyC: (val: number) => void;
  /** Paris réellement recommandés dans l'onglet Football, avec leurs mises. */
  bets: SimulatedBet[];
  onShowMatches: () => void;
}

const NUM_SIMULATIONS = 10000;
const HORIZONS = [
  { value: 20, label: "20 paris" },
  { value: 50, label: "50 paris" },
  { value: 100, label: "100 paris" },
  { value: 150, label: "150 paris" },
];

/** Onglet Bankroll : que peut devenir mon capital si je rejoue des paris comme ceux d'aujourd'hui ? */
export const BankrollTab: React.FC<BankrollTabProps> = ({
  bankrollTotal, setBankrollTotal, fractionalKellyC, setFractionalKellyC, bets, onShowMatches,
}: BankrollTabProps) => {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Ma bankroll"
        subtitle="Simulez ce que peut devenir votre capital si vous rejouez, pari après pari, des paris comme ceux d'aujourd'hui."
      />

      <BankrollSettings
        bankroll={bankrollTotal}
        setBankroll={setBankrollTotal}
        kellyC={fractionalKellyC}
        setKellyC={setFractionalKellyC}
      />

      {bets.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title="Aucun pari à simuler pour le moment"
          action={
            <Button variant="primary" onClick={onShowMatches}>
              Voir les matchs du jour
            </Button>
          }
        >
          La simulation rejoue les paris recommandés dans l'onglet Football, avec leurs mises conseillées. Aucun pari
          n'y est recommandé aujourd'hui : il n'y a donc rien à simuler.
        </EmptyState>
      ) : (
        <Simulation bankrollTotal={bankrollTotal} bets={bets} />
      )}
    </div>
  );
};

/** Simulation de Monte-Carlo des paris recommandés, montée seulement quand il y en a. */
function Simulation({ bankrollTotal, bets }: { bankrollTotal: number; bets: SimulatedBet[] }) {
  const [numSteps, setNumSteps] = useState(50);
  const [seed, setSeed] = useState(1);
  const [fanAsTable, setFanAsTable] = useState(false);
  const [histAsTable, setHistAsTable] = useState(false);

  // Simulation dans un Web Worker ; le rendu précédent reste affiché, atténué, pendant le calcul.
  const { result, running } = useMonteCarlo({
    bankroll: bankrollTotal,
    bets,
    numSimulations: NUM_SIMULATIONS,
    numSteps,
    seed,
  });

  const fanData = useMemo(() => (result ? buildFanData(result) : []), [result]);
  const bins = useMemo(() => (result ? buildHistogram(result) : []), [result]);
  const start = result ? result.percentileMedianPath[0] : bankrollTotal;
  const steps = result ? result.percentileMedianPath.length - 1 : numSteps;
  const change = (value: number) => (start > 0 ? value / start - 1 : 0);

  return (
    <>
      <Card className="p-4 sm:p-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="md:w-[28rem]">
            <p className="text-sm font-medium text-ink">Nombre de paris simulés</p>
            <Segmented label="Nombre de paris simulés" value={numSteps} onChange={setNumSteps} options={HORIZONS} className="mt-1.5" />
          </div>
          <div className="flex items-center justify-between gap-3">
            <span role="status" className={cx("flex items-center gap-1.5 text-sm text-ink-3", !running && "invisible")}>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Calcul en cours
            </span>
            <Button icon={RotateCcw} onClick={() => setSeed((s) => s + 1)}>
              Nouvelle simulation
            </Button>
          </div>
        </div>

        <div className="mt-4 border-t border-line pt-4">
          <p className="text-sm text-ink-2">
            La simulation rejoue en boucle {bets.length > 1 ? `les ${bets.length} paris recommandés` : "le pari recommandé"}{" "}
            aujourd'hui, avec {bets.length > 1 ? "leurs mises conseillées" : "sa mise conseillée"}.
          </p>
          <ul className="mt-3 flex flex-wrap gap-1.5">
            {bets.map((bet, i) => (
              <li key={`${i}-${bet.name}`} className="rounded-lg bg-surface-2 px-2.5 py-1 text-xs text-ink-2">
                <span className="font-medium text-ink">{bet.name}</span> · {formatPct(bet.prob, 0)} de chances · cote{" "}
                {formatOdds(bet.odds)} · mise {formatPct(bet.kellyStakePct / 100)}
              </li>
            ))}
          </ul>
        </div>
      </Card>

      {!result ? (
        <div className="flex h-72 items-center justify-center rounded-2xl border border-line bg-surface text-sm text-ink-3">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
          Simulation de {NUM_SIMULATIONS.toLocaleString("fr-FR")} séries de paris...
        </div>
      ) : (
        <div className={cx("space-y-6 transition-opacity", running && "opacity-60")}>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <Card className="flex flex-col justify-between p-5">
              <div>
                <p className="text-sm text-ink-2">Capital après {steps} paris, scénario médian</p>
                <p className="mt-2 text-5xl font-semibold tracking-tight text-ink">{formatFcfa(result.medianFinal)}</p>
                <p className={cx("mt-2 text-base font-medium", change(result.medianFinal) >= 0 ? "text-good-text" : "text-bad-text")}>
                  {formatSignedPct(change(result.medianFinal))} par rapport à {formatFcfa(start)}
                </p>
              </div>
              <p className="mt-4 text-sm text-ink-3">
                La moitié des {NUM_SIMULATIONS.toLocaleString("fr-FR")} simulations finissent au-dessus, l'autre moitié en dessous.
              </p>
            </Card>
            <div className="grid grid-cols-2 gap-3">
              <StatTile
                label="Chance de finir en gain"
                value={formatPct(result.probProfit / 100)}
                detail={`À ${confidenceHalfWidth(result.probProfit, result.numSimulations).toFixed(1).replace(".", ",")} point près`}
              />
              <StatTile
                label="Risque de perdre 20 % en route"
                value={formatPct(result.probDrawdown20 / 100)}
                detail={`Ruine, sous 20 % du départ : ${formatPct(result.probRuin / 100, 2)}`}
                tone={result.probDrawdown20 > 25 ? "warn" : undefined}
              />
              <StatTile
                label="Cas défavorable, 1 fois sur 20"
                value={formatFcfa(result.p5VaR95)}
                detail={formatSignedPct(change(result.p5VaR95))}
                tone={change(result.p5VaR95) < 0 ? "bad" : "good"}
              />
              <StatTile
                label="Cas favorable, 1 fois sur 20"
                value={formatFcfa(result.p95)}
                detail={formatSignedPct(change(result.p95))}
                tone={change(result.p95) < 0 ? "bad" : "good"}
              />
            </div>
          </div>

          <Card className="p-4 sm:p-5">
            <CardHeader
              icon={ChartLine}
              title="Évolution possible du capital"
              subtitle="Neuf séries sur dix restent dans la zone colorée."
              action={<ViewToggle showTable={fanAsTable} onChange={setFanAsTable} />}
            />
            <div className="mt-4">
              {fanAsTable ? (
                <FanTable data={fanData} />
              ) : (
                <>
                  <FanLegend />
                  <div className="mt-3">
                    <FanChart data={fanData} bankroll={start} />
                  </div>
                </>
              )}
            </div>
          </Card>

          <Card className="p-4 sm:p-5">
            <CardHeader
              icon={ChartColumn}
              title="Répartition du capital final"
              subtitle="Combien de simulations finissent à chaque niveau de capital."
              action={<ViewToggle showTable={histAsTable} onChange={setHistAsTable} />}
            />
            <div className="mt-4">{histAsTable ? <HistogramTable bins={bins} /> : <Histogram bins={bins} bankroll={start} />}</div>
          </Card>

          <Card className="p-4 sm:p-5">
            <CardHeader icon={BookOpen} title="Comment lire ces chiffres" />
            <div className="mt-2">
              <Disclosure summary="Afficher l'explication">
                <div className="space-y-2 text-sm text-ink-2">
                  <p>
                    Le programme rejoue {NUM_SIMULATIONS.toLocaleString("fr-FR")} fois une série de {steps} paris, avec les
                    chances estimées par le modèle et vos mises conseillées. Chaque série donne un capital final différent.
                  </p>
                  <p>
                    Le scénario médian est celui du milieu. Les cas défavorable et favorable encadrent 9 séries sur 10 : une
                    fois sur 20 seulement, le résultat est pire que le cas défavorable.
                  </p>
                  <p>
                    Ces résultats supposent que les estimations du modèle sont justes. Si elles sont trop optimistes, la
                    réalité sera moins bonne : préférez alors un niveau de prudence plus bas.
                  </p>
                  <p className="text-ink-3">
                    Ratio rendement sur risque : {result.returnToRisk.toFixed(2).replace(".", ",")}. Graine de simulation n°{result.seed}.
                  </p>
                </div>
              </Disclosure>
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
