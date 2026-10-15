import React from "react";
import { FileCode, Goal, Moon, Sun, Trophy, Wallet } from "lucide-react";
import type { Theme } from "../../hooks/useTheme";
import type { ConnectionState } from "../../hooks/useFootballSync";
import { formatFcfa } from "../../lib/format";
import { cx } from "../ui";

export const TABS = [
  { id: "football", label: "Football", short: "Football", icon: Goal },
  { id: "pmu", label: "Courses PMU", short: "PMU", icon: Trophy },
  { id: "bankroll", label: "Ma bankroll", short: "Bankroll", icon: Wallet },
  { id: "python", label: "Version Python", short: "Python", icon: FileCode },
] as const;

export type TabId = (typeof TABS)[number]["id"];
export const TAB_IDS: TabId[] = TABS.map((t) => t.id);

interface HeaderProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  bankroll: number;
  connection: ConnectionState;
  theme: Theme;
  onToggleTheme: () => void;
}

const CONNECTION_CHIP: Record<ConnectionState, { label: string; chip: string; dot: string }> = {
  ready: { label: "Données réelles", chip: "bg-good-soft text-good-text", dot: "bg-good-text" },
  checking: { label: "Connexion...", chip: "bg-surface-2 text-ink-2", dot: "bg-ink-3" },
  loading: { label: "Connexion...", chip: "bg-surface-2 text-ink-2", dot: "bg-ink-3" },
  "needs-key": { label: "Clé API requise", chip: "bg-warn-soft text-warn-text", dot: "bg-warn-text" },
  error: { label: "Données indisponibles", chip: "bg-bad-soft text-bad-text", dot: "bg-bad-text" },
};

export function AppHeader({ activeTab, onSelectTab, bankroll, connection, theme, onToggleTheme }: HeaderProps) {
  const chip = CONNECTION_CHIP[connection];
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-canvas/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <button
          type="button"
          onClick={() => onSelectTab("football")}
          className="flex min-w-0 items-center gap-2.5 rounded-lg text-left"
          aria-label="QuantBet, retour à l'accueil"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand text-base font-bold text-on-brand">
            Q
          </span>
          <span className="min-w-0">
            <span className="block text-base font-semibold leading-tight text-ink">QuantBet</span>
            <span className="hidden text-xs leading-tight text-ink-3 sm:block">Analyse de paris sportifs</span>
          </span>
        </button>

        <div className="flex items-center gap-2">
          <span
            role="status"
            className={cx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium", chip.chip)}
          >
            <span className={cx("h-2 w-2 rounded-full", chip.dot)} aria-hidden="true" />
            <span className="sr-only">Football : </span>
            {chip.label}
          </span>
          <span className="hidden rounded-full border border-line bg-surface px-3 py-1 text-xs text-ink-2 sm:inline-flex">
            Capital&nbsp;<strong className="font-semibold text-ink">{formatFcfa(bankroll)}</strong>
          </span>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === "dark" ? "Passer au thème clair" : "Passer au thème sombre"}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-ink-2 hover:bg-surface-2 hover:text-ink"
          >
            {theme === "dark" ? <Sun className="h-5 w-5" aria-hidden="true" /> : <Moon className="h-5 w-5" aria-hidden="true" />}
          </button>
        </div>
      </div>

      <nav aria-label="Sections" className="mx-auto hidden max-w-6xl gap-1 px-4 sm:px-6 md:flex">
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = id === activeTab;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              aria-current={active ? "page" : undefined}
              className={cx(
                "-mb-px flex items-center gap-2 border-b-2 px-3 py-3 text-sm font-medium transition-colors",
                active ? "border-brand text-ink" : "border-transparent text-ink-2 hover:text-ink",
              )}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}

/** Navigation en bas d'écran sur téléphone : quatre cibles larges, atteignables au pouce. */
export function BottomNav({ activeTab, onSelectTab }: { activeTab: TabId; onSelectTab: (tab: TabId) => void }) {
  return (
    <nav
      aria-label="Sections"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      <div className="grid grid-cols-4">
        {TABS.map(({ id, short, icon: Icon }) => {
          const active = id === activeTab;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              aria-current={active ? "page" : undefined}
              className={cx(
                "flex min-h-16 flex-col items-center justify-center gap-1 text-xs font-medium",
                active ? "text-brand-text" : "text-ink-3",
              )}
            >
              <span className={cx("flex h-7 w-12 items-center justify-center rounded-full", active && "bg-brand-soft")}>
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              {short}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export function AppFooter() {
  return (
    <footer className="mx-auto max-w-6xl px-4 pb-28 pt-4 text-xs text-ink-3 sm:px-6 md:pb-10">
      <div className="border-t border-line pt-4">
        <p>
          Jouez de façon responsable : ne misez que ce que vous pouvez vous permettre de perdre. Les estimations sont
          des probabilités, jamais des certitudes.
        </p>
        <p className="mt-1">QuantBet · modèle Dixon-Coles pour le football, Plackett-Luce et Henery pour le PMU.</p>
      </div>
    </footer>
  );
}
