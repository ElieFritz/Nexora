import type { FootballMatch, MarketProbabilities, ScoreModel } from "../types";
import { scoreModel } from "./poisson";

/**
 * Règles de sélection et de mise. Elles sont dupliquées à l'identique dans `app.py`
 * (constante RULES) et la parité est vérifiée par les tests des deux langages.
 */
export const RULES = {
  /** Seules les options au moins aussi probables concourent au « meilleur choix ». */
  minViableProb: 0.45,
  /** Conditions pour retenir un pari simple. */
  minRetainedProb: 0.55,
  minRetainedEv: 0.04,
  /** Kelly prudent sur les combinés, qui cumulent l'erreur de modèle de chaque sélection. */
  comboKellyFactor: 0.6,
  /** Plafond de mise par ticket combiné, en fraction de bankroll. */
  maxTicketFraction: 0.05,
  /** Plafond d'exposition cumulée sur l'ensemble des tickets combinés. */
  maxTicketsTotalFraction: 0.1,
  maxLegsPerTicket: 3,
  /** Unité de mise en FCFA : arrondi inférieur et mise minimale. */
  stakeUnit: 100,
} as const;

export type OptionKey = "home" | "away" | "over25" | "over35" | "bttsYes" | "homeMinus2";

export interface BetOption {
  key: OptionKey;
  label: string;
  matchLabel: string;
  fixtureId: number;
  prob: number;
  odds: number;
  ev: number;
}

export type MatchStatus =
  | "retenu"
  | "rejete"
  | "cotes_indisponibles"
  | "modele_indisponible"
  | "match_commence";

export interface MatchEvaluation {
  match: FootballMatch;
  model: ScoreModel | null;
  options: BetOption[];
  best: BetOption | null;
  status: MatchStatus;
  /** Fraction de bankroll recommandée, coefficient Kelly déjà appliqué. */
  kellyFraction: number;
  /** Mise en FCFA ; 0 si le pari n'est pas retenu ou si Kelly donne moins d'une unité. */
  stake: number;
}

export interface Ticket {
  id: number;
  kind: "securite" | "valeur";
  title: string;
  selections: BetOption[];
  cumOdds: number;
  jointProb: number;
  evGlobal: number;
  kellyFraction: number;
  stake: number;
  potentialWin: number;
  /** Faux quand la mise Kelly est inférieure à l'unité de mise. */
  playable: boolean;
}

/** Fraction de Kelly complète f* = (b·p − q) / b, bornée à 0. */
export function kellyFraction(prob: number, odds: number): number {
  const b = odds - 1;
  if (!(b > 0)) return 0;
  return Math.max(0, (b * prob - (1 - prob)) / b);
}

/** Arrondi inférieur à l'unité de mise : la mise ne dépasse jamais la fraction Kelly. */
export function floorStake(amount: number): number {
  if (!(amount > 0)) return 0;
  return Math.floor(amount / RULES.stakeUnit + 1e-9) * RULES.stakeUnit;
}

/** Un pari d'avant-match n'a de sens que si la rencontre n'a pas commencé. */
export function isPreMatch(status?: string | null): boolean {
  return !status || status === "NS" || status === "TBD";
}

/** Options évaluables : uniquement celles dont la cote du bookmaker est connue. */
export function buildOptions(match: FootballMatch, markets: MarketProbabilities): BetOption[] {
  const matchLabel = `${match.homeTeam} vs ${match.awayTeam}`;
  const candidates: Array<[OptionKey, string, number, number | null]> = [
    ["home", `Victoire ${match.homeTeam}`, markets.home, match.odds1],
    ["away", `Victoire ${match.awayTeam}`, markets.away, match.odds2],
    ["over25", "Over 2.5 Buts", markets.over25, match.oddsOver25],
    ["over35", "Over 3.5 Buts", markets.over35, match.oddsOver35],
    ["bttsYes", "Les deux équipes marquent", markets.bttsYes, match.oddsBtts],
    ["homeMinus2", `${match.homeTeam} -2 (Handicap)`, markets.homeMinus2, match.oddsHandicapMinus2],
  ];
  const options: BetOption[] = [];
  for (const [key, label, prob, odds] of candidates) {
    if (odds === null || !(odds > 1)) continue;
    options.push({ key, label, matchLabel, fixtureId: match.fixtureId, prob, odds, ev: prob * odds - 1 });
  }
  return options;
}

/** Meilleure espérance parmi les options assez probables ; à égalité, la première gagne. */
export function pickBest(options: BetOption[]): BetOption | null {
  if (options.length === 0) return null;
  const viable = options.filter((o) => o.prob >= RULES.minViableProb);
  const pool = viable.length > 0 ? viable : options;
  let best = pool[0];
  for (const option of pool) if (option.ev > best.ev) best = option;
  return best;
}

