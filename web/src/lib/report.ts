import "server-only";
import { and, eq, gte, isNotNull, isNull, lt } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { decrypt, encrypt } from "./crypto";
import { amountText } from "./format";
import { countryName, languageName, type Place } from "./place";
import { fromLocal, localText } from "./time";
import { placeCols, placeOf, toPlace } from "./where";
import { entriesOf, localDay, modulesOf, type Entry, type ModuleRow } from "./modules";
import { aiConfig, askJson } from "./ai/provider";
import { pushToUser } from "./push";

/**
 * Weekly report.
 *  1. The server computes every number: this week vs last week for money,
 *     sleep and each tracker, plus patterns over the last 4 weeks (only when
 *     both sides have at least 3 days and the gap is clear).
 *  2. The AI writes a short read of those facts. Each line must cite fact
 *     ids; lines citing nothing we computed are dropped, and the page shows
 *     the cited numbers beside each line.
 *  3. Sunday 20:00, where that person lives, the scheduler writes it and sends a push.
 */

// ---------- weeks (Monday to Sunday, on their clock) ----------
const dnum = (k: string) => Math.round(Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)) / 864e5);
const dkey = (n: number) => new Date(n * 864e5).toISOString().slice(0, 10);
export function weekStartOf(p: Place, d = new Date()): string {
  const n = dnum(localDay(d, p));
  return dkey(n - ((n + 3) % 7)); // 1970-01-01 was a Thursday
}
export const shiftWeek = (ws: string, by: number) => dkey(dnum(ws) + 7 * by);
const range = (ws: string, p: Place, weeks = 1): [Date, Date] => [fromLocal(`${ws}T00:00`, p), fromLocal(`${shiftWeek(ws, weeks)}T00:00`, p)];
export const isWeekKey = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && (dnum(s) + 3) % 7 === 0;

// ---------- facts ----------
export type Fact = {
  id: string;
  group: "money" | "sleep" | "tracker" | "pattern";
  label: string;
  value: number; // this week (pattern: side A)
  prev: number | null; // last week (pattern: side B)
  unit: string; // their currency, "h", "logs", "days", a field unit, or "/5"
  note?: string;
  compare?: { a: string; b: string; na: number; nb: number }; // patterns only
};
export type WeekFacts = { weekStart: string; daysElapsed: number; facts: Fact[] };

