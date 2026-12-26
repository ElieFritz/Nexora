const int = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 });
const time = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" });
const shortDay = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric" });

export const number = (n: number) => int.format(n);
export const money = (n: number) => `${n >= 1e10 ? compact.format(n) : int.format(n)} F`;
export const odds = (o: number) =>
  o >= 1e6 ? compact.format(o) : o >= 100 ? int.format(o) : o.toFixed(2).replace(".", ",");

export function percent(p: number): string {
  if (p > 0.99 && p < 1) return "99 %";
  return p >= 0.1 || p === 0 ? `${Math.round(p * 100)} %` : `${(p * 100).toFixed(1).replace(".", ",")} %`;
}

/** Une probabilité telle qu'on la dit : « 62 % » ou « 1 sur 2 700 ». */
export function chance(p: number): string {
  if (p >= 0.1) return percent(p);
  const n = 1 / p;
  const step = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1);
  const r = Math.round(n / step) * step;
  return `1 sur ${r >= 1e6 ? compact.format(r) : int.format(r)}`;
}

export const hour = (iso: string) => time.format(new Date(iso));
export const longDay = (iso: string) => day.format(new Date(iso));
export const kickoff = (iso: string) => {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString() ? time.format(d) : `${shortDay.format(d)} ${time.format(d)}`;
};
