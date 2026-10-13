# Plan de résolution : performance, calcul et complexité

Ce plan découle de l'audit du 13 octobre 2026. Il couvre les deux moteurs du projet :
l'application React servie par `server.ts`, et l'application Streamlit autonome `app.py`.

Principe directeur : **corriger la justesse avant d'accélérer**. Un calcul rapide mais faux
reste faux. Chaque phase est protégée par des tests automatisés.

**État au 13 octobre 2026 : phases 0 à 6 réalisées et vérifiées.** Les modifications ne sont
pas encore commitées.

## Décisions de conception

- **Une seule spécification, deux exécutions.** `app.py` reste un fichier autonome
  téléchargeable, donc il ne peut pas importer le code TypeScript. La parité est garantie
  par des vecteurs de référence partagés dans `tests/fixtures/`, vérifiés par les deux
  suites de tests.
- **Aucune cote inventée.** Une option sans cote réelle du bookmaker n'est pas évaluée.
- **λ et μ viennent d'un modèle ajusté**, pas d'une heuristique tirée des cotes.
  Sans historique suffisant, le match est affiché avec « Modèle indisponible ».
- **Aucune dépendance npm ajoutée.** Les tests TypeScript utilisent `node:test` via `tsx`,
  déjà présent. Les tests Python utilisent `unittest`.

## Vérifier

```
npm test                                          # 43 tests TypeScript
python -m unittest discover -s tests -p "test_*.py"   # 28 tests Python, NumPy seul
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
- [x] Mode démonstration avec λ et μ implicites des cotes et libellés honnêtes.

## Phase 6 : hygiène

- [x] `__pycache__` retiré du suivi Git et ignoré.
- [x] Données de démonstration centralisées dans `src/data/demoMatches.json`,
      copie de `app.py` vérifiée par test.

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
| Buts attendus par match en démonstration | 3,9 à 7,4 | 2,7 à 3,7 |

## Changement de comportement attendu

En mode démonstration, aucun pari n'est plus retenu. λ et μ y sont déduits des cotes, donc
le modèle reproduit le marché et toutes les espérances valent environ moins la marge du
bookmaker. Les anciennes value bets à +31 % ou +108 % étaient des artefacts de calcul.
Avec une clé API, une value bet n'apparaît que si le modèle ajusté sur l'historique
s'écarte réellement du marché.

## Non vérifiable sans clé API

Le chemin API-Football réel est testé uniquement avec des réponses simulées. Deux points
restent à confirmer sur de vraies réponses :

- le libellé du marché handicap européen, lu comme « Handicap Result » et « Home -2 ».
  S'il diffère, l'option handicap n'apparaît simplement pas ;
- la pagination de `/odds`, bornée à 4 pages par date.

## Hors périmètre de cette passe

- Retrait de la dépendance `motion` et passage des outils de build en `devDependencies` :
  cela impose de régénérer `bun.lock` avec Bun, absent de la machine de travail.
- `@types/react` absent du projet : le typage des composants React reste faible.
  L'ajouter impose aussi de régénérer `bun.lock`.
- Endpoint OCR : seule la limite de taille du corps de requête est corrigée.
- Symboles inutilisés préexistants dans `CodeExportTab.tsx` et `PMUCTab.tsx`.
