import "server-only";
import { NextResponse } from "next/server";
import { AiFailed, AiNotConfigured } from "@/lib/ai/provider";

export const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

export function aiError(e: unknown) {
  if (e instanceof AiNotConfigured) return bad(e.message, 409);
  if (e instanceof AiFailed) return bad(e.message, 502);
  console.error("ai route failed", (e as Error).name); // no prompt or data in logs
  return bad("Something broke on the server.", 500);
}

export async function readText(req: Request, max = 1000): Promise<string | null> {
  const body = (await req.json().catch(() => null)) as { text?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  return text && text.length <= max ? text : null;
}
