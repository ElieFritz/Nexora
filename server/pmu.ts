import { TtlCache } from "./ttlCache";
import { ApiError, nodeFetch, type HttpFetch } from "./apiFootball";
import type { PmuCourse, PmuReunion, PmuRunner } from "../src/types";

export type { PmuCourse, PmuReunion, PmuRunner };

/**
 * Programme et partants PMU réels, depuis l'API publique qui alimente le site pmu.fr.
 * Aucune clé ni quota. Cette API n'est pas documentée officiellement : elle peut changer
 * sans préavis, d'où une lecture défensive de chaque champ.
 */

const BASE_URL = "https://online.turfinfo.api.pmu.fr/rest/client/1/programme";
const TTL = { programme: 10 * 60_000, participants: 60_000 };
const FINISHED = /^(ARRIVEE|FIN_COURSE|COURSE_ANNULEE)/;

// Réponse JSON externe, non typée par l'API.
type Json = any;

/** 2026-10-13 -> 13102026 */
export function pmuDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-");
  return `${day}${month}${year}`;
}

/** Date du jour à Paris, au format AAAA-MM-JJ : le programme PMU suit l'heure française. */
export function parisDate(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function toOdd(value: unknown): number | null {
  const odd = Number(value);
  return Number.isFinite(odd) && odd > 1 ? odd : null;
}

function toCount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

/** Groupes de l'arrivée officielle jusqu'à la 5e place ; un groupe de plusieurs numéros est un ex aequo. */
function parseArrivee(value: unknown): number[][] | null {
  if (!Array.isArray(value)) return null;
  const groups: number[][] = [];
  let placed = 0;
  for (const group of value) {
    if (placed >= 5) break;
    const nums = (Array.isArray(group) ? group : [group]).map(Number).filter((n) => Number.isInteger(n) && n > 0);
    if (nums.length === 0) continue;
    groups.push(nums);
    placed += nums.length;
  }
  return groups.length > 0 ? groups : null;
}

export function parseProgramme(body: Json): PmuReunion[] {
  const reunions: Json[] = body?.programme?.reunions ?? [];
  return reunions.map((r) => ({
    num: Number(r?.numOfficiel ?? r?.numExterne),
    hippodrome: r?.hippodrome?.libelleCourt ?? r?.hippodrome?.libelleLong ?? "Hippodrome",
    pays: r?.pays?.code ?? "",
    courses: (r?.courses ?? []).map((c: Json) => {
      const statut = String(c?.statut ?? "");
      return {
        num: Number(c?.numOrdre),
        libelle: c?.libelle ?? `Course ${c?.numOrdre}`,
        discipline: c?.discipline ?? "",
        distance: typeof c?.distance === "number" ? c.distance : null,
        partants: typeof c?.nombreDeclaresPartants === "number" ? c.nombreDeclaresPartants : null,
        heureDepart: typeof c?.heureDepart === "number" ? new Date(c.heureDepart).toISOString() : null,
        statut,
        terminee: c?.categorieStatut === "ARRIVEE" || FINISHED.test(statut),
        quinte: (c?.paris ?? []).some((p: Json) => p?.typePari === "E_QUINTE_PLUS" || p?.typePari === "QUINTE_PLUS"),
        arrivee: parseArrivee(c?.ordreArrivee),
      };
    }),
  }));
}

export function parseParticipants(body: Json): PmuRunner[] {
  return (body?.participants ?? [])
    .filter((p: Json) => p?.statut === "PARTANT")
    .map((p: Json) => {
      const direct = toOdd(p?.dernierRapportDirect?.rapport);
      const reference = toOdd(p?.dernierRapportReference?.rapport);
      return {
        num: Number(p?.numPmu),
        nom: p?.nom ?? `N°${p?.numPmu}`,
        cote: direct ?? reference,
        coteType: direct !== null ? "direct" : reference !== null ? "reference" : null,
        musique: typeof p?.musique === "string" ? p.musique : "",
        driver: p?.driver ?? p?.jockey ?? "",
        courses: toCount(p?.nombreCourses),
        victoires: toCount(p?.nombreVictoires),
        places: toCount(p?.nombrePlaces),
      };
    })
    .sort((a: PmuRunner, b: PmuRunner) => a.num - b.num);
}

export class PmuService {
  private readonly cache = new TtlCache<Json>(200);

  constructor(private readonly http: HttpFetch = nodeFetch) {}

  private get(path: string, ttlMs: number): Promise<Json> {
    return this.cache.getOrLoad(path, ttlMs, async () => {
      const response = await this.http(`${BASE_URL}${path}`, { accept: "application/json", "user-agent": "Mozilla/5.0 QuantBet" }, 10000);
      if (response.status === 404) throw new ApiError("Aucun programme PMU pour cette date.", 404);
      if (response.status !== 200) throw new ApiError(`API PMU : HTTP ${response.status}`, 502);
      return response.body;
    });
  }

  async programme(isoDate: string): Promise<PmuReunion[]> {
    return parseProgramme(await this.get(`/${pmuDate(isoDate)}?meteo=false&specialisation=INTERNET`, TTL.programme));
  }

  async participants(isoDate: string, reunion: number, course: number): Promise<PmuRunner[]> {
    return parseParticipants(
      await this.get(`/${pmuDate(isoDate)}/R${reunion}/C${course}/participants?specialisation=INTERNET`, TTL.participants),
    );
  }
}
