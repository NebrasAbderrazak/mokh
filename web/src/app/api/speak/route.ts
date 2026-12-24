import { apiUser } from "@/lib/auth";
import { reserve, SpeechFailed, speechAccess, synthesize } from "@/lib/speech";
import { bad } from "../_util";

/** A Darija answer -> Hedi's voice. The phone falls back to its own voice on any error. */
export const dynamic = "force-dynamic";
const MAX = 600; // longer answers stay on the phone's voice, to spare the free allowance
const hits = new Map<string, number[]>();

export async function POST(req: Request) {
  const u = await apiUser();
  if (!u) return bad("Sign in first.", 401);
  const body = (await req.json().catch(() => null)) as { text?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text || text.length > MAX) return bad("Nothing to read, or too long.");
  const access = await speechAccess(u.id);
  if (!access) return bad("No Azure key yet.", 409);
  const now = Date.now();
  const recent = (hits.get(u.id) ?? []).filter((t) => now - t < 10 * 60_000);
  if (recent.length >= 60) return bad("That's a lot of talking. Try again in a few minutes.", 429);
  hits.set(u.id, [...recent, now]);
  if (!(await reserve(u.id, [...text].length))) return bad("This month's free allowance is used up.", 429);
  try {
    const { audio, type } = await synthesize(access, text);
    console.log("speak", JSON.stringify({ chars: text.length, kb: Math.round(audio.byteLength / 1024), ms: Date.now() - now }));
    return new Response(audio, { headers: { "Content-Type": type, "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof SpeechFailed) return bad(e.message, 502);
    console.error("speak route failed", (e as Error).name);
    return bad("Something broke on the server.", 500);
  }
}
