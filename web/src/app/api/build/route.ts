import { NextResponse } from "next/server";
import { bad } from "@/app/api/_util";
import { apiUser } from "@/lib/auth";
import { act, ACTS, askFeature, builder, makePass, type Act } from "@/lib/builder";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await apiUser())) return bad("Sign in first.", 401);
  const b = await builder();
  return NextResponse.json(b && { ...b, pass: b.preview?.ready ? makePass("link", 10) : null }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const u = await apiUser();
  if (!u) return bad("Sign in first.", 401);
  const b = (await req.json().catch(() => null)) as { id?: unknown; act?: unknown; ask?: unknown } | null;
  if (typeof b?.ask === "string") {
    if (b.ask.trim().length < 5 || b.ask.length > 1000) return bad("Tell me in one or two sentences what to add.");
    const error = await askFeature(u.id, b.ask.trim());
    return error ? bad(error, 409) : NextResponse.json({ ok: true });
  }
  if (typeof b?.id !== "string" || !/^[0-9a-f-]{8,36}$/.test(b.id) || !ACTS.includes(b.act as Act)) return bad("Something is missing.");
  const error = await act(b.id, b.act as Act);
  return error ? bad(error, 409) : NextResponse.json({ ok: true });
}
