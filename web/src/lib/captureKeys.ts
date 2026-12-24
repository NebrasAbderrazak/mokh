import "server-only";
import crypto from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { sha256 } from "./crypto";

/**
 * Capture keys let an iPhone Shortcut (or any small script) send a line to Mokh without a browser.
 * A key can only send lines, like the Home box: it can't read data or change settings.
 * Only its SHA-256 is stored; the key itself is shown once.
 */
const K = schema.captureKeys;

export async function createKey(userId: string, label: string): Promise<string> {
  const key = "mk_" + crypto.randomBytes(24).toString("base64url");
  const d = await db();
  const live = await d.select({ id: K.id }).from(K).where(and(eq(K.userId, userId), isNull(K.revokedAt)));
  if (live.length >= 5) throw new Error("You already have 5 keys. Remove one first.");
  await d.insert(K).values({ userId, keyHash: sha256(key), label: label.slice(0, 40) || "iPhone Shortcut" });
  return key;
}

export async function keysOf(userId: string) {
  const d = await db();
  const rows = await d.select().from(K).where(and(eq(K.userId, userId), isNull(K.revokedAt))).orderBy(desc(K.createdAt));
  return rows.map((k) => ({ id: k.id, label: k.label, createdAt: k.createdAt.toISOString(), lastUsedAt: k.lastUsedAt?.toISOString() ?? null }));
}

export async function revokeKey(userId: string, id: string) {
  const d = await db();
  await d.update(K).set({ revokedAt: new Date() }).where(and(eq(K.userId, userId), eq(K.id, id)));
}

/** The user a key belongs to, or null. Also records when it was last used. */
export async function userForKey(key: string): Promise<string | null> {
  if (!/^mk_[A-Za-z0-9_-]{20,64}$/.test(key)) return null;
  const d = await db();
  const [row] = await d.select({ id: K.id, userId: K.userId }).from(K).where(and(eq(K.keyHash, sha256(key)), isNull(K.revokedAt))).limit(1);
  if (!row) return null;
  await d.update(K).set({ lastUsedAt: new Date() }).where(eq(K.id, row.id));
  return row.userId;
}

// A small per-key limit so a leaked key can't flood the AI: 20 lines per 10 minutes.
const hits = new Map<string, number[]>();
export function allowed(key: string): boolean {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < 10 * 60_000);
  if (list.length >= 20) return false;
  list.push(now);
  hits.set(key, list);
  return true;
}
