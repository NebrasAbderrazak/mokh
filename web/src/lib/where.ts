import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { ACCOUNTS, NOWHERE, accountsFor, type Place } from "./place";

const S = schema.settings;
export const placeCols = { country: S.country, currency: S.currency, tz: S.timezone, lang: S.language, accounts: S.accounts, setupAt: S.setupAt };
type Row = { country: string | null; currency: string | null; tz: string | null; lang: string | null; accounts: string[] | null; setupAt: Date | null };

export function toPlace(r: Row | undefined): Place {
  if (!r?.setupAt || !r.country || !r.currency || !r.lang) return NOWHERE;
  const accounts = (r.accounts ?? accountsFor(r.country)).filter((k) => ACCOUNTS.some((a) => a.key === k));
  return { country: r.country, currency: r.currency, tz: r.tz || "UTC", lang: r.lang, accounts: accounts.length ? accounts : ["cash"] };
}

/** For work that starts from a user id alone (AI steps, timers). Pages have it on the signed-in user already. */
export async function placeOf(userId: string): Promise<Place> {
  const d = await db();
  const [r] = await d.select(placeCols).from(S).where(eq(S.userId, userId)).limit(1);
  return toPlace(r);
}
