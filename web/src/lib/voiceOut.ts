"use client";
import { BASE } from "./base";
import { forVoice, type Speak, type SpeakLang } from "./speak";

/** Mokh's voice: the device's own voices, one per language. The choice is kept on this device. */
const REGION: Partial<Record<SpeakLang, string[]>> = { ar: ["ar-tn", "ar-dz", "ar-ma", "ar-001", "ar-sa"], fr: ["fr-fr", "fr-ca"], en: ["en-us", "en-gb"], es: ["es-es", "es-mx"], pt: ["pt-br", "pt-pt"] };
const DEFAULT_TAG: Record<SpeakLang, string> = { ar: "ar-SA", fr: "fr-FR", en: "en-US", es: "es-ES", pt: "pt-BR", it: "it-IT", de: "de-DE", nl: "nl-NL", tr: "tr-TR" };
// Apple's joke and robot voices: they answer to the right language but sound broken.
const ODD = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|eddy|flo|fred|good news|grandma|grandpa|hysterical|jester|junior|kathy|organ|ralph|reed|rocko|sandy|shelley|superstar|trinoids|whisper|wobble|zarvox)\b/i;

const tag = (v: SpeechSynthesisVoice) => v.lang.toLowerCase().replace("_", "-");
const has = () => typeof window !== "undefined" && "speechSynthesis" in window;

function score(v: SpeechSynthesisVoice, lang: SpeakLang) {
  const at = (REGION[lang] ?? []).indexOf(tag(v));
  return (ODD.test(v.name) ? -100 : 0) + (/premium|enhanced|natural|siri|neural/i.test(`${v.name} ${v.voiceURI}`) ? 20 : 0) + (at < 0 ? 0 : 10 - at) + (v.default ? 1 : 0);
}
/** Voices for a language, best first. */
export function voicesFor(lang: SpeakLang): SpeechSynthesisVoice[] {
  if (!has()) return [];
  return speechSynthesis.getVoices().filter((v) => tag(v).split("-")[0] === lang).sort((a, b) => score(b, lang) - score(a, lang));
}
const KEY = (lang: SpeakLang) => `mokh-voice-${lang}`;
export const chosenVoice = (lang: SpeakLang) => { try { return localStorage.getItem(KEY(lang)) ?? ""; } catch { return ""; } };
export function chooseVoice(lang: SpeakLang, uri: string) {
  if (uri) localStorage.setItem(KEY(lang), uri);
  else localStorage.removeItem(KEY(lang));
}
/** Some browsers load their voices late: ask early, and hear about it. */
export function onVoices(fn: () => void) {
  if (!has()) return () => {};
  speechSynthesis.getVoices();
  speechSynthesis.addEventListener?.("voiceschanged", fn);
  return () => speechSynthesis.removeEventListener?.("voiceschanged", fn);
}
/** False only when the voices are known and none speaks it. */
export const canSpeak = (lang: SpeakLang) => !has() || !speechSynthesis.getVoices().length || voicesFor(lang).length > 0;

// Hedi plays through Web Audio, not an <audio> element: on iOS 27 those can leave the microphone deaf.
let ctx: AudioContext | null = null;
let turn = 0; // the newest thing to say wins; older ones drop out
let playing: AudioBufferSourceNode | null = null;

/** Call from a tap: iPhone only lets audio play later if it was woken by a finger. */
export function unlockVoice() {
  try {
    ctx ??= new AudioContext();
    if (ctx.state !== "running") void ctx.resume().catch(() => {});
  } catch {
    /* no audio */
  }
}

/** Lets go of the phone's audio while the microphone listens; speakDarija brings it back. */
export function restVoice() {
  if (ctx) void ctx.suspend().catch(() => {});
}

/** Mokh stops talking, whichever voice he is using. */
export function hush() {
  turn++;
  const p = playing;
  playing = null;
  try { p?.stop(); } catch { /* already over */ }
  if (has() && (speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel();
}
export const isTalking = () => !!playing || (has() && (speechSynthesis.speaking || speechSynthesis.pending));

/** Reads Darija with Hedi. True once he starts (or was interrupted); false means use the phone's voice instead. */
export async function speakDarija(text: string, on: { start?: () => void; word?: () => void; end?: () => void } = {}): Promise<boolean> {
  hush();
  const mine = turn;
  try {
    if (!ctx) return false;
    const res = await fetch(`${BASE}/api/speak`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(12_000) });
    if (!res.ok) return mine !== turn;
    const sound = await ctx.decodeAudioData(await res.arrayBuffer());
    if (mine !== turn) return true;
    if (ctx.state !== "running") await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 600))]);
    if (mine !== turn) return true;
    if (ctx.state !== "running") return false; // the phone won't let us play
    const src = ctx.createBufferSource();
    src.buffer = sound;
    src.connect(ctx.destination);
    playing = src;
    on.start?.();
    const mouth = setInterval(() => on.word?.(), 220);
    src.onended = () => {
      clearInterval(mouth);
      if (playing === src) playing = null;
      if (mine === turn) on.end?.();
    };
    src.start();
    return true;
  } catch {
    return mine !== turn;
  }
}

let current: SpeechSynthesisUtterance | null = null; // kept, or some browsers drop it and "end" never comes

export function speak(s: Speak, on: { start?: () => void; word?: () => void; end?: () => void } = {}, volume = 1) {
  if (!has()) return on.end?.();
  hush();
  const list = voicesFor(s.lang);
  const voice = list.find((v) => v.voiceURI === chosenVoice(s.lang)) ?? list[0];
  const u = new SpeechSynthesisUtterance(forVoice(s));
  if (voice) u.voice = voice;
  u.lang = voice?.lang ?? DEFAULT_TAG[s.lang];
  u.pitch = 1.1; // a little young, without bending the accent
  u.rate = s.lang === "ar" ? 0.95 : 1;
  u.volume = volume;
  u.onstart = () => on.start?.();
  u.onboundary = () => on.word?.();
  u.onend = u.onerror = () => { if (current === u) current = null; on.end?.(); };
  current = u;
  speechSynthesis.speak(u);
}
