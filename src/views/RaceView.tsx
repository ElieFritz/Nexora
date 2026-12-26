import { Plus, X } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { analyzeRace, type Runner } from "../engine/horses";
import { chance, percent } from "../lib/format";
import { useStored } from "../lib/store";
import { Segmented } from "../lib/ui";

const START: Runner[] = [2.4, 4.8, 6.5, 9, 12, 18, 25, 32].map((odds, i) => ({ num: i + 1, name: "", odds }));
const MAX = 20;

function OddsInput({ runner, onChange }: { runner: Runner; onChange: (odds: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input inputMode="decimal" aria-label={`Cote du ${runner.num}`} value={draft ?? String(runner.odds).replace(".", ",")}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = Number(e.target.value.replace(",", "."));
        if (n > 1) onChange(n);
      }}
      onBlur={() => setDraft(null)}
      className="h-11 w-16 rounded-xl bg-soft text-center font-semibold" />
  );
}

export function RaceView() {
  const [runners, setRunners] = useStored<Runner[]>("nexora:race", START);
  const [size, setSize] = useState<3 | 4 | 5>(3);
  const field = useDeferredValue(runners);
  const race = useMemo(() => analyzeRace(field, size), [field, size]);
  const add = () => setRunners([...runners, { num: Math.max(0, ...runners.map((r) => r.num)) + 1, name: "", odds: 15 }]);

  return (
    <div className="grid items-start gap-12 lg:grid-cols-2 lg:gap-16">
      <section>
        <div className="flex items-baseline justify-between text-[15px] text-mute"><h2 className="wide text-2xl text-ink">Partants</h2><span>Dans les 3 premiers</span></div>
        <ul className="mt-4 divide-y divide-line">
          {runners.map((r, i) => (
            <li key={r.num} className="flex items-center gap-3 py-2">
              <span className="wide w-9 text-xl">{r.num}</span>
              <OddsInput runner={r} onChange={(odds) => setRunners(runners.map((x) => (x.num === r.num ? { ...x, odds } : x)))} />
              <span className="h-1.5 flex-1 rounded-full bg-line"><span className="block h-full rounded-full bg-slip" style={{ width: `${(race.top3[i] ?? 0) * 100}%` }} /></span>
              <span className="w-12 text-right font-bold">{percent(race.top3[i] ?? 0)}</span>
              <button aria-label={`Retirer le ${r.num}`} disabled={runners.length <= 6} onClick={() => setRunners(runners.filter((x) => x.num !== r.num))}
                className="-mr-3 grid size-11 place-items-center rounded-full text-mute hover:bg-soft disabled:opacity-20"><X className="size-4" /></button>
            </li>
          ))}
        </ul>
        {runners.length < MAX && <button onClick={add} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-soft font-semibold hover:bg-line"><Plus className="size-5" />Partant</button>}
      </section>
      <section className="lg:sticky lg:top-6">
        <Segmented label="Pari" value={size} onChange={setSize} options={[[3, "Tiercé"], [4, "Quarté"], [5, "Quinté"]]} />
        <div className="slip-edge mt-6 bg-slip px-5 py-8 text-slip-ink sm:px-8">
          <div className="grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem] text-right text-[13px]"><span /><span>Désordre</span><span>Ordre</span></div>
          <ol>
            {race.combos.map((c, i) => (
              <li key={c.nums.join()} className={`grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem] items-baseline py-3 text-right ${i ? "border-t-2 border-dashed border-slip-ink/25" : ""}`}>
                <span className={`wide text-left ${i ? "text-xl" : "text-3xl"}`}>{c.nums.join(" ")}</span>
                <span className="font-bold">{chance(c.any)}</span>
                <span>{chance(c.ordered)}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>
    </div>
  );
}
