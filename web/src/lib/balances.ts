import "server-only";
import { and, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { db, schema } from "@/db";

export async function balancesOf(userId: string) {
  const d = await db();
  const rows = await d.select({ account: schema.balances.account, amountMillimes: schema.balances.amountMillimes }).from(schema.balances).where(eq(schema.balances.userId, userId));
  return rows;
}

export async function setBalance(userId: string, account: string, amountMillimes: number) {
  const d = await db();
  const B = schema.balances;
  await d.insert(B).values({ userId, account, amountMillimes }).onConflictDoUpdate({ target: [B.userId, B.account], set: { amountMillimes, updatedAt: new Date() } });
}

/** Expenses over the last 30 days, in millimes, and how many of those days have been tracked (from the first expense to now). */
export async function spentLast30(userId: string): Promise<{ total: number; days: number }> {
  const d = await db();
  const R = schema.records;
  const from = new Date(Date.now() - 30 * 86400000);
  const [row] = await d.select({ total: sql<number>`coalesce(sum(${R.amountMillimes}), 0)::bigint`, first: sql<string | null>`min(${R.occurredAt})` }).from(R)
    .where(and(eq(R.userId, userId), eq(R.kind, "expense"), isNull(R.deletedAt), gte(R.occurredAt, from), lte(R.occurredAt, new Date())));
  const first = row?.first ? new Date(row.first).getTime() : NaN;
  return { total: Number(row?.total ?? 0), days: Number.isNaN(first) ? 0 : Math.min(30, Math.max(1, Math.ceil((Date.now() - first) / 86400000))) };
}
