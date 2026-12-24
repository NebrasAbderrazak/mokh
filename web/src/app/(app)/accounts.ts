"use server";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { hashPassword } from "@/lib/crypto";
import { extraAccounts, isOwner, MAX_ACCOUNTS } from "@/lib/owner";

export type SettingsState = { ok?: string; error?: string; signIn?: string };

/** One more account for the owner themself. It starts with their name, language and country, and nothing else. */
export async function addAccount(_: SettingsState, form: FormData): Promise<SettingsState> {
  const u = await requireUser();
  if (!(await isOwner(u.id))) return { error: "Only the main account can add accounts." };
  const signIn = String(form.get("signIn") ?? "").trim().toLowerCase(), pw = String(form.get("password") ?? "");
  if (signIn.length < 2 || signIn.length > 40) return { error: "Pick a name of 2 to 40 letters.", signIn };
  if (pw.length < 10 || pw.length > 200) return { error: "Use a password of at least 10 characters.", signIn };
  if ((await extraAccounts()).length >= MAX_ACCOUNTS - 1) return { error: `You can have ${MAX_ACCOUNTS} accounts.`, signIn };
  if (signIn === u.name.toLowerCase()) return { error: "Your main account signs in with that name. Pick another one.", signIn };
  const p = u.place;
  const d = await db();
  const added = await d.transaction(async (t) => {
    const [n] = await t.insert(schema.users).values({ name: u.name, email: signIn, passwordHash: hashPassword(pw) }).onConflictDoNothing().returning({ id: schema.users.id });
    if (n) await t.insert(schema.settings).values({ userId: n.id, country: p.country, currency: p.currency, timezone: p.tz, language: p.lang, accounts: p.accounts, setupAt: sql`now()` });
    return !!n;
  });
  if (!added) return { error: "You already have an account with that name.", signIn };
  revalidatePath("/settings");
  return { ok: `Added. On the other device, sign in as "${signIn}".` };
}

/** Deletes an extra account with all its data. The main one can't be deleted here. */
export async function removeAccount(id: string) {
  const u = await requireUser();
  if (!(await isOwner(u.id)) || id === u.id || !/^[0-9a-f-]{36}$/i.test(id)) return;
  const d = await db();
  await d.delete(schema.users).where(and(eq(schema.users.id, id), isNotNull(schema.users.email)));
  revalidatePath("/settings");
}
