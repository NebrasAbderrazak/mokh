import "server-only";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { encrypt } from "../crypto";
import { amountShort, toMillimes } from "../format";
import { moveBalances, removeRecords, type Moves } from "../moves";
import { accountLabel, type Place } from "../place";
import { fromLocal } from "../time";
import { placeOf } from "../where";
import { accountWords, pick } from "./words";
import type { Filed } from "./capture";

/**
 * Buying and selling USDT. What the client pays is not what the user earned: the income is the
 * profit, and the money moves between balances. The AI reads the numbers; the app does the sums.
 */

const nullable = (t: object) => ({ anyOf: [t, { type: "null" }] });
const held = (p: Place) => ["cash", ...p.accounts.filter((a) => a !== "usdt" && a !== "cash")];
export const usdtJson = (p: Place) => ({
  type: "array",
  description: "USDT the user bought or sold, following 'USDT'. Usually empty.",
  items: {
    type: "object",
    additionalProperties: false,
    required: ["op", "usdt", "price", "rate", "cost_rate", "account", "when_local", "replaces"],
    properties: {
      op: { type: "string", enum: ["sell", "buy"] },
      usdt: { type: "number", description: "How many USDT." },
      price: nullable({ type: "number", description: `The whole price in ${p.currency}, if they said it. null when they only gave a rate.` }),
      rate: nullable({ type: "number", description: `${p.currency} per USDT in this sale or purchase, if they gave that instead of the whole price.` }),
      cost_rate: nullable({ type: "number", description: `sell only: what one USDT cost them in ${p.currency}, from the message, the conversation or about_user. null if they never said.` }),
      account: { type: "string", enum: held(p), description: "Where the money came in or went out. cash unless they said another." },
      when_local: nullable({ type: "string", description: "Only if they said another day or time, local 'YYYY-MM-DDTHH:MM'." }),
      replaces: nullable({ type: "string", description: "Only when this corrects a sale or purchase already saved: the id of that entry in recent_entries." }),
    },
  },
});
export const Usdt = z.array(z.object({
  op: z.enum(["sell", "buy"]),
  usdt: z.number(),
  price: z.number().nullable().default(null),
  rate: z.number().nullable().default(null),
  cost_rate: z.number().nullable().default(null),
  account: z.string().default("cash"),
  when_local: z.string().nullable().default(null),
  replaces: z.string().nullable().default(null),
})).max(20).default([]);

export const TRADING = (p: Place) => `USDT (the usdt list):
- ${pick(p)(`"be3t 5 usdt b 20 dt", "be3t 4.5 usdt b taux 4", "chrit 10 usdt b 3.6"`, `"sold 5 usdt for 6", "bought 10 usdt at 0.95"`)}: use intent capture and put it in usdt, one line each. Never file it as an income or an expense in items: the app works out the profit, saves only that, and moves the balances.
- For a sale you need what one USDT cost them (cost_rate). If you never heard it, use talk, file nothing and ask. Selling game credit counts too when they say how many USDT it took.
- The money goes to cash unless they say ${accountWords(p, "or", ["usdt", "cash"]) ?? "otherwise"}. This is the one case where a balance changes by itself, so don't put it in balances too.
- To correct a sale already saved (${pick(p)(`"kenet 25 mouch 20"`, `"it was 25, not 20"`)}), give the whole sale again with the right numbers and the old entry's id in replaces, not in edits.
- The app writes the profit and the balances under your reply: don't do the sums yourself.`;

const ok = (n: number | null, max: number): n is number => n != null && Number.isFinite(n) && n > 0 && n < max;
const short = (n: number) => String(Math.round(n * 1000) / 1000);

export async function fileUsdt(userId: string, trades: z.infer<typeof Usdt>, raw: string, captureId: string): Promise<{ items: Filed["items"]; lines: string[] }> {
  const p = await placeOf(userId);
  const d = await db();
  const R = schema.records;
  const items: Filed["items"] = [], lines: string[] = [];
  const net = new Map<string, { before: number; after: number }>();
  for (const t of trades) {
    if (!held(p).includes(t.account)) t.account = "cash";
    const paid = ok(t.price, 1_000_000) ? t.price : ok(t.rate, 1_000_000) && ok(t.usdt, 1_000_000) ? t.usdt * t.rate : null;
    if (!ok(t.usdt, 1_000_000) || paid == null || (t.op === "sell" && !ok(t.cost_rate, 1_000_000))) continue;
    const price = toMillimes(paid), cost = t.op === "sell" ? toMillimes(t.usdt * t.cost_rate!) : price;

    let old: typeof R.$inferSelect | undefined;
    if (t.replaces) {
      const rows = t.replaces.length >= 8 ? await d.select().from(R).where(and(eq(R.userId, userId), isNull(R.deletedAt))).orderBy(desc(R.createdAt)).limit(500) : [];
      old = rows.find((r) => r.id.startsWith(t.replaces!.slice(0, 8)));
      if (!old) continue; // never save it a second time because the first one wasn't found
      await removeRecords(userId, eq(R.id, old.id));
    }
    // An older entry that never moved a balance doesn't start to when it is corrected.
    const want: Moves = old && !old.moves ? {} : t.op === "sell" ? { usdt: -cost, [t.account]: price } : { [t.account]: -price, usdt: price };
    const { moves, seen } = await moveBalances(userId, want);
    for (const s of seen) net.set(s.account, { before: net.get(s.account)?.before ?? s.before, after: s.after });

    const said = t.when_local ? fromLocal(t.when_local, p) : null;
    const at = said && !Number.isNaN(said.getTime()) ? said : old?.occurredAt ?? new Date();
    const profit = price - cost, loss = t.op === "sell" && profit < 0;
    const kind = t.op === "buy" ? "note" : loss ? "expense" : "income";
    const title = `${t.op === "sell" ? "Sold" : "Bought"} ${short(t.usdt)} USDT for ${amountShort(price)} ${p.currency}`;
    const sum = `${amountShort(price)} − ${short(t.usdt)} × ${short(t.cost_rate ?? 0)}`;
    const amount = t.op === "sell" ? Math.abs(profit) : null;
    const category = kind === "income" ? "Other income" : kind === "expense" ? "Work" : null;
    const [r] = await d.insert(R).values({
      userId, currency: p.currency, kind, title, category, amountMillimes: amount, occurredAt: at, rawEnc: encrypt(raw), captureId, moves,
      noteEnc: encrypt(t.op === "sell" ? `${loss ? "Loss" : "Profit"}: ${sum} = ${amountShort(profit)} ${p.currency}` : title),
    }).returning({ id: R.id });
    items.push({ kind, id: r.id, title, amountMillimes: amount, category, when: at.toISOString() });
    if (t.op === "sell") lines.push(`${loss ? "Loss" : "Profit"}: ${amountShort(Math.abs(profit))} ${p.currency} (${sum})`);
    else lines.push(title);
  }
  for (const [a, n] of net) if (n.before !== n.after) lines.push(`${accountLabel(a)}: ${amountShort(n.before)} → ${amountShort(n.after)} ${p.currency}`);
  return { items, lines };
}
