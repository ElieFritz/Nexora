import React, { memo, useDeferredValue, useId, useMemo, useState } from "react";
import { Award, BookOpen, Plus, Trash2, Trophy, Users } from "lucide-react";
import type { HorseRunner, PMUCRankResults } from "../types";
import { HENERY_THETA, MAX_RUNNERS, analyzePMUCHenery } from "../utils/pmuc";
import { formatInteger, formatPct } from "../lib/format";
import { Button, Card, CardHeader, Disclosure, PageHeader, cx } from "./ui";

const MIN_RUNNERS = 4;

const DEFAULT_HORSES: HorseRunner[] = [
  { id: 1, num: 1, nom: "Idao de Tillard", cote: 2.4, redKm: 68.2, musique: "1a1a2a", jockey: "C. Duvaldestin" },
  { id: 2, num: 2, nom: "Hohneck", cote: 4.8, redKm: 69.1, musique: "3a1a4a", jockey: "G. Gelormini" },
  { id: 3, num: 3, nom: "Go On Boy", cote: 6.5, redKm: 68.8, musique: "2a2a1a", jockey: "R. Derieux" },
  { id: 4, num: 4, nom: "Hooker Berry", cote: 9.2, redKm: 70.0, musique: "4a5a2a", jockey: "N. Bazire" },
  { id: 5, num: 5, nom: "Ampia Mede SM", cote: 12.0, redKm: 70.4, musique: "5a3a4a", jockey: "F. Nivard" },
  { id: 6, num: 6, nom: "Emeraude de Bais", cote: 18.0, redKm: 71.2, musique: "6a4a7a", jockey: "F. Ouvrie" },
  { id: 7, num: 7, nom: "Hussard du Landret", cote: 25.0, redKm: 71.9, musique: "0a6a5a", jockey: "B. Robin" },
  { id: 8, num: 8, nom: "San Moteur", cote: 32.0, redKm: 72.5, musique: "7a0a6a", jockey: "B. Goop" },
];

const decimal = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const parseDecimal = (text: string) => parseFloat(text.replace(",", "."));

/** Onglet PMU : qui a le plus de chances, et quelles arrivées sont les plus probables. */
export const PMUCTab: React.FC = () => {
  const [horses, setHorses] = useState<HorseRunner[]>(DEFAULT_HORSES);
  // Le calcul suit la saisie sans jamais la ralentir.
  const deferredHorses = useDeferredValue(horses);
  const analysis = useMemo(() => analyzePMUCHenery(deferredHorses), [deferredHorses]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Courses PMU"
        subtitle="Estimez les chances de chaque cheval à partir de sa cote, de son chrono et de sa forme récente."
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <RunnersEditor horses={horses} setHorses={setHorses} />
        <ChancesRanking analysis={analysis} />
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <TierceList analysis={analysis} />
        <QuinteCard analysis={analysis} />
      </div>
      <HowItWorks />
    </div>
  );
};

function RunnersEditor({ horses, setHorses }: { horses: HorseRunner[]; setHorses: (update: (prev: HorseRunner[]) => HorseRunner[]) => void }) {
  const update = (id: number, patch: Partial<HorseRunner>) =>
    setHorses((prev) => prev.map((h) => (h.id === id ? { ...h, ...patch } : h)));
  const remove = (id: number) => setHorses((prev) => (prev.length > MIN_RUNNERS ? prev.filter((h) => h.id !== id) : prev));

  return (
    <Card className="p-4 sm:p-5">
      <CardHeader icon={Users} title="Partants" subtitle={`${horses.length} chevaux. Modifiez les valeurs, les chances se recalculent aussitôt.`} />

      <div className="mt-4 hidden grid-cols-[2.25rem_minmax(0,1fr)_4.5rem_4.5rem_5.5rem_2.5rem] gap-x-2 border-b border-line pb-2 text-xs font-medium text-ink-3 md:grid">
        <span>N°</span>
        <span>Cheval</span>
        <span>Cote</span>
        <span>Réd. km</span>
        <span>Musique</span>
        <span className="sr-only">Supprimer</span>
      </div>

      <ul className="divide-y divide-line">
        {horses.map((horse) => (
          <RunnerRow
            key={horse.id}
            horse={horse}
            onChange={(patch) => update(horse.id, patch)}
            onRemove={() => remove(horse.id)}
            canRemove={horses.length > MIN_RUNNERS}
          />
        ))}
      </ul>

      <AddRunnerForm horses={horses} onAdd={(horse) => setHorses((prev) => [...prev, horse])} />
    </Card>
  );
}