const r1 = (n: number) => Math.round(n * 10) / 10;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export async function computeFacts(userId: string, ws: string, now = new Date()): Promise<WeekFacts> {
  const d = await db();
  const p = await placeOf(userId);
  const cur = p.currency;
  const [from, to] = range(ws, p);
  const prevWs = shiftWeek(ws, -1);
  const histFrom = range(shiftWeek(ws, -3), p)[0]; // 4 weeks for patterns
  const daysElapsed = Math.max(1, Math.min(7, dnum(localDay(now, p)) - dnum(ws) + 1));
  const thisWeek = (day: string) => day >= ws && day < shiftWeek(ws, 1);
  // While a week is under way, compare with the same days of last week (Mon..today), not all 7.
  const lastWeek = (day: string) => day >= prevWs && day < dkey(dnum(prevWs) + daysElapsed);
  const facts: Fact[] = [];

  const recs = await d
    .select()
    .from(schema.records)
    .where(and(eq(schema.records.userId, userId), isNull(schema.records.deletedAt), gte(schema.records.occurredAt, histFrom), lt(schema.records.occurredAt, to)));

  // Money
  const spendByDay = new Map<string, number>();
  const cat = new Map<string, { now: number; prev: number }>();
  let spent = 0, spentPrev = 0, income = 0, incomePrev = 0;
  for (const r of recs) {
    const day = localDay(r.occurredAt, p);
    const amt = (r.amountMillimes ?? 0) / 1000;
    if (r.kind === "expense") {
      spendByDay.set(day, (spendByDay.get(day) ?? 0) + amt);
      if (thisWeek(day) || lastWeek(day)) {
        const c = cat.get(r.category ?? "Other") ?? { now: 0, prev: 0 };
        if (thisWeek(day)) { spent += amt; c.now += amt; } else { spentPrev += amt; c.prev += amt; }
        cat.set(r.category ?? "Other", c);
      }
    }
    if (r.kind === "income") { if (thisWeek(day)) income += amt; else if (lastWeek(day)) incomePrev += amt; }
  }
  if (spent || spentPrev) {
    facts.push({ id: "money.spent", group: "money", label: "Spent", value: r3(spent), prev: r3(spentPrev), unit: cur });
    [...cat.entries()].filter(([, c]) => c.now > 0).sort((a, b) => b[1].now - a[1].now).slice(0, 3).forEach(([name, c], i) => {
      facts.push({ id: `money.cat${i + 1}`, group: "money", label: name, value: r3(c.now), prev: r3(c.prev), unit: cur, note: spent ? `${Math.round((c.now / spent) * 100)}% of spending` : undefined });
    });
    const noSpend = Array.from({ length: daysElapsed }, (_, i) => dkey(dnum(ws) + i)).filter((k) => !spendByDay.has(k)).length;
    const noSpendPrev = Array.from({ length: daysElapsed }, (_, i) => dkey(dnum(prevWs) + i)).filter((k) => !spendByDay.has(k)).length;
    facts.push({ id: "money.nospend", group: "money", label: "Days with no spending logged", value: noSpend, prev: noSpendPrev, unit: "days" });
  }
  if (income || incomePrev) facts.push({ id: "money.income", group: "money", label: "Income", value: r3(income), prev: r3(incomePrev), unit: cur });

  // Sleep (one value per day: the latest log that day)
  const sleepByDay = new Map<string, number>();
  for (const r of [...recs].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())) {
    if (r.kind === "sleep" && r.quantity && r.quantity > 0) sleepByDay.set(localDay(r.occurredAt, p), r.quantity);
  }
  const sNow = [...sleepByDay].filter(([k]) => thisWeek(k)).map(([, h]) => h);
  const sPrev = [...sleepByDay].filter(([k]) => lastWeek(k)).map(([, h]) => h);
  if (sNow.length || sPrev.length) {
    facts.push({ id: "sleep.avg", group: "sleep", label: "Sleep average", value: r1(avg(sNow)), prev: sPrev.length ? r1(avg(sPrev)) : null, unit: "h", note: `${sNow.length} night${sNow.length === 1 ? "" : "s"} logged` });
    if (sNow.length) facts.push({ id: "sleep.min", group: "sleep", label: "Shortest night", value: Math.min(...sNow), prev: sPrev.length ? Math.min(...sPrev) : null, unit: "h" });
  }

  // Trackers
  const mods = await modulesOf(userId);
  const daily: { mod: ModuleRow; i: number; byDay: Map<string, Entry[]> }[] = [];
  for (const [i, mod] of mods.entries()) {
    const all = (await entriesOf(userId, mod.id, 500)).filter((e) => e.at >= histFrom && e.at < to);
    const byDay = new Map<string, Entry[]>();
    for (const e of all) byDay.set(localDay(e.at, p), [...(byDay.get(localDay(e.at, p)) ?? []), e]);
    daily.push({ mod, i, byDay });
    const inW = all.filter((e) => thisWeek(localDay(e.at, p)));
    const inP = all.filter((e) => lastWeek(localDay(e.at, p)));
    if (!inW.length && !inP.length) continue;
    const def = mod.def;
    const name = `${def.emoji} ${def.name}`;
    facts.push({ id: `t${i}.count`, group: "tracker", label: `${name}: logs`, value: inW.length, prev: inP.length, unit: "logs" });
    if (def.goal) {
      const g = def.goal;
      const progressOf = (list: Entry[]) => (g.field ? list.reduce((a, e) => a + (typeof e.data[g.field!] === "number" ? (e.data[g.field!] as number) : 0), 0) : list.length);
      if (g.per === "week") {
        const prog = (list: Entry[]) => (g.field ? progressOf(list) : new Set(list.map((e) => localDay(e.at, p))).size);
        facts.push({ id: `t${i}.goal`, group: "tracker", label: `${name}: toward the weekly goal`, value: r1(prog(inW)), prev: r1(prog(inP)), unit: g.field ? def.fields.find((f) => f.key === g.field)?.unit ?? "" : "days", note: `goal ${g.times}` });
      } else {
        const met = (start: string, n: number) => Array.from({ length: n }, (_, k) => dkey(dnum(start) + k)).filter((k) => progressOf(byDay.get(k) ?? []) >= g.times).length;
        facts.push({ id: `t${i}.goal`, group: "tracker", label: `${name}: days the daily goal was met`, value: met(ws, daysElapsed), prev: met(prevWs, daysElapsed), unit: "days", note: `goal ${g.times} a day` });
      }
    }
    const cf = def.chart.field ? def.fields.find((f) => f.key === def.chart.field) : null;
    if (cf && (cf.type === "number" || cf.type === "rating")) {
      const vals = (list: Entry[]) => list.map((e) => e.data[cf.key]).filter((v): v is number => typeof v === "number");
      const agg = (xs: number[]) => (!xs.length ? null : def.chart.agg === "sum" ? xs.reduce((a, b) => a + b, 0) : def.chart.agg === "max" ? Math.max(...xs) : def.chart.agg === "avg" ? avg(xs) : xs.length);
      const a = agg(vals(inW));
      if (a != null) {
        const p = agg(vals(inP));
        const word = { sum: "total", max: "best", avg: "average", count: "count" }[def.chart.agg];
        facts.push({ id: `t${i}.${cf.key}`, group: "tracker", label: `${name}: ${cf.label.toLowerCase()} ${word}`, value: r1(a), prev: p == null ? null : r1(p), unit: cf.type === "rating" ? "/5" : cf.unit ?? "" });
      }
    }
  }

  // Patterns over the last 4 weeks (correlations, not causes)
  const pat = (id: string, label: string, a: string, b: string, xa: number[], xb: number[], unit: string, minGap: number) => {
    if (xa.length < 3 || xb.length < 3) return;
    const va = avg(xa), vb = avg(xb);
    if (Math.abs(va - vb) < minGap || Math.abs(va - vb) / Math.max(Math.abs(vb), Math.abs(va), 1e-9) < 0.15) return;
    facts.push({ id, group: "pattern", label, value: unit === cur ? r3(va) : r1(va), prev: unit === cur ? r3(vb) : r1(vb), unit, compare: { a, b, na: xa.length, nb: xb.length } });
  };
  const ratings = daily.flatMap(({ mod, i, byDay }) =>
    mod.def.fields.filter((f) => f.type === "rating").map((f) => {
      const m = new Map<string, number>();
      for (const [k, list] of byDay) {
        const xs = list.map((e) => e.data[f.key]).filter((v): v is number => typeof v === "number");
        if (xs.length) m.set(k, avg(xs));
      }
      return { id: `t${i}.${f.key}`, label: f.label, byDay: m, modId: mod.id };
    }),
  );
  for (const rt of ratings) {
    const short = [...sleepByDay].filter(([k, h]) => h < 7 && rt.byDay.has(k)).map(([k]) => rt.byDay.get(k)!);
    const long = [...sleepByDay].filter(([k, h]) => h >= 7 && rt.byDay.has(k)).map(([k]) => rt.byDay.get(k)!);
    pat(`p.sleep.${rt.id}`, `${rt.label} on days after under 7h of sleep vs 7h or more`, "under 7h", "7h or more", short, long, "/5", 0.3);
    for (const h of daily.filter((x) => x.mod.def.kind === "habit" && x.mod.id !== rt.modId)) {
      const on = [...rt.byDay].filter(([k]) => h.byDay.has(k)).map(([, v]) => v);
      const off = [...rt.byDay].filter(([k]) => !h.byDay.has(k)).map(([, v]) => v);
      pat(`p.t${h.i}.${rt.id}`, `${rt.label} on ${h.mod.def.name} days vs other days`, `${h.mod.def.name} days`, "other days", on, off, "/5", 0.3);
    }
  }
  // Spending vs sleep: only days where sleep was logged, so a quiet day isn't mistaken for a frugal one.
  const spendShort = [...sleepByDay].filter(([, h]) => h < 7).map(([k]) => spendByDay.get(k) ?? 0);
  const spendLong = [...sleepByDay].filter(([, h]) => h >= 7).map(([k]) => spendByDay.get(k) ?? 0);
  pat("p.sleep.spend", "Spending on days after under 7h of sleep vs 7h or more", "under 7h", "7h or more", spendShort, spendLong, cur, 1);

  return { weekStart: ws, daysElapsed, facts };
}

