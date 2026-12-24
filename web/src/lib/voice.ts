import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { decrypt } from "./crypto";
import { isOpen } from "./open";
import { keysFrom } from "./owner";

/**
 * Speech-to-text for Talk when the phone's browser can't listen (iPhone home-screen app).
 * The clip goes to Groq's Whisper, comes back as text, and is not stored anywhere.
 * Key: the owner's encrypted one from Settings, or GROQ_API_KEY on the server.
 */
export class VoiceFailed extends Error {}

export async function voiceKey(userId: string): Promise<string | null> {
  if (process.env.MOKH_VOICE === "mock" && process.env.NODE_ENV !== "production") return "mock";
  if (isOpen()) return process.env.GROQ_API_KEY || null;
  const d = await db();
  const [s] = await d.select({ k: schema.settings.voiceKeyEnc }).from(schema.settings).where(eq(schema.settings.userId, await keysFrom(userId))).limit(1);
  return s?.k ? decrypt(s.k) : process.env.GROQ_API_KEY || null;
}

const LANGS = ["ar", "fr", "en", "es", "pt", "it", "de", "nl", "tr"];
const EXT: Record<string, string> = { "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/aac": "m4a", "audio/webm": "webm", "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/wav": "wav" };
export const voiceType = (t: string) => EXT[t.split(";")[0].trim()] ?? null;

export async function transcribe(key: string, audio: Blob, type: string, lang: string): Promise<string> {
  if (key === "mock") return "kahwa 2.8";
  const form = new FormData();
  form.set("file", audio, `voice.${voiceType(type) ?? "webm"}`);
  form.set("model", "whisper-large-v3-turbo");
  form.set("response_format", "json");
  form.set("temperature", "0");
  if (LANGS.includes(lang.slice(0, 2))) form.set("language", lang.slice(0, 2));
  const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}` },
    body: form,
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  if (!res) throw new VoiceFailed("Couldn't reach the voice service. Try again or type it.");
  if (res.status === 401) throw new VoiceFailed("The voice key was refused. Check it in Settings.");
  if (res.status === 429) throw new VoiceFailed("Voice is busy for a minute (free limit). Type it for now.");
  if (!res.ok) throw new VoiceFailed("The voice service failed. Try again or type it.");
  const j = (await res.json().catch(() => null)) as { text?: unknown } | null;
  return typeof j?.text === "string" ? j.text.trim() : "";
}

/** Checks a key with a 1 s silent WAV, so a wrong key shows up when it is saved, not mid-sentence. */
export async function testVoiceKey(key: string) {
  const n = 16000;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, "data"); v.setUint32(40, n * 2, true);
  await transcribe(key, new Blob([buf], { type: "audio/wav" }), "audio/wav", "en-US");
}
