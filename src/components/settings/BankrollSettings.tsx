import React, { memo, useEffect, useId, useState } from "react";
import { PiggyBank } from "lucide-react";
import { Card, CardHeader, Segmented, cx } from "../ui";
import { formatFcfa, formatInteger } from "../../lib/format";

const PRESETS = [10000, 25000, 50000, 100000];
const MIN_BANKROLL = 500;

export const PRUDENCE_OPTIONS = [
  { value: 0.1, label: "Très prudent" },
  { value: 0.25, label: "Prudent", hint: "Recommandé" },
  { value: 0.5, label: "Audacieux" },
];

interface BankrollSettingsProps {
  bankroll: number;
  setBankroll: (value: number) => void;
  kellyC: number;
  setKellyC: (value: number) => void;
  className?: string;
}

/**
 * Capital et niveau de prudence, partagés par les onglets Football et Bankroll.
 * La saisie reste libre pendant la frappe : la valeur n'est appliquée que si elle est valide.
 */
export const BankrollSettings = memo(function BankrollSettings({
  bankroll, setBankroll, kellyC, setKellyC, className,
}: BankrollSettingsProps) {
  const inputId = useId();
  const hintId = useId();
  const [draft, setDraft] = useState(String(bankroll));
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    setDraft(String(bankroll));
    setInvalid(false);
  }, [bankroll]);

  const commit = (text: string) => {
    const value = parseInt(text.replace(/[^\d]/g, ""), 10);
    if (Number.isFinite(value) && value >= MIN_BANKROLL) {
      setInvalid(false);
      if (value !== bankroll) setBankroll(value);
    } else {
      setInvalid(true);
    }
  };

  const isPreset = PRUDENCE_OPTIONS.some((o) => o.value === kellyC);

  return (
    <Card className={cx("@container p-4 sm:p-5", className)}>
      <CardHeader
        icon={PiggyBank}
        title="Mon capital"
        subtitle="Les mises conseillées sont calculées à partir de ces deux réglages."
      />

      <div className="mt-4 grid grid-cols-1 gap-5 @xl:grid-cols-2">
        <div>
          <label htmlFor={inputId} className="text-sm font-medium text-ink">
            Capital disponible
          </label>
          <div className="relative mt-1.5">
            <input
              id={inputId}
              inputMode="numeric"
              value={draft}
              aria-invalid={invalid}
              aria-describedby={hintId}
              onChange={(e: { target: { value: string } }) => {
                setDraft(e.target.value);
                commit(e.target.value);
              }}
              onBlur={() => {
                if (invalid) {
                  setDraft(String(bankroll));
                  setInvalid(false);
                }
              }}
              className={cx(
                "h-11 w-full rounded-xl border bg-surface px-3 pr-16 text-base font-semibold text-ink outline-none transition-colors",
                invalid ? "border-bad-text" : "border-line-strong focus:border-brand",
              )}
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-ink-3">FCFA</span>
          </div>
          <p id={hintId} className={cx("mt-1.5 text-xs", invalid ? "text-bad-text" : "text-ink-3")}>
            {invalid ? `Saisissez au moins ${formatInteger(MIN_BANKROLL)} FCFA.` : "Montant que vous acceptez de consacrer aux paris."}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {PRESETS.map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setBankroll(value)}
                aria-pressed={bankroll === value}
                className={cx(
                  "h-8 rounded-lg px-2.5 text-xs font-medium transition-colors",
                  bankroll === value ? "bg-brand-soft text-brand-text" : "bg-surface-2 text-ink-2 hover:text-ink",
                )}
              >
                {formatFcfa(value)}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="text-sm font-medium text-ink" id={`${inputId}-prudence`}>
            Niveau de prudence
          </p>
          <Segmented
            label="Niveau de prudence"
            value={kellyC}
            onChange={setKellyC}
            options={PRUDENCE_OPTIONS}
            className="mt-1.5"
          />
          <p className="mt-1.5 text-xs text-ink-3">
            {isPreset
              ? "Part de la mise de Kelly jouée : 10 %, 25 % ou 50 %. Plus c'est prudent, plus les mises et les pertes possibles sont petites."
              : `Réglage personnalisé : ${Math.round(kellyC * 100)} % de la mise de Kelly.`}
          </p>
        </div>
      </div>
    </Card>
  );
});
