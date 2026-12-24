import "server-only";
import { and, eq, isNull, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";

/** What a record did to the balances, in millimes per account: { usdt: -18000, cash: 20000 }. */
export type Moves = Record<string, number>;

/** Moves money between balances. Only accounts the user has filled in, and never below zero. Returns what really moved, with before and after. */
export async function moveBalances(userId: string, want: Moves): Promise<{ moves: Moves; seen: { account: string; before: number; after: number }[] }> {
  const d = await db();
  const B = schema.balances;
  const moves: Moves = {}, seen: { account: string; before: number; after: number }[] = [];
  await d.transaction(async (tx) => {
    for (const [account, delta] of Object.entries(want)) {
      if (!delta) continue;
      const mine = and(eq(B.userId, userId), eq(B.account, account));
      const [b] = await tx.select({ m: B.amountMillimes }).from(B).where(mine).for("update");
      if (!b) continue;
      const after = Math.max(0, b.m + delta);
      if (after === b.m) continue;
      await tx.update(B).set({ amountMillimes: after, updatedAt: new Date() }).where(mine);
      moves[account] = after - b.m;
      seen.push({ account, before: b.m, after });
    }
  });
  return { moves, seen };
}

/** Deletes records (they stay recoverable) and gives back what they had moved. Every delete of a record goes through here. */
export async function removeRecords(userId: string, which: SQL): Promise<number> {
  const d = await db();
  const R = schema.records;
  const gone = await d.update(R).set({ deletedAt: new Date() }).where(and(eq(R.userId, userId), isNull(R.deletedAt), which)).returning({ moves: R.moves });
  const back: Moves = {};
  for (const g of gone) for (const [a, m] of Object.entries(g.moves ?? {})) back[a] = (back[a] ?? 0) - m;
  if (Object.keys(back).length) await moveBalances(userId, back);
  return gone.length;
}
