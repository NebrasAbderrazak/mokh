// Shared by server and client.

import type { Place } from "./place";

/** Every amount is kept as thousandths, whatever the currency: 2.5 -> 2500. */
export const toMillimes = (n: number) => Math.round(n * 1000);

const digits = new Map<string, number>();
/** Decimals of a currency: 3 for TND, 2 for EUR, 0 for JPY. */
export function decimalsOf(currency: string): number {
  let n = digits.get(currency);
  if (n == null) digits.set(currency, (n = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2));
  return n;
}

/** 2500 -> "2.500" in TND, "2.50" in EUR. */
export function amountText(millimes: number | null | undefined, p: Place, opts: { sign?: boolean } = {}): string {
  const m = millimes ?? 0;
  const s = (Math.abs(m) / 1000).toFixed(decimalsOf(p.currency));
  const [i, f] = s.split(".");
  const int = i.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  const sign = m < 0 ? "-" : opts.sign && m > 0 ? "+" : "";
  return `${sign}${int}${f ? `.${f}` : ""}`;
}

/** Shorter money for big tiles: 340.000 -> "340", 2.500 -> "2.5". */
export function amountShort(millimes: number | null | undefined): string {
  const v = (millimes ?? 0) / 1000;
  return Number.isInteger(v) ? v.toLocaleString("en-US").replace(/,/g, " ") : String(Math.round(v * 1000) / 1000);
}

export function fmtTime(d: Date | string, p: Place, withDate = false): string {
  const date = typeof d === "string" ? new Date(d) : d;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: p.tz,
    hour: "2-digit",
    minute: "2-digit",
    ...(withDate ? { weekday: "short", day: "numeric", month: "short" } : {}),
  }).format(date);
}

export function fmtDay(d: Date | string, p: Place): string {
  const date = typeof d === "string" ? new Date(d) : d;
  return new Intl.DateTimeFormat("en-GB", { timeZone: p.tz, day: "numeric", month: "short" }).format(date);
}

/** "2026-12" for the month a date falls in, where they live. */
export function monthKey(place: Place, d: Date = new Date()): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: place.tz, year: "numeric", month: "2-digit" }).formatToParts(d);
  return `${p.find((x) => x.type === "year")!.value}-${p.find((x) => x.type === "month")!.value}`;
}

export function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 15)));
}

export function shiftMonth(key: string, by: number): string {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export const EXPENSE_CATEGORIES = [
  "Café", "Food", "Groceries", "Transport", "Fuel", "Bills", "Phone & internet", "Rent", "Health",
  "Shopping", "Going out", "Family", "Gifts", "Education", "Work", "Subscriptions", "Other",
] as const;
export const INCOME_CATEGORIES = ["Salary", "Freelance", "Gift", "Refund", "Other income"] as const;
