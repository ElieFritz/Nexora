/**
 * Modèle de Poisson à partir d'un classement : force offensive et faiblesse défensive de
 * chaque équipe relatives à la moyenne de la ligue, avec un avantage du terrain standard.
 *
 * Il sert quand l'historique match par match coûte trop de requêtes (offre SportAPI à
 * 50 requêtes par mois) : un classement complet tient en une seule requête. Contrairement
 * à l'ajustement Dixon-Coles, il ne corrige pas la force des adversaires rencontrés ;
 * il est donc réservé aux ligues où chaque équipe a joué assez de matchs.
 *
 *   attaque_i = (buts marqués_i + k·g) / ((matchs_i + k)·g)
 *   défense_i = (buts encaissés_i + k·g) / ((matchs_i + k)·g)
 *   λ = g · attaque_dom · défense_ext · 2H/(1+H)     μ = g · attaque_ext · défense_dom · 2/(1+H)
 *
 * g = buts par équipe et par match dans la ligue, k = matchs fictifs « moyens » qui
 * rapprochent de la moyenne les équipes qui ont peu joué, H = rapport buts à domicile
 * sur buts à l'extérieur. Entre deux équipes moyennes, λ/μ = H et λ + μ = 2g exactement.
 */

export interface StandingRow {
  teamId: string;
  matches: number;
  goalsFor: number;
  goalsAgainst: number;
}

export interface StandingsRatings {
  goalsPerTeamMatch: number;
  homeAdvantage: number;
  teams: Map<string, { attack: number; defence: number; matches: number }>;
}

/** Rapport des buts à domicile et à l'extérieur typique des championnats européens récents. */
export const DEFAULT_HOME_ADVANTAGE = 1.25;
export const STANDINGS_PRIOR_MATCHES = 3;
/** En dessous, le classement ne dit presque rien de la force réelle d'une équipe. */
export const MIN_STANDINGS_MATCHES = 6;

export function ratingsFromStandings(
  rows: StandingRow[],
  homeAdvantage = DEFAULT_HOME_ADVANTAGE,
  priorMatches = STANDINGS_PRIOR_MATCHES,
): StandingsRatings | null {
  const valid = rows.filter((r) => r.matches > 0 && r.goalsFor >= 0 && r.goalsAgainst >= 0);
  const totalMatches = valid.reduce((s, r) => s + r.matches, 0);
  const totalGoals = valid.reduce((s, r) => s + r.goalsFor, 0);
  if (totalMatches === 0 || totalGoals === 0) return null;
  const g = totalGoals / totalMatches;
  const teams = new Map<string, { attack: number; defence: number; matches: number }>();
  for (const r of valid) {
    teams.set(r.teamId, {
      attack: (r.goalsFor + priorMatches * g) / ((r.matches + priorMatches) * g),
      defence: (r.goalsAgainst + priorMatches * g) / ((r.matches + priorMatches) * g),
      matches: r.matches,
    });
  }
  return { goalsPerTeamMatch: g, homeAdvantage, teams };
}

export function predictFromStandings(
  ratings: StandingsRatings,
  homeTeamId: string,
  awayTeamId: string,
  minMatches = MIN_STANDINGS_MATCHES,
): { lambda: number; mu: number; rho: number } | null {
  const home = ratings.teams.get(homeTeamId);
  const away = ratings.teams.get(awayTeamId);
  if (!home || !away || home.matches < minMatches || away.matches < minMatches) return null;
  const h = ratings.homeAdvantage;
  return {
    lambda: ratings.goalsPerTeamMatch * home.attack * away.defence * ((2 * h) / (1 + h)),
    mu: ratings.goalsPerTeamMatch * away.attack * home.defence * (2 / (1 + h)),
    // Sans données match par match, la dépendance des scores faibles n'est pas estimée.
    rho: 0,
  };
}
