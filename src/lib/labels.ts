import type { FootballMatch } from "../types";
import type { BetOption, MatchStatus } from "../utils/betting";

/** Libellé d'un pari en langage courant. */
export function betLabel(option: Pick<BetOption, "key">, match: Pick<FootballMatch, "homeTeam" | "awayTeam">): string {
  switch (option.key) {
    case "home":
      return `${match.homeTeam} gagne`;
    case "away":
      return `${match.awayTeam} gagne`;
    case "over25":
      return "Au moins 3 buts dans le match";
    case "over35":
      return "Au moins 4 buts dans le match";
    case "bttsYes":
      return "Les deux équipes marquent";
    case "homeMinus2":
      return `${match.homeTeam} gagne avec 3 buts d'écart ou plus`;
  }
}

/** Nom du marché tel qu'affiché chez les bookmakers, en complément du libellé courant. */
export function marketName(option: Pick<BetOption, "key">): string {
  switch (option.key) {
    case "home":
      return "1N2 · 1";
    case "away":
      return "1N2 · 2";
    case "over25":
      return "Plus de 2,5 buts";
    case "over35":
      return "Plus de 3,5 buts";
    case "bttsYes":
      return "Les 2 équipes marquent : oui";
    case "homeMinus2":
      return "Handicap −2";
  }
}

export type Tone = "good" | "warn" | "bad" | "info" | "neutral" | "brand";

export interface StatusMeta {
  label: string;
  tone: Tone;
  description: string;
}

export const STATUS_META: Record<MatchStatus, StatusMeta> = {
  retenu: {
    label: "Recommandé",
    tone: "good",
    description: "Notre estimation dépasse nettement ce que la cote suppose.",
  },
  rejete: {
    label: "Pas d'avantage",
    tone: "neutral",
    description: "Aucun pari de ce match ne vaut sa cote selon le modèle.",
  },
  cotes_indisponibles: {
    label: "Cotes manquantes",
    tone: "neutral",
    description: "Le bookmaker n'a pas encore publié de cotes pour ce match.",
  },
  modele_indisponible: {
    label: "Pas assez d'historique",
    tone: "neutral",
    description: "Trop peu de matchs connus pour estimer ces équipes de façon fiable.",
  },
  match_commence: {
    label: "En cours",
    tone: "warn",
    description: "Le match a commencé : l'analyse d'avant-match ne s'applique plus.",
  },
};
