import { BASE } from "@/lib/base";
import "server-only";
import { cookies, headers } from "next/headers";
import { goTo } from "./goto";
import { and, eq, gt, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { newToken, sha256 } from "./crypto";
import type { Place } from "./place";
import { placeCols, toPlace } from "./where";

const COOKIE = "mokh_session";
const DAYS = 30;

/** ready: they answered the setup questions, so place is really theirs. */
export type User = { id: string; name: string; email: string | null; place: Place; ready: boolean };

export async function createSession(userId: string) {
  const token = newToken();
  const d = await db();
  await d.insert(schema.sessions).values({ userId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + DAYS * 864e5) });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: BASE,
    maxAge: DAYS * 86400,
  });
}

export async function currentUser(): Promise<User | null> {
  // A browser can hold more than one cookie with this name (e.g. an old one at path "/"
  // from before the app moved to /app); try each instead of trusting the first.
  // Next's cookie map keeps only one value per name, so read the raw header.
  const raw = (await headers()).get("cookie") ?? "";
  const fromStore = (await cookies()).get(COOKIE)?.value; // the header can be missing in an action's redirect render
  const tokens = [...(fromStore ? [fromStore] : []), ...raw
    .split(";")
    .map((p) => p.trim())
    .filter((p) => p.startsWith(`${COOKIE}=`))
    .map((p) => decodeURIComponent(p.slice(COOKIE.length + 1)))]
    .filter(Boolean)
    .slice(0, 4);
  if (!tokens.length) return null;
  const d = await db();
  const rows = await d
    .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email, ...placeCols })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .leftJoin(schema.settings, eq(schema.settings.userId, schema.users.id))
    .where(and(inArray(schema.sessions.tokenHash, tokens.map(sha256)), gt(schema.sessions.expiresAt, new Date())))
    .limit(1);
  const [r] = rows;
  return r ? { id: r.id, name: r.name, email: r.email, place: toPlace(r), ready: !!r.setupAt } : null;
}

/** For pages: send to login when signed out, and to the setup questions until they are answered. */
export async function requireUser(): Promise<User> {
  const u = await currentUser();
  if (!u) return goTo("/login");
  if (!u.ready) return goTo("/hello");
  return u;
}

/** For JSON routes: same-origin check plus a signed-in user. */
export async function apiUser(): Promise<User | null> {
  const h = await headers();
  const origin = h.get("origin");
  const host = h.get("host");
  if (origin && host && new URL(origin).host !== host) return null;
  return currentUser();
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) {
    const d = await db();
    await d.delete(schema.sessions).where(eq(schema.sessions.tokenHash, sha256(token)));
  }
  jar.delete({ name: COOKIE, path: BASE });
}
