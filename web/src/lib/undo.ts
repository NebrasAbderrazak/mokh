import "server-only";
import { and, desc, eq, gte } from "drizzle-orm";
import { db, schema } from "@/db";
import { removeRecords } from "./moves";

/** Undo a whole capture: everything it filed goes away (soft delete for records). */
export async function undoCaptureFor(userId: string, captureId: string): Promise<boolean> {
  const d = await db();
  const own = and(eq(schema.captures.id, captureId), eq(schema.captures.userId, userId));
  const [c] = await d.select().from(schema.captures).where(own).limit(1);
  if (!c || c.status === "undone") return false;
  await removeRecords(userId, eq(schema.records.captureId, captureId));
  await d.update(schema.memories).set({ deletedAt: new Date() }).where(and(eq(schema.memories.captureId, captureId), eq(schema.memories.userId, userId)));
  await d.delete(schema.reminders).where(and(eq(schema.reminders.captureId, captureId), eq(schema.reminders.userId, userId)));
  await d.update(schema.moduleEntries).set({ deletedAt: new Date() }).where(and(eq(schema.moduleEntries.captureId, captureId), eq(schema.moduleEntries.userId, userId)));
  // A tracker created by this capture goes away with its entries (cascade) and its reminder.
  const made = await d.delete(schema.modules).where(and(eq(schema.modules.captureId, captureId), eq(schema.modules.userId, userId))).returning({ id: schema.modules.id });
  for (const m of made) await d.delete(schema.reminders).where(and(eq(schema.reminders.moduleId, m.id), eq(schema.reminders.userId, userId)));
  await d.update(schema.captures).set({ status: "undone" }).where(own);
  return true;
}

/**
 * "Delete what I just added": undo the latest filed captures, newest first.
 * Capped at 10 and at the last 24 hours, so a chat line can never wipe old data.
 */
export async function undoRecent(userId: string, count: number): Promise<number> {
  const d = await db();
  const since = new Date(Date.now() - 24 * 3600_000);
  const rows = await d
    .select({ id: schema.captures.id })
    .from(schema.captures)
    .where(and(eq(schema.captures.userId, userId), eq(schema.captures.status, "filed"), gte(schema.captures.createdAt, since)))
    .orderBy(desc(schema.captures.createdAt))
    .limit(Math.max(1, Math.min(10, count)));
  let n = 0;
  for (const r of rows) if (await undoCaptureFor(userId, r.id)) n++;
  return n;
}
