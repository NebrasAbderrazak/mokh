import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { apiUser } from "@/lib/auth";
import { bad } from "../_util";

const Sub = z.object({ endpoint: z.string().url().max(1000), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) });

/** Only the browsers' own push services, so nobody can point our server at an address of their choice. */
function isPushService(url: string): boolean {
  const { protocol, hostname: h, port } = new URL(url);
  return protocol === "https:" && !port && (h === "fcm.googleapis.com" || /\.(push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/.test(h));
}

export async function GET() {
  return NextResponse.json({ publicKey: process.env.VAPID_PUBLIC_KEY ?? null });
}

/** Save this device's push subscription. */
export async function POST(req: Request) {
  const u = await apiUser();
  if (!u) return bad("Sign in first.", 401);
  const p = Sub.safeParse(await req.json().catch(() => null));
  if (!p.success || !isPushService(p.data.endpoint)) return bad("Bad subscription.");
  const d = await db();
  await d.insert(schema.pushSubscriptions)
    .values({ userId: u.id, endpoint: p.data.endpoint, p256dh: p.data.keys.p256dh, auth: p.data.keys.auth })
    .onConflictDoUpdate({ target: schema.pushSubscriptions.endpoint, set: { userId: u.id, p256dh: p.data.keys.p256dh, auth: p.data.keys.auth } });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const u = await apiUser();
  if (!u) return bad("Sign in first.", 401);
  const body = (await req.json().catch(() => null)) as { endpoint?: string } | null;
  if (!body?.endpoint) return bad("No endpoint.");
  const d = await db();
  await d.delete(schema.pushSubscriptions).where(and(eq(schema.pushSubscriptions.userId, u.id), eq(schema.pushSubscriptions.endpoint, body.endpoint)));
  return NextResponse.json({ ok: true });
}