// ---------- the AI's read ----------
export type ReportText = { headline: string; lines: { text: string; fact_ids: string[] }[] };
const TextSchema = z.object({
  headline: z.string().min(1).max(140),
  lines: z.array(z.object({ text: z.string().min(1).max(300), fact_ids: z.array(z.string()).max(6) })).max(6),
});
const textJson = {
  type: "object",
  additionalProperties: false,
  required: ["headline", "lines"],
  properties: {
    headline: { type: "string", description: "One short line (max ~70 chars) that sums up the week." },
    lines: {
      type: "array",
      description: "3 to 5 short lines. Each cites the fact ids whose numbers it uses.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["text", "fact_ids"],
        properties: { text: { type: "string" }, fact_ids: { type: "array", items: { type: "string" } } },
      },
    },
  },
};

const rules = (p: Place) => `You write El Mokh's weekly report for its owner, a person in ${countryName(p.country)}, from facts the server computed.
Rules:
- Use only the facts given. Every line cites the ids of the facts whose numbers it uses. Never state a number that is not in a cited fact (rounding is fine).
- "value" is this week so far, "prev" is the same days of last week (so the two are fair to compare). Pattern facts compare side A (value, na days) with side B (prev, nb days) over the last 4 weeks.
- Patterns are correlations from a few days, not causes. Say "on days when…", never "because". If a side has fewer than 5 days, say it's early.
- If days_elapsed is under 7 the week isn't over: say "so far" (comparisons are already like for like).
- Write like a friend${p.lang === "darija" ? `: short Tunisian Darija in Latin letters, mixing English or French words naturally (e.g. "Had jem3a sraft 34 TND, a9al men jem3a li fetet.")` : `, in simple everyday ${languageName(p.lang)}. Amounts are in ${p.currency}`}. No lecturing. At most one gentle suggestion, tied to a fact.
- Headline under 70 characters. 3 to 5 lines, each under 140 characters. If there are very few facts, write fewer lines.`;

