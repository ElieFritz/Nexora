import { Check, ChevronDown, Copy, Minus, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useDeferredValue, useMemo, useState } from "react";
import { label } from "../engine/markets";
import { bestSize, buildPool, buildSeries, type Ticket, type TicketStyle } from "../engine/tickets";
import type { Leg } from "../engine/types";
import { chance, kickoff, money, odds, percent } from "../lib/format";
import { useStored, type SavedTicket } from "../lib/store";
import { Amount, Empty, Segmented, secondary } from "../lib/ui";

interface Plan { stake: number; gain: number; size: number; style: TicketStyle; minProb: number; count: number }

type Preset = [name: string, plan: Omit<Plan, "stake" | "gain"> & { factor: number }];

/** Raccourcis adaptés au nombre de matchs réellement disponibles. */
function presets(available: number): Preset[] {
  const all = Math.min(100, available);
  const series = [10, 5, 3].find((n) => n * 10 <= available);
  return [
    ["Sûr", { factor: 2, size: 5, style: "all", minProb: 0.8, count: 1 }],
    ...(series ? [[`${series} × 10 matchs`, { factor: 10, size: 10, style: "all", minProb: 0, count: series }] as Preset] : []),
    ...(all > 10 ? [[`${all} matchs`, { factor: 2000, size: all, style: "all", minProb: all > 50 ? 0.8 : 0, count: 1 }] as Preset] : []),
    ["Scores + nuls", { factor: 1000, size: Math.min(5, available), style: "mixed", minProb: 0, count: 1 }],
    ["3 scores exacts", { factor: 300, size: 3, style: "score", minProb: 0, count: 1 }],
  ];
}

const average = (legs: Leg[]) => {
  const n = legs.reduce((s, l) => s + l.prob, 0);
  return n < 3 ? n.toFixed(1).replace(".", ",") : String(Math.round(n));
};
const wideScreen = window.matchMedia("(min-width: 1024px)").matches;

