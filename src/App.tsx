import { CircleCheck, KeyRound, ListOrdered, RefreshCw, Ticket as TicketIcon, Trophy } from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { picksFor } from "./engine/tickets";
import type { Match } from "./engine/types";
import { useStored, type SavedTicket } from "./lib/store";
import { Empty, Segmented, primary, secondary } from "./lib/ui";
import { MatchesView } from "./views/MatchesView";
import { RaceView } from "./views/RaceView";
import { TicketView } from "./views/TicketView";
import { TrackView } from "./views/TrackView";

const TABS = [
  ["ticket", "Ticket", TicketIcon],
  ["matches", "Matchs", ListOrdered],
  ["race", "Courses", Trophy],
  ["track", "Suivi", CircleCheck],
] as const;
type Tab = (typeof TABS)[number][0];

export default function App() {
  const [tab, setTab] = useState<Tab>("ticket");
  const [days, setDays] = useStored<number>("nexora:days", 3);
  const [apiKey, setApiKey] = useStored("nexora:key", "");
  const [saved, setSaved] = useStored<SavedTicket[]>("nexora:tickets", []);
  const [matches, setMatches] = useState<Match[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef(0);

  const load = useCallback(async () => {
    const turn = ++request.current;
    setLoading(true);
    try {
      const res = await fetch(`/api/matches?days=${days}`, { headers: apiKey ? { "x-api-key": apiKey } : {} });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      if (turn !== request.current) return;
      setMatches(body.matches);
      setError(null);
    } catch (e) {
      if (turn !== request.current) return;
      setMatches(null);
      setError(e instanceof Error && e.message ? e.message : "Connexion impossible.");
    } finally {
      if (turn === request.current) setLoading(false);
    }
  }, [days, apiKey]);
  useEffect(() => { void load(); }, [load]);

  const picks = useMemo(() => (matches ?? []).flatMap(picksFor), [matches]);

  // Règle les tickets dont des matchs sont terminés.
  useEffect(() => {
    const over = Date.now() - 2 * 3600e3;
    const ids = [...new Set(saved.flatMap((t) => t.legs).filter((l) => !l.score && Date.parse(l.kickoff) < over).map((l) => l.matchId))];
    if (!ids.length) return;
    let live = true;
    fetch("/api/results", {
      method: "POST",
      headers: { "content-type": "application/json", ...(apiKey ? { "x-api-key": apiKey } : {}) },
      body: JSON.stringify({ ids }),
    }).then((r) => r.json()).then(({ results }: { results: Record<string, [number, number]> }) => {
      if (!live || !Object.keys(results).length) return;
      setSaved((all) => all.map((t) => ({ ...t, legs: t.legs.map((l) => (results[l.matchId] ? { ...l, score: results[l.matchId] } : l)) })));
    }).catch(() => { /* nouvel essai à la prochaine ouverture */ });
    return () => { live = false; };
  }, [tab, apiKey, saved, setSaved]);

  const needsMatches = tab === "ticket" || tab === "matches";

  return (
    <div className="mx-auto min-h-dvh max-w-6xl px-4 pb-32 sm:px-8 md:pb-16">
      <header className="flex h-20 items-center gap-6">
        <span className="wide text-2xl">Nexora</span>
        <nav aria-label="Navigation" className="fixed inset-x-0 bottom-0 z-20 flex justify-around border-t border-line bg-bg/85 px-2 pt-1 pb-[max(.25rem,env(safe-area-inset-bottom))] backdrop-blur-xl md:static md:mx-auto md:gap-1 md:border-0 md:bg-transparent md:p-0">
          {TABS.map(([id, text, Icon]) => (
            <button key={id} onClick={() => { setTab(id); window.scrollTo(0, 0); }} aria-current={tab === id ? "page" : undefined}
              className={`relative flex h-14 flex-1 flex-col items-center justify-center gap-1 rounded-full text-[13px] font-medium transition-colors md:h-11 md:flex-none md:px-5 md:text-base ${tab === id ? "text-ink" : "text-mute hover:text-ink"}`}>
              {tab === id && <motion.span layoutId="tab" className="absolute inset-0 hidden rounded-full bg-soft md:block" />}
              <Icon aria-hidden className="relative size-6 md:hidden" strokeWidth={tab === id ? 2.4 : 1.8} />
              <span className="relative">{text}</span>
            </button>
          ))}
        </nav>
        <div className="ml-auto flex gap-1 md:ml-0">
          <button aria-label="Actualiser" onClick={load} disabled={loading} className="grid size-11 place-items-center rounded-full hover:bg-soft">
            <RefreshCw className={`size-5 ${loading ? "animate-spin" : ""}`} />
          </button>
          <button aria-label="Clé API-Football" onClick={() => dialog.current?.showModal()} className="grid size-11 place-items-center rounded-full hover:bg-soft">
            <KeyRound className="size-5" />
          </button>
        </div>
      </header>

      <main>
        {needsMatches && (
          <div className="mt-2 mb-8 max-w-sm">
            <Segmented label="Période" value={days} onChange={setDays} options={[[1, "24 h"], [3, "3 jours"], [7, "7 jours"]]} />
          </div>
        )}
          <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.16 }}>
            {needsMatches && error ? (
              <Empty title={error}>
                <button className={primary} onClick={load}>Réessayer</button>
                <button className={secondary} onClick={() => dialog.current?.showModal()}>Clé API-Football</button>
              </Empty>
            ) : needsMatches && !matches ? (
              <div aria-label="Chargement" className="grid gap-4 md:grid-cols-2">
                {[0, 1].map((i) => <div key={i} className="h-80 animate-pulse rounded-3xl bg-soft" />)}
              </div>
            ) : needsMatches && !matches!.length ? (
              <Empty title="Aucun match coté sur cette période">
                {days < 7 && <button className={primary} onClick={() => setDays(7)}>Voir 7 jours</button>}
              </Empty>
            ) : tab === "ticket" ? (
              <TicketView picks={picks} onSave={(tickets) => setSaved((s) => [...tickets, ...s])} />
            ) : tab === "matches" ? (
              <MatchesView matches={matches!} />
            ) : tab === "race" ? (
              <RaceView />
            ) : (
              <TrackView tickets={saved} onRemove={(id) => setSaved((s) => s.filter((t) => t.id !== id))} />
            )}
          </motion.div>
      </main>

      <dialog ref={dialog} onClick={(e) => e.target === dialog.current && dialog.current?.close()}
        className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-3xl bg-bg p-6 text-ink shadow-2xl">
        <form method="dialog" onSubmit={(e) => setApiKey(String(new FormData(e.currentTarget).get("key") ?? "").trim())}>
          <h2 className="wide text-2xl">API-Football</h2>
          <p className="mt-2 text-mute">Votre clé ajoute plus de championnats, le direct et les vraies cotes des scores exacts.</p>
          <input name="key" type="password" autoComplete="off" defaultValue={apiKey} placeholder="Clé" aria-label="Clé API-Football"
            className="mt-5 h-12 w-full rounded-2xl bg-soft px-4" />
          <button className={`${primary} mt-4 w-full`}>Enregistrer</button>
        </form>
      </dialog>
    </div>
  );
}
