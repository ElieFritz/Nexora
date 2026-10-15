import type { FootballMatch, SelectionKey } from "../types";
import type { BetOption, MatchStatus } from "../utils/betting";
import type { SelectionFamily } from "../utils/selections";

type Teams = Pick<FootballMatch, "homeTeam" | "awayTeam">;

/** Pari d'un combiné en langage courant. */
export function selectionLabel(key: SelectionKey, match: Teams): string {
  switch (key) {
    case "1":
      return `${match.homeTeam} gagne`;
    case "N":
      return "Match nul";
    case "2":
      return `${match.awayTeam} gagne`;
    case "1N":
      return `${match.homeTeam} gagne ou match nul`;
    case "N2":
      return `${match.awayTeam} gagne ou match nul`;
    case "12":
      return "Pas de match nul";
    case "over05":
      return "Au moins 1 but dans le match";
    case "over15":
      return "Au moins 2 buts dans le match";
    case "over25":
      return "Au moins 3 buts dans le match";
    case "over35":
      return "Au moins 4 buts dans le match";
    case "under15":
      return "Au plus 1 but dans le match";
    case "under25":
      return "Au plus 2 buts dans le match";
    case "under35":
      return "Au plus 3 buts dans le match";
    case "under45":
      return "Au plus 4 buts dans le match";
    case "bttsYes":
      return "Les deux équipes marquent";
    case "bttsNo":
      return "Au moins une équipe ne marque pas";
    case "ht1":
      return `${match.homeTeam} mène à la mi-temps`;
    case "htN":
      return "Match nul à la mi-temps";
    case "ht2":
      return `${match.awayTeam} mène à la mi-temps`;
    case "htOver05":
      return "Au moins 1 but en 1re mi-temps";
    case "htOver15":
      return "Au moins 2 buts en 1re mi-temps";
    case "htUnder15":
      return "Au plus 1 but en 1re mi-temps";
  }
}

/** Nom du marché tel qu'affiché chez les bookmakers. */
export function selectionMarket(key: SelectionKey): string {
  switch (key) {
    case "1":
    case "N":
    case "2":
      return `1N2 · ${key}`;
    case "1N":
    case "N2":
    case "12":
      return `Double chance · ${key}`;
    case "over05":
      return "Plus de 0,5 but";
    case "over15":
      return "Plus de 1,5 but";
    case "over25":
      return "Plus de 2,5 buts";
    case "over35":
      return "Plus de 3,5 buts";
    case "under15":
      return "Moins de 1,5 but";
    case "under25":
      return "Moins de 2,5 buts";
    case "under35":
      return "Moins de 3,5 buts";
    case "under45":
      return "Moins de 4,5 buts";
    case "bttsYes":
      return "Les 2 équipes marquent : oui";
    case "bttsNo":
      return "Les 2 équipes marquent : non";
    case "ht1":
      return "Mi-temps 1N2 · 1";
    case "htN":
      return "Mi-temps 1N2 · N";
    case "ht2":
      return "Mi-temps 1N2 · 2";
    case "htOver05":
      return "1re mi-temps : plus de 0,5 but";
    case "htOver15":
      return "1re mi-temps : plus de 1,5 but";
    case "htUnder15":
      return "1re mi-temps : moins de 1,5 but";
  }
}

export const FAMILY_LABELS: Record<SelectionFamily, string> = {
  resultat: "Résultat",
  buts: "Nombre de buts",
  deux_marquent: "Les deux marquent",
  mi_temps: "Mi-temps",
};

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
    label: "Sans estimation",
    tone: "neutral",
    description: "Le modèle n'a pas assez de données fiables pour estimer ce match.",
  },
  match_commence: {
    label: "En cours",
    tone: "warn",
    description: "Le match a commencé : l'analyse d'avant-match ne s'applique plus.",
  },
};
