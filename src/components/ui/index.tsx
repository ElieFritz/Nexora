import React, { useId, useState } from "react";
import { ChevronDown, CircleAlert, CircleCheck, Info, Loader2, TriangleAlert } from "lucide-react";
import type { Tone } from "../../lib/labels";

/* Composants d'interface partagés. Ils n'utilisent que les jetons sémantiques d'index.css. */

const TONE_SOFT: Record<Tone, string> = {
  good: "bg-good-soft text-good-text",
  warn: "bg-warn-soft text-warn-text",
  bad: "bg-bad-soft text-bad-text",
  info: "bg-info-soft text-info-text",
  neutral: "bg-surface-2 text-ink-2",
  brand: "bg-brand-soft text-brand-text",
};

const TONE_TEXT: Record<Tone, string> = {
  good: "text-good-text",
  warn: "text-warn-text",
  bad: "text-bad-text",
  info: "text-info-text",
  neutral: "text-ink-2",
  brand: "text-brand-text",
};

export function cx(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}

export function Card({ children, className, as = "section" }: { children: React.ReactNode; className?: string; as?: string }) {
  const Tag = as as "section";
  return <Tag className={cx("rounded-2xl border border-line bg-surface shadow-card", className)}>{children}</Tag>;
}

export function CardHeader({
  title, subtitle, action, icon: Icon, level = 2,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  level?: 2 | 3;
}) {
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3">
        {Icon && (
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-text">
            <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
          </span>
        )}
        <div className="min-w-0">
          <Heading className="text-base font-semibold text-ink">{title}</Heading>
          {subtitle && <p className="mt-0.5 text-sm text-ink-2">{subtitle}</p>}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">{title}</h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-2 sm:text-base">{subtitle}</p>
      </div>
      {action}
    </div>
  );
}

export function Badge({
  tone = "neutral", icon: Icon, children, className,
}: { tone?: Tone; icon?: React.ComponentType<{ className?: string }>; children: React.ReactNode; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium", TONE_SOFT[tone], className)}>
      {Icon && <Icon className="h-3.5 w-3.5" aria-hidden="true" />}
      {children}
    </span>
  );
}

type ButtonVariant = "primary" | "secondary" | "ghost";

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-brand text-on-brand hover:bg-brand-hover",
  secondary: "border border-line-strong bg-surface text-ink hover:bg-surface-2",
  ghost: "text-ink-2 hover:bg-surface-2 hover:text-ink",
};

export function Button({
  children, onClick, variant = "secondary", size = "md", icon: Icon, loading, disabled, type = "button", className, ariaLabel, ariaExpanded, ariaControls,
}: {
  children?: React.ReactNode;
  onClick?: () => void;
  variant?: ButtonVariant;
  size?: "md" | "sm";
  icon?: React.ComponentType<{ className?: string }>;
  loading?: boolean;
  disabled?: boolean;
  type?: "button" | "submit";
  className?: string;
  ariaLabel?: string;
  ariaExpanded?: boolean;
  ariaControls?: string;
}) {
  const sizing = size === "md" ? "h-11 px-4 text-sm" : "h-9 px-3 text-sm";
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || loading}
      aria-label={ariaLabel}
      aria-expanded={ariaExpanded}
      aria-controls={ariaControls}
      aria-busy={loading || undefined}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60",
        sizing,
        BUTTON_VARIANTS[variant],
        className,
      )}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      ) : (
        Icon && <Icon className="h-4 w-4" aria-hidden="true" />
      )}
      {children}
    </button>
  );
}

export interface SegmentOption<T> {
  value: T;
  label: React.ReactNode;
  hint?: string;
}

