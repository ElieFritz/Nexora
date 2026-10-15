# Plan de résolution : performance, calcul et complexité

Ce plan découle de l'audit du 13 octobre 2026. Il couvre les deux moteurs du projet :
l'application React servie par `server.ts`, et l'application Streamlit autonome `app.py`.

Principe directeur : **corriger la justesse avant d'accélérer**. Un calcul rapide mais faux
reste faux. Chaque phase est protégée par des tests automatisés.

**État au 15 octobre 2026 : phases 0 à 8 réalisées, vérifiées et poussées** sur la branche
`perf/moteur-calcul-performance`, pas encore fusionnée dans `main`.

## Décisions de conception

- **Une seule spécification, deux exécutions.** `app.py` reste un fichier autonome
  téléchargeable, donc il ne peut pas importer le code TypeScript. La parité est garantie
  par des vecteurs de référence partagés dans `tests/fixtures/`, vérifiés par les deux
  suites de tests.
- **Aucune donnée inventée.** Matchs, cotes, courses et partants viennent d'API réelles.
  Sans clé, l'application explique comment en ajouter une au lieu d'afficher une démo.
- **Aucune cote inventée.** Une option sans cote réelle du bookmaker n'est pas évaluée.
- **λ et μ viennent d'un modèle ajusté**, pas d'une heuristique tirée des cotes.
  Sans historique suffisant, le match est affiché avec « Modèle indisponible ».
- **Aucune dépendance npm ajoutée.** Les tests TypeScript utilisent `node:test` via `tsx`,
  déjà présent. Les tests Python utilisent `unittest`.

## Vérifier

```
npm test                                          # 87 tests TypeScript
python -m unittest discover -s tests -p "test_*.py"   # 49 tests Python, NumPy seul
npm run lint && npm run build
python tests/fixtures/generate_parity.py          # seulement après un changement volontaire de spécification
```

## Phase 0 : socle de vérification

- [x] Tests TypeScript : `npm test`.
- [x] Tests Python : `python -m unittest discover -s tests -p "test_*.py"`.
- [x] Vecteurs de référence partagés pour la parité Python et TypeScript : probabilités
      comparées à une référence indépendante, décisions, tickets et ajustement Dixon-Coles.

## Phase 1 : justesse des calculs

- [x] Grille de scores adaptative exacte, sans troncature 8×8 ni renormalisation.
- [x] Spécification unique des options, seuils et mises dans les deux moteurs.
- [x] Handicap −2 défini partout comme P(x − y ≥ 3).
- [x] Combinés triés par probabilité et par espérance, Kelly combiné plafonné, sans mise plancher.
- [x] Matchs commencés exclus des recommandations.
- [x] PMUC : marginales exactes, probabilité séquentielle du quinté, musique corrigée,
      colonne « Allocation Kelly » retirée car elle n'utilisait aucune cote.
- [x] Onglet Bankroll : simulation des paris réellement retenus, libellés corrigés.

## Phase 2 : réseau

- [x] Serveur : fournisseur mémorisé, sondes parallèles, cache à durée limitée avec
      regroupement des requêtes simultanées, matchs et cotes en parallèle, cotes paginées bornées.
- [x] Streamlit : session HTTP par thread, cache partagé à durée limitée, appels parallèles.
- [x] Auto-actualisation à intervalle stable, sans appel de cotes en mode Live.

## Phase 3 : front et serveur

- [x] Monte-Carlo optimisé dans un Web Worker, générateur aléatoire à graine.
- [x] État remonté dans `App` : changer d'onglet ne perd plus les données.
- [x] Onglet Football découpé en composants mémoïsés.
- [x] Onglets secondaires et graphiques chargés à la demande.
- [x] Serveur : Vite chargé seulement en développement, parseurs JSON par route,
      assets précompressés avec cache immuable.

## Phase 4 : moteur Python

- [x] Calcul vectorisé NumPy, SciPy retiré des dépendances.
- [x] Interface isolée dans `main()` pour rendre le moteur importable et testable.
- [x] Imports morts et échappements invalides corrigés.

## Phase 5 : modèle

- [x] Ajustement Dixon-Coles par maximum de vraisemblance pondéré dans le temps,
      identique en TypeScript et en Python à 10⁻⁸ près.
- [x] Historique API-Football par ligue et saison, mis en cache 12 h.
- [x] Mode démonstration avec λ et μ implicites des cotes et libellés honnêtes
      (retiré en phase 7).

## Phase 6 : hygiène

- [x] `__pycache__` retiré du suivi Git et ignoré.
- [x] Données de démonstration centralisées dans `src/data/demoMatches.json`,
      copie de `app.py` vérifiée par test (supprimées en phase 7).

## Phase 7 : données réelles

- [x] Données fictives supprimées : matchs de démonstration du front, du serveur et
      d'`app.py`, portefeuille d'exemple de la bankroll, chevaux par défaut du PMU,
      réponses inventées de l'OCR sans clé Gemini.
- [x] Football : fournisseur choisi selon la clé. Une clé RapidAPI abonnée à API-Football
      utilise API-Football ; sinon SportAPI. Une clé API-Sports utilise API-Football.
- [x] SportAPI : une synchronisation coûte 2 requêtes, les matchs les plus suivis puis les
      cotes 1N2 de toute une date en un lot. Cache disque `.cache/sportapi` partagé par le
      serveur et `app.py`, au plus 3 nouvelles ligues analysées par synchronisation.
- [x] Modèle de Poisson sur le classement pour SportAPI, identique en TypeScript et en
      Python à 10⁻¹⁴ près. Il ne s'applique qu'aux ligues dont la journée en cours le rend
      exploitable ; sinon les chances affichées viennent des cotes, marge retirée.
