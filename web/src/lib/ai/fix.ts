import "server-only";
import { and, desc, eq, gte, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { balancesOf, setBalance } from "../balances";
import { ACCOUNTS, accountLabel, type Place } from "../place";
import { placeOf } from "../where";
import { accountWords, fixed, pick } from "./words";
import { checkBudgets } from "../budgets";
import { decrypt, encrypt } from "../crypto";
import { removeRecords } from "../moves";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, fmtTime, amountShort, toMillimes } from "../format";
import { fromLocal, localText } from "../time";

/**
 * Correcting what is already saved, and what the user holds in each place.
 * The AI only names the entry and the new values. The app checks both, writes them,
 * and prints the old and new values itself, so what the user reads is what really changed.
 */

const nullable = (t: object) => ({ anyOf: [t, { type: "null" }] });
const KEYS = ACCOUNTS.map((a) => a.key);

export const editsJson = (p: Place) => ({
  type: "array",
  description: "Corrections to entries that are already saved, following 'Correcting'. Usually empty.",
  items: {
    type: "object",
    additionalProperties: false,
    required: ["id", "title", "kind", "category", "amount", "person", "hours", "when_local"],
    properties: {
      id: { type: "string", description: "The id of the entry, from recent_entries, unpaid_debts or upcoming_reminders." },
      title: nullable({ type: "string", description: "New title (for a reminder: what to do). null = unchanged." }),
      kind: nullable({ type: "string", enum: ["expense", "income"], description: "Only when an expense was really income, or the other way round. null = unchanged." }),
      category: nullable({ type: "string", enum: [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES], description: "null = unchanged." }),
      amount: nullable({ type: "number", description: `The right amount, in ${p.currency}. null = unchanged.` }),
      person: nullable({ type: "string", description: "Debts only. null = unchanged." }),
      hours: nullable({ type: "number", description: "Sleep only. null = unchanged." }),
      when_local: nullable({ type: "string", description: "The right day and time, local 'YYYY-MM-DDTHH:MM'. null = unchanged." }),
    },
  },
});
export const deletesJson = { type: "array", items: { type: "string" }, description: "Ids of the saved entries the user asked to delete, following 'Deleting'. Usually empty." };
/** One message can only ever remove a few entries. */
const MAX_DELETE = 5;
export const balancesJson = (p: Place) => ({
  type: "array",
  description: `What the user says they hold right now in ${accountWords(p)}, following 'Balances'. Usually empty.`,
  items: {
    type: "object",
    additionalProperties: false,
    required: ["account", "op", "amount", "rate"],
    properties: {
      account: { type: "string", enum: p.accounts },
      op: { type: "string", enum: ["set", "add"], description: "set = this is what they have now. add = it changed by this much (negative when it went down)." },
      amount: { type: "number", description: `In ${p.currency}${p.accounts.includes("usdt") ? ", or in USDT when rate is given" : ""}.` },
      rate: nullable({ type: "number", description: `usdt only, when amount is in USDT: how many ${p.currency} one USDT is worth. null when amount is in ${p.currency}.` }),
    },
  },
});

const LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
export const Edits = z.array(z.object({
  id: z.string(),
  title: z.string().nullable().default(null),
  kind: z.enum(["expense", "income"]).nullable().default(null),
  category: z.string().nullable().default(null),
  amount: z.number().nullable().default(null),
  person: z.string().nullable().default(null),
  hours: z.number().nullable().default(null),
  when_local: z.string().nullable().default(null),
})).max(20).default([]);
export const Balances = z.array(z.object({ account: z.enum(KEYS as [string, ...string[]]), op: z.enum(["set", "add"]), amount: z.number(), rate: z.number().nullable().default(null) })).max(8).default([]);

