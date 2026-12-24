import "server-only";
import { and, eq, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { decrypt } from "./crypto";
import { isOpen } from "./open";
import { keysFrom } from "./owner";
import { SPEECH_LIMIT } from "./speak";

/**
 * Mokh's Darija voice: Hedi, a Tunisian voice from Microsoft Azure, chosen by the owner because it has a free
 * monthly allowance. Only Darija answers go there; French and English stay on the phone's own voices.
 * The key is the owner's encrypted one from Settings. Text and audio are never stored or logged.
 */
export class SpeechFailed extends Error {}
const VOICE = "ar-TN-HediNeural";

const mock = () => process.env.MOKH_SPEECH === "mock" && process.env.NODE_ENV !== "production";
export type SpeechAccess = { key: string; region: string };

/** "West Europe", "westeurope" or the endpoint address -> "westeurope". Null if it can't be a region. */
export function cleanRegion(raw: string): string | null {
  const host = raw.trim().toLowerCase().match(/^https?:\/\/([a-z0-9]+)\.(?:api\.cognitive|tts\.speech|stt\.speech)\.microsoft\.com/);
  const r = host ? host[1] : raw.toLowerCase().replace(/\s+/g, "");
  return /^[a-z0-9]{4,30}$/.test(r) ? r : null;
}

export async function speechAccess(userId: string): Promise<SpeechAccess | null> {
  const d = await db();
  const [s] = await d.select({ k: schema.settings.speechKeyEnc, r: schema.settings.speechRegion }).from(schema.settings).where(eq(schema.settings.userId, await keysFrom(userId))).limit(1);
  if (!isOpen() && s?.k && s.r) return { key: decrypt(s.k), region: s.r };
  return mock() ? { key: "mock", region: "mock" } : null;
}

/** Counts the characters before they are sent. False when this month's free allowance is nearly used. */
export async function reserve(userId: string, chars: number): Promise<boolean> {
  const t = schema.settings;
  userId = await keysFrom(userId); // one key, one allowance, whichever account is speaking
  const month = new Date().toISOString().slice(0, 7);
  const d = await db();
  if (mock()) await d.insert(t).values({ userId }).onConflictDoNothing();
  const rows = await d
    .update(t)
    .set({ speechMonth: month, speechChars: sql`case when ${t.speechMonth} = ${month} then ${t.speechChars} else 0 end + ${chars}` })
    .where(and(eq(t.userId, userId), or(sql`${t.speechMonth} is distinct from ${month}`, sql`${t.speechChars} + ${chars} <= ${SPEECH_LIMIT}`)))
    .returning({ n: t.speechChars });
  return rows.length > 0;
}

const xml = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export async function synthesize({ key, region }: SpeechAccess, text: string): Promise<{ audio: ArrayBuffer; type: string }> {
  if (key === "mock" && mock()) return { audio: tone(), type: "audio/wav" };
  const res = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": key,
      "Content-Type": "application/ssml+xml",
      "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
      "User-Agent": "web-app",
    },
    body: `<speak version='1.0' xml:lang='ar-TN'><voice name='${VOICE}'>${xml(text)}</voice></speak>`,
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!res) throw new SpeechFailed("Couldn't reach Microsoft for that region. Check the region, then try again.");
  if (res.ok) {
    const audio = await res.arrayBuffer();
    if (audio.byteLength) return { audio, type: "audio/mpeg" };
  }
  console.log("speak refused", JSON.stringify({ status: res.status })); // the code only
  if (res.status === 401 || res.status === 403) throw new SpeechFailed("Microsoft refused that key. Check that the key and the region come from the same Speech resource.");
  if (res.status === 429) throw new SpeechFailed("Microsoft says it's too much for now: too many requests, or the free allowance is used up.");
  throw new SpeechFailed("Microsoft couldn't read that aloud. Try again in a moment.");
}

/** One soft second, for local tests without a key. */
function tone(): ArrayBuffer {
  const rate = 16000;
  const buf = new ArrayBuffer(44 + rate * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); v.setUint32(4, 36 + rate * 2, true); w(8, "WAVEfmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, "data"); v.setUint32(40, rate * 2, true);
  for (let i = 0; i < rate; i++) v.setInt16(44 + i * 2, Math.sin(i / 8) * 3000, true);
  return buf;
}
