/**
 * What is really printed on a photo. The AI reads the photo once, word for word; everything it says about it afterwards
 * is checked here against that text: quotes, dates and amounts. No imports, so the tests can run it alone.
 */

const latinDigits = (s: string) => s.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0));
const words = (s: string) => Array.from(latinDigits(s).normalize("NFC").matchAll(/[\p{L}\p{M}\p{N}]+/gu), (m) => ({ w: m[0].toLowerCase(), from: m.index, to: m.index + m[0].length }));

/** The quote as it is printed, or null when those words, in that order, are not in the text. "…" may stand for a gap. */
export function exactQuote(printed: string, quote: string): string | null {
  const text = latinDigits(printed).normalize("NFC"), all = words(text), out: string[] = [];
  let after = 0;
  for (const part of quote.split(/…|\.{3}|\[\.\.\.\]/)) {
    const want = words(part).map((x) => x.w);
    if (!want.length) continue;
    const at = all.findIndex((_, i) => i >= after && want.every((w, k) => all[i + k]?.w === w));
    if (at < 0) return null;
    after = at + want.length;
    const before = /[€$£(]$/.exec(text.slice(0, all[at].from))?.[0] ?? "", end = /^(?:\s?[%€$£])?[.!?)]*/.exec(text.slice(all[after - 1].to))![0];
    out.push(before + text.slice(all[at].from, all[after - 1].to).replace(/\s+/g, " ") + end);
  }
  return out.length ? out.join(" … ") : null;
}

