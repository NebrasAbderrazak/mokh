import { datesIn, shift } from "./printed.ts";

/** Something they plan: its first and last day, "YYYY-MM-DD". */
export type Span = { from: string; to: string };
const DAY = 86400e3, at = (d: string) => Date.parse(`${d}T00:00:00Z`);
const daysBetween = (a: string, b: string) => Math.round((at(b) - at(a)) / DAY);

/** Whole months, then the days left over. */
function monthsBetween(a: string, b: string) {
  let months = 0;
  while (shift(a, months + 1, 0) <= b) months++;
  return { months, days: daysBetween(shift(a, months, 0), b) };
}

const many = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
function after(a: string, b: string) {
  const { months, days } = monthsBetween(a, b), all = many(daysBetween(a, b), "day");
  return months ? `${all} (${many(months, "month")}${days ? ` ${many(days, "day")}` : ""})` : all;
}

/**
 * How far every dated fact is from the plan, counted here so the AI never has to.
 * Only days from today on: an old date can't get in the way.
 */
export function datesAround(facts: string[], span: Span, today: string) {
  const near = facts.flatMap((fact) => [...datesIn(fact)].filter((d) => !d.startsWith("-") && d >= today).map((day) => ({ fact, day })));
  return {
    days: daysBetween(span.from, span.to) + 1,
    today_to_first_day: many(daysBetween(today, span.from), "day"),
    after_the_end: Object.fromEntries([1, 2, 3, 6, 12].map((n) => [`${n} months`, shift(span.to, n, 0)])),
    dated_facts: near
      .map(({ fact, day }) => ({ fact, day, is: day < span.from ? `${many(daysBetween(day, span.from), "day")} before the first day of the plan` : day > span.to ? `${after(span.to, day)} after the last day of the plan` : "during the plan" }))
      .sort((a, b) => Math.abs(daysBetween(a.day, span.to)) - Math.abs(daysBetween(b.day, span.to)))
      .slice(0, 40),
  };
}

/** The question itself, without what he sometimes says before it ("Your lease ends soon. Rule: how long is the notice?"): that part is about them. */
export const onlyQuestion = (words: string) => words.trim().split(/(?<=[.!?:;])\s+/).at(-1)!.trim();

/** Only the subject may go out. Search words that carry their name, a long number or a day from their own facts are not sent. */
export function safeToSearch(words: string, name: string | undefined, facts: string[]) {
  const said = words.toLowerCase(), own = new Set(facts.flatMap((f) => [...datesIn(f)]));
  if (name && name.trim().length > 1 && new RegExp(`(?<!\\p{L})${name.trim().toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ".")}(?!\\p{L})`, "u").test(said)) return false;
  if (/\b(my|your|yours|mine|mon|ma|mes|ton|ta|tes|votre|vos)\b/.test(said)) return false; // about them, not about the rule
  return !(said.match(/\d{4,}/g) ?? []).some((n) => !/^20\d\d$/.test(n)) && ![...datesIn(words)].some((d) => own.has(d));
}
