import { allowed, userForKey } from "@/lib/captureKeys";
import { homeLine } from "@/lib/homeLine";
import { classify } from "@/lib/lineStream";

/**
 * For the iPhone Shortcut: POST a line with "Authorization: Bearer mk_…" and get Mokh's reply
 * back as plain text, ready for "Show Result". Body: JSON {"text": "..."} or plain text.
 * A key can only send lines; it can't read data or change settings.
 */
export const dynamic = "force-dynamic";

const say = (text: string, status = 200) => new Response(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  const key = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  const userId = await userForKey(key);
  if (!userId) return say("This key doesn't work. Make a new one in El Mokh > Settings > Faster capture.", 401);
  if (!allowed(key)) return say("Too many lines in a few minutes. Try again shortly.", 429);
  const raw = await req.text().catch(() => "");
  let text = raw;
  try {
    const j = JSON.parse(raw) as { text?: unknown };
    if (j && typeof j === "object") text = typeof j.text === "string" ? j.text : "";
  } catch {
    /* plain text body */
  }
  text = text.trim();
  if (!text || text.length > 500) return say("Say something (up to 500 characters).", 400);
  try {
    const res = await homeLine(userId, text);
    return say(res.reply || "Saved.");
  } catch (e) {
    const err = classify(e);
    return say(err.retry ? `${err.message} Your line was not saved; try again in a moment.` : err.message, err.retry ? 503 : 409);
  }
}
