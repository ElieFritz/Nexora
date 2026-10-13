import { useEffect, useState } from "react";

/** Nombre mémorisé sur l'appareil : le capital et la prudence se règlent une seule fois. */
export function usePersistentNumber(key: string, fallback: number, isValid: (value: number) => boolean = () => true) {
  const [value, setValue] = useState<number>(() => {
    try {
      const stored = Number(localStorage.getItem(key));
      return localStorage.getItem(key) !== null && Number.isFinite(stored) && isValid(stored) ? stored : fallback;
    } catch {
      return fallback;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(key, String(value));
    } catch {
      // Stockage indisponible : la valeur reste valable pour la session.
    }
  }, [key, value]);

  return [value, setValue] as const;
}
