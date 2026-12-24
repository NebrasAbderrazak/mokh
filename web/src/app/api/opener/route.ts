import { NextResponse } from "next/server";
import { apiUser } from "@/lib/auth";
import { openerFor, openerShown } from "@/lib/ai/opener";
import { bad } from "../_util";

/**
 * Talk was opened. {} -> { opener } when Mokh has something to say first, or { opener: null }.
 * { shown: id } -> the screen really displayed it, so it joins the conversation.
 */
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const u = await apiUser();
  if (!u) return bad("Sign in first.", 401);
  const body = (await req.json().catch(() => null)) as { shown?: unknown } | null;
  if (typeof body?.shown === "string") {
    if (!/^[0-9a-f-]{36}$/.test(body.shown)) return bad("Unknown message.");
    return NextResponse.json({ ok: await openerShown(u.id, body.shown) });
  }
  try {
    return NextResponse.json({ opener: await openerFor(u.id, "talk") });
  } catch (e) {
    console.error("opener failed", (e as Error).name); // staying quiet is fine
    return NextResponse.json({ opener: null });
  }
}
