/** Formats d'affichage en français : espaces fines, virgule décimale, signe explicite. */

const integer = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });
const odds = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 });
const percentFormats = new Map<string, Intl.NumberFormat>();

function percentFormat(digits: number, signed: boolean): Intl.NumberFormat {
  const key = `${digits}:${signed}`;
  let format = percentFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat("fr-FR", {
      style: "percent",
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      signDisplay: signed ? "exceptZero" : "auto",
    });
    percentFormats.set(key, format);
  }
  return format;
}

/** 10 000 F */
export function formatFcfa(amount: number): string {
  return `${integer.format(Math.round(amount))} F`;
}

/** 10 000 FCFA */
export function formatFcfaLong(amount: number): string {
  return `${integer.format(Math.round(amount))} FCFA`;
}

/** 12,5 k, pour les axes */
export function formatCompact(amount: number): string {
  return compact.format(amount);
}

export function formatInteger(value: number): string {
  return integer.format(Math.round(value));
}

/** 0,583 -> 58,3 % */
export function formatPct(probability: number, digits = 1): string {
  return percentFormat(digits, false).format(probability);
}

/** 0,062 -> +6,2 % ; -0,031 -> -3,1 % */
export function formatSignedPct(value: number, digits = 1): string {
  return percentFormat(digits, true).format(value);
}

/** 1.95 -> 1,95 */
export function formatOdds(value: number): string {
  return odds.format(value);
}

/** Probabilité implicite d'une cote décimale, marge du bookmaker incluse. */
export function impliedProbability(decimalOdds: number): number {
  return decimalOdds > 0 ? 1 / decimalOdds : 0;
}


const dayFormat = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short" });
const timeFormat = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });

/** « Aujourd'hui · 18:00 » ou « lun. 13 oct. · 18:00 » ; vide si la date est inconnue. */
export function formatKickoff(iso?: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  return `${sameDay ? "Aujourd'hui" : dayFormat.format(date)} · ${timeFormat.format(date)}`;
}