- [x] PMU : programme et partants réels via l'API publique du PMU, sans clé. Choix de la
      réunion et de la course, cotes en direct, non-partants exclus, arrivée officielle.
- [x] Bankroll : seule la simulation des paris réellement recommandés est proposée.
- [x] Configuration : clé lue dans `.env` (`RAPIDAPI_KEY`), documentée dans `.env.example`.

## Phase 8 : pronostics sur tous les matchs

- [x] Modèle du marché : les buts attendus de chaque équipe sont déduits des cotes bet365
      réelles, marge retirée par la méthode de Shin, puis ajustement de Dixon-Coles par
      Levenberg-Marquardt. Tous les matchs cotés sont estimés, Ligue des champions comprise.
- [x] Calibration sur cinq matchs réels de Ligue des champions : ρ = −0,13 et 44 % des buts
      en première mi-temps reproduisent les marchés bet365 des buts à 3,9 points près et le
      1N2 de la mi-temps à 1 point près.
- [x] 22 paris par match : 1N2, double chance, plus ou moins de 0,5 à 4,5 buts, les deux
      équipes marquent, résultat et buts de la première mi-temps.
- [x] Combiné le plus probable : un pari par match, le plus probable au-dessus d'une cote
      minimale choisie, nombre de matchs et types de paris au choix, remplaçants proposés.
- [x] Toutes les cotes d'un match à la demande, 1 requête : l'ajustement reprend alors le
      marché des buts et des deux équipes qui marquent.
- [x] Compétition au choix : la prochaine journée de la Ligue des champions, des coupes
      d'Europe ou d'un grand championnat, même au-delà des trois prochains jours. Le
      classement n'est payé que pour une compétition choisie.
- [x] Mêmes calculs dans `app.py`, parité vérifiée sur 25 matchs réels et 5 combinés ;
      cache disque toujours partagé, y compris pour les cotes complètes.

## Résultats mesurés

| Mesure | Avant | Après |
|---|---|---|
| Analyse Python de 12 matchs | 122 ms | 2,2 ms |
| Monte-Carlo 10 000 × 150 paris, Node | 463 ms | 39 ms |
| JavaScript initial, build de production | 723 Ko | 273 Ko |
| JavaScript transféré au premier affichage, 4G simulée | 706 Ko | 71 à 81 Ko |
| Affichage de l'onglet Football, 4G simulée | 9,2 à 11,6 s | 1,1 à 2,3 s |
| Blocage du thread en glissant le curseur d'horizon | 10,6 à 11,7 s | 0,2 s |
| Top 5 PMUC du favori | 136,6 % | 94,6 % |
| Buts attendus par match en démonstration, avant son retrait | 3,9 à 7,4 | 2,7 à 3,7 |

## Changement de comportement attendu

Sans clé, l'onglet Football affiche une invitation à connecter une source, et la bankroll
n'a rien à simuler. Une value bet n'apparaît que si le modèle s'écarte réellement du marché.

Chaque match coté reçoit des probabilités pour tous les paris, tirées des cotes du marché.
Le combiné le plus probable s'appuie sur elles. Un pari n'est « recommandé » que si notre
modèle indépendant, tiré du classement ou de l'historique, s'écarte nettement du marché :
c'est impossible en début de compétition, comme la phase de ligue de la Ligue des
champions en octobre, où le classement ne dit presque rien. API-Football, avec
l'historique complet de chaque saison, rendrait ce modèle indépendant disponible plus tôt.

Le plus probable n'est pas le plus rentable : un combiné calculé sur les cotes du marché
perd en moyenne la marge du bookmaker, même s'il passe souvent.

## Quota SportAPI

L'offre gratuite compte 50 requêtes par mois, renouvelées à la date d'abonnement : le
13 novembre 2026 pour la clé actuelle. Une synchronisation coûte 2 requêtes, ou 3 pour une
journée de compétition répartie sur deux dates. Il faut ajouter 1 requête pour un
classement de championnat et 1 par match dont on charge toutes les cotes. Les réponses
restent en cache 6 h pour la liste des plus suivis et les cotes, 12 h pour le calendrier
d'une compétition, 3 jours pour les classements et 30 jours pour les saisons. Le mode
« En direct » coûte une requête par minute d'actualisation : l'actualisation automatique
est donc désactivée.

## Non vérifiable avec la clé actuelle

Le chemin SportAPI est vérifié sur de vraies réponses du 13 octobre 2026. La clé n'est pas
abonnée à API-Football : ce chemin reste testé avec des réponses simulées, et deux points
restent à confirmer sur de vraies réponses :

- le libellé du marché handicap européen, lu comme « Handicap Result » et « Home -2 ».
  S'il diffère, l'option handicap n'apparaît simplement pas ;
- la pagination de `/odds`, bornée à 4 pages par date.

L'API du PMU n'est pas documentée officiellement : sa lecture est défensive, mais un
changement de format côté PMU peut rendre l'onglet indisponible.

## Hors périmètre de cette passe

- Retrait de la dépendance `motion` et passage des outils de build en `devDependencies` :
  cela impose de régénérer `bun.lock` avec Bun, absent de la machine de travail.
- `@types/react` absent du projet : le typage des composants React reste faible.
  L'ajouter impose aussi de régénérer `bun.lock`.
- Endpoint OCR : seule la limite de taille du corps de requête est corrigée.
- Symboles inutilisés préexistants dans `CodeExportTab.tsx` et `PMUCTab.tsx`.
