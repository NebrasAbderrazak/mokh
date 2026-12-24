import "server-only";
import { formatEntry, modulesOf, readDefSafe } from "./modules";
import { and, asc, desc, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { decrypt } from "./crypto";
import { monthRange, startOfToday } from "./time";
import { keysFrom } from "./owner";
import { isOpen } from "./open";
import { placeOf } from "./where";
import { aiConfig } from "./ai/provider";

export type RecordView = {
  id: string; kind: string; title: string; category: string | null; amountMillimes: number | null;
  person: string | null; direction: string | null; settled: boolean; quantity: number | null; unit: string | null;
  occurredAt: string; raw: string; note: string; captureId: string | null; source: string;
};

const view = (r: typeof schema.records.$inferSelect): RecordView => ({
  id: r.id, kind: r.kind, title: r.title, category: r.category, amountMillimes: r.amountMillimes, person: r.person,
  direction: r.direction, settled: r.settled, quantity: r.quantity, unit: r.unit, occurredAt: r.occurredAt.toISOString(),
  raw: decrypt(r.rawEnc), note: decrypt(r.noteEnc), captureId: r.captureId, source: r.source,
});

export async function lastCapture(userId: string) {
  const d = await db();
  const [c] = await d.select().from(schema.captures).where(and(eq(schema.captures.userId, userId), sql`${schema.captures.status} <> 'undone'`)).orderBy(desc(schema.captures.createdAt)).limit(1);
  if (!c) return null;
  const recs = await d.select().from(schema.records).where(and(eq(schema.records.userId, userId), eq(schema.records.captureId, c.id), isNull(schema.records.deletedAt)));
  const rems = await d.select().from(schema.reminders).where(and(eq(schema.reminders.userId, userId), eq(schema.reminders.captureId, c.id)));
  const mems = await d.select().from(schema.memories).where(and(eq(schema.memories.userId, userId), eq(schema.memories.captureId, c.id), isNull(schema.memories.deletedAt)));
  const made = await d.select().from(schema.modules).where(and(eq(schema.modules.captureId, c.id), eq(schema.modules.userId, userId)));
  const logged = await d.select().from(schema.moduleEntries).where(and(eq(schema.moduleEntries.userId, userId), eq(schema.moduleEntries.captureId, c.id), isNull(schema.moduleEntries.deletedAt)));
  const mods = logged.length ? await modulesOf(userId) : [];
  return {
    id: c.id, text: decrypt(c.textEnc), reply: decrypt(c.replyEnc), createdAt: c.createdAt.toISOString(),
    items: [
      ...recs.map((r) => ({ kind: r.kind, id: r.id, title: r.title, amountMillimes: r.amountMillimes, category: r.category, when: r.occurredAt.toISOString() })),
      ...rems.map((r) => ({ kind: "reminder", id: r.id, title: decrypt(r.textEnc), amountMillimes: null, category: null, when: r.dueAt.toISOString() })),
      ...mems.map((m) => ({ kind: "memory", id: m.id, title: m.topic ?? "Fact", amountMillimes: null, category: null, when: null })),
      ...made.flatMap((m) => {
        const def = readDefSafe(m.defEnc);
        return def ? [{ kind: "module_create", id: m.id, moduleId: m.id, title: `${def.emoji} ${def.name}`, amountMillimes: null, category: null, when: null }] : [];
      }),
      ...logged.flatMap((e) => {
        const mod = mods.find((m) => m.id === e.moduleId);
        if (!mod) return [];
        let data = {};
        try { data = JSON.parse(decrypt(e.dataEnc)); } catch {}
        return [{ kind: "module_entry", id: e.id, moduleId: mod.id, title: `${mod.def.emoji} ${mod.def.name}`, amountMillimes: null, category: formatEntry(mod.def, data), when: e.occurredAt.toISOString() }];
      }),
    ],
  };
}

export async function todayRecords(userId: string) {
  const d = await db();
  const rows = await d.select().from(schema.records)
    .where(and(eq(schema.records.userId, userId), isNull(schema.records.deletedAt), gte(schema.records.createdAt, startOfToday(await placeOf(userId)))))
    .orderBy(desc(schema.records.createdAt)).limit(30);
  return rows.map(view);
}

export async function nextReminder(userId: string) {
  const d = await db();
  const [r] = await d.select().from(schema.reminders)
    .where(and(eq(schema.reminders.userId, userId), isNull(schema.reminders.doneAt), gte(schema.reminders.dueAt, new Date())))
    .orderBy(asc(schema.reminders.dueAt)).limit(1);
  return r ? { id: r.id, text: decrypt(r.textEnc), dueAt: r.dueAt.toISOString(), repeat: r.repeat } : null;
}

export async function upcomingReminders(userId: string, limit = 5) {
  const d = await db();
  const rows = await d.select().from(schema.reminders)
    .where(and(eq(schema.reminders.userId, userId), isNull(schema.reminders.doneAt), gte(schema.reminders.dueAt, new Date())))
    .orderBy(asc(schema.reminders.dueAt)).limit(limit);
  return rows.map((r) => ({ id: r.id, text: decrypt(r.textEnc), dueAt: r.dueAt.toISOString() }));
}

export async function moneyMonth(userId: string, month: string) {
  const d = await db();
  const [from, to] = monthRange(month, await placeOf(userId));
  const rows = await d.select().from(schema.records)
    .where(and(eq(schema.records.userId, userId), isNull(schema.records.deletedAt), gte(schema.records.occurredAt, from), lt(schema.records.occurredAt, to)))
    .orderBy(desc(schema.records.occurredAt));
  const debts = await d.select().from(schema.records)
    .where(and(eq(schema.records.userId, userId), isNull(schema.records.deletedAt), eq(schema.records.kind, "debt"), eq(schema.records.settled, false)));
  const spent = rows.filter((r) => r.kind === "expense").reduce((s, r) => s + (r.amountMillimes ?? 0), 0);
  const income = rows.filter((r) => r.kind === "income").reduce((s, r) => s + (r.amountMillimes ?? 0), 0);
  const owedToMe = debts.filter((r) => r.direction === "owed_to_me").reduce((s, r) => s + (r.amountMillimes ?? 0), 0);
  const iOwe = debts.filter((r) => r.direction === "i_owe").reduce((s, r) => s + (r.amountMillimes ?? 0), 0);
  const cats = new Map<string, { total: number; count: number }>();
  for (const r of rows) {
    if (r.kind !== "expense") continue;
    const k = r.category ?? "Other";
    const c = cats.get(k) ?? { total: 0, count: 0 };
    c.total += r.amountMillimes ?? 0;
    c.count++;
    cats.set(k, c);
  }
  return {
    spent, income, owedToMe, iOwe,
    categories: [...cats.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.total - a.total),
    records: rows.filter((r) => r.kind === "expense" || r.kind === "income").map(view),
    debts: debts.map(view),
  };
}

export async function subscriptionsOf(userId: string) {
  const d = await db();
  return d.select().from(schema.subscriptions).where(and(eq(schema.subscriptions.userId, userId), eq(schema.subscriptions.active, true))).orderBy(desc(schema.subscriptions.amountMillimes));
}

export async function remindersOf(userId: string) {
  const d = await db();
  const rows = await d.select().from(schema.reminders).where(eq(schema.reminders.userId, userId)).orderBy(asc(schema.reminders.dueAt)).limit(200);
  return rows.map((r) => ({ id: r.id, text: decrypt(r.textEnc), dueAt: r.dueAt.toISOString(), repeat: r.repeat, done: !!r.doneAt, sent: !!r.lastSentAt && r.repeat === "none" && r.lastSentAt >= r.dueAt }));
}

export async function memoriesOf(userId: string) {
  const d = await db();
  const rows = await d.select().from(schema.memories).where(and(eq(schema.memories.userId, userId), isNull(schema.memories.deletedAt))).orderBy(desc(schema.memories.createdAt)).limit(3000);
  return rows.map((m) => ({ id: m.id, text: decrypt(m.textEnc), topic: m.topic, learned: m.source === "learned", createdAt: m.createdAt.toISOString() }));
}

export async function recordOf(userId: string, id: string) {
  const d = await db();
  const [r] = await d.select().from(schema.records).where(and(eq(schema.records.userId, userId), eq(schema.records.id, id))).limit(1);
  return r ? view(r) : null;
}

export async function settingsOf(userId: string) {
  const d = await db();
  const [s] = await d.select().from(schema.settings).where(eq(schema.settings.userId, userId)).limit(1);
  const from = await keysFrom(userId); // an extra account uses the owner's keys
  const [k] = from === userId ? [s] : await d.select().from(schema.settings).where(eq(schema.settings.userId, from)).limit(1);
  const pushCount = await d.select({ n: sql<number>`count(*)::int` }).from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, userId));
  return {
    aiProvider: k?.aiProvider ?? "none",
    aiModel: k?.aiModel ?? "",
    sidecarUrl: k?.sidecarUrl ?? "",
    hasSidecarKey: !!k?.sidecarKeyEnc,
    hasAnthropicKey: !!k?.anthropicKeyEnc,
    speechRegion: k?.speechRegion ?? "",
    speechChars: k?.speechMonth === new Date().toISOString().slice(0, 7) ? k.speechChars : 0,
    hasSpeechKey: !!(!isOpen() && k?.speechKeyEnc && k.speechRegion) || (process.env.MOKH_SPEECH === "mock" && process.env.NODE_ENV !== "production"),
    hasVoiceKey: (!isOpen() && !!k?.voiceKeyEnc) || !!process.env.GROQ_API_KEY || (process.env.MOKH_VOICE === "mock" && process.env.NODE_ENV !== "production"),
    envFallback: process.env.AI_PROVIDER ?? null,
    connected: !!(await aiConfig(userId)),
    testMode: (await aiConfig(userId))?.provider === "mock",
    devices: pushCount[0]?.n ?? 0,
    briefHour: s?.briefHour ?? null,
  };
}

/** The saved Talk conversation, oldest first. */
export async function chatHistory(userId: string, n = 40) {
  const d = await db();
  const rows = await d.select().from(schema.chatMessages).where(eq(schema.chatMessages.userId, userId)).orderBy(desc(schema.chatMessages.createdAt)).limit(n);
  return rows.reverse().map((r) => ({ id: r.id, role: r.role === "user" ? ("user" as const) : ("mokh" as const), text: decrypt(r.textEnc), at: r.createdAt.toISOString() }));
}