/**
 * Évalue un match. Le modèle de scores peut être fourni pour éviter de le recalculer
 * quand seuls la bankroll ou le coefficient Kelly changent.
 */
export function evaluateMatch(
  match: FootballMatch,
  bankroll: number,
  kellyC: number,
  precomputedModel?: ScoreModel | null,
): MatchEvaluation {
  const hasModel = match.lambda !== null && match.mu !== null;
  const model = precomputedModel !== undefined
    ? precomputedModel
    : hasModel ? scoreModel(match.lambda as number, match.mu as number, match.rho) : null;
  const options = model ? buildOptions(match, model.markets) : [];
  const best = pickBest(options);
  const base = { match, model, options, best, kellyFraction: 0, stake: 0 };

  if (!isPreMatch(match.status)) return { ...base, status: "match_commence" };
  if (!model) return { ...base, status: "modele_indisponible" };
  if (!best) return { ...base, status: "cotes_indisponibles" };

  const retained = best.ev > RULES.minRetainedEv && best.prob >= RULES.minRetainedProb;
  if (!retained) return { ...base, status: "rejete" };
  const fraction = kellyC * kellyFraction(best.prob, best.odds);
  return { ...base, status: "retenu", kellyFraction: fraction, stake: floorStake(bankroll * fraction) };
}

function sameSelections(a: BetOption[], b: BetOption[]): boolean {
  return a.length === b.length && a.every((x) => b.some((y) => y.fixtureId === x.fixtureId && y.key === x.key));
}

/**
 * Tickets combinés de 2 à 3 sélections, une seule par match, probabilités supposées
 * indépendantes entre matchs.
 *
 * - « Sécurité » maximise la probabilité jointe, produit des probabilités : il suffit de
 *   prendre les sélections les plus probables. Coût O(n log n).
 * - « Valeur » maximise l'espérance jointe, Π(1 + EVᵢ) − 1 : il suffit de prendre les
 *   meilleures espérances individuelles. Coût O(n log n).
 *
 * La mise suit un Kelly fractionnel prudent, plafonné par ticket et en cumul. Aucune mise
 * plancher n'est appliquée : un ticket dont la mise Kelly tombe sous l'unité de mise est
 * marqué non jouable au lieu d'être surmisé.
 */
export function buildTickets(selections: BetOption[], bankroll: number, kellyC: number): Ticket[] {
  const byMatch = new Map<number, BetOption>();
  for (const selection of selections) {
    const previous = byMatch.get(selection.fixtureId);
    if (!previous || selection.ev > previous.ev) byMatch.set(selection.fixtureId, selection);
  }
  const pool = [...byMatch.values()];
  if (pool.length < 2) return [];

  const legs = Math.min(RULES.maxLegsPerTicket, pool.length);
  const safety = [...pool].sort((a, b) => b.prob - a.prob || b.ev - a.ev).slice(0, legs);
  const value = [...pool].sort((a, b) => b.ev - a.ev || b.prob - a.prob).slice(0, legs);

  const definitions: Array<{ kind: Ticket["kind"]; title: string; legs: BetOption[] }> = [
    { kind: "securite", title: "Ticket Combiné #1 (Sécurité & Haute Probabilité)", legs: safety },
  ];
  if (!sameSelections(safety, value)) {
    definitions.push({ kind: "valeur", title: "Ticket Combiné #2 (Valeur & Espérance Maximale)", legs: value });
  }

  const drafts = definitions.map((definition) => {
    let cumOdds = 1;
    let jointProb = 1;
    for (const leg of definition.legs) {
      cumOdds *= leg.odds;
      jointProb *= leg.prob;
    }
    const fraction = Math.min(
      RULES.maxTicketFraction,
      kellyC * RULES.comboKellyFactor * kellyFraction(jointProb, cumOdds),
    );
    return { ...definition, cumOdds, jointProb, evGlobal: jointProb * cumOdds - 1, fraction };
  });

  const totalFraction = drafts.reduce((sum, draft) => sum + draft.fraction, 0);
  const scale = totalFraction > RULES.maxTicketsTotalFraction ? RULES.maxTicketsTotalFraction / totalFraction : 1;

  return drafts.map((draft, index) => {
    const fraction = draft.fraction * scale;
    const stake = floorStake(bankroll * fraction);
    return {
      id: index + 1,
      kind: draft.kind,
      title: draft.title,
      selections: draft.legs,
      cumOdds: draft.cumOdds,
      jointProb: draft.jointProb,
      evGlobal: draft.evGlobal,
      kellyFraction: fraction,
      stake,
      potentialWin: stake * draft.cumOdds,
      playable: stake > 0,
    };
  });
}
