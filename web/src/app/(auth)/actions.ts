"use server";
import { goTo } from "@/lib/goto";
import { and, count, eq, isNull, or, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { checkPassword, hashPassword, sha256 } from "@/lib/crypto";
import { createSession, currentUser, endSession } from "@/lib/auth";
import { visitorIp } from "@/lib/ip";
import { isOpen, setupCode } from "@/lib/open";
import { extraAccounts } from "@/lib/owner";
import { ACCOUNTS, accountsFor, clockFor, COUNTRIES, CURRENCIES, currencyOf, isLang, isTz } from "@/lib/place";

/** email: given back after a mistake, so it doesn't have to be typed again. */
export type AuthState = { error?: string; email?: string };

// Small in-memory brakes (per server process): on password guessing, by visitor and by account, and on mass sign-ups.
const tries = new Map<string, { n: number; until: number }>();
const waiting = (key: string) => (tries.get(key)?.until ?? 0) > Date.now();
function failed(key: string, max = 5) {
  if (tries.size > 10_000) tries.clear();
  const t = tries.get(key) ?? { n: 0, until: 0 };
  t.n++;
  if (t.n >= max) { t.until = Date.now() + 5 * 60_000; t.n = 0; }
  tries.set(key, t);
}
const joined = new Map<string, number[]>();
/** 20 new accounts an hour from one address: phone networks put many people behind the same one. */
function tooMany(ip: string): boolean {
  if (joined.size > 10_000) joined.clear();
  const list = (joined.get(ip) ?? []).filter((t) => Date.now() - t < 3600e3);
  joined.set(ip, list);
  return list.length >= 20;
}

const mail = (form: FormData) => String(form.get("email") ?? "").trim().toLowerCase();
const isMail = (s: string) => s.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
const NOBODY = hashPassword("nobody has this password"); // checked when the account doesn't exist, so the answer takes as long

export async function hasUsers(): Promise<boolean> {
  const d = await db();
  const [r] = await d.select({ n: count() }).from(schema.users);
  return (r?.n ?? 0) > 0;
}

/** Your own copy: the first person becomes the owner, and nobody else can join. */
export async function setupOwner(_: AuthState, form: FormData): Promise<AuthState> {
  if (isOpen() || (await hasUsers())) return { error: "This El Mokh already has an owner. Sign in instead." };
  const code = setupCode();
  if (code) {
    const key = `setup ${await visitorIp()}`;
    if (waiting(key)) return { error: "Too many wrong codes. Try again in 5 minutes." };
    if (sha256(String(form.get("code") ?? "").trim().toLowerCase()) !== sha256(code.toLowerCase())) { failed(key); return { error: "That setup code isn't right. The installer showed it at the end." }; }
  }
  const name = String(form.get("name") ?? "").trim();
  const pw = String(form.get("password") ?? "");
  if (name.length < 2) return { error: "Pick a name of at least 2 letters." };
  if (pw.length < 10) return { error: "Use a password of at least 10 characters." };
  if (pw !== String(form.get("password2") ?? "")) return { error: "The two passwords don't match." };
  const d = await db();
  const [u] = await d.insert(schema.users).values({ name, passwordHash: hashPassword(pw) }).returning();
  await d.insert(schema.settings).values({ userId: u.id });
  await createSession(u.id);
  return goTo("/hello");
}

/** Open to everyone: an email and a password, nothing else. */
export async function signUp(_: AuthState, form: FormData): Promise<AuthState> {
  if (!isOpen()) return { error: "This El Mokh belongs to one person." };
  const email = mail(form), pw = String(form.get("password") ?? "");
  if (!isMail(email)) return { error: "That email doesn't look right.", email };
  if (pw.length < 8 || pw.length > 200) return { error: "Use a password of at least 8 characters.", email };
  const ip = await visitorIp();
  if (tooMany(ip)) return { error: "Too many new accounts from here. Try again in an hour.", email };
  const d = await db();
  const [u] = await d.insert(schema.users).values({ name: "", email, passwordHash: hashPassword(pw) }).onConflictDoNothing().returning();
  if (!u) return { error: "There is already an account with this email. Sign in instead.", email };
  joined.set(ip, [...(joined.get(ip) ?? []), Date.now()]);
  await d.insert(schema.settings).values({ userId: u.id });
  await createSession(u.id);
  return goTo("/hello");
}

export async function login(_: AuthState, form: FormData): Promise<AuthState> {
  const open = isOpen();
  const who = open ? mail(form) : String(form.get("name") ?? "").trim();
  const email = open ? who : undefined;
  const ip = `ip:${await visitorIp()}`, account = `who:${who.toLowerCase()}`;
  if (waiting(ip) || waiting(account)) return { error: "Too many tries. Wait 5 minutes.", email };
  const pw = String(form.get("password") ?? "");
  const d = await db();
  const [u] = await d.select().from(schema.users).where(open ? eq(schema.users.email, who) : or(and(isNull(schema.users.email), sql`lower(${schema.users.name}) = lower(${who})`), eq(schema.users.email, who.toLowerCase()))).limit(1);
  if (!checkPassword(pw, u?.passwordHash ?? NOBODY) || !u) {
    failed(ip, open ? 20 : 5);
    failed(account);
    return { error: open ? "Wrong email or password." : "Wrong name or password.", email };
  }
  tries.delete(account);
  await createSession(u.id);
  return goTo("/");
}

export async function logout() {
  await endSession();
  return goTo("/login");
}

/** Name, language and country, asked once after signing up and changeable in Settings. The rest follows from the country. */
export async function savePlace(_: { ok?: string; error?: string }, form: FormData): Promise<{ ok?: string; error?: string }> {
  const u = await currentUser();
  if (!u) return goTo("/login");
  const get = (k: string) => String(form.get(k) ?? "").trim();
  const name = get("name").slice(0, 40), country = get("country"), language = get("language");
  if (!name) return { error: "What should Mokh call you?" };
  if (!COUNTRIES.includes(country)) return { error: "Pick your country." };
  if (!isLang(language)) return { error: "Pick a language." };
  const inSettings = form.has("currency");
  const picked = form.getAll("accounts").map(String).filter((k) => ACCOUNTS.some((a) => a.key === k));
  const patch = {
    country, language, updatedAt: new Date(), setupAt: new Date(),
    currency: CURRENCIES.includes(get("currency")) ? get("currency") : currencyOf(country),
    timezone: isTz(get("tz")) ? get("tz") : clockFor(country, ""),
    accounts: inSettings ? (picked.length ? picked : ["cash"]) : accountsFor(country),
  };
  const d = await db();
  // The owner signs in with this name, so it can't be the one an extra account uses.
  if (!u.email && (await extraAccounts()).some((a) => a.signIn === name.toLowerCase())) return { error: "Another of your accounts signs in with that name." };
  await d.update(schema.users).set({ name }).where(eq(schema.users.id, u.id));
  await d.insert(schema.settings).values({ userId: u.id, ...patch }).onConflictDoUpdate({ target: schema.settings.userId, set: patch });
  revalidatePath("/", "layout");
  if (inSettings) return { ok: "Saved." };
  return goTo("/talk");
}
