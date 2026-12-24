import "server-only";
import { and, eq, gte, isNotNull, isNull, lt } from "drizzle-orm";
import { db, schema } from "@/db";
import { openerFor, openerShown, type Opener } from "./ai/opener";
import { aiConfig } from "./ai/provider";
import { decrypt } from "./crypto";
import { fmtTime, amountShort } from "./format";
import { entriesOf, modulesOf, statsOf } from "./modules";
import { pushToUser } from "./push";
import { localText, startOfToday } from "./time";
import { placeCols, placeOf, toPlace } from "./where";

/**
 * The one message a day Mokh sends first, at the hour the user picked. He writes it himself from what he
 * knows (lib/ai/opener.ts) and it waits in Talk. If nothing is worth saying, there is no push.
 * Without an AI, or if it can't be reached, the plain summary below goes out instead.
 */
export async function sendDaily(userId: string, tag: string, now = new Date()): Promise<{ body: string; sent: number } | null> {
  let line: Opener | null = null;
  let plain = !(await aiConfig(userId));
  if (!plain) {
    try {
      line = await openerFor(userId, "push", now);
    } catch (e) {
      console.error("daily message", (e as Error).name);
      plain = true;
    }
  }
  if (line) {
    const sent = await pushToUser(userId, { title: "Mokh", body: line.text, url: "talk", tag });
    if (sent) await openerShown(userId, line.id);
    return { body: line.text, sent };
  }
  const b = plain ? await composeBrief(userId, now) : null;
  return b && { body: b.body, sent: await pushToUser(userId, { ...b, url: "", tag }) };
}

/** Plain summary, no AI: today's reminders, what they spent yesterday, and a streak worth keeping. */
export async function composeBrief(userId: string, now = new Date()): Promise<{ title: string; body: string } | null> {
  const d = await db();
  const p = await placeOf(userId);
  const today = startOfToday(p);
  const tomorrow = new Date(today.getTime() + 864e5);
  const yesterday = new Date(today.getTime() - 864e5);
  const Rm = schema.reminders, R = schema.records;
  const [rems, spent, mods] = await Promise.all([
    d.select().from(Rm).where(and(eq(Rm.userId, userId), isNull(Rm.doneAt), gte(Rm.dueAt, now), lt(Rm.dueAt, tomorrow))).orderBy(Rm.dueAt).limit(5),
    d.select({ category: R.category, amount: R.amountMillimes }).from(R).where(and(eq(R.userId, userId), eq(R.kind, "expense"), isNull(R.deletedAt), gte(R.occurredAt, yesterday), lt(R.occurredAt, today))),
    modulesOf(userId),
  ]);
  const parts: string[] = [];
  if (rems.length) {
    const first = rems.filter((r) => !r.moduleId)[0] ?? rems[0];
    parts.push(`Today: ${decrypt(first.textEnc)} at ${fmtTime(first.dueAt, p)}${rems.length > 1 ? ` (+${rems.length - 1} more)` : ""}.`);
  }
  const total = spent.reduce((s, r) => s + (r.amount ?? 0), 0);
  if (total) {
    const byCat = new Map<string, number>();
    for (const r of spent) byCat.set(r.category ?? "Other", (byCat.get(r.category ?? "Other") ?? 0) + (r.amount ?? 0));
    const top = [...byCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([c, v]) => `${c} ${amountShort(v)}`).join(", ");
    parts.push(`Yesterday you spent ${amountShort(total)} ${p.currency} (${top}).`);
  }
  let best: { name: string; streak: number; per: string } | null = null;
  for (const m of mods) {
    if (!m.def.goal) continue;
    const st = statsOf(m.def, await entriesOf(userId, m.id), p, now);
    if (st.streak > (best?.streak ?? 0)) best = { name: `${m.def.emoji} ${m.def.name}`, streak: st.streak, per: m.def.goal.per };
  }
  if (best && best.streak >= 2) parts.push(`${best.name}: ${best.streak} ${best.per}s in a row, keep it going.`);
  if (!parts.length) return null; // nothing to say: no push
  return { title: "Your day, by Mokh", body: parts.join(" ") };
}

const g = globalThis as unknown as { __mokhBrief?: boolean };

/** Called by the scheduler every 30 s; sends each due brief once a day, at the hour it is where that person lives. */
export async function briefTick(now = new Date()): Promise<number> {
  if (g.__mokhBrief) return 0;
  g.__mokhBrief = true;
  try {
    const d = await db();
    const S = schema.settings;
    const on = await d.select({ userId: S.userId, hour: S.briefHour, sentOn: S.briefSentOn, ...placeCols }).from(S).where(isNotNull(S.briefHour));
    let n = 0;
    for (const s of on) {
      const [day, time] = localText(now, toPlace(s)).split(" ");
      if (Number(time.slice(0, 2)) !== s.hour || s.sentOn === day) continue;
      await d.update(S).set({ briefSentOn: day }).where(eq(S.userId, s.userId)); // mark first: never twice
      // One person's trouble must not cost the others their message.
      const sent = await sendDaily(s.userId, `brief-${day}`, now).catch((e) => void console.error("daily message", (e as Error).name));
      if (sent?.sent) n++;
    }
    return n;
  } finally {
    g.__mokhBrief = false;
  }
}
