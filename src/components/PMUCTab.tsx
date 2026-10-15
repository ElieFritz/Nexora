import React, { memo, useCallback, useDeferredValue, useMemo, useState } from "react";
import { Award, BookOpen, CalendarDays, Flag, RefreshCw, RotateCcw, Trash2, Trophy, Users } from "lucide-react";
import type { HorseRunner, PMUCRankResults, PmuCourse, PmuReunion, PmuRunner } from "../types";
import type { Tone } from "../lib/labels";
import { HENERY_THETA, MAX_RUNNERS, analyzePMUCHenery } from "../utils/pmuc";
import { formatInteger, formatOdds, formatPct } from "../lib/format";
import { parisDate, usePmuProgramme, usePmuRace } from "../hooks/usePmu";
import { Badge, Button, Callout, Card, CardHeader, Disclosure, EmptyState, PageHeader, Segmented, cx } from "./ui";

/** Il faut au moins trois chevaux cotés pour classer un tiercé. */
const MIN_RUNNERS = 3;

const DAYS = [
  { value: 0, label: "Aujourd'hui" },
  { value: 1, label: "Demain" },
];

const DISCIPLINES: Record<string, string> = {
  ATTELE: "Attelé",
  MONTE: "Monté",
  PLAT: "Plat",
  HAIE: "Haies",
  STEEPLECHASE: "Steeple-chase",
  CROSS: "Cross",
};

const decimal = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const timeFormat = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });
const dayFormat = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const parseDecimal = (text: string) => parseFloat(text.replace(",", "."));

function formatTime(iso: string | null): string {
  return iso ? timeFormat.format(new Date(iso)) : "";
}

/** « LES SABLES D OLONNE » -> « Les Sables D Olonne » ; casse mixte gardée, espaces multiples réduits. */
function prettyName(raw: string): string {
  const name = raw.replace(/\s+/g, " ").trim();
  if (name !== name.toUpperCase()) return name;
  return name.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, sep: string, letter: string) => sep + letter.toUpperCase());
}

function disciplineLabel(course: PmuCourse): string {
  const discipline = DISCIPLINES[course.discipline] ?? prettyName(course.discipline);
  return [discipline, course.distance ? `${formatInteger(course.distance)} m` : ""].filter(Boolean).join(" · ");
}

/** Départ donné, arrivée pas encore validée : les paris sont fermés. */
const RUNNING = /DEPART_CONFIRME|EN_COURS|ARRETEE|SUSPENDUE/;

function isRunning(course: PmuCourse): boolean {
  return !course.terminee && RUNNING.test(course.statut);
}

function courseState(course: PmuCourse): { label: string; tone: Tone } | null {
  if (course.statut.startsWith("COURSE_ANNULEE")) return { label: "Annulée", tone: "bad" };
  if (course.terminee) return { label: "Terminée", tone: "neutral" };
  if (isRunning(course)) return { label: "En course", tone: "warn" };
  if (course.statut && course.statut !== "PROGRAMMEE") return { label: "Départ imminent", tone: "warn" };
  return null;
}

/** Première course encore ouverte aux paris d'une réunion, sinon sa première course pas encore courue. */
function firstOpenCourse(reunion: PmuReunion): number | null {
  const open = reunion.courses.find((c) => !c.terminee && !isRunning(c));
  return (open ?? reunion.courses.find((c) => !c.terminee) ?? reunion.courses[0])?.num ?? null;
}

/** Course proposée par défaut : la prochaine encore ouverte aux paris, toutes réunions confondues. */
function nextRace(reunions: PmuReunion[]): { reunion: number; course: number } | null {
  let best: { reunion: number; course: number; time: number } | null = null;
  for (const reunion of reunions) {
    for (const course of reunion.courses) {
      if (course.terminee || isRunning(course)) continue;
      const time = course.heureDepart ? Date.parse(course.heureDepart) : Number.POSITIVE_INFINITY;
      if (!best || time < best.time) best = { reunion: reunion.num, course: course.num, time };
    }
  }
  if (best) return { reunion: best.reunion, course: best.course };
  const first = reunions[0];
  const course = first ? firstOpenCourse(first) : null;
  return first && course !== null ? { reunion: first.num, course } : null;
}

