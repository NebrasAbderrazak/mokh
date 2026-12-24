import { NextResponse } from "next/server";
import { apiUser } from "@/lib/auth";
import { transcribe, voiceKey, voiceType, VoiceFailed } from "@/lib/voice";
import { bad } from "../_util";

/** A held-to-talk clip from Talk (multipart: audio, lang) -> { text }. The clip is not stored or logged. */
export const dynamic = "force-dynamic";
const MAX = 900 * 1024; // under nginx's 1 MB; about 60 s of phone audio

export async function POST(req: Request) {
  const u = await apiUser();
  if (!u) return bad("Sign in first.", 401);
  const key = await voiceKey(u.id);
  if (!key) return bad("Voice isn't set up yet. Add a voice key in Settings.", 409);
  const form = await req.formData().catch(() => null);
  const audio = form?.get("audio");
  const lang = String(form?.get("lang") ?? "");
  if (!(audio instanceof Blob) || !audio.size) return bad("No sound came through. Hold the button while you talk.");
  if (!voiceType(audio.type)) return bad("This recording format isn't supported.");
  if (audio.size > MAX) return bad("That was too long. Keep it under a minute.", 413);
  try {
    const text = await transcribe(key, audio, audio.type, lang);
    // Sizes only, never the words: enough to tell a cut-off clip from a bad transcription.
    console.log("voice", JSON.stringify({ type: audio.type.split(";")[0], kb: Math.round(audio.size / 1024), chars: text.length }));
    return NextResponse.json({ text });
  } catch (e) {
    if (e instanceof VoiceFailed) return bad(e.message, 502);
    console.error("voice route failed", (e as Error).name);
    return bad("Something broke on the server.", 500);
  }
}
