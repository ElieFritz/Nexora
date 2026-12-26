import { ChevronDown, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { label, wins } from "../engine/markets";
import { forecast, probability, topScores } from "../engine/model";
import type { Match } from "../engine/types";
import { hour, longDay, percent } from "../lib/format";

const KEY_MARKETS = [["1X", "X2"], ["O1.5"], ["O2.5", "U2.5"], ["U4.5"], ["BTTS", "NOBTTS"]];
const PAGE = 40;

function Row({ match }: { match: Match }) {
  const f = useMemo(() => forecast(match), [match]);
  if (!f) return null;
  const p = (m: string) => probability(f.grid, m);
  const split = [["1", p("1")], ["X", p("X")], ["2", p("2")]] as const;
  const top = Math.max(...split.map(([, v]) => v));
  const lines = KEY_MARKETS.map((ms) => ms.map((m) => [m, p(m)] as const).reduce((a, b) => (b[1] > a[1] ? b : a)));

  return (
    <details className="group border-b border-line">
      <summary className="grid list-none grid-cols-[3.5rem_minmax(0,1fr)_1.25rem] items-center gap-x-3 py-4 [&::-webkit-details-marker]:hidden">
        <span className={`text-[15px] ${match.status === "live" ? "font-bold text-win" : "text-mute"}`}>
          {match.status === "live" ? `${match.elapsed}′` : match.status === "finished" ? "Fini" : hour(match.kickoff)}
        </span>
        <span className="min-w-0">
          <span className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 text-[17px] font-semibold">{match.home} – {match.away}</span>
            {match.score && <span className="wide shrink-0 text-xl">{match.score.join(" – ")}</span>}
          </span>
          {match.status !== "finished" && (
            <span className="mt-2.5 flex gap-1 text-[13px]">
              {split.map(([m, v]) => (
                <span key={m} style={{ flexGrow: Math.max(v, 0.2), flexBasis: 0 }} className={v === top ? "font-bold" : "text-mute"}>
                  <span className={`mb-1 block h-1.5 rounded-full ${v === top ? "bg-slip" : "bg-line"}`} />
                  {m === "X" ? "N" : m} <span className="whitespace-nowrap">{percent(v)}</span>
                </span>
              ))}
            </span>
          )}
        </span>
        <ChevronDown aria-hidden className="size-5 text-mute transition-transform group-open:rotate-180" />
      </summary>
      <div className="grid gap-x-10 gap-y-6 pb-6 sm:grid-cols-2 sm:pl-17">
        <ul>
          {lines.map(([m, v]) => (
            <li key={m} className="flex justify-between gap-4 py-1.5">
              <span>{label(m, match.home, match.away)}{match.status === "finished" && match.score && (wins(m, ...match.score) ? " ✓" : " ✗")}</span>
              <span className="font-bold">{percent(v)}</span>
            </li>
          ))}
        </ul>
        <ol className="flex gap-2 self-start">
          {topScores(f.grid, 4).map(({ score, prob }) => (
            <li key={score.join()} className="flex-1 rounded-2xl bg-soft py-3 text-center">
              <span className="wide block text-xl">{score.join("–")}</span>
              <span className="text-[13px] text-mute">{percent(prob)}</span>
            </li>
          ))}
        </ol>
      </div>
    </details>
  );
}

export function MatchesView({ matches }: { matches: Match[] }) {
  const [query, setQuery] = useState("");
  const [count, setCount] = useState(PAGE);
  const found = useMemo(() => {
    const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    const q = plain(query.trim());
    return q ? matches.filter((m) => plain(`${m.home} ${m.away} ${m.league} ${m.country}`).includes(q)) : matches;
  }, [matches, query]);

  let lastDay = "", lastLeague = "";
  return (
    <div className="mx-auto max-w-3xl">
      <label className="flex h-12 items-center gap-3 rounded-full bg-soft px-5">
        <Search aria-hidden className="size-5 text-mute" />
        <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setCount(PAGE); }} placeholder={`${matches.length} matchs`} aria-label="Rechercher une équipe ou un championnat"
          className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-mute" />
      </label>
      {found.slice(0, count).map((m) => {
        const day = longDay(m.kickoff);
        const league = `${m.league}${m.country}`;
        const newDay = day !== lastDay;
        const newLeague = newDay || league !== lastLeague;
        lastDay = day; lastLeague = league;
        return (
          <div key={m.id}>
            {newDay && <h2 className="wide mt-10 text-2xl first-letter:uppercase">{day}</h2>}
            {newLeague && <p className="mt-6 text-[15px] text-mute">{m.league}{m.country && `, ${m.country}`}</p>}
            <Row match={m} />
          </div>
        );
      })}
      {!found.length && <p className="py-20 text-center text-mute">Aucun match trouvé</p>}
      {found.length > count && <button onClick={() => setCount(count + PAGE)} className="mt-6 h-12 w-full rounded-full bg-soft font-semibold hover:bg-line">Voir plus</button>}
    </div>
  );
}