export function TicketView({ picks, onSave }: { picks: Leg[]; onSave: (t: SavedTicket[]) => void }) {
  const [plan, setPlan] = useStored<Plan>("nexora:plan", { stake: 500, gain: 25000, size: 10, style: "all", minProb: 0, count: 1 });
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [shown, setShown] = useState(0);
  const [done, setDone] = useState<"saved" | "copied" | null>(null);
  const change = (p: Partial<Plan>) => { setPlan((old) => ({ ...old, ...p })); setDone(null); setShown(0); };

  const available = useMemo(() => new Set(picks.map((p) => p.matchId)).size, [picks]);
  const live = useDeferredValue(plan);
  const pool = useMemo(
    () => buildPool(picks.filter((p) => !excluded.has(p.matchId)), live.style, live.minProb),
    [picks, excluded, live.style, live.minProb]);
  const limit = Math.min(100, Math.floor(pool.length / live.count));
  const mixed = live.style === "mixed";
  const least = mixed ? 2 : 1;
  const size = Math.min(Math.max(live.size, least), limit);
  const target = Math.max(1, live.gain / live.stake);
  const tickets = useMemo(() => buildSeries(pool, size, target, live.count, mixed), [pool, size, target, live.count, mixed]);
  const better = useMemo(() => bestSize(pool, target, Math.min(20, limit), mixed), [pool, target, limit, mixed]);

  const ticket: Ticket | undefined = tickets[Math.min(shown, tickets.length - 1)];
  const anyWin = 1 - tickets.reduce((x, t) => x * (1 - t.prob), 1);

  const save = () => {
    const createdAt = new Date().toISOString();
    onSave(tickets.map((t) => ({ ...t, id: crypto.randomUUID(), createdAt, stake: plan.stake })));
    setDone("saved");
  };
  const copy = async () => {
    const text = tickets.map((t) => [
      ...t.legs.map((l) => `${l.home} – ${l.away} : ${label(l.market, l.home, l.away)} (${odds(l.odds)})`),
      `Cote ${odds(t.odds)}`,
    ].join("\n")).join("\n\n");
    try { await navigator.clipboard.writeText(text); setDone("copied"); } catch { /* presse-papiers refusé */ }
  };

  return (
    <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-16">
      <section className="min-w-0 space-y-6 lg:space-y-8 lg:sticky lg:top-6">
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          {presets(available).map(([name, { factor, ...p }]) => (
            <button key={name} onClick={() => { change({ ...p, gain: plan.stake * factor }); }}
              className="h-11 shrink-0 rounded-full border border-line px-5 font-medium transition hover:border-ink active:scale-95">{name}</button>
          ))}
        </div>
        <Amount big label="Je vise" value={plan.gain} onChange={(gain) => change({ gain })} />
        <div className="grid grid-cols-2 items-end gap-6">
          <Amount label="Mise" value={plan.stake} max={1e7} onChange={(stake) => change({ stake })} />
          <div>
            <p className="text-[15px] text-mute">Tickets</p>
            <div className="mt-1"><Segmented label="Nombre de tickets" value={plan.count} onChange={(count) => change({ count })} options={[[1, "1"], [3, "3"], [5, "5"], [10, "10"]]} /></div>
          </div>
        </div>
        <label className="block">
          <span className="flex items-baseline justify-between"><span className="text-[15px] text-mute">Matchs</span><span className="wide text-2xl">{size}</span></span>
          <input type="range" className="range" min={least} max={Math.max(least, limit)} value={Math.max(least, size)} disabled={limit <= least}
            style={{ "--at": `${limit > least ? ((size - least) / (limit - least)) * 100 : 100}%` } as React.CSSProperties}
            onChange={(e) => change({ size: Number(e.target.value) })} />
        </label>
        <details open={wideScreen} className="group">
          <summary className="flex h-11 list-none items-center justify-between font-medium lg:hidden [&::-webkit-details-marker]:hidden">
            Réglages<ChevronDown aria-hidden className="size-5 transition-transform group-open:rotate-180" />
          </summary>
          <div className="space-y-8 pt-3 lg:pt-0">
        <Segmented label="Type de pari" value={plan.style} onChange={(style) => change({ style, minProb: style === "score" || style === "mixed" ? 0 : plan.minProb })}
          options={[["all", "Tous"], ["result", "1N2"], ["goals", "Buts"], ["score", "Score"], ["mixed", "Score + nul"]]} />
        {plan.style !== "score" && plan.style !== "mixed" && (
          <div>
            <p className="mb-2 text-[15px] text-mute">Fiabilité par match</p>
            <Segmented label="Fiabilité par match" value={plan.minProb} onChange={(minProb) => change({ minProb })}
              options={[[0, "Libre"], [0.7, "70 %"], [0.8, "80 %"], [0.9, "90 %"]]} />
          </div>
        )}
          </div>
        </details>
      </section>

      {!ticket ? (
        <Empty title={limit < least ? "Pas assez de matchs pour ce réglage" : "Gain hors d'atteinte avec ce réglage"}>
          {plan.minProb > 0 && <button className={secondary} onClick={() => change({ minProb: 0 })}>Fiabilité libre</button>}
          {plan.count > 1 && <button className={secondary} onClick={() => change({ count: 1 })}>Un seul ticket</button>}
        </Empty>
      ) : (
        <section aria-label="Ticket" className="min-w-0">
          <div className="slip-edge bg-slip px-5 py-8 text-slip-ink sm:px-8">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="text-[15px]">{tickets.length > 1 ? "Au moins un gagnant" : "Chance de gagner"}</p>
                <p className="wide text-4xl sm:text-5xl" aria-live="polite">{chance(anyWin)}</p>
              </div>
              <div className="text-right">
                <p className="text-[15px]">Cote</p>
                <p className="wide text-2xl">{odds(ticket.odds)}</p>
              </div>
            </div>

            <div aria-hidden className="my-7 grid gap-1.5" style={{ gridTemplateColumns: `repeat(${size > 50 ? 20 : size > 12 ? 10 : size}, minmax(0, 1fr))` }}>
              {ticket.legs.map((l, i) => (
                <motion.span key={i} initial={false} animate={{ opacity: 0.16 + 0.84 * l.prob ** 2 }}
                  className={size > 12 ? "aspect-square rounded-full bg-slip-ink" : "h-9 rounded-lg bg-slip-ink"} />
              ))}
            </div>

            <dl className="grid grid-cols-3 gap-3 border-t-2 border-dashed border-slip-ink/40 pt-5">
              {[
                ["Gain", money(plan.stake * ticket.odds)],
                ["Réussis en moyenne", `${average(ticket.legs)} / ${ticket.legs.length}`],
                ["Rendu pour 100\u00a0F", money(100 * ticket.odds * ticket.prob)],
              ].map(([k, v]) => (
                <div key={k} className="flex flex-col justify-between gap-1"><dt className="text-[13px] leading-tight">{k}</dt><dd className="text-lg font-bold">{v}</dd></div>
              ))}
            </dl>
          </div>

          {better && tickets.length === 1 && better.legs.length < size && better.prob > ticket.prob * 1.15 && (
            <button onClick={() => change({ size: better.legs.length })}
              className="mt-4 flex w-full items-center justify-between gap-3 rounded-2xl bg-soft px-5 py-4 text-left transition hover:bg-line">
              <span className="flex items-center gap-3 font-medium"><Minus aria-hidden className="size-5 shrink-0" />Même gain avec {better.legs.length} match{better.legs.length > 1 ? "s" : ""}</span>
              <span className="shrink-0 font-bold">{chance(better.prob)}</span>
            </button>
          )}

          <div className="mt-4 grid grid-cols-2 gap-3">
            <button className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-ink font-semibold text-bg transition active:scale-[.97] disabled:opacity-60" onClick={save} disabled={done === "saved"}>
              {done === "saved" ? <><Check className="size-5" />Enregistré</> : "Enregistrer"}
            </button>
            <button className={secondary} onClick={copy}>{done === "copied" ? <Check className="size-5" /> : <Copy className="size-5" />}{done === "copied" ? "Copié" : "Copier"}</button>
          </div>

          {tickets.length > 1 && (
            <div className="mt-8">
              <Segmented label="Ticket affiché" value={shown} onChange={setShown} options={tickets.map((_, i) => [i, String(i + 1)])} />
            </div>
          )}

          <ul className="mt-6 divide-y divide-line">
            <AnimatePresence initial={false} mode="popLayout">
              {ticket.legs.map((l) => (
                <motion.li key={l.matchId} layout={size <= 30} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                  className="flex items-center gap-3 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{label(l.market, l.home, l.away)}</p>
                    <p className="truncate text-[15px] text-mute">{l.home} – {l.away} · {kickoff(l.kickoff)}</p>
                  </div>
                  <span className="text-[15px] text-mute">{percent(l.prob)}</span>
                  <span className="w-14 text-right font-bold">{l.estimated && <span aria-label="environ" className="font-normal text-mute">≈</span>}{odds(l.odds)}</span>
                  <button aria-label={`Retirer ${l.home} – ${l.away}`} onClick={() => { setExcluded((s) => new Set(s).add(l.matchId)); setDone(null); }}
                    className="-mr-3 grid size-11 shrink-0 place-items-center rounded-full text-mute hover:bg-soft hover:text-ink"><X className="size-4" /></button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </section>
      )}
    </div>
  );
}
