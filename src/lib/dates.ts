/** All business dates are calendar dates in Asia/Karachi. */
export const TZ = "Asia/Karachi";

export function todayPK(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function addMonths(iso: string, months: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
}

export const startOfMonth = (iso: string) => `${iso.slice(0, 7)}-01`;
export const endOfMonth = (iso: string) => addDays(addMonths(startOfMonth(iso), 1), -1);
export const startOfYear = (iso: string) => `${iso.slice(0, 4)}-01-01`;

export function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
}

export type PeriodKey = "today" | "yesterday" | "week" | "month" | "last_month" | "2m" | "3m" | "6m" | "12m" | "year" | "last_year" | "custom";
export const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: "today", label: "Today" }, { key: "yesterday", label: "Yesterday" }, { key: "week", label: "This week" },
  { key: "month", label: "This month" }, { key: "last_month", label: "Last month" }, { key: "2m", label: "Last 2 months" },
  { key: "3m", label: "Last 3 months" }, { key: "6m", label: "Last 6 months" }, { key: "12m", label: "Last 12 months" },
  { key: "year", label: "This year" }, { key: "last_year", label: "Last year" }, { key: "custom", label: "Custom" },
];

/** Resolve a named period to an inclusive [from, to] date range in Asia/Karachi. */
export function resolvePeriod(key: string | undefined, from?: string, to?: string, today = todayPK()): { from: string; to: string; key: PeriodKey } {
  const valid = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
  switch (key) {
    case "today": return { from: today, to: today, key };
    case "yesterday": { const y = addDays(today, -1); return { from: y, to: y, key }; }
    case "week": {
      const dow = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 Sun
      const monday = addDays(today, -((dow + 6) % 7));
      return { from: monday, to: today, key };
    }
    case "last_month": { const s = startOfMonth(addMonths(startOfMonth(today), -1)); return { from: s, to: endOfMonth(s), key }; }
    case "2m": return { from: addDays(addMonths(today, -2), 1), to: today, key };
    case "3m": return { from: addDays(addMonths(today, -3), 1), to: today, key };
    case "6m": return { from: addDays(addMonths(today, -6), 1), to: today, key };
    case "12m": return { from: addDays(addMonths(today, -12), 1), to: today, key };
    case "year": return { from: startOfYear(today), to: today, key };
    case "last_year": { const y = Number(today.slice(0, 4)) - 1; return { from: `${y}-01-01`, to: `${y}-12-31`, key }; }
    case "custom":
      if (valid(from) && valid(to)) return from! <= to! ? { from: from!, to: to!, key } : { from: to!, to: from!, key };
      return { from: startOfMonth(today), to: today, key: "month" };
    case "month":
    default:
      return { from: startOfMonth(today), to: today, key: "month" };
  }
}

export function formatDate(iso: string | null | undefined, fmt = "dd-MM-yyyy") {
  if (!iso) return "";
  const [y, mo, d] = iso.slice(0, 10).split("-");
  return fmt.replace("yyyy", y).replace("MM", mo).replace("dd", d);
}

export function formatDateTime(ts: Date | string | null | undefined) {
  if (!ts) return "";
  const d = typeof ts === "string" ? new Date(ts) : ts;
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(d);
}
