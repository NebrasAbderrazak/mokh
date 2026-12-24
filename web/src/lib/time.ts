import "server-only";
import type { Place } from "./place";

/** Offset of a time zone from UTC in minutes at a given instant. */
export function tzOffsetMinutes(at: Date, tz: string): number {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at);
  const v = (t: string) => Number(p.find((x) => x.type === t)!.value);
  const asUTC = Date.UTC(v("year"), v("month") - 1, v("day"), v("hour"), v("minute"), v("second"));
  return Math.round((asUTC - at.getTime()) / 60000);
}

/** Local wall time "2026-12-16T09:00" where they live -> Date. */
export function fromLocal(local: string, p: Place): Date {
  const m = local.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
  if (!m) return new Date(local);
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 9), +(m[5] ?? 0));
  const once = guess - tzOffsetMinutes(new Date(guess), p.tz) * 60000;
  return new Date(guess - tzOffsetMinutes(new Date(once), p.tz) * 60000); // twice: the clock may change between the two
}

/** Now as local wall time, for prompts: "Wednesday 2026-12-16 14:05". */
export function nowLocalText(p: Place): string {
  const d = new Date();
  const day = new Intl.DateTimeFormat("en-GB", { timeZone: p.tz, weekday: "long" }).format(d);
  return `${day} ${localText(d, p)}`;
}

/** A moment as local wall time "YYYY-MM-DD HH:MM", the same clock as nowLocalText (for prompts). */
export function localText(d: Date | string, p: Place): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: p.tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(d)).replace(",", "");
}

/** Start (inclusive) and end (exclusive) of a "YYYY-MM" month where they live. */
export function monthRange(key: string, p: Place): [Date, Date] {
  const [y, m] = key.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return [fromLocal(`${key}-01T00:00`, p), fromLocal(`${next}-01T00:00`, p)];
}

export function startOfToday(p: Place): Date {
  return fromLocal(`${localText(new Date(), p).slice(0, 10)}T00:00`, p);
}

/** Next occurrence for repeating reminders. Counted on their own clock, so 9:00 stays 9:00 when summer time starts. */
export function advance(d: Date, repeat: string, p: Place): Date | null {
  const [day, time] = localText(d, p).split(" ");
  const [y, m, dd] = day.split("-").map(Number);
  const to = (yy: number, mm: number, x: number) => fromLocal(`${new Date(Date.UTC(yy, mm, x)).toISOString().slice(0, 10)}T${time}`, p);
  const last = (yy: number, mm: number) => new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate(); // the 31st becomes the 30th in a short month
  switch (repeat) {
    case "daily": return to(y, m - 1, dd + 1);
    case "weekly": return to(y, m - 1, dd + 7);
    case "monthly": return to(y, m, Math.min(dd, last(y, m)));
    case "yearly": return to(y + 1, m - 1, Math.min(dd, last(y + 1, m - 1)));
    default: return null;
  }
}