function fallbackHeadline(f: WeekFacts, p: Place): string {
  const get = (id: string) => f.facts.find((x) => x.id === id);
  const parts = [get("money.spent") && `Spent ${amountText(Math.round(get("money.spent")!.value * 1000), p)}`, get("sleep.avg") && `slept ${get("sleep.avg")!.value}h avg`].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Your week in numbers";
}

function mockText(f: WeekFacts, p: Place): ReportText {
  return { headline: fallbackHeadline(f, p), lines: f.facts.slice(0, 3).map((x) => ({ text: `${x.label}: ${x.value} ${x.unit}`, fact_ids: [x.id] })) };
}

/** Keep only lines that cite facts we computed; drop unknown ids. */
export function checkText(t: ReportText, f: WeekFacts): ReportText {
  const ids = new Set(f.facts.map((x) => x.id));
  return { headline: t.headline, lines: t.lines.map((l) => ({ text: l.text, fact_ids: l.fact_ids.filter((id) => ids.has(id)) })).filter((l) => l.fact_ids.length) };
}

export type SavedReport = { facts: WeekFacts; text: ReportText | null; createdAt: Date; sentAt: Date | null };

export async function savedReport(userId: string, ws: string): Promise<SavedReport | null> {
  const d = await db();
  const [r] = await d.select().from(schema.reports).where(and(eq(schema.reports.userId, userId), eq(schema.reports.weekStart, ws))).limit(1);
  if (!r) return null;
  try {
    return { facts: JSON.parse(decrypt(r.factsEnc)), text: r.textEnc ? JSON.parse(decrypt(r.textEnc)) : null, createdAt: r.createdAt, sentAt: r.sentAt };
  } catch {
    return null;
  }
}

