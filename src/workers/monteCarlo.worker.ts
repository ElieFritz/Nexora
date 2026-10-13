import { runMonteCarlo, type SimulatedBet } from "../utils/monteCarlo";

export interface MonteCarloRequest {
  id: number;
  bankroll: number;
  bets: SimulatedBet[];
  numSimulations: number;
  numSteps: number;
  seed: number;
}

// Le calcul tourne hors du thread principal : l'interface reste fluide pendant la simulation.
self.onmessage = (event: MessageEvent<MonteCarloRequest>) => {
  const { id, bankroll, bets, numSimulations, numSteps, seed } = event.data;
  const result = runMonteCarlo(bankroll, bets, numSimulations, numSteps, seed);
  (self as unknown as { postMessage(message: unknown): void }).postMessage({ id, result });
};