/** Partants analysables : ceux qui ont une cote PMU. La réduction kilométrique, inconnue avant la course, vaut 0. */
function toHorses(runners: PmuRunner[]): HorseRunner[] {
  return runners
    .filter((r) => r.cote !== null)
    .slice(0, MAX_RUNNERS)
    .map((r) => ({ id: r.num, num: r.num, nom: r.nom, cote: r.cote as number, redKm: 0, musique: r.musique, jockey: r.driver }));
}

/** Onglet PMU : les vraies courses du jour, qui a le plus de chances, et quelles arrivées sont les plus probables. */
export const PMUCTab: React.FC = () => {
  const [dayOffset, setDayOffset] = useState(0);
  const date = parisDate(dayOffset);
  const programme = usePmuProgramme(date);
  const [picked, setPicked] = useState<{ date: string; reunion: number; course: number } | null>(null);

  const reunions = programme.reunions;
  const fallback = useMemo(() => nextRace(reunions), [reunions]);
  const pickedExists =
    picked !== null &&
    picked.date === date &&
    reunions.some((r) => r.num === picked.reunion && r.courses.some((c) => c.num === picked.course));
  const selection = pickedExists ? picked : fallback;
  const reunion = reunions.find((r) => r.num === selection?.reunion) ?? null;
  const course = reunion?.courses.find((c) => c.num === selection?.course) ?? null;

  const race = usePmuRace(date, reunion && course ? reunion.num : null, reunion && course ? course.num : null);

  // Les modifications de l'utilisateur valent pour une course et un chargement donnés.
  const raceKey = `${date}:${reunion?.num}:${course?.num}:${race.fetchedAt ?? 0}`;
  const baseHorses = useMemo(() => (race.runners ? toHorses(race.runners) : []), [race.runners]);
  const [edits, setEdits] = useState<{ key: string; horses: HorseRunner[] } | null>(null);
  // Les champs de saisie ne sont pas contrôlés : un rétablissement doit les recréer.
  const [resets, setResets] = useState(0);
  const edited = edits !== null && edits.key === raceKey;
  const horses = edited ? edits.horses : baseHorses;
  const updateHorses = useCallback(
    (update: (prev: HorseRunner[]) => HorseRunner[]) =>
      setEdits((prev) => ({ key: raceKey, horses: update(prev && prev.key === raceKey ? prev.horses : baseHorses) })),
    [raceKey, baseHorses],
  );

  // Le calcul suit la saisie sans jamais la ralentir. La valeur différée porte la course
  // dont elle vient : le résultat d'une autre course n'est jamais affiché, même un instant.
  const current = useMemo(() => ({ key: raceKey, horses }), [raceKey, horses]);
  const deferred = useDeferredValue(current);
  const deferredAnalysis = useMemo(
    () => (deferred.horses.length >= MIN_RUNNERS ? analyzePMUCHenery(deferred.horses) : null),
    [deferred],
  );
  const analysis = deferred.key === raceKey ? deferredAnalysis : null;

  const select = (reunionNum: number, courseNum: number | null) => {
    if (courseNum !== null) setPicked({ date, reunion: reunionNum, course: courseNum });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Courses PMU"
        subtitle="Les courses du jour avec leurs partants et leurs cotes PMU réelles. Choisissez une course : les chances de chaque cheval sont calculées aussitôt."
      />

      <RacePicker
        dayOffset={dayOffset}
        onDayChange={setDayOffset}
        date={date}
        reunions={reunions}
        loading={programme.loading}
        error={programme.error}
        onRetry={programme.reload}
        selectedReunion={reunion?.num ?? null}
        selectedCourse={course?.num ?? null}
        onSelect={select}
      />

      {reunion && course && (
        <>
          <RaceSummary
            reunion={reunion}
            course={course}
            runners={race.runners}
            fetchedAt={race.fetchedAt}
            loading={race.loading}
            edited={edited}
            onRefresh={() => {
              setEdits(null);
              race.reload();
            }}
            onReset={() => {
              setEdits(null);
              setResets((n) => n + 1);
            }}
          />

          {race.error ? (
            <Callout
              tone="bad"
              role="alert"
              title="Partants indisponibles"
              action={<Button icon={RefreshCw} onClick={race.reload}>Réessayer</Button>}
            >
              {race.error}
            </Callout>
          ) : !race.runners || (horses.length >= MIN_RUNNERS && !analysis) ? (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2" role="status" aria-label="Chargement des partants">
              <div className="h-96 animate-pulse rounded-2xl bg-surface" />
              <div className="h-96 animate-pulse rounded-2xl bg-surface" />
            </div>
          ) : horses.length < MIN_RUNNERS || !analysis ? (
            <EmptyState icon={Flag} title="Cotes pas encore disponibles">
              Les cotes PMU de cette course ne sont pas encore publiées : sans elles, les chances ne peuvent pas être
              calculées. Elles apparaissent en général le jour de la course.
            </EmptyState>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <RunnersEditor key={`${raceKey}:${resets}`} horses={horses} setHorses={updateHorses} />
                <ChancesRanking analysis={analysis} />
              </div>
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
                <TierceList analysis={analysis} />
                <QuinteCard analysis={analysis} />
              </div>
            </>
          )}
        </>
      )}

      <HowItWorks />
    </div>
  );
};