const INPUT = "h-10 w-full rounded-lg border border-line-strong bg-surface px-2 text-sm text-ink outline-none focus:border-brand";

function RunnerRow({
  horse, onChange, onRemove, canRemove,
}: {
  horse: HorseRunner;
  onChange: (patch: Partial<HorseRunner>) => void;
  onRemove: () => void;
  canRemove: boolean;
  key?: number;
}) {
  // Champs non contrôlés : un champ peut être vidé pendant la saisie sans être remis de force.
  const numberField = (field: "cote" | "redKm", label: string, min: number) => (
    <label className="block">
      <span className="mb-1 block text-xs text-ink-3 md:sr-only">{label}</span>
      <input
        inputMode="decimal"
        defaultValue={String(horse[field]).replace(".", ",")}
        aria-label={`${label} de ${horse.nom}`}
        onChange={(e: { target: { value: string } }) => {
          const value = parseDecimal(e.target.value);
          if (Number.isFinite(value) && value >= min) onChange({ [field]: value });
        }}
        onBlur={(e: { target: HTMLInputElement }) => {
          const value = parseDecimal(e.target.value);
          if (!Number.isFinite(value) || value < min) e.target.value = String(horse[field]).replace(".", ",");
        }}
        className={cx(INPUT, "tabular text-right")}
      />
    </label>
  );

  return (
    <li className="grid grid-cols-[2.25rem_minmax(0,1fr)_2.5rem] items-end gap-x-2 gap-y-2 py-3 md:grid-cols-[2.25rem_minmax(0,1fr)_4.5rem_4.5rem_5.5rem_2.5rem] md:items-center">
      <span className="flex h-10 items-center justify-center rounded-lg bg-surface-2 text-sm font-semibold text-ink">{horse.num}</span>
      <input
        value={horse.nom}
        aria-label={`Nom du cheval n°${horse.num}`}
        onChange={(e: { target: { value: string } }) => onChange({ nom: e.target.value })}
        className={cx(INPUT, "font-medium")}
      />
      <button
        type="button"
        onClick={onRemove}
        disabled={!canRemove}
        aria-label={`Retirer ${horse.nom}`}
        title={canRemove ? `Retirer ${horse.nom}` : `Il faut au moins ${MIN_RUNNERS} partants`}
        className="flex h-10 w-10 items-center justify-center rounded-lg text-ink-3 hover:bg-bad-soft hover:text-bad-text disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent md:order-last"
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </button>
      <div className="col-span-3 grid grid-cols-3 gap-2 md:contents">
        {numberField("cote", "Cote", 1.05)}
        {numberField("redKm", "Réd. km", 50)}
        <label className="block">
          <span className="mb-1 block text-xs text-ink-3 md:sr-only">Musique</span>
          <input
            value={horse.musique}
            aria-label={`Musique de ${horse.nom}`}
            onChange={(e: { target: { value: string } }) => onChange({ musique: e.target.value })}
            className={cx(INPUT, "font-mono uppercase")}
          />
        </label>
      </div>
    </li>
  );
}