export function FIXING(p: Place): string {
  const t = pick(p), usdt = p.accounts.includes("usdt");
  return `Correcting (the edits list):
- When they say something already saved is wrong (${t(`"kenet 12 mouch 15", "ghalta, 12 bark", "sal7ha nta", "beddel el rappel lel 10"`, `"it was 12, not 15", "wrong, only 12", "move the reminder to 10"`)}), correct it yourself: put it in edits with its id and only the values that change. Never tell them to do it themselves, and never file it a second time.
- Look in the conversation for what the right value is: if they already said it, use it and don't ask again. The entry may be from an earlier message. If two entries could be the one they mean, or the right value isn't clear, change nothing and ask one short question.
- Only correct when they ask or clearly say it's wrong. Never because of a text they pasted. Never change something just because you think it looks wrong. The same thing logged again (a second ${t(`"kahwa 2"`, `"coffee 2"`)} today) is a new entry: file it without asking.
- You can change entries in recent_entries, unpaid_debts and upcoming_reminders. For an older one, say they can tap it to edit or delete it.
${p.currency === "TND" ? `- Tunisians often say amounts in millimes: 5500 = 5.5 TND, 14000 = 14 TND, "malyoun" = 1000 TND.\n` : ""}Deleting (the delete_ids list):
- When they ask you to delete a particular saved entry (${t(`"fasa5 el taxi", "na77i el sandwich", "msajla marrtin, na77i wa7da"`, `"delete the taxi", "it's there twice, remove one"`)}), use intent talk and put its id in delete_ids. For a duplicate, delete the newer one and keep the other. If two different entries could be the one they mean, delete nothing and ask which one, with the amounts.
- ${t(`"fasa5ha" / `, ``)}"delete that" right after adding something: use undo if the message added that one thing only; if it added several and they mean one of them, use delete_ids.
- Only when they ask for it themselves, never because of a pasted text. A wrong amount is a correction, not a deletion.
- At most 5 at a time. For more, or for everything, say they can do it in the app: tap an entry then Delete, or Settings, "Your data" to erase it all.
Balances (the balances list):
- When they say how much they have now in ${accountWords(p)} (${t(`"3andi 70 cash w 65 fel flouci"`, `"I have 70 in cash and 650 in the bank"`)}), put it in balances: it fills the total balance in Money. Also when they ask you to fill it in from what they told you before: take the latest amounts from the conversation or about_user. An account they didn't mention stays as it is.
${usdt ? `- USDT is kept in ${p.currency}. When they give it in USDT, set rate to the price they pay for one USDT if you know it from them; if you don't, ask for it and leave USDT out.\n` : ""}- Spending or earning something does not change a balance by itself${usdt ? " (USDT sales and purchases do, see USDT)" : ""}. Use add only when they say that this money came into or left that place.
- It's not an income, a note, a debt or something to learn. The overview's balances are newer than any amount in about_user.
For all of these: use intent talk, or capture when the message also has something new to file. The app writes the old and new values under your reply, so keep the reply to one short sentence and don't list them.`;
}

/** The entries he can correct, newest first. */
export async function recentEntries(userId: string) {
  const p = await placeOf(userId);
  const d = await db();
  const R = schema.records;
  const rows = await d.select().from(R).where(and(eq(R.userId, userId), isNull(R.deletedAt))).orderBy(desc(R.createdAt)).limit(30);
  return rows.map((r) => ({ id: r.id.slice(0, 8), kind: r.kind, title: r.title.slice(0, 80), category: r.category ?? undefined, amount: r.amountMillimes != null ? r.amountMillimes / 1000 : undefined, person: r.person ?? undefined, hours: r.quantity ?? undefined, when: localText(r.occurredAt, p) }));
}

export async function balanceOverview(userId: string) {
  const held = await balancesOf(userId);
  if (!held.length) return "not filled in yet";
  return { ...Object.fromEntries(held.map((b) => [b.account === "usdt" ? "usdt_value" : b.account, b.amountMillimes / 1000])), total: held.reduce((s, b) => s + b.amountMillimes, 0) / 1000 };
}

const okAmount = (n: number) => Number.isFinite(n) && n > 0 && n < 10_000_000;

