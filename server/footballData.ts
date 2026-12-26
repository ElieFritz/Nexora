/** football-data.co.uk : calendrier, cotes et résultats, gratuits et sans clé. */
import type { Match, Odds } from "../src/engine/types";

const BASE = "https://www.football-data.co.uk";

export const DIVISIONS: Record<string, [league: string, country: string]> = {
  E0: ["Premier League", "Angleterre"], E1: ["Championship", "Angleterre"], E2: ["League One", "Angleterre"],
  E3: ["League Two", "Angleterre"], EC: ["National League", "Angleterre"],
  SC0: ["Premiership", "Écosse"], SC1: ["Championship", "Écosse"], SC2: ["League One", "Écosse"], SC3: ["League Two", "Écosse"],
  D1: ["Bundesliga", "Allemagne"], D2: ["2. Bundesliga", "Allemagne"],
  I1: ["Serie A", "Italie"], I2: ["Serie B", "Italie"], SP1: ["LaLiga", "Espagne"], SP2: ["LaLiga 2", "Espagne"],
  F1: ["Ligue 1", "France"], F2: ["Ligue 2", "France"], N1: ["Eredivisie", "Pays-Bas"], B1: ["Pro League", "Belgique"],
  P1: ["Primeira Liga", "Portugal"], T1: ["Süper Lig", "Turquie"], G1: ["Super League", "Grèce"],
};

const EXTRA: Record<string, string> = {
  Argentina: "ARG", Austria: "AUT", Brazil: "BRA", China: "CHN", Denmark: "DNK", Finland: "FIN", Ireland: "IRL", Japan: "JPN",
  Mexico: "MEX", Norway: "NOR", Poland: "POL", Romania: "ROU", Russia: "RUS", Sweden: "SWE", Switzerland: "SWZ", USA: "USA",
};

export type Row = Record<string, string>;

export function parseCsv(text: string): Row[] {
  const lines = text.replace(/^(\uFEFF|ï»¿)/, "").split(/\r?\n/).filter((l) => l.replace(/,/g, "").trim());
  const head = (lines.shift() ?? "").split(",").map((h) => h.trim());
  return lines.map((l) => {
    const cells = l.split(",");
    return Object.fromEntries(head.map((h, i) => [h, (cells[i] ?? "").trim()]));
  });
}

/** Date jj/mm/aa(aa) et heure de Londres → instant UTC. */
export function kickoffUtc(date: string, time = ""): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(date);
  if (!m) return null;
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const [hh, mm] = /^\d{1,2}:\d{2}/.test(time) ? time.split(":").map(Number) : [15, 0];
  const guess = Date.UTC(year, Number(m[2]) - 1, Number(m[1]), hh, mm);
  const london = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", hourCycle: "h23" }).format(guess));
  const offset = (london - new Date(guess).getUTCHours() + 24) % 24;
  return new Date(guess - offset * 3600e3).toISOString();
}

/** Première cote valable parmi plusieurs colonnes (le site en change selon les saisons). */
function odd(row: Row, ...columns: string[]): number | undefined {
  for (const c of columns) {
    const v = Number(row[c]);
    if (v > 1) return v;
  }
}

/** Une cote vient du même bookmaker pour toutes les issues d'un marché, sinon la marge n'a plus de sens. */
export function readOdds(row: Row): Odds {
  const odds: Odds = {};
  for (const b of ["Avg", "BbAv", "B365", "PS", "Max"]) {
    const h = odd(row, `${b}H`), d = odd(row, `${b}D`), a = odd(row, `${b}A`);
    if (h && d && a) { odds["1"] = h; odds["X"] = d; odds["2"] = a; break; }
  }
  for (const b of ["Avg", "BbAv", "B365", "P", "Max"]) {
    const over = odd(row, `${b}>2.5`), under = odd(row, `${b}<2.5`);
    if (over && under) { odds["O2.5"] = over; odds["U2.5"] = under; break; }
  }
  return odds;
}

export function toMatch(row: Row): Match | null {
  const home = row.HomeTeam || row.Home;
  const away = row.AwayTeam || row.Away;
  const kickoff = kickoffUtc(row.Date ?? "", row.Time);
  if (!home || !away || !kickoff) return null;
  const known = DIVISIONS[row.Div];
  const code = known ? row.Div : EXTRA[row.Country];
  if (!code) return null;
  return {
    id: `fd:${code}:${kickoff.slice(0, 10)}:${home}:${away}`,
    home, away, league: known?.[0] ?? row.League, country: known?.[1] ?? row.Country,
    kickoff, status: "scheduled", odds: readOdds(row),
  };
}

async function csv(path: string): Promise<Row[]> {
  const res = await fetch(`${BASE}/${path}`, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`football-data.co.uk a répondu ${res.status}`);
  return parseCsv(await res.text());
}

export async function fixtures(): Promise<Match[]> {
  const files = await Promise.allSettled([csv("fixtures.csv"), csv("new_league_fixtures.csv")]);
  const rows = files.flatMap((f) => (f.status === "fulfilled" ? f.value : []));
  if (files.every((f) => f.status === "rejected")) throw (files[0] as PromiseRejectedResult).reason;
  return rows.map(toMatch).filter((m): m is Match => m !== null);
}

export function seasonPath(code: string, date: string): string {
  if (!DIVISIONS[code]) return `new/${code}.csv`;
  const start = Number(date.slice(2, 4)) - (Number(date.slice(5, 7)) < 7 ? 1 : 0);
  return `mmz4281/${String(start).padStart(2, "0")}${String(start + 1).padStart(2, "0")}/${code}.csv`;
}

export async function results(ids: string[]): Promise<Record<string, [number, number]>> {
  const byFile = new Map<string, Array<{ id: string; date: string; home: string; away: string }>>();
  for (const id of ids) {
    const [, code, date, home, away] = id.split(":");
    if (!/^[A-Z]{1,3}\d?$/.test(code ?? "") || !/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) continue;
    const path = seasonPath(code, date);
    byFile.set(path, [...(byFile.get(path) ?? []), { id, date, home, away }]);
  }
  const out: Record<string, [number, number]> = {};
  await Promise.allSettled([...byFile].map(async ([path, wanted]) => {
    const rows = await csv(path);
    for (const w of wanted) {
      // Un match reporté se joue parfois quelques jours plus tard.
      const row = rows.find((r) => (r.HomeTeam || r.Home) === w.home && (r.AwayTeam || r.Away) === w.away &&
        Math.abs(Date.parse(kickoffUtc(r.Date) ?? "") - Date.parse(w.date)) < 4 * 864e5);
      const h = row?.FTHG || row?.HG, a = row?.FTAG || row?.AG;
      if (h && a) out[w.id] = [Number(h), Number(a)];
    }
  }));
  return out;
}
