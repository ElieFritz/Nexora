/** API-Football (api-sports.io ou RapidAPI), avec la clé de l'utilisateur. */
import type { Match, Odds } from "../src/engine/types";

const HOSTS = [
  { base: "https://v3.football.api-sports.io", headers: (k: string) => ({ "x-apisports-key": k }) },
  { base: "https://api-football-v1.p.rapidapi.com/v3", headers: (k: string) => ({ "x-rapidapi-key": k, "x-rapidapi-host": "api-football-v1.p.rapidapi.com" }) },
];
/** Bet365 : le catalogue de marchés le plus complet. */
const BOOKMAKER = 8;
/** L'offre gratuite compte 100 requêtes par jour ; une page de cotes couvre 10 matchs. */
const MAX_ODDS_PAGES = 12;

export class KeyError extends Error {}

type Get = (path: string) => Promise<any>;
const clients = new Map<string, Get>();

async function connect(key: string): Promise<Get> {
  const cached = clients.get(key);
  if (cached) return cached;
  for (const host of HOSTS) {
    const get: Get = async (path) => {
      const res = await fetch(host.base + path, { headers: host.headers(key), signal: AbortSignal.timeout(10000) });
      const body: any = await res.json().catch(() => null);
      const errors = Object.values(body?.errors ?? {});
      if (!res.ok || errors.length) throw new Error(String(errors[0] ?? `API-Football a répondu ${res.status}`));
      return body;
    };
    try {
      if ((await get("/status"))?.response?.account) {
        clients.set(key, get);
        return get;
      }
    } catch { /* essayer l'autre hébergeur */ }
  }
  throw new KeyError("Clé refusée par API-Football. Vérifiez-la, ou votre quota du jour.");
}

const RESULT: Record<string, string> = { Home: "1", Draw: "X", Away: "2" };
const DOUBLE: Record<string, string> = { "Home/Draw": "1X", "Draw/Away": "X2", "Home/Away": "12" };

export function readBets(bets: any[]): Odds {
  const odds: Odds = {};
  for (const bet of bets) {
    for (const { value, odd } of bet.values ?? []) {
      const v = String(value);
      let market: string | undefined;
      if (bet.name === "Match Winner") market = RESULT[v];
      else if (bet.name === "Double Chance") market = DOUBLE[v];
      else if (bet.name === "Goals Over/Under" && /^(Over|Under) \d\.5$/.test(v)) market = v[0] + v.split(" ")[1];
      else if (bet.name === "Both Teams Score") market = v === "Yes" ? "BTTS" : "NOBTTS";
      else if (bet.name === "Exact Score" && /^\d+:\d+$/.test(v)) market = `S${v.replace(":", "-")}`;
      if (market && Number(odd) > 1) odds[market] = Number(odd);
    }
  }
  return odds;
}

const FINISHED = new Set(["FT", "AET", "PEN"]);
const LIVE = new Set(["1H", "HT", "2H"]);

export function toMatch(item: any, odds: Odds): Match | null {
  const status = item.fixture?.status?.short;
  const state = FINISHED.has(status) ? "finished" : LIVE.has(status) ? "live" : status === "NS" ? "scheduled" : null;
  if (!state) return null; // reporté, annulé, prolongation…
  // Les paris se règlent sur le temps réglementaire, sans prolongation.
  const goals = state === "finished" ? item.score?.fulltime ?? item.goals : item.goals;
  return {
    id: `af:${item.fixture.id}`,
    home: item.teams.home.name, away: item.teams.away.name,
    league: item.league.name, country: item.league.country,
    kickoff: new Date(item.fixture.date).toISOString(),
    status: state, odds,
    ...(state === "live" ? { elapsed: status === "HT" ? 45 : item.fixture.status.elapsed ?? 0 } : {}),
    ...(state !== "scheduled" && goals?.home != null ? { score: [goals.home, goals.away] as [number, number] } : {}),
  };
}

export async function fixtures(key: string, date: string): Promise<Match[]> {
  const get = await connect(key);
  const list = await get(`/fixtures?date=${date}`);
  const odds = new Map<number, Odds>();
  let failure: unknown;
  for (let page = 1, total = 1; page <= Math.min(total, MAX_ODDS_PAGES); page++) {
    try {
      const body = await get(`/odds?date=${date}&bookmaker=${BOOKMAKER}&page=${page}`);
      total = body.paging?.total ?? 1;
      for (const o of body.response) odds.set(o.fixture.id, readBets(o.bookmakers?.[0]?.bets ?? []));
    } catch (e) {
      failure = e; // limite par minute atteinte : garder les pages déjà lues
      break;
    }
  }
  if (!odds.size && failure) throw failure;
  return list.response
    .filter((i: any) => odds.has(i.fixture.id))
    .map((i: any) => toMatch(i, odds.get(i.fixture.id)!))
    .filter(Boolean);
}

export async function results(key: string, ids: string[]): Promise<Record<string, [number, number]>> {
  const get = await connect(key);
  const nums = ids.map((i) => i.slice(3)).filter((i) => /^\d+$/.test(i));
  const out: Record<string, [number, number]> = {};
  for (let i = 0; i < nums.length; i += 20) {
    const body = await get(`/fixtures?ids=${nums.slice(i, i + 20).join("-")}`);
    for (const item of body.response) {
      const m = toMatch(item, {});
      if (m?.status === "finished" && m.score) out[m.id] = m.score;
    }
  }
  return out;
}