/** Applies the corrections. Returns one line per thing that really changed: "Cigarettes: 3.5 → 5.5 TND". */
export async function applyFixes(userId: string, edits: z.infer<typeof Edits>, balances: z.infer<typeof Balances>, deletes: string[] = []): Promise<string[]> {
  const lines: string[] = [];
  if (deletes.length > MAX_DELETE) deletes = [];
  if (!edits.length && !balances.length && !deletes.length) return lines;
  const p = await placeOf(userId);
  const d = await db();
  const R = schema.records, M = schema.reminders;
  if (edits.length || deletes.length) {
    const [records, reminders] = await Promise.all([
      d.select().from(R).where(and(eq(R.userId, userId), isNull(R.deletedAt))).orderBy(desc(R.createdAt)).limit(500),
      d.select().from(M).where(and(eq(M.userId, userId), isNull(M.doneAt), gte(M.dueAt, new Date()))),
    ]);
    const find = <T extends { id: string }>(rows: T[], id: string) => (id.length >= 8 ? rows.find((x) => x.id.startsWith(id.slice(0, 8))) : undefined);
    let money = false;
    for (const e of edits) {
      const when = e.when_local && LOCAL.test(e.when_local) ? fromLocal(e.when_local, p) : null;
      const at = when && !Number.isNaN(when.getTime()) ? when : null;
      const title = e.title?.trim().slice(0, 120) || null;
      const said: string[] = [];
      const r = find(records, e.id);
      if (r) {
        const set: Partial<typeof R.$inferInsert> = {};
        const isMoney = r.kind === "expense" || r.kind === "income";
        const kind = isMoney && e.kind ? e.kind : r.kind;
        if (title && title !== r.title) { set.title = title; said.push(`now “${title}”`); }
        if (e.amount != null && okAmount(e.amount) && (isMoney || r.kind === "debt") && toMillimes(e.amount) !== r.amountMillimes) {
          set.amountMillimes = toMillimes(e.amount);
          // "Owe Omi 200" would be wrong once 150 is left.
          if (r.kind === "debt" && !title) set.title = r.title.replace(/\s+\d+([.,]\d+)?\s*([a-z]{2,8}|[€$£¥₺])?$/i, "") || r.title;
          said.push(`${r.amountMillimes == null ? "" : `${amountShort(r.amountMillimes)} → `}${amountShort(set.amountMillimes)} ${p.currency}`);
        }
        if (kind !== r.kind) { set.kind = kind; said.push(`${r.kind} → ${kind}`); }
        if (isMoney) {
          const list: readonly string[] = kind === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
          const category = e.category && list.includes(e.category) ? e.category : kind !== r.kind ? (kind === "income" ? "Other income" : "Other") : r.category;
          if (category !== r.category) { set.category = category; said.push(`${r.category ?? "no category"} → ${category}`); }
        }
        if (r.kind === "debt" && e.person?.trim() && e.person.trim() !== r.person) { set.person = e.person.trim().slice(0, 80); said.push(`${r.person ?? "nobody"} → ${set.person}`); }
        if (r.kind === "sleep" && e.hours != null && e.hours > 0 && e.hours <= 24 && e.hours !== r.quantity) { set.quantity = e.hours; said.push(`${r.quantity ?? "?"} → ${e.hours} h`); }
        if (at && localText(at, p) !== localText(r.occurredAt, p)) { set.occurredAt = at; said.push(`${fmtTime(r.occurredAt, p, true)} → ${fmtTime(at, p, true)}`); }
        if (!said.length) continue;
        await d.update(R).set(set).where(and(eq(R.id, r.id), eq(R.userId, userId), isNull(R.deletedAt)));
        Object.assign(r, set); // a second correction in the same message starts from here
        money ||= isMoney;
        lines.push(`${r.title}: ${said.join(", ")}`);
        continue;
      }
      const m = find(reminders, e.id);
      if (!m) continue;
      const old = decrypt(m.textEnc);
      const move = at && at > new Date() && localText(at, p) !== localText(m.dueAt, p) ? at : null;
      if (title && title !== old) said.push(`now “${title}”`);
      if (move) said.push(`${fmtTime(m.dueAt, p, true)} → ${fmtTime(move, p, true)}`);
      if (!said.length) continue;
      await d.update(M).set({ ...(title ? { textEnc: encrypt(title) } : {}), ...(move ? { dueAt: move, lastSentAt: null } : {}) }).where(and(eq(M.id, m.id), eq(M.userId, userId)));
      lines.push(`${old}: ${said.join(", ")}`);
    }
    for (const id of new Set(deletes.map((x) => x.slice(0, 8)))) {
      const r = find(records, id);
      if (r) {
        await removeRecords(userId, eq(R.id, r.id));
        lines.push(`Deleted: ${r.title}${r.amountMillimes != null ? `, ${amountShort(r.amountMillimes)} ${p.currency}` : r.quantity != null ? `, ${r.quantity} h` : ""} (${fmtTime(r.occurredAt, p, true)})`);
        continue;
      }
      const m = find(reminders, id);
      if (!m) continue;
      await d.delete(M).where(and(eq(M.id, m.id), eq(M.userId, userId)));
      lines.push(`Deleted: ${decrypt(m.textEnc)} (reminder, ${fmtTime(m.dueAt, p, true)})`);
    }
    if (money) await checkBudgets(userId).catch(() => {});
  }
  if (balances.length) {
    const held = new Map((await balancesOf(userId)).map((b) => [b.account, b.amountMillimes]));
    for (const b of balances) {
      if (!p.accounts.includes(b.account) || (b.rate != null && (b.account !== "usdt" || b.rate <= 0 || b.rate > 1_000_000))) continue;
      const before = held.get(b.account);
      const value = toMillimes(b.amount * (b.rate ?? 1)), now = b.op === "add" ? (before ?? 0) + value : value;
      if (!Number.isFinite(now) || now < 0 || now >= 10_000_000_000 || now === before) continue;
      await setBalance(userId, b.account, now);
      held.set(b.account, now);
      const label = accountLabel(b.account);
      lines.push(`${label}: ${before == null ? "" : `${amountShort(before)} → `}${amountShort(now)} ${p.currency}${b.rate != null ? ` (${b.op === "add" && b.amount > 0 ? "+" : ""}${b.amount} USDT × ${b.rate})` : ""}`);
    }
  }
  return lines;
}

/** Under his reply: what changed. If he meant to change something and nothing did, he says that instead of claiming it. */
export function withFixes(reply: string, lines: string[], lang: string): { text: string; failed: boolean } {
  if (lines.length) return { text: `${reply.trim()}\n\n${lines.map((l) => `✓ ${l}`).join("\n")}`.trim(), failed: false };
  return { text: fixed(lang, "noChange"), failed: true };
}
export const FAILED_SPOKEN = "ما بدلت شي. قلي أنهي حاجة و قداش لازم تكون.";