interface RacePickerProps {
  dayOffset: number;
  onDayChange: (offset: number) => void;
  date: string;
  reunions: PmuReunion[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  selectedReunion: number | null;
  selectedCourse: number | null;
  onSelect: (reunion: number, course: number | null) => void;
}

function RacePicker({
  dayOffset, onDayChange, date, reunions, loading, error, onRetry, selectedReunion, selectedCourse, onSelect,
}: RacePickerProps) {
  const reunion = reunions.find((r) => r.num === selectedReunion) ?? null;
  const dayLabel = dayFormat.format(new Date(`${date}T12:00:00Z`));

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <CardHeader icon={CalendarDays} title="Choisir une course" subtitle={dayLabel.charAt(0).toUpperCase() + dayLabel.slice(1)} />
        <Segmented label="Jour du programme" value={dayOffset} onChange={onDayChange} options={DAYS} className="w-full sm:w-64" />
      </div>

      {error ? (
        <div className="mt-4">
          <Callout tone="bad" role="alert" title="Programme PMU indisponible" action={<Button icon={RefreshCw} onClick={onRetry}>Réessayer</Button>}>
            {error}
          </Callout>
        </div>
      ) : loading && reunions.length === 0 ? (
        <div className="mt-4 space-y-3" role="status" aria-label="Chargement du programme">
          <div className="h-9 animate-pulse rounded-full bg-surface-2" />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-20 animate-pulse rounded-xl bg-surface-2" />
            ))}
          </div>
        </div>
      ) : reunions.length === 0 ? (
        <p className="mt-4 text-sm text-ink-2">Aucune réunion PMU n'est programmée ce jour-là.</p>
      ) : (
        <>
          <div role="group" aria-label="Réunions" className="-mx-4 mt-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
            {reunions.map((r) => (
              <button
                key={r.num}
                type="button"
                aria-pressed={r.num === selectedReunion}
                onClick={() => onSelect(r.num, firstOpenCourse(r))}
                className={cx(
                  "h-9 shrink-0 whitespace-nowrap rounded-full px-3 text-sm font-medium transition-colors",
                  r.num === selectedReunion ? "bg-ink text-canvas" : "bg-surface text-ink-2 ring-1 ring-line hover:text-ink",
                )}
              >
                R{r.num} · {prettyName(r.hippodrome)}
                {r.pays && r.pays !== "FRA" && <span className="ml-1 text-xs opacity-70">{r.pays}</span>}
              </button>
            ))}
          </div>

          {reunion && (
            <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4" aria-label={`Courses de la réunion ${reunion.num}`}>
              {reunion.courses.map((c) => {
                const selected = c.num === selectedCourse;
                const state = courseState(c);
                return (
                  <li key={c.num}>
                    <button
                      type="button"
                      aria-pressed={selected}
                      onClick={() => onSelect(reunion.num, c.num)}
                      className={cx(
                        "flex h-full w-full flex-col gap-1 rounded-xl p-3 text-left transition-colors",
                        selected ? "bg-brand-soft ring-2 ring-brand" : "bg-surface-2 hover:ring-1 hover:ring-line-strong",
                        c.terminee && !selected && "opacity-70",
                      )}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-ink">C{c.num}</span>
                        <span className="tabular text-sm text-ink-2">{formatTime(c.heureDepart)}</span>
                      </span>
                      <span className="truncate text-xs text-ink-3">{disciplineLabel(c)}</span>
                      {(c.quinte || state) && (
                        <span className="flex flex-wrap gap-1">
                          {c.quinte && <Badge tone="brand">Quinté+</Badge>}
                          {state && <Badge tone={state.tone}>{state.label}</Badge>}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}

interface RaceSummaryProps {
  reunion: PmuReunion;
  course: PmuCourse;
  runners: PmuRunner[] | null;
  fetchedAt: number | null;
  loading: boolean;
  edited: boolean;
  onRefresh: () => void;
  onReset: () => void;
}

function RaceSummary({ reunion, course, runners, fetchedAt, loading, edited, onRefresh, onReset }: RaceSummaryProps) {
  const withoutOdds = runners ? runners.filter((r) => r.cote === null).length : 0;
  const direct = runners ? runners.some((r) => r.coteType === "direct") : false;
  const state = courseState(course);
  // Les déclarés partants incluent les chevaux retirés depuis : seuls les partants confirmés comptent.
  const starters = runners ? runners.length : course.partants;
  const withdrawn = runners && course.partants !== null ? Math.max(0, course.partants - runners.length) : 0;
  const context = [`R${reunion.num} C${course.num}`, prettyName(reunion.hippodrome), formatTime(course.heureDepart)].filter(Boolean).join(" · ");

  return (
    <Card className="p-4 sm:p-5" as="section">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs text-ink-3">{context}</p>
          <h2 className="mt-0.5 text-lg font-semibold text-ink">{prettyName(course.libelle)}</h2>
          <p className="mt-0.5 text-sm text-ink-2">
            {disciplineLabel(course)}
            {starters ? ` · ${starters} partants` : ""}
            {withdrawn > 0 ? ` · ${withdrawn} non-partant${withdrawn > 1 ? "s" : ""}` : ""}
          </p>
          {(course.quinte || state) && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {course.quinte && <Badge tone="brand">Quinté+</Badge>}
              {state && <Badge tone={state.tone}>{state.label}</Badge>}
            </div>
          )}
        </div>
        <Button icon={RefreshCw} loading={loading} onClick={onRefresh} className="w-full sm:w-auto">
          Actualiser les cotes
        </Button>
      </div>

      {runners && (
        <p className="mt-3 text-sm text-ink-2">
          {direct ? "Cotes PMU en direct" : "Cotes de référence du matin"}
          {fetchedAt ? `, relevées à ${timeFormat.format(new Date(fetchedAt))}` : ""}.
          {withoutOdds > 0 && ` ${withoutOdds} partant${withoutOdds > 1 ? "s" : ""} sans cote ${withoutOdds > 1 ? "ne sont" : "n'est"} pas pris en compte.`}
        </p>
      )}

      {course.arrivee && (
        <div className="mt-3">
          <Callout tone="good" title="Arrivée officielle">
            {course.arrivee.map((group) => group.join(" et ")).join(" - ")}
            {course.arrivee.some((group) => group.length > 1) && " (« et » : ex aequo)"}
          </Callout>
        </div>
      )}

      {edited && (
        <div className="mt-3 flex flex-col gap-2 rounded-xl bg-surface-2 p-3 text-sm text-ink-2 sm:flex-row sm:items-center sm:justify-between">
          <span>Vous avez modifié des valeurs : les chances tiennent compte de vos changements.</span>
          <Button size="sm" icon={RotateCcw} onClick={onReset}>
            Rétablir les données PMU
          </Button>
        </div>
      )}
    </Card>
  );
}

function RunnersEditor({ horses, setHorses }: { horses: HorseRunner[]; setHorses: (update: (prev: HorseRunner[]) => HorseRunner[]) => void; key?: string }) {
  const update = (id: number, patch: Partial<HorseRunner>) =>
    setHorses((prev) => prev.map((h) => (h.id === id ? { ...h, ...patch } : h)));
  const remove = (id: number) => setHorses((prev) => (prev.length > MIN_RUNNERS ? prev.filter((h) => h.id !== id) : prev));

  return (
    <Card className="p-4 sm:p-5">
      <CardHeader
        icon={Users}
        title="Partants"
        subtitle={`${horses.length} chevaux cotés. Ajustez une cote ou retirez un non-partant : les chances se recalculent aussitôt.`}
      />

      <div className="mt-4 hidden grid-cols-[2.25rem_minmax(0,1fr)_4.5rem_4.5rem_5.5rem_2.5rem] gap-x-2 border-b border-line pb-2 text-xs font-medium text-ink-3 md:grid">
        <span>N°</span>
        <span>Cheval</span>
        <span>Cote</span>
        <span>Réd. km</span>
        <span>Musique</span>
        <span className="sr-only">Retirer</span>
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
      <p className="mt-3 text-xs text-ink-3">
        Réduction kilométrique facultative, au trot seulement : le PMU ne la publie pas avant la course. Musique : les
        dernières places, la plus récente d'abord (1a = 1er au trot attelé, 0 = au-delà de la 9e, D = disqualifié).
      </p>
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
  const coteText = String(horse.cote).replace(".", ",");
  const redKmText = horse.redKm > 0 ? String(horse.redKm).replace(".", ",") : "";

  return (
    <li className="grid grid-cols-[2.25rem_minmax(0,1fr)_2.5rem] items-end gap-x-2 gap-y-2 py-3 md:grid-cols-[2.25rem_minmax(0,1fr)_4.5rem_4.5rem_5.5rem_2.5rem] md:items-center">
      <span className="flex h-10 items-center justify-center rounded-lg bg-surface-2 text-sm font-semibold text-ink">{horse.num}</span>
      <div className="min-w-0 self-center">
        <p className="truncate text-sm font-medium text-ink">{horse.nom}</p>
        {horse.jockey && <p className="truncate text-xs text-ink-3">{horse.jockey}</p>}
      </div>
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
        <label className="block">
          <span className="mb-1 block text-xs text-ink-3 md:sr-only">Cote</span>
          <input
            inputMode="decimal"
            defaultValue={coteText}
            aria-label={`Cote de ${horse.nom}`}
            onChange={(e: { target: { value: string } }) => {
              const value = parseDecimal(e.target.value);
              if (Number.isFinite(value) && value >= 1.05) onChange({ cote: value });
            }}
            onBlur={(e: { target: HTMLInputElement }) => {
              const value = parseDecimal(e.target.value);
              if (!Number.isFinite(value) || value < 1.05) e.target.value = String(horse.cote).replace(".", ",");
            }}
            className={cx(INPUT, "tabular text-right")}
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-ink-3 md:sr-only">Réd. km</span>
          <input
            inputMode="decimal"
            defaultValue={redKmText}
            placeholder="—"
            aria-label={`Réduction kilométrique de ${horse.nom}, facultative`}
            onChange={(e: { target: { value: string } }) => {
              const text = e.target.value.trim();
              if (text === "") return onChange({ redKm: 0 });
              const value = parseDecimal(text);
              if (Number.isFinite(value) && value >= 50) onChange({ redKm: value });
            }}
            onBlur={(e: { target: HTMLInputElement }) => {
              const text = e.target.value.trim();
              const value = parseDecimal(text);
              if (text !== "" && (!Number.isFinite(value) || value < 50)) {
                e.target.value = horse.redKm > 0 ? String(horse.redKm).replace(".", ",") : "";
              }
            }}
            className={cx(INPUT, "tabular text-right")}
          />
        </label>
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
                  <span className="block text-xs font-normal text-ink-3">cote {formatOdds(horse.cote)}</span>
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
      <CardHeader icon={Award} title="Arrivée la plus logique" subtitle="Les cinq meilleures chances de victoire, dans cet ordre." level={3} />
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
              Le programme, les partants et les cotes viennent du PMU. La cote utilisée est le dernier rapport probable
              simple gagnant en direct, ou à défaut la cote de référence du matin.
            </p>
            <p>
              Chaque cheval reçoit une force : l'inverse de sa cote, ajustée par la moyenne de ses trois dernières places
              et, si vous la renseignez, par sa réduction kilométrique. Les chances de victoire sont ces forces ramenées à
              100 %.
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
