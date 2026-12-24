import "server-only";
import { and, eq, lt } from "drizzle-orm";
import { db, schema } from "@/db";
import { decrypt, encrypt } from "./crypto";
import { AiCant, AiFailed, AiLimit, AiNotConfigured } from "./ai/provider";
import type { Stage } from "./ai/chat";

/** What the screen shows when a line could not be handled. Never a raw error. */
export type LineError = { code: "no_ai" | "ai_down" | "server"; retry: boolean; message: string };

export function classify(e: unknown): LineError {
  if (e instanceof AiNotConfigured) return { code: "no_ai", retry: false, message: "No AI is connected yet. Connect one in Settings and I'll file it." };
  if (e instanceof AiCant) return { code: "ai_down", retry: false, message: e.message };
  if (e instanceof AiLimit) return { code: "ai_down", retry: true, message: e.message };
  if (e instanceof AiFailed) return { code: "ai_down", retry: true, message: "Couldn't reach Mokh's AI." };
  console.error("line failed", (e as Error)?.name); // never the text or the data
  return { code: "server", retry: true, message: "Something went wrong on the server." };
}

/** Said out loud: the text is what the phone thought it heard; alts are its other guesses. */
export type Voice = { alts: string[] };

/** Reads { text, id, voice } from the body. id is made by the device so a retried line is handled once. */
export async function readLine(req: Request, max: number): Promise<{ text: string; id: string | null; voice?: Voice } | null> {
  const body = (await req.json().catch(() => null)) as { text?: unknown; id?: unknown; voice?: { alts?: unknown } } | null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  const id = typeof body?.id === "string" && /^[A-Za-z0-9-]{8,64}$/.test(body.id) ? body.id : null;
  const alts = Array.isArray(body?.voice?.alts) ? body.voice.alts.filter((a): a is string => typeof a === "string" && a.length <= max).slice(0, 4) : [];
  return text && text.length <= max ? { text, id, voice: body?.voice ? { alts } : undefined } : null;
}

export const wantsStream = (req: Request) => (req.headers.get("accept") ?? "").includes("application/x-ndjson");

/**
 * Streams NDJSON: {"stage": ...} lines while Mokh works, then {"done": result} or {"error": LineError}.
 * no-transform keeps the server from gzip-buffering it; X-Accel-Buffering keeps nginx from buffering it.
 */
export function streamLine<T>(userId: string, clientId: string, run: (onStage: (s: Stage) => void) => Promise<T>): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream({
    async start(ctrl) {
      // The phone may be gone (app closed, screen locked). The line is still finished and kept, ready for when it asks again.
      let gone = false;
      const send = (o: unknown) => { if (!gone) try { ctrl.enqueue(enc.encode(JSON.stringify(o) + "\n")); } catch { gone = true; } };
      try {
        send({ stage: "received" });
        send({ done: await once(userId, clientId, () => run(send)) });
      } catch (e) {
        send({ error: classify(e) });
      } finally {
        try { ctrl.close(); } catch {}
      }
    },
  });
  return new Response(body, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" } });
}

const T = schema.clientRequests;

/** Runs `run` at most once per (user, client id) and stores the result, encrypted. */
export async function once<T>(userId: string, clientId: string, run: () => Promise<T>, depth = 0): Promise<T> {
  const d = await db();
  if (Math.random() < 0.05) await d.delete(T).where(lt(T.createdAt, new Date(Date.now() - 7 * 864e5)));
  const [claimed] = await d.insert(T).values({ userId, clientId }).onConflictDoNothing().returning({ id: T.id });
  if (!claimed) {
    // Seen before: hand back the stored result, or wait for the first attempt to finish.
    for (let i = 0; i < 90; i++) {
      const [row] = await d.select({ r: T.resultEnc }).from(T).where(and(eq(T.userId, userId), eq(T.clientId, clientId))).limit(1);
      if (!row) return depth < 2 ? once(userId, clientId, run, depth + 1) : Promise.reject(new AiFailed("busy")); // first attempt failed and let go
      if (row.r) return JSON.parse(decrypt(row.r)) as T;
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new AiFailed("still working");
  }
  try {
    const result = await run();
    await d.update(T).set({ resultEnc: encrypt(JSON.stringify(result)) }).where(eq(T.id, claimed.id));
    return result;
  } catch (e) {
    await d.delete(T).where(eq(T.id, claimed.id));
    throw e;
  }
}