function AddRunnerForm({ horses, onAdd }: { horses: HorseRunner[]; onAdd: (horse: HorseRunner) => void }) {
  const [nom, setNom] = useState("");
  const [cote, setCote] = useState("15");
  const [redKm, setRedKm] = useState("71");
  const [musique, setMusique] = useState("3a1a5a");
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();

  const submit = () => {
    const coteValue = parseDecimal(cote);
    const redKmValue = parseDecimal(redKm);
    if (horses.length >= MAX_RUNNERS) return setError(`Le modèle accepte au plus ${MAX_RUNNERS} partants.`);
    if (!nom.trim()) return setError("Indiquez le nom du cheval.");
    if (!Number.isFinite(coteValue) || coteValue < 1.05) return setError("La cote doit être au moins 1,05.");
    if (!Number.isFinite(redKmValue) || redKmValue < 50) return setError("La réduction kilométrique doit être d'au moins 50.");
    const num = horses.length > 0 ? Math.max(...horses.map((h) => h.num)) + 1 : 1;
    onAdd({ id: Date.now(), num, nom: nom.trim(), cote: coteValue, redKm: redKmValue, musique: musique.trim() || "1a" });
    setNom("");
    setError(null);
  };

  return (
    <form
      className="mt-4 rounded-xl bg-surface-2 p-3"
      onSubmit={(e: { preventDefault: () => void }) => {
        e.preventDefault();
        submit();
      }}
    >
      <p className="text-sm font-medium text-ink">Ajouter un partant</p>
      <div className="mt-2 grid grid-cols-3 gap-2 md:grid-cols-[minmax(0,1fr)_4.5rem_4.5rem_5.5rem_auto]">
        <label className="col-span-3 block md:col-span-1">
          <span className="mb-1 block text-xs text-ink-3">Nom</span>
          <input value={nom} onChange={(e: { target: { value: string } }) => setNom(e.target.value)} aria-describedby={errorId} className={INPUT} placeholder="Nom du cheval" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-ink-3">Cote</span>
          <input inputMode="decimal" value={cote} onChange={(e: { target: { value: string } }) => setCote(e.target.value)} className={cx(INPUT, "tabular text-right")} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-ink-3">Réd. km</span>
          <input inputMode="decimal" value={redKm} onChange={(e: { target: { value: string } }) => setRedKm(e.target.value)} className={cx(INPUT, "tabular text-right")} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-ink-3">Musique</span>
          <input value={musique} onChange={(e: { target: { value: string } }) => setMusique(e.target.value)} className={cx(INPUT, "font-mono uppercase")} />
        </label>
        <div className="col-span-3 flex items-end md:col-span-1">
          <Button type="submit" variant="primary" icon={Plus} size="sm" className="h-10 w-full">
            Ajouter
          </Button>
        </div>
      </div>
      <p id={errorId} role={error ? "alert" : undefined} className={cx("mt-2 text-xs", error ? "text-bad-text" : "text-ink-3")}>
        {error ?? "Musique : les dernières places, la plus récente d'abord (1a = 1er au trot attelé, 0 = au-delà de la 9e, D = disqualifié)."}
      </p>
    </form>
  );
}