/** Compute the facts, ask the AI for its read (if one is connected), and store both. */
export async function writeReport(userId: string, ws: string, now = new Date()): Promise<SavedReport> {
  const p = await placeOf(userId);
  const facts = await computeFacts(userId, ws, now);
  let text: ReportText | null = null;
  const cfg = await aiConfig(userId);
  if (cfg && facts.facts.length) {
    const t = await askJson(cfg, {
      system: rules(p),
      prompt: `Write the report for the week starting Monday ${ws}.`,
      context: JSON.stringify({ days_elapsed: facts.daysElapsed, facts: facts.facts }),
      jsonSchema: textJson,
      validate: TextSchema,
      effort: "medium",
      mock: () => mockText(facts, p),
    }).catch(() => null);
    if (t) text = checkText(t, facts);
  }
  const d = await db();
  const row = { factsEnc: encrypt(JSON.stringify(facts)), textEnc: text ? encrypt(JSON.stringify(text)) : null, createdAt: now };
  await d.insert(schema.reports).values({ userId, weekStart: ws, ...row }).onConflictDoUpdate({ target: [schema.reports.userId, schema.reports.weekStart], set: row });
  const prev = await savedReport(userId, ws);
  return { facts, text, createdAt: now, sentAt: prev?.sentAt ?? null };
}

// ---------- Sunday 20:00 delivery ----------
const g = globalThis as unknown as { __mokhWeekly?: boolean };

export async function weeklyTick(now = new Date()): Promise<number> {
  if (g.__mokhWeekly) return 0;
  g.__mokhWeekly = true;
  try {
    const d = await db();
    const U = schema.users, S = schema.settings, Rp = schema.reports;
    const users = await d.select({ id: U.id, ...placeCols }).from(U).innerJoin(S, eq(S.userId, U.id)).where(isNotNull(S.setupAt));
    let n = 0;
    for (const u of users) {
      const p = toPlace(u);
      const [day, time] = localText(now, p).split(" ");
      if (new Date(`${day}T00:00Z`).getUTCDay() !== 0 || Number(time.slice(0, 2)) < 20) continue; // not Sunday evening there
      const ws = weekStartOf(p, now);
      const mine = and(eq(Rp.userId, u.id), eq(Rp.weekStart, ws));
      const [sent] = await d.select({ at: Rp.sentAt }).from(Rp).where(and(mine, isNotNull(Rp.sentAt))).limit(1);
      if (sent) continue;
      try {
        const rep = await writeReport(u.id, ws, now);
        await d.update(Rp).set({ sentAt: now }).where(mine);
        if (!rep.facts.facts.length) continue; // nothing logged: no push
        await pushToUser(u.id, { title: "Your week, by Mokh", body: rep.text?.headline ?? fallbackHeadline(rep.facts, p), url: `report?week=${ws}`, tag: `week-${ws}` });
        n++;
      } catch (e) {
        console.error("weekly report", (e as Error).name); // the others still get theirs
      }
    }
    return n;
  } finally {
    g.__mokhWeekly = false;
  }
}
