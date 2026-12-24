import { apiUser } from "@/lib/auth";
import { bad } from "../../_util";

/** How a try with the phone's own speech recognition ended: codes and counts only, never the words. */
export const dynamic = "force-dynamic";
const word = (v: unknown) => (typeof v === "string" ? v.replace(/[^a-z-]/g, "").slice(0, 24) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(600_000, Math.round(v))) : 0);

export async function POST(req: Request) {
  const u = await apiUser();
  if (!u) return bad("Sign in first.", 401);
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b) return bad("Nothing to note.");
  console.log("listen", JSON.stringify({ how: word(b.how), error: word(b.error), chars: num(b.chars), ms: num(b.ms), restarts: num(b.restarts), errorAt: num(b.errorAt), wasSpeaking: b.wasSpeaking === true, iphone: b.iphone === true, cueMs: num(b.cueMs), turn: num(b.turn) }));
  return new Response(null, { status: 204 });
}
