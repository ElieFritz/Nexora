import { motion } from "motion/react";
import { useEffect, useId, useState, type ReactNode } from "react";
import { number } from "./format";

export function Segmented<T extends string | number>({ label, value, options, onChange }: {
  label: string; value: T; options: Array<[T, string]>; onChange: (v: T) => void;
}) {
  const id = useId();
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-full bg-soft p-1">
      {options.map(([v, text]) => (
        <button key={v} type="button" role="radio" aria-checked={v === value} onClick={() => onChange(v)}
          className={`relative h-10 flex-1 whitespace-nowrap rounded-full px-1.5 text-[15px] sm:px-3 font-medium transition-colors ${v === value ? "text-bg" : "text-mute hover:text-ink"}`}>
          {v === value && <motion.span layoutId={id} className="absolute inset-0 rounded-full bg-ink" />}
          <span className="relative">{text}</span>
        </button>
      ))}
    </div>
  );
}

export function Amount({ label, value, onChange, max = 1e10, big }: {
  label: string; value: number; onChange: (n: number) => void; max?: number; big?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => setDraft(null), [value]);
  const shown = draft ?? number(value);
  const commit = () => {
    const n = Math.min(max, Number((draft ?? "").replace(/\D/g, "")));
    if (draft !== null && n > 0) onChange(n);
    setDraft(null);
  };
  return (
    <label className="block min-w-0">
      <span className="text-[15px] text-mute">{label}</span>
      <span className={`wide flex items-baseline gap-2 border-b-2 border-line pb-1 focus-within:border-ink ${big ? "text-4xl sm:text-5xl" : "text-2xl sm:text-3xl"}`}>
        <input inputMode="numeric" value={shown} onFocus={(e) => e.target.select()}
          onChange={(e) => { const d = e.target.value.replace(/\D/g, "").slice(0, 11); setDraft(d ? number(Number(d)) : ""); }}
          onBlur={commit} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className="w-full min-w-0 bg-transparent outline-none" />
        <span className="text-mute">F</span>
      </span>
    </label>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mx-auto max-w-md py-24 text-center">
      <p className="wide text-3xl text-balance">{title}</p>
      {children && <div className="mt-6 flex flex-wrap justify-center gap-3">{children}</div>}
    </div>
  );
}

export const primary = "inline-flex h-12 items-center justify-center gap-2 rounded-full bg-ink px-6 font-semibold text-bg transition active:scale-[.97] disabled:opacity-40";
export const secondary = "inline-flex h-12 items-center justify-center gap-2 rounded-full bg-soft px-6 font-semibold transition hover:bg-line active:scale-[.97]";
