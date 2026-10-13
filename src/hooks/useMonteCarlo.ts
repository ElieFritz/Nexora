import { useEffect, useRef, useState } from "react";
import type { MonteCarloSummary } from "../types";
import { runMonteCarlo, type SimulatedBet } from "../utils/monteCarlo";

export interface MonteCarloParams {
  bankroll: number;
  bets: SimulatedBet[];
  numSimulations: number;
  numSteps: number;
  seed: number;
}

/**
 * Simulation de Monte-Carlo dans un Web Worker, avec anti-rebond : glisser un curseur ne
 * déclenche qu'un calcul après la pause, et seul le résultat de la dernière demande est
 * affiché. Sans Worker disponible, le calcul se fait sur le thread principal.
 */
export function useMonteCarlo(params: MonteCarloParams, debounceMs = 120) {
  const [result, setResult] = useState<MonteCarloSummary | null>(null);
  const [running, setRunning] = useState(true);
  const workerRef = useRef<Worker | null>(null);
  const requestRef = useRef(0);
  const key = JSON.stringify(params);

  useEffect(
    () => () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    },
    [],
  );

  useEffect(() => {
    const id = ++requestRef.current;
    setRunning(true);
    const timer = setTimeout(() => {
      const request = JSON.parse(key) as MonteCarloParams;
      const runLocally = () => {
        const local = runMonteCarlo(request.bankroll, request.bets, request.numSimulations, request.numSteps, request.seed);
        if (id === requestRef.current) {
          setResult(local);
          setRunning(false);
        }
      };
      if (typeof Worker === "undefined") {
        runLocally();
        return;
      }
      if (!workerRef.current) {
        workerRef.current = new Worker(new URL("../workers/monteCarlo.worker.ts", import.meta.url), { type: "module" });
      }
      const worker = workerRef.current;
      worker.onmessage = (event: MessageEvent<{ id: number; result: MonteCarloSummary }>) => {
        if (event.data.id !== requestRef.current) return;
        setResult(event.data.result);
        setRunning(false);
      };
      worker.onerror = () => {
        worker.terminate();
        workerRef.current = null;
        runLocally();
      };
      worker.postMessage({ id, ...request });
    }, debounceMs);
    return () => clearTimeout(timer);
  }, [key, debounceMs]);

  return { result, running };
}
