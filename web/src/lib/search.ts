import "server-only";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { decrypt } from "./crypto";
import { entriesOf, formatEntry, modulesOf } from "./modules";

/**
 * Search across everything the user saved. Text is stored encrypted, so it is decrypted here
 * and matched in memory: fine for one person's data, and nothing readable is indexed on disk.
 * Every word must match (accents and case ignored). A number also matches amounts ("45" finds 45 TND).
 */
export type Hit = { kind: "record" | "memory" | "reminder" | "habit" | "subscription" | "chat"; id: string; title: string; detail: string; at: string; href: string; amountMillimes?: number | null };

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export async function searchAll(userId: string, q: string): Promise<{ hits: Hit[]; total: number }> {
  const words = norm(q).split(/\s+/).filter(Boolean).slice(0, 8);
  if (!words.length) return { hits: [], total: 0 };
  const num = words.length === 1 && /^\d+([.,]\d+)?$/.test(words[0]) ? Math.round(parseFloat(words[0].replace(",", ".")) * 1000) : null;
  const match = (...parts: (string | null | undefined)[]) => {
    const hay = norm(parts.filter(Boolean).join(" "));
    return words.every((w) => hay.includes(w));
  };
  const d = await db();
  const R = schema.records, M = schema.memories, Rm = schema.reminders, S = schema.subscriptions, C = schema.chatMessages;
  const [records, memories, reminders, subs, chats, mods] = await Promise.all([
    d.select().from(R).where(and(eq(R.userId, userId), isNull(R.deletedAt))).orderBy(desc(R.occurredAt)).limit(5000),
    d.select().from(M).where(and(eq(M.userId, userId), isNull(M.deletedAt))).orderBy(desc(M.createdAt)).limit(3000),
    d.select().from(Rm).where(eq(Rm.userId, userId)).orderBy(desc(Rm.dueAt)).limit(1000),
    d.select().from(S).where(eq(S.userId, userId)).limit(200),
    d.select().from(C).where(eq(C.userId, userId)).orderBy(desc(C.createdAt)).limit(1000),
    modulesOf(userId),
  ]);
  const hits: Hit[] = [];
  for (const r of records) {
    const raw = decrypt(r.rawEnc), note = decrypt(r.noteEnc);
    if (match(r.title, r.category, r.person, r.kind, raw, note) || (num != null && r.amountMillimes === num)) {
      hits.push({ kind: "record", id: r.id, title: r.category ?? r.title, detail: raw || note || r.title, at: r.occurredAt.toISOString(), href: `/record/${r.id}?back=/search`, amountMillimes: r.amountMillimes });
    }
  }
  for (const m of memories) {
    const t = decrypt(m.textEnc);
    if (match(t, m.topic)) hits.push({ kind: "memory", id: m.id, title: m.topic ?? "Memory", detail: t, at: m.createdAt.toISOString(), href: "/memory" });
  }
  for (const r of reminders) {
    const t = decrypt(r.textEnc);
    if (match(t)) hits.push({ kind: "reminder", id: r.id, title: r.doneAt ? "Reminder · done" : "Reminder", detail: t, at: r.dueAt.toISOString(), href: "/reminders" });
  }
  for (const s of subs) {
    if (match(s.name, "subscription") || (num != null && s.amountMillimes === num)) hits.push({ kind: "subscription", id: s.id, title: "Subscription", detail: s.name, at: s.createdAt.toISOString(), href: "/money?tab=subs", amountMillimes: s.amountMillimes });
  }
  for (const m of mods) {
    if (match(m.def.name)) hits.push({ kind: "habit", id: m.id, title: `${m.def.emoji} Tracker`, detail: m.def.name, at: new Date().toISOString(), href: `/habits/${m.id}` });
    for (const e of await entriesOf(userId, m.id, 1000)) {
      const text = formatEntry(m.def, e.data);
      if (match(m.def.name, text, e.raw)) hits.push({ kind: "habit", id: e.id, title: `${m.def.emoji} ${m.def.name}`, detail: e.raw || text, at: e.at.toISOString(), href: `/habits/${m.id}` });
    }
  }
  for (const c of chats) {
    const t = decrypt(c.textEnc);
    if (match(t)) hits.push({ kind: "chat", id: c.id, title: c.role === "user" ? "You said" : "Mokh said", detail: t, at: c.createdAt.toISOString(), href: "/talk" });
  }
  return { hits: hits.slice(0, 120), total: hits.length };
}
