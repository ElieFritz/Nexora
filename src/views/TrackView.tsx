import { Trash2 } from "lucide-react";
import report from "../data/backtest.json";
import { label } from "../engine/markets";
import { chance, kickoff, money, number, percent } from "../lib/format";
import { legOutcome, ticketOutcome, type Outcome, type SavedTicket } from "../lib/store";

interface Report {
  matches: number; from: string; to: string;
  levels: Array<{ min: number; n: number; hit: number; odds: number; }>;
}

const DOT: Record<Outcome, string> = { won: "bg-win", lost: "bg-slip", pending: "bg-line" };
const WORD: Record<Outcome, string> = { won: "Gagné", lost: "Perdu", pending: "En cours" };

export function TrackView({ tickets, onRemove }: { tickets: SavedTicket[]; onRemove: (id: string) => void }) {
  const audit = report as Report | null;
  const settled = tickets.flatMap((t) => t.legs).filter((l) => l.score);
  const hit = settled.filter((l) => legOutcome(l) === "won").length;
  const closed = tickets.filter((t) => ticketOutcome(t) !== "pending");
  const net = closed.reduce((s, t) => s + (ticketOutcome(t) === "won" ? t.stake * t.odds : 0) - t.stake, 0);

  return (
    <div className="mx-auto max-w-3xl space-y-16">
      <section>
        <h2 className="wide text-2xl">Mes tickets</h2>
        {settled.length > 0 && (
          <dl className="mt-6 grid grid-cols-3 gap-4">
            {[
              ["Réussis", percent(hit / settled.length)],
              ["Annoncés", percent(settled.reduce((s, l) => s + l.prob, 0) / settled.length)],
              ["Bilan", `${net > 0 ? "+" : net < 0 ? "−" : ""}${money(Math.abs(net))}`],
            ].map(([k, v]) => <div key={k}><dt className="text-[15px] text-mute">{k}</dt><dd className="wide text-2xl sm:text-4xl">{v}</dd></div>)}
          </dl>
        )}
        {!tickets.length && <p className="mt-4 text-mute">Les tickets enregistrés se vérifient ici tout seuls.</p>}
        <ul className="mt-6 divide-y divide-line">
          {tickets.map((t) => {
            const outcome = ticketOutcome(t);
            return (
              <li key={t.id} className="flex items-start gap-2 py-4">
                <details className="group min-w-0 flex-1">
                  <summary className="list-none [&::-webkit-details-marker]:hidden">
                    <span className="flex justify-between gap-4"><span className="font-semibold">{money(t.stake)} → {money(t.stake * t.odds)}</span><span className={outcome === "won" ? "font-bold text-win" : "text-mute"}>{WORD[outcome]}</span></span>
                    <span className="mt-1 block text-[15px] text-mute">{t.legs.length} match{t.legs.length > 1 ? "s" : ""} · {chance(t.prob)}</span>
                    <span aria-hidden className="mt-3 flex flex-wrap gap-1">{t.legs.map((l) => <span key={l.matchId} className={`size-2.5 rounded-full ${DOT[legOutcome(l)]}`} />)}</span>
                  </summary>
                  <ul className="mt-4">
                    {t.legs.map((l) => (
                      <li key={l.matchId} className="flex justify-between gap-4 py-2">
                        <span className="min-w-0"><span className="block font-medium">{label(l.market, l.home, l.away)}</span><span className="block truncate text-[15px] text-mute">{l.home} – {l.away}</span></span>
                        <span className={`shrink-0 ${legOutcome(l) === "won" ? "font-bold text-win" : "text-mute"}`}>{l.score ? l.score.join(" – ") : kickoff(l.kickoff)}</span>
                      </li>
                    ))}
                  </ul>
                </details>
                <button aria-label="Supprimer le ticket" onClick={() => onRemove(t.id)} className="-mt-2.5 grid size-11 shrink-0 place-items-center rounded-full text-mute hover:bg-soft hover:text-ink"><Trash2 className="size-4" /></button>
              </li>
            );
          })}
        </ul>
      </section>

      {audit && (
        <section>
          <h2 className="wide text-2xl">Fiabilité vérifiée</h2>
          <p className="mt-2 text-mute">{number(audit.matches)} matchs réels, {audit.from.slice(0, 4)} – {audit.to.slice(0, 4)}</p>
          <table className="mt-6 w-full text-right">
            <thead className="text-[13px] text-mute"><tr><th className="py-2 text-left font-normal">Fiabilité demandée</th><th className="font-normal">Réussis</th><th className="font-normal">Cote ≈</th></tr></thead>
            <tbody>
              {audit.levels.map((l) => (
                <tr key={l.min} className="border-t border-line">
                  <td className="py-3 text-left">{percent(l.min)}</td>
                  <td className="wide text-xl">{percent(l.hit)}</td>
                  <td>{l.odds.toFixed(2).replace(".", ",")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