export function Segmented<T extends string | number>({
  label, options, value, onChange, className,
}: {
  label: string;
  options: Array<SegmentOption<T>>;
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cx("grid auto-cols-fr grid-flow-col gap-1 rounded-xl bg-surface-2 p-1", className)}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.value)}
            className={cx(
              "flex min-h-10 flex-col items-center justify-center rounded-lg px-2 py-1.5 text-sm font-medium transition-colors",
              selected ? "bg-surface text-ink shadow-card ring-1 ring-line" : "text-ink-2 hover:text-ink",
            )}
          >
            <span className="leading-tight">{option.label}</span>
            {option.hint && <span className="text-xs font-normal leading-tight text-ink-3">{option.hint}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function StatTile({
  label, value, detail, tone, className,
}: {
  label: string;
  value: React.ReactNode;
  detail?: React.ReactNode;
  tone?: Tone;
  className?: string;
}) {
  return (
    <div className={cx("rounded-2xl border border-line bg-surface p-4 shadow-card", className)}>
      <p className="text-sm text-ink-2">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight text-ink">{value}</p>
      {detail && <p className={cx("mt-1 text-sm", tone ? TONE_TEXT[tone] : "text-ink-3")}>{detail}</p>}
    </div>
  );
}

/** Jauge : le remplissage porte l'état, la piste est une teinte claire du même ton. */
export function Meter({ value, label, tone = "brand" }: { value: number; label: string; tone?: "brand" | "warn" | "bad" }) {
  const track = { brand: "bg-brand-soft", warn: "bg-warn-soft", bad: "bg-bad-soft" }[tone];
  const fill = { brand: "bg-brand", warn: "bg-warn-text", bad: "bg-bad-text" }[tone];
  const clamped = Math.max(0, Math.min(1, value));
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
      className={cx("h-2.5 w-full overflow-hidden rounded-full", track)}
    >
      <div className={cx("h-full rounded-full", fill)} style={{ width: `${clamped * 100}%` }} />
    </div>
  );
}

export function Disclosure({
  summary, children, defaultOpen = false, className,
}: { summary: React.ReactNode; children: React.ReactNode; defaultOpen?: boolean; className?: string }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className={className}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-10 w-full items-center justify-between gap-2 rounded-lg text-left text-sm font-medium text-brand-text hover:underline"
      >
        <span>{summary}</span>
        <ChevronDown className={cx("h-4 w-4 shrink-0 transition-transform", open && "rotate-180")} aria-hidden="true" />
      </button>
      {open && (
        <div id={id} className="pt-2">
          {children}
        </div>
      )}
    </div>
  );
}

export function Switch({
  checked, onChange, label, description,
}: { checked: boolean; onChange: (value: boolean) => void; label: string; description?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-4 rounded-xl py-1 text-left"
    >
      <span>
        <span className="block text-sm font-medium text-ink">{label}</span>
        {description && <span className="block text-sm text-ink-3">{description}</span>}
      </span>
      <span
        className={cx(
          "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors",
          checked ? "bg-brand" : "bg-line-strong",
        )}
        aria-hidden="true"
      >
        <span
          className={cx(
            "inline-block h-5 w-5 rounded-full bg-surface shadow transition-transform",
            checked ? "translate-x-[22px]" : "translate-x-0.5",
          )}
        />
      </span>
    </button>
  );
}

const CALLOUT_ICONS: Record<"info" | "warn" | "bad" | "good", React.ComponentType<{ className?: string }>> = {
  info: Info,
  warn: TriangleAlert,
  bad: CircleAlert,
  good: CircleCheck,
};

export function Callout({
  tone = "info", title, children, action, role,
}: {
  tone?: "info" | "warn" | "bad" | "good";
  title?: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
  role?: "alert" | "status";
}) {
  const Icon = CALLOUT_ICONS[tone];
  return (
    <div role={role} className={cx("flex flex-col gap-3 rounded-xl p-4 sm:flex-row sm:items-center", TONE_SOFT[tone])}>
      <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 text-sm">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cx(title && "mt-0.5", "text-ink-2")}>{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function EmptyState({
  icon: Icon, title, children, action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-line-strong px-6 py-8 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-2 text-ink-2">
        <Icon className="h-6 w-6" aria-hidden="true" />
      </span>
      <p className="mt-4 text-base font-semibold text-ink">{title}</p>
      {children && <div className="mt-1 max-w-md text-sm text-ink-2">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/** Bascule graphique / tableau : chaque graphique a son équivalent lisible sans couleur ni survol. */
export function ViewToggle({ showTable, onChange }: { showTable: boolean; onChange: (value: boolean) => void }) {
  return (
    <Segmented
      label="Affichage"
      value={showTable ? "table" : "chart"}
      onChange={(v) => onChange(v === "table")}
      options={[
        { value: "chart", label: "Graphique" },
        { value: "table", label: "Tableau" },
      ]}
      className="w-48"
    />
  );
}
