import type { FootballMatch } from "../types";
import demoMatches from "./demoMatches.json";

/**
 * Affiches de démonstration, partagées par le serveur et le front.
 * La même liste est embarquée dans `app.py` (DEMO_MATCHES) et la parité est testée.
 * λ et μ sont implicites des cotes 1N2 et Over 2.5 : le modèle reproduit le marché,
 * donc aucune espérance positive n'est attendue en démonstration.
 */
export const DEMO_MATCHES: FootballMatch[] = demoMatches as FootballMatch[];
