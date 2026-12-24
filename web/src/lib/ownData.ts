import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { decrypt } from "./crypto";
import { entriesOf, modulesOf } from "./modules";
import { localText } from "./time";
import { placeOf } from "./where";

/** The user's own data, out (a copy to keep) and away (erase everything). Never keys, passwords or sign-ins. */

const num = (m: number | null) => (m == null ? null : m / 1000);
const json = (enc: string | null) => { try { return enc ? (JSON.parse(decrypt(enc)) as unknown) : null; } catch { return null; } };

/** Everything that is still in the app, readable. Dates are on their own clock; deleted things are left out. */
export async function exportAll(userId: string, now = new Date()) {
  const p = await placeOf(userId);
  const d = await db();
  const { records: R, reminders: Rm, subscriptions: Su, memories: Me, captures: C, chatMessages: Ch, reports: Rp, budgets: B, balances: Ba } = schema;
  const [records, reminders, subs, memories, lines, chat, reports, budgets, balances, mods] = await Promise.all([
    d.select().from(R).where(and(eq(R.userId, userId), isNull(R.deletedAt))).orderBy(asc(R.occurredAt)),
    d.select().from(Rm).where(eq(Rm.userId, userId)).orderBy(asc(Rm.dueAt)),
    d.select().from(Su).where(eq(Su.userId, userId)).orderBy(asc(Su.createdAt)),
    d.select().from(Me).where(and(eq(Me.userId, userId), isNull(Me.deletedAt))).orderBy(asc(Me.createdAt)),
    d.select().from(C).where(and(eq(C.userId, userId), eq(C.status, "filed"))).orderBy(asc(C.createdAt)),
    d.select().from(Ch).where(eq(Ch.userId, userId)).orderBy(asc(Ch.createdAt)),
    d.select().from(Rp).where(eq(Rp.userId, userId)).orderBy(asc(Rp.weekStart)),
    d.select().from(B).where(eq(B.userId, userId)),
    d.select().from(Ba).where(eq(Ba.userId, userId)),
    modulesOf(userId),
  ]);
  const trackers = await Promise.all(
    mods.map(async (m) => ({
      name: m.def.name, definition: m.def, since: localText(m.createdAt, p),
      entries: (await entriesOf(userId, m.id, 1_000_000)).reverse().map((e) => ({ when: localText(e.at, p), values: e.data, typed: e.raw || null })),
    })),
  );
  return {
    app: "El Mokh",
    exported: localText(now, p),
    times: p.tz,
    records: records.map((r) => ({
      when: localText(r.occurredAt, p), kind: r.kind, title: r.title, category: r.category, amount: num(r.amountMillimes), currency: r.amountMillimes == null ? null : r.currency,
      person: r.person, direction: r.direction, paid_back: r.kind === "debt" ? r.settled : null, hours: r.quantity, typed: decrypt(r.rawEnc) || null, note: decrypt(r.noteEnc) || null,
    })),
    reminders: reminders.map((r) => ({ when: localText(r.dueAt, p), text: decrypt(r.textEnc), repeat: r.repeat, done: !!r.doneAt })),
    subscriptions: subs.map((s) => ({ name: s.name, amount: num(s.amountMillimes), currency: p.currency, period: s.period, next_due: s.nextDue ? localText(s.nextDue, p) : null, active: s.active })),
    budgets: budgets.map((b) => ({ category: b.category, monthly_limit: num(b.limitMillimes), currency: p.currency })),
    balances: balances.map((b) => ({ account: b.account, amount: num(b.amountMillimes), currency: p.currency, updated: localText(b.updatedAt, p) })),
    what_mokh_knows: memories.map((m) => ({ since: localText(m.createdAt, p), topic: m.topic, fact: decrypt(m.textEnc) })),
    trackers,
    typed_lines: lines.map((c) => ({ when: localText(c.createdAt, p), text: decrypt(c.textEnc), reply: decrypt(c.replyEnc) || null })),
    chat: chat.map((m) => ({ when: localText(m.createdAt, p), from: m.role === "user" ? "you" : "mokh", text: decrypt(m.textEnc) })),
    weekly_reports: reports.map((r) => ({ week: r.weekStart, facts: json(r.factsEnc), text: json(r.textEnc) })),
  };
}

/** One cell. A leading = + - @ would run as a formula in Excel, so text like that gets a quote in front. */
const cell = (v: unknown) => {
  if (v == null) return "";
  let s = String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Records only (money, debts, sleep, notes), for Excel or Google Sheets. */
export function recordsCsv(records: Awaited<ReturnType<typeof exportAll>>["records"]): string {
  const cols = ["when", "kind", "title", "category", "amount", "currency", "person", "direction", "paid_back", "hours", "typed", "note"] as const;
  return "\uFEFF" + [cols.join(","), ...records.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\r\n") + "\r\n"; // the mark makes Excel read Arabic right
}

/** Erases everything the user put in, all or nothing. The account, sign-ins, settings and devices stay. */
export async function eraseAll(userId: string) {
  const d = await db();
  await d.transaction(async (tx) => {
    for (const t of [
      schema.moduleEntries, schema.modules, schema.openers, schema.chatMessages, schema.clientRequests, schema.reports, schema.budgetAlerts,
      schema.budgets, schema.balances, schema.reminders, schema.subscriptions, schema.memories, schema.records, schema.captures,
    ]) await tx.delete(t).where(eq(t.userId, userId));
  });
}