/** Words between quotation marks in what the AI wrote (short ones are names or emphasis, not quotes). */
export const quotedIn = (text: string) => Array.from(text.matchAll(/["“«„]\s*([^"“”«»„]{8,}?)\s*["”»“]/g), (m) => m[1]).filter((q) => words(q).length >= 3);

const MONTHS = (() => {
  const by = new Map<string, number>();
  for (const l of ["en", "fr", "ar", "ar-TN", "es", "pt", "it", "de", "nl", "tr"]) for (const month of ["long", "short"] as const) for (let m = 0; m < 12; m++) {
    const name = new Intl.DateTimeFormat(l, { month, timeZone: "UTC" }).format(new Date(Date.UTC(2026, m, 15))).toLowerCase().replace(/\.$/, "").normalize("NFC");
    if (/^\p{L}[\p{L}\p{M}]+$/u.test(name) && !by.has(name)) by.set(name, m + 1);
  }
  by.set("sept", 9);
  return by;
})();
const pad = (n: number | string) => String(n).padStart(2, "0");
const real = (y: number, m: number, d: number) => { const t = new Date(Date.UTC(y, m - 1, d)); return m >= 1 && m <= 12 && d >= 1 && t.getUTCMonth() === m - 1; };

/** Every date written in a text, as "YYYY-MM-DD", or "--MM-DD" when no year is written. 03/04/2027 counts both ways round. */
export function datesIn(raw: string): Set<string> {
  const text = latinDigits(raw).normalize("NFC").toLowerCase(), out = new Set<string>();
  const add = (y: string | undefined, m: number, d: number) => {
    const year = !y ? null : y.length === 2 ? 2000 + Number(y) : Number(y);
    if (real(year ?? 2028, m, d)) out.add(`${year ?? "-"}-${pad(m)}-${pad(d)}`);
  };
  for (const m of text.matchAll(/(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/g)) add(m[1], +m[2], +m[3]);
  for (const m of text.matchAll(/(?<![\d/.-])(\d{1,2})\s?[-/.]\s?(\d{1,2})\s?[-/.]\s?(\d{4}|\d{2})(?!\d)/g)) { add(m[3], +m[2], +m[1]); add(m[3], +m[1], +m[2]); }
  for (const m of text.matchAll(/(?<!\d)(\d{1,2})(?:st|nd|rd|th|er|º|\.)?\s+(?:of\s+|de\s+)?(\p{L}[\p{L}\p{M}]+)\.?,?(?:\s+(?:de\s+|del\s+)?(\d{4}))?(?!\d)/gu)) { const n = MONTHS.get(m[2]); if (n) add(m[3], n, +m[1]); }
  for (const m of text.matchAll(/(?<!\p{L})(\p{L}[\p{L}\p{M}]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?!\d)(?:,?\s+(\d{4}))?(?!\d)/gu)) { const n = MONTHS.get(m[1]); if (n) add(m[3], n, +m[2]); }
  return out;
}
/** Is this day ("YYYY-MM-DD") one of them? A date written without a year fits any year. */
export const hasDate = (dates: Set<string>, day: string) => dates.has(day) || dates.has(`-${day.slice(4)}`);
/** Dates in a text that are in none of the allowed days. */
export const strayDates = (text: string, allowed: Set<string>) => [...datesIn(text)].filter((d) => (d.startsWith("--") ? ![...allowed].some((a) => a.slice(-5) === d.slice(-5)) : !hasDate(allowed, d)));

/** Every number in a text: 1,200.50 and 1.200,50 and "26.250" (dinars) all give what they can mean. */
export function numbersIn(raw: string): Set<number> {
  const out = new Set<number>();
  for (const m of latinDigits(raw).matchAll(/\d+(?:[.,'\u00a0\u202f ]\d{3}(?!\d))*(?:[.,]\d+)?/g)) {
    const t = m[0].replace(/[\s\u00a0\u202f']/g, "");
    out.add(Number(t.replace(/,/g, "")));
    out.add(Number(t.replace(/\./g, "").replace(",", ".")));
    const last = t.search(/[.,]\d+$/);
    if (last > 0) out.add(Number(`${t.slice(0, last).replace(/[.,]/g, "")}.${t.slice(last + 1)}`));
    for (const part of m[0].split(/[\s\u00a0\u202f]/)) if (/^\d+$/.test(part)) out.add(Number(part)); // "12 000" may be two numbers
  }
  out.delete(NaN);
  return out;
}
/** Amounts of money in what the AI wrote that are neither printed nor known. */
export function strayMoney(text: string, known: Set<number>, currency: string): number[] {
  const unit = `(?:${currency}|TND|DT|EUR|USD|GBP|MAD|DZD|€|\\$|£|dinars?|euros?|dollars?|pounds?)`, num = "(\\d[\\d.,\u00a0\u202f']*\\d|\\d)";
  const found = [...latinDigits(text).matchAll(new RegExp(`${num}\\s?${unit}(?!\\p{L})|(?:€|\\$|£)\\s?${num}`, "giu"))].map((m) => m[1] ?? m[2]);
  return found.filter((n) => ![...numbersIn(n)].some((x) => known.has(x))).map((n) => Number(n.replace(/,/g, "")));
}

export type Rule = { base_date: string; base_is: "start" | "end" | "day"; plus_months: number; plus_days: number; minus_months: number; minus_days: number; quotes: string[] };
export const shift = (day: string, months: number, days: number) => {
  const [y, m, d] = day.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate(); // 31 January and a month is the last day of February
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last) + days)).toISOString().slice(0, 10);
};
const COUNT_WORDS = /\b(a|an|one|two|three|four|six|seven|ten|twelve|fourteen|fifteen|thirty|sixty|ninety|year|yearly|annual|month|monthly|week|un|une|deux|trois|quatre|six|sept|dix|douze|quinze|trente|soixante|an|année|annuel(le)?|mois|semaine|uno?|una|due|tre|dos|tres|treinta|dreißig|drei|zwei|ein(en|em|er)?|jahr|monat|jaar|maand|dertig|yıl|ay|otuz)\b|سنة|عام|شهر|أسبوع|ثلاث/iu;
/**
 * The day a printed rule leads to ("30 days before the end of 12 months from 16 February 2026"), worked out here, never by the AI.
 * null when the starting day, the counts or the quoted words are not on the page.
 */
export function workOut(printed: string, r: Rule): { date: string; quotes: string[] } | null {
  const quotes = r.quotes.map((q) => exactQuote(printed, q));
  if (!quotes.length || quotes.some((q) => !q) || !/^\d{4}-\d{2}-\d{2}$/.test(r.base_date) || !hasDate(datesIn(printed), r.base_date)) return null;
  const said = quotes.join(" "), nums = numbersIn(said);
  const counts: [number, number[]][] = [[r.plus_months, [1, 12]], [r.minus_months, [1, 12]], [r.plus_days, [1, 7]], [r.minus_days, [1, 7]]];
  for (const [n, by] of counts) if (n < 0 || n > 1200 || !Number.isInteger(n) || (n && !by.some((k) => nums.has(n / k)) && !COUNT_WORDS.test(said))) return null;
  let day = shift(r.base_date, r.plus_months, r.plus_days);
  if (r.base_is === "start" && r.plus_months + r.plus_days > 0) day = shift(day, 0, -1); // 12 months from 16 February end on 15 February
  return { date: shift(shift(day, -r.minus_months, 0), 0, -r.minus_days), quotes: quotes as string[] };
}
