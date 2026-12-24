import "server-only";
import { and, eq, isNull, lt, lte, or } from "drizzle-orm";
import { db, schema } from "@/db";
import { decrypt } from "./crypto";
import { pushToUser } from "./push";
import { advance } from "./time";
import { placeOf } from "./where";
import { weeklyTick } from "./report";
import { briefTick } from "./brief";
import { featureTick } from "./builder";
import { readTick } from "./ai/readAll";

/**
 * Reminder worker. Runs inside the server process every 30 s:
 * finds reminders that are due, sends a web push, then either moves a
 * repeating reminder to its next time or marks a one-off as sent.
 */

const g = globalThis as unknown as { __mokhScheduler?: NodeJS.Timeout };

export function startScheduler() {
  if (g.__mokhScheduler) return;
  g.__mokhScheduler = setInterval(() => {
    void tick().catch((e) => console.error("scheduler", (e as Error).message));
    void weeklyTick().catch((e) => console.error("weekly report", (e as Error).message));
    void featureTick().catch((e) => console.error("features", (e as Error).message));
    void readTick().catch((e) => console.error("reading", (e as Error).message));
    void briefTick().catch((e) => console.error("morning brief", (e as Error).message));
  }, 30_000);
  setTimeout(() => void tick().catch(() => {}), 5_000);
}

export async function tick(now = new Date()): Promise<number> {
  const d = await db();
  const due = await d
    .select()
    .from(schema.reminders)
    .where(and(isNull(schema.reminders.doneAt), lte(schema.reminders.dueAt, now), or(isNull(schema.reminders.lastSentAt), lt(schema.reminders.lastSentAt, schema.reminders.dueAt)))) // one-offs already sent are left out
    .orderBy(schema.reminders.dueAt)
    .limit(50);
  let n = 0;
  for (const r of due) {
    await pushToUser(r.userId, { title: "Mokh reminds you", body: decrypt(r.textEnc), url: r.moduleId ? `habits/${r.moduleId}` : "reminders", tag: r.id });
    const p = await placeOf(r.userId);
    let next = advance(r.dueAt, r.repeat, p);
    while (next && next <= now) next = advance(next, r.repeat, p); // skip missed slots
    await d
      .update(schema.reminders)
      .set(next ? { dueAt: next, lastSentAt: now, sendCount: r.sendCount + 1 } : { lastSentAt: now, sendCount: r.sendCount + 1 })
      .where(eq(schema.reminders.id, r.id));
    n++;
  }
  return n;
}
