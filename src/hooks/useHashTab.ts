import { useCallback, useEffect, useState } from "react";

/** Onglet actif reflété dans l'URL (#pmu...) : le rafraîchissement et le bouton retour le conservent. */
export function useHashTab<T extends string>(tabs: readonly T[], fallback: T) {
  const read = useCallback((): T => {
    const hash = typeof window === "undefined" ? "" : window.location.hash.replace(/^#/, "");
    return (tabs as readonly string[]).includes(hash) ? (hash as T) : fallback;
  }, [tabs, fallback]);

  const [tab, setTab] = useState<T>(read);

  useEffect(() => {
    const onChange = () => setTab(read());
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, [read]);

  const select = useCallback((next: T) => {
    if (window.location.hash !== `#${next}`) window.location.hash = next;
    setTab(next);
    window.scrollTo({ top: 0 });
  }, []);

  return [tab, select] as const;
}
