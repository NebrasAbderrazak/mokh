import "server-only";
import { and, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { monthKey, amountShort } from "./format";
import { monthRange } from "./time";
import { pushToUser } from "./push";
import { placeOf } from "./where";

export type Budget = { category: string; limitMillimes: number };

export async function budgetsOf(userId: string): Promise<Budget[]> {
  const d = await db();
  return d.select({ category: schema.budgets.category, limitMillimes: schema.budgets.limitMillimes }).from(schema.budgets).where(eq(schema.budgets.userId, userId));
}

export async function setBudget(userId: string, category: string, limitMillimes: number | null) {
  const d = await db();
  const B = schema.budgets;
  if (!limitMillimes || limitMillimes <= 0) return void (await d.delete(B).where(and(eq(B.userId, userId), eq(B.category, category))));
  await d.insert(B).values({ userId, category, limitMillimes }).onConflictDoUpdate({ target: [B.userId, B.category], set: { limitMillimes } });
}

/**
 * After something is filed: if a category crossed 80% or 100% of its budget this month,
 * send one push for that level (once per category and month).
 */
export async function checkBudgets(userId: string) {
  const list = await budgetsOf(userId);
  if (!list.length) return;
  const d = await db();
  const p = await placeOf(userId);
  const month = monthKey(p);
  const [from, to] = monthRange(month, p);
  const R = schema.records;
  const spent = await d.select({ category: R.category, total: sql<number>`coalesce(sum(${R.amountMillimes}), 0)::bigint` }).from(R)
    .where(and(eq(R.userId, userId), eq(R.kind, "expense"), isNull(R.deletedAt), gte(R.occurredAt, from), lt(R.occurredAt, to)))
    .groupBy(R.category);
  for (const b of list) {
    const total = Number(spent.find((s) => (s.category ?? "Other") === b.category)?.total ?? 0);
    const level = total >= b.limitMillimes ? 100 : total >= b.limitMillimes * 0.8 ? 80 : 0;
    if (!level) continue;
    const [fresh] = await d.insert(schema.budgetAlerts).values({ userId, category: b.category, month, level }).onConflictDoNothing().returning({ id: schema.budgetAlerts.id });
    if (!fresh) continue;
    if (level === 100) await d.insert(schema.budgetAlerts).values({ userId, category: b.category, month, level: 80 }).onConflictDoNothing(); // no late 80% push
    const pct = Math.round((total / b.limitMillimes) * 100);
    await pushToUser(userId, {
      title: level === 100 ? `${b.category}: budget reached` : `${b.category}: ${pct}% of budget`,
      body: `${amountShort(total)} of ${amountShort(b.limitMillimes)} ${p.currency} this month.`,
      url: `money?cat=${encodeURIComponent(b.category)}`,
      tag: `budget-${b.category}`,
    }).catch(() => 0);
  }
}
