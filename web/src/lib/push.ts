import "server-only";
import * as webpush from "web-push";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";

let ready = false;
function setup(): boolean {
  if (ready) return true;
  const pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY, subject = process.env.VAPID_SUBJECT;
  if (!pub || !priv || !subject) return false;
  webpush.setVapidDetails(subject, pub, priv);
  ready = true;
  return true;
}

export const pushConfigured = () => setup();

/** Send to every device the user turned notifications on for. Returns how many got it. */
export async function pushToUser(userId: string, payload: { title: string; body: string; url?: string; tag?: string }): Promise<number> {
  if (!setup()) return 0;
  const d = await db();
  const subs = await d.select().from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, userId));
  let sent = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600, urgency: "high" });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      // 404/410: the browser dropped this subscription; forget it.
      if (code === 404 || code === 410) await d.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.id, s.id));
      else console.error("push failed", code ?? (e as Error).message);
    }
  }
  return sent;
}
