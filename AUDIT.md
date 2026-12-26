# Audit du moteur de prédiction

Mesuré sur 53 270 matchs réels (22 championnats européens, juillet 2019 – mai 2026, cotes d'avant-match de football-data.co.uk). Reproductible : `bun run backtest`.

## Verdict

| Probabilité annoncée | Ancien moteur : réel | Nexora : réel |
| --- | --- | --- |
| 50 – 60 % | 44 % | 54 % |
| 60 – 70 % | 43 % | 65 % |
| 70 – 80 % | 58 % | 75 % |
| 80 – 90 % | 56 % | 86 % |
| 90 – 100 % | **56 %** (annoncé 96 %) | **93 %** (annoncé 92 %) |

Buts par match : 2,68 en réalité, 6,86 selon l'ancien moteur, 2,70 selon Nexora.

## Défauts trouvés

1. **Buts attendus gonflés.** La conversion cotes → forces d'attaque produisait 5 à 7 buts par match. Presque tout « +2,5 buts » semblait sûr et rentable.
2. **Cotes inventées.** Sans cote publiée, le serveur en fabriquait une à partir du numéro du match. Seule la première page de cotes de l'API était lue, donc c'était le cas de presque tous les matchs.
3. **Faux matchs.** Sans clé, six affiches fixes étaient présentées comme « cotes réelles du jour ». La lecture de coupon renvoyait aussi un ticket fictif.
4. **Handicap -2** évalué avec la probabilité de gagner par 2 buts, au lieu de 3.
5. **Direct** : le score et le temps écoulé étaient ignorés.
6. **12 matchs au plus**, 3 par ticket : un combiné de 100 était impossible.
7. **Monte-Carlo** alimenté par des probabilités écrites en dur (72 %, 78 %, 70 %).
8. **Courses** : un cheval non classé (« 0 ») recevait le bonus d'un rang meilleur que premier ; la forme était comptée deux fois ; la probabilité du quinté était un produit de marginales.

## Ce que donnent les tickets

| Ticket (cote visée) | Joués | Gagnés | Prévu |
| --- | --- | --- | --- |
| 5 matchs sûrs (×2) | 1 440 | 674 | 668 |
| 10 matchs (×10) | 1 162 | 101 | 99 |
| 3 scores exacts (×200) | 1 633 | 4 | 4,2 |
| 100 matchs en un ticket (×1 000) | 151 | 0 | 0,07 |
| 10 tickets de 10 matchs (×10), au moins un gagnant | 151 journées | 92 | 88 |

## Limites

- 80 à 95 % de réussite est atteignable **par sélection**, avec des cotes d'environ 1,07 à 1,16. Pour un ticket entier, les probabilités se multiplient : à 93 % par match, 100 matchs passent moins d'une fois sur 1 000.
- Le moteur lit le marché, il ne le bat pas : en moyenne, la marge du bookmaker reste perdue.
- Seules les cotes 1N2 et +/- 2,5 buts sont historiques. Les autres (`≈`) sont estimées : les taux de réussite sont vérifiés, pas les gains.
- Le module Courses n'a pas pu être vérifié, faute de résultats historiques.
- `app.py` (ancienne version Streamlit) contient toujours l'ancien moteur.
