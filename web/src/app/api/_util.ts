import "server-only";
import { NextResponse } from "next/server";
import { AiFailed, AiNotConfigured, type AiImage } from "@/lib/ai/provider";

export const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

export function aiError(e: unknown) {
  if (e instanceof AiNotConfigured) return bad(e.message, 409);
  if (e instanceof AiFailed) return bad(e.message, 502);
  console.error("ai route failed", (e as Error).name); // no prompt or data in logs
  return bad("Something broke on the server.", 500);
}

const PHOTOS = new Set(["image/jpeg", "image/png", "image/webp"]);
/** A photo in a request: { media_type, data (base64) }, or the answer that says what is wrong with it. */
export function readPhoto(v: unknown): AiImage | NextResponse {
  const o = v as { media_type?: unknown; data?: unknown } | null | undefined;
  if (typeof o?.media_type !== "string" || !PHOTOS.has(o.media_type) || typeof o.data !== "string" || !o.data || !/^[A-Za-z0-9+/]+=*$/.test(o.data)) return bad("Send a photo (JPEG, PNG or WebP).");
  if (o.data.length > 5 * 1024 * 1024) return bad("That photo is too big. Try again, it will be made smaller.", 413);
  return { media_type: o.media_type as AiImage["media_type"], data: o.data };
}

export async function readText(req: Request, max = 1000): Promise<string | null> {
  const body = (await req.json().catch(() => null)) as { text?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  return text && text.length <= max ? text : null;
}
