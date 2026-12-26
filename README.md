# Nexora

Compose le ticket le plus probable pour le gain visé.

```sh
bun install
bun run dev        # http://localhost:3000
bun run test
bun run backtest   # rejoue les saisons passées, met à jour src/data/backtest.json
```

| Dossier | Rôle |
| --- | --- |
| `src/engine` | Prévision (cotes sans marge → buts attendus → grille de scores), marchés, tickets, courses |
| `server` | Sources : football-data.co.uk (sans clé) et API-Football (`API_FOOTBALL_KEY` ou clé saisie dans l'app) |
| `scripts/backtest.ts` | Banc d'essai sur résultats réels, avec l'ancien moteur en comparaison |
| `src/views` | Interface |

Un match sans cote réelle n'est pas prédit. Le signe `≈` marque une cote déduite des autres marchés.