const ChancesRanking = memo(function ChancesRanking({ analysis }: { analysis: PMUCRankResults }) {
  const rows = analysis.horses
    .map((horse, i) => {
      const m = analysis.marginalProbs[i] ?? [];
      return {
        horse,
        win: m[0] ?? 0,
        top3: (m[0] ?? 0) + (m[1] ?? 0) + (m[2] ?? 0),
        top5: m.slice(0, 5).reduce((a, b) => a + b, 0),
      };
    })
    .sort((a, b) => b.win - a.win);
  const maxWin = rows[0]?.win || 1;

  return (
    <Card className="p-4 sm:p-5">
      <CardHeader icon={Trophy} title="Chances de chaque cheval" subtitle="Du plus probable au moins probable." />
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-ink-3">
              <th scope="col" className="pb-2 font-medium">Cheval</th>
              <th scope="col" className="pb-2 font-medium">Gagnant</th>
              <th scope="col" className="whitespace-nowrap pb-2 pl-3 text-right font-medium">Dans les 3</th>
              <th scope="col" className="whitespace-nowrap pb-2 pl-3 text-right font-medium">Dans les 5</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map(({ horse, win, top3, top5 }) => (
              <tr key={horse.id}>
                <th scope="row" className="max-w-[11rem] py-2.5 pr-3 text-left font-medium text-ink">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="text-xs text-ink-3">{horse.num}</span>
                    <span className="truncate">{horse.nom}</span>
                  </div>
                </th>
                <td className="py-2.5 pr-3">
                  <div className="flex items-center gap-2">
                    <span className="hidden h-2 min-w-[2px] rounded-r-[4px] bg-series-1 sm:block" style={{ width: `${(win / maxWin) * 64}px` }} aria-hidden="true" />
                    <span className="tabular whitespace-nowrap font-semibold text-ink">{formatPct(win)}</span>
                  </div>
                </td>
                <td className="tabular whitespace-nowrap py-2.5 pl-3 text-right text-ink-2">{formatPct(top3, 0)}</td>
                <td className="tabular whitespace-nowrap py-2.5 pl-3 text-right text-ink-2">{formatPct(top5, 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
});

const TierceList = memo(function TierceList({ analysis }: { analysis: PMUCRankResults }) {
  const byNum = new Map(analysis.horses.map((h) => [h.num, h]));
  return (
    <Card className="p-4 sm:p-5">
      <CardHeader
        icon={Award}
        title="Tiercés les plus probables"
        subtitle="Arrivée exacte dans l'ordre. À jouer seulement si le rapport PMU dépasse la cote juste."
      />
      <ol className="mt-4 space-y-2">
        {analysis.topTierce.slice(0, 10).map((combo, index) => (
          <li key={combo.horseNums.join("-")} className="flex flex-col gap-2 rounded-xl bg-surface-2 p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <span className="tabular mt-0.5 w-5 shrink-0 text-sm font-semibold text-ink-3">{index + 1}</span>
              <ol className="flex min-w-0 flex-wrap gap-1.5">
                {combo.horseNums.map((num, place) => (
                  <li key={num} className="inline-flex items-center gap-1.5 rounded-lg bg-surface px-2 py-1 text-sm text-ink ring-1 ring-line">
                    <span className="text-xs text-ink-3">{place === 0 ? "1er" : `${place + 1}e`}</span>
                    <span className="font-medium">
                      n°{num} {byNum.get(num)?.nom ?? ""}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
            <dl className="flex shrink-0 gap-5 pl-8 text-sm sm:pl-0 sm:text-right">
              <div>
                <dt className="text-xs text-ink-3">Chance</dt>
                <dd className="tabular font-semibold text-ink">{formatPct(combo.probOrdre, 2)}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-3">Cote juste</dt>
                <dd className="tabular font-semibold text-ink">{decimal.format(combo.fairOdds)}</dd>
              </div>
            </dl>
          </li>
        ))}
      </ol>
    </Card>
  );
});

const QuinteCard = memo(function QuinteCard({ analysis }: { analysis: PMUCRankResults }) {
  const quinte = analysis.topQuinte[0];
  const byNum = new Map(analysis.horses.map((h) => [h.num, h]));
  if (!quinte) return null;
  return (
    <Card className="p-4 sm:p-5">
      <CardHeader icon={Award} title="Quinté le plus logique" subtitle="Les cinq meilleures chances de victoire, dans cet ordre." level={3} />
      <ol className="mt-4 space-y-1.5">
        {quinte.horseNums.map((num, place) => (
          <li key={num} className="flex items-center gap-3 rounded-xl bg-surface-2 px-3 py-2 text-sm">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface text-xs font-semibold text-ink ring-1 ring-line">
              {place + 1}
            </span>
            <span className="font-medium text-ink">
              n°{num} {byNum.get(num)?.nom ?? ""}
            </span>
          </li>
        ))}
      </ol>
      <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-3 text-sm">
        <div>
          <dt className="text-xs text-ink-3">Chance de cette arrivée</dt>
          <dd className="tabular font-semibold text-ink">{formatPct(quinte.probOrdre, 2)}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-3">Cote juste</dt>
          <dd className="tabular font-semibold text-ink">{formatInteger(quinte.fairOdds)} contre 1</dd>
        </div>
      </dl>
    </Card>
  );
});

function HowItWorks() {
  return (
    <Card className="p-4 sm:p-5">
      <CardHeader icon={BookOpen} title="Comment ces chances sont calculées" level={2} />
      <div className="mt-2">
        <Disclosure summary="Afficher l'explication">
          <div className="space-y-2 text-sm text-ink-2">
            <p>
              Chaque cheval reçoit une force : l'inverse de sa cote, ajustée par sa réduction kilométrique et par la moyenne
              de ses trois dernières places. Les chances de victoire sont ces forces ramenées à 100 %.
            </p>
            <p>
              Pour les places suivantes, le modèle de Plackett-Luce corrigé par Henery atténue l'écart entre favoris et
              outsiders, avec un coefficient par rang : {HENERY_THETA.map((t) => decimal.format(t)).join(" ; ")}.
            </p>
            <p>
              Les chances « dans les 3 » et « dans les 5 » sont calculées exactement, en tenant compte de tous les chevaux
              déjà placés. La cote juste est l'inverse de la probabilité : en dessous, le pari perd de l'argent en moyenne.
            </p>
          </div>
        </Disclosure>
      </div>
    </Card>
  );
}
