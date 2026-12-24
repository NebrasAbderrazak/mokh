import "server-only";
import { isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { isOpen } from "./open";

/**
 * On your own copy you can have more accounts for yourself (one for the phone, one for the PC). Each keeps its own
 * data; the AI and the voices are the owner's, set up once. Extra accounts sign in with `email`, the owner by name.
 */
export const MAX_ACCOUNTS = 20;

/** Whose keys this account uses: the owner's on your own copy. Open to everyone: never someone else's. */
export async function keysFrom(userId: string): Promise<string> {
  if (isOpen()) return userId;
  const d = await db();
  const [o] = await d.select({ id: schema.users.id }).from(schema.users).where(isNull(schema.users.email)).orderBy(schema.users.createdAt).limit(1);
  return o?.id ?? userId;
}
export const isOwner = async (userId: string) => !isOpen() && (await keysFrom(userId)) === userId;

/** The owner's extra accounts, by the name they sign in with. */
export async function extraAccounts(): Promise<{ id: string; signIn: string }[]> {
  if (isOpen()) return [];
  const d = await db();
  const rows = await d.select({ id: schema.users.id, email: schema.users.email }).from(schema.users).orderBy(schema.users.createdAt);
  return rows.flatMap((r) => (r.email ? [{ id: r.id, signIn: r.email }] : []));
}
