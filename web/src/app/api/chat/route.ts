import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { apiUser } from "@/lib/auth";
import { chat, type Stage } from "@/lib/ai/chat";
import { readLine, streamLine, wantsStream, type Voice } from "@/lib/lineStream";
import { aiError, bad } from "../_util";
import { MAX_LINE } from "@/lib/limits";
import { checkBudgets } from "@/lib/budgets";

async function run(userId: string, text: string, onStage?: (s: Stage) => void, voice?: Voice) {
  const res = await chat(userId, text, true, onStage, voice);
  if (res.type === "filed") await checkBudgets(userId).catch(() => {});
  if (res.type === "filed" || res.changed) ["/", "/money", "/reminders", "/memory", "/habits"].forEach((p) => revalidatePath(p));
  return res;
}

export async function POST(req: Request) {
  const u = await apiUser();
  if (!u) return bad("Sign in first.", 401);
  const line = await readLine(req, MAX_LINE);
  if (!line) return bad("Say or type something (up to 20,000 characters).");
  // Current app: streamed progress, once per device id. Older cached pages: plain JSON.
  if (line.id && wantsStream(req)) return streamLine(u.id, line.id, (onStage) => run(u.id, line.text, onStage, line.voice));
  try {
    return NextResponse.json(await run(u.id, line.text, undefined, line.voice));
  } catch (e) {
    return aiError(e);
  }
}

/** Clear chat: deletes the Talk conversation only. Records, reminders and memories stay. */
export async function DELETE() {
  const u = await apiUser();
  if (!u) return bad("Sign in first.", 401);
  const d = await db();
  await d.delete(schema.chatMessages).where(eq(schema.chatMessages.userId, u.id));
  revalidatePath("/talk");
  return NextResponse.json({ ok: true });
}
