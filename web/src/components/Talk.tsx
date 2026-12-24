"use client";
import { BASE } from "@/lib/base";
import type { Card, Point } from "@/lib/cards";
import { MAX_QUESTION } from "@/lib/limits";
import { shrink, type Shot } from "@/lib/shrink";
import { Offers, Points } from "./Offers";
import { GrowBox, TooLong, tooLong } from "@/components/GrowBox";
import { brief, LONG_LINE } from "@/lib/limits";
import { siteOf, unpackLinks, type WebLink } from "@/lib/links";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Mokh, MokhAction, MokhState } from "mokh/Mokh";
import { examplesFor, listenTag } from "@/lib/place";
import { usePlace } from "./PlaceProvider";
import { fmtDay, fmtTime, amountText } from "@/lib/format";
import { IBack, ICamera, IKeyboard, IMic, ISpeaker, IUp } from "./Icons";
import { MokhView, actionFor } from "./MokhView";
import { fixHref, savedLine, type FiledItem } from "./summary";
import { Dots, Reveal } from "./Reveal";
import { enqueue, list, retryNow, sendPhoto, stageText, subscribe } from "@/lib/outbox";
import { chime, feel, restAudio, wakeAudio } from "@/lib/feel";
import { guessSpeak, type Speak, type SpeakLang } from "@/lib/speak";
import { LISTEN_KEY } from "./VoicePicker";
import { canSpeak, hush, isTalking, onVoices, restVoice, speak, speakDarija, unlockVoice } from "@/lib/voiceOut";

export type Said = { id: string; role: "user" | "mokh"; text: string; at: string };
type Used = { id: string; kind: string; title: string; category: string | null; amountMillimes: number | null; occurredAt: string; raw: string; hours: number | null };
type Fact = { id: string; text: string };
type Reply =
  | { type: "answer"; heard?: string; known: boolean; answer: string; speak?: Speak; learned?: Fact[]; reading?: boolean; records: Used[]; memories: { id: string; text: string }[]; totalMillimes: number | null; count: number; changed?: boolean; offer?: "clear_chat" | "build"; feature?: string; links?: WebLink[]; points?: Point[]; cards?: Card[]; unread?: string; document?: boolean }
  | { type: "filed"; heard?: string; filed: { reply: string; speak?: Speak; learned?: Fact[]; items: FiledItem[]; unfiled: boolean } }
  | { type: "error"; error: string; photo?: boolean }
  | { type: "waiting"; message: string; retryAt: number };

type Rec = { start(): void; stop(): void; abort(): void; lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null };

const onIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
// A listen is still open. On iPhone it must end by itself, even after leaving this screen.
const micOpen = { current: false };
/** What Mokh says before he listens on iPhone. */
const CUE: Record<string, string> = { ar: "نعم؟", fr: "Oui ?", en: "Yes?", es: "¿Sí?", pt: "Sim?", it: "Sì?", de: "Ja?", nl: "Ja?", tr: "Efendim?" };
/** After a long silence in a call. */
const STILL: Record<string, string> = { ar: "مازلت معايا؟", fr: "Tu es toujours là ?", en: "Still there?", es: "¿Sigues ahí?", pt: "Ainda está aí?", it: "Ci sei ancora?", de: "Bist du noch da?", nl: "Ben je er nog?", tr: "Hâlâ orada mısın?" };
/** One of the lines above, in the language being listened for, or in French when the device can't say it. */
const line = (from: Record<string, string>, tag: string): Speak => {
  const l = tag.slice(0, 2) as SpeakLang;
  return from[l] && canSpeak(l) ? { lang: l, text: from[l] } : { lang: "fr", text: from.fr };
};
/** Said on its own, it ends the call once Mokh has answered. */
const BYE = /^(ok |yalla |يلا |merci |شكرا )?(bye|bye bye|goodbye|ciao|tchao|au revoir|besslema|bislema|beslama|b'?slema|filaman|بالسلامة|بسلامة|باي|باي باي|تشاو|تصبح على خير)( mokh| المخ| مخ)?[.!؟? ]*$/i;
const once = <A extends unknown[]>(fn: (...a: A) => void) => { let done = false; return (...a: A) => { if (!done) { done = true; fn(...a); } }; };

/** The same words as the recognizer's 2nd, 3rd... choices, whole sentences, without repeats. */
function otherGuesses(results: ArrayLike<ArrayLike<{ transcript: string }>>): string[] {
  const line = (n: number) => Array.from(results, (r) => (r[n] ?? r[0]).transcript).join("").trim();
  return [...new Set([1, 2, 3].map(line))].filter((g) => g && g !== line(0));
}

/** Mokh spoke first and nobody has answered yet: that line gets the big card instead of a small bubble. */
const srcOf = (s: Shot) => `data:${s.media_type};base64,${s.data}`;
const asReply = (answer: string): Reply => ({ type: "answer", known: true, answer, records: [], memories: [], totalMillimes: null, count: 0 });
const waitingLine = (h: Said[]) => (h.at(-1)?.role === "mokh" && h.at(-2)?.role !== "user" ? h.at(-1)! : null);

type Landed = Exclude<Reply, { type: "error" } | { type: "waiting" }>;
const replyText = (r: Reply) => (r.type === "error" ? r.error : r.type === "waiting" ? r.message : r.type === "filed" ? r.filed.reply : r.answer);

export function Talk({ connected, voice, hedi, open, history }: { connected: boolean; voice: boolean; hedi: boolean; open: boolean; history: Said[] }) {
  const p = usePlace(), ex = examplesFor(p);
  const router = useRouter();
  const mokh = useRef<Mokh | null>(null);
  const heard = useRef("");
  const guesses = useRef<string[]>([]); // the recognizer's other versions, so Mokh can work out mixed Darija
  const native = useRef<{ discard(): void } | null>(null); // drops the listen that is open now
  const said = useRef(0); // the newest answer read aloud; older ones no longer hand over the turn
  const unheard = useRef<{ text: string; speak: Speak } | null>(null); // Mokh's own first line, not read aloud yet
  const [canListen, setCanListen] = useState(false);
  // "native": the browser listens itself. "record": we record and the server turns it into text (works on iPhone).
  const [mode, setMode] = useState<"native" | "iphone" | "record" | null>(null);
  const recorder = useRef<{ mr: MediaRecorder; stream: MediaStream; started: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const wantStop = useRef(false);
  const [hint, setHint] = useState("");
  // iPhone: a long press would select the page and show the blue highlight. A non-passive touchstart
  // that cancels the default stops that; pointer events still arrive, so hold-to-talk keeps working.
  const holdOnly = useCallback((el: HTMLButtonElement | null) => {
    if (!el) return;
    const stop = (e: TouchEvent) => e.preventDefault();
    el.addEventListener("touchstart", stop, { passive: false });
    return () => el.removeEventListener("touchstart", stop);
  }, []);
  const [typing, setTyping] = useState(false);
  const [lang, setLang] = useState(listenTag(p));
  const [muted, setMuted] = useState(false);
  const quiet = useRef(false); // Mute as it is now: answers arrive in a listener made when the screen opened
  useEffect(() => { quiet.current = muted; }, [muted]);
  useEffect(() => onVoices(() => {}), []); // load the voices before the first answer
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<{ stage?: string; records?: number }>({});
  const pendingId = useRef<string | null>(null);
  const [, tick] = useState(0);
  const [asked, setAsked] = useState<{ text: string; voice: boolean; photo?: string } | null>(null);
  // A photo about to be sent, and the last one sent, kept here only so it can be tried again.
  const [shot, setShot] = useState<Shot | null>(null);
  const sentShot = useRef<{ id: string; text: string; shot: Shot; voice: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [reply, setReply] = useState<Reply | null>(() => { const w = waitingLine(history); return w && asReply(w.text); });
  const [text, setText] = useState("");
  const [showAll, setShowAll] = useState(false);
  // Earlier messages: the saved conversation, plus exchanges from this visit once a new one starts.
  const [past, setPast] = useState<Said[]>(() => (waitingLine(history) ? history.slice(0, -1) : history));
  const began = useRef(false); // the user wrote or talked first on this visit: Mokh lets them
  const bottom = useRef<HTMLDivElement | null>(null);
  // The bar at the bottom changes height (keyboard box, language chips); keep the answer clear of it.
  const bar = useRef<HTMLDivElement | null>(null);
  const [barH, setBarH] = useState(190);
  useEffect(() => {
    if (!bar.current) return;
    const ro = new ResizeObserver(([e]) => setBarH(Math.ceil(e.target.getBoundingClientRect().height)));
    ro.observe(bar.current);
    return () => ro.disconnect();
  }, []);
  const toBottom = () => bottom.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  const [act, setAct] = useState<{ name: MokhAction; n: number } | null>(null);
  const [mood, setMood] = useState<MokhState>("idle");
  const play = (name: MokhAction) => setAct((a) => ({ name, n: (a?.n ?? 0) + 1 }));

  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
    setTyping(localStorage.getItem("mokh-typing") !== "0");
    const canNative = !!(w.SpeechRecognition || w.webkitSpeechRecognition);
    const canRec = voice && typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
    setMode(canRec ? "record" : canNative ? (onIphone() ? "iphone" : "native") : null);
    setCanListen(canRec || canNative);
    if (!canRec && !canNative) setTyping(true);
    if (history.length) bottom.current?.scrollIntoView({ block: "end" });
    if (waitingLine(history)) setTimeout(() => { if (!began.current) toBottom(); }, 1500);
    setLang((!open && localStorage.getItem(LISTEN_KEY)) || listenTag(p));
    setMuted(localStorage.getItem("mokh-muted") === "1");
    return () => {
      native.current?.discard();
      hush();
      dropRecorder();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Mokh may have something to say first. He never talks over someone who already started.
  useEffect(() => {
    if (!connected || list().some((i) => i.route === "chat")) return;
    let gone = false;
    const post = (body: object) => fetch(`${BASE}/api/opener`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    void post({}).then((j: { opener?: { id: string; text: string; speak: Speak } | null } | null) => {
      const o = j?.opener;
      if (!o || gone || began.current || document.hidden) return; // kept for next time
      setReply(asReply(o.text));
      unheard.current = { text: o.text, speak: o.speak };
      play("hello");
      setTimeout(toBottom, 50);
      setTimeout(toBottom, 1500); // again once the line has finished appearing
      void post({ shown: o.id });
    });
    return () => { gone = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Lines go through the outbox: progress while Mokh works, kept and retried if he can't be reached.
  useEffect(() => {
    // A message still waiting from an earlier visit shows here again.
    const left = list().filter((i) => i.route === "chat").at(-1);
    if (left) {
      pendingId.current = left.id;
      setAsked({ text: left.text, voice: false });
      if (left.blocked) setReply({ type: "error", error: left.blocked });
      else if (left.tries) setReply({ type: "waiting", message: "Couldn't reach Mokh.", retryAt: left.nextAt });
      else setBusy(true);
    }
    const clock = setInterval(() => tick((n) => n + 1), 1000);
    const off = subscribe((e) => {
      if (e.id !== pendingId.current) return;
      if (e.type === "stage") {
        setStage({ stage: e.stage, records: e.records });
        setReply((r) => (r?.type === "waiting" ? null : r));
        setBusy(true);
        setMood("thinking");
      } else if (e.type === "waiting") {
        setReply((r) => { if (r?.type !== "waiting") chime("error"); return { type: "waiting", message: e.message, retryAt: e.retryAt }; });
        setBusy(false);
        now.current.endCall("offline");
        setMood("sad");
        setTimeout(() => setMood("idle"), 2000);
      } else if (e.type === "blocked") {
        pendingId.current = null;
        setReply({ type: "error", error: e.message });
        setBusy(false);
        now.current.endCall("error");
        setMood("idle");
        play("dontKnow");
      } else if (e.type === "done") {
        now.current.landed(e.data as Landed);
      }
    });
    return () => {
      clearInterval(clock);
      off();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Mokh's answer to the line, or the photo, that was being handled. */
  function landed(data: Landed) {
    pendingId.current = null;
    chime(data.type === "filed" ? "filed" : "tap");
    setReply(data);
    if (data.heard && call.current && data.heard.length <= 30 && BYE.test(data.heard)) call.current.bye = true;
    if (data.heard) setAsked({ text: data.heard, voice: true }); // what Mokh understood, not what the phone wrote
    setBusy(false);
    setMood("idle");
    if (data.type === "filed") {
      play(data.filed.unfiled ? "dontKnow" : actionFor(data.filed.items[0]?.kind));
      now.current.say(data.filed.reply, data.filed.speak, (p) => now.current.nextTurn(p));
      router.refresh();
    } else {
      play(data.known ? (data.records.length || data.memories.length ? "nod" : "hello") : "dontKnow");
      now.current.say(data.answer, data.speak, (p) => now.current.nextTurn(p));
      if (data.changed) router.refresh();
    }
    // A long card is read from its first line; a short answer is brought up whole.
    const show = data.type === "answer" && data.points?.length ? () => document.querySelector("[data-reply]")?.scrollIntoView({ block: "start", behavior: "smooth" }) : toBottom;
    setTimeout(show, 50);
    setTimeout(show, 1500); // again once the answer has finished appearing
  }

  /**
   * Reads an answer aloud in the answer's own language, whatever language Mokh is listening for.
   * after(phoneSpokeLast) runs once when he is done, even if the voice fails or never says it ended.
   */
  function say(line: string, s: Speak | undefined, after: (phoneSpokeLast: boolean) => void = () => {}) {
    const mine = ++said.current;
    let phone = false;
    const done = once((p: boolean) => { clearTimeout(stuck); if (mine === said.current) after(p); });
    const stuck = setTimeout(() => { if (mine !== said.current) return; hush(); setMood("idle"); done(false); }, 15_000 + line.length * 110);
    if (quiet.current) return done(false);
    const best = s && canSpeak(s.lang) ? s : guessSpeak(line);
    const on = { start: () => setMood("talking"), word: () => mokh.current?.speakPulse(), end: () => { setMood("idle"); done(phone); } };
    const byPhone = () => { phone = true; speak(best, on); };
    if (!hedi || s?.lang !== "ar" || s.text.length > 600) return byPhone();
    // Hedi reads Darija; if he can't, the phone's own voice does.
    void speakDarija(s.text, on).then((ok) => { if (!ok && !quiet.current && mine === said.current) byPhone(); });
  }

  function ask(line: string, voice: boolean, alts: string[] = []) {
    const q = line.trim();
    if ((!q && !shot) || busy) return;
    began.current = true;
    unheard.current = null;
    setNotice("");
    if (!voice) { native.current?.discard(); said.current++; hush(); } // typed in the middle of a call: this is the turn
    if (reply && reply.type !== "waiting" && (asked || reply.type === "answer")) {
      const at = new Date().toISOString();
      setPast((p) => [...p, ...(asked ? [{ id: `u${p.length}`, role: "user" as const, text: asked.photo ? `📷 ${asked.text || "Photo"}` : asked.text, at }] : []), { id: `m${p.length}`, role: "mokh", text: replyText(reply), at }]);
    }
    setAsked({ text: q, voice, photo: shot ? srcOf(shot) : undefined });
    setReply(null);
    setShowAll(false);
    setStage({});
    setBusy(true);
    setMood("thinking");
    wakeAudio();
    if (hedi) unlockVoice();
    feel("sent");
    if (shot) {
      sentShot.current = { id: crypto.randomUUID(), text: q.slice(0, MAX_QUESTION), shot, voice };
      setShot(null);
      void lookNow();
    } else pendingId.current = enqueue("chat", q, voice ? { alts } : undefined);
    setTimeout(() => bottom.current?.scrollIntoView({ block: "end", behavior: "smooth" }), 50);
  }

  /** Sends the photo. If it fails he says so, and the same photo can go again with one tap. */
  async function lookNow() {
    const s = sentShot.current;
    if (!s) return;
    pendingId.current = s.id;
    setReply(null);
    setStage({ stage: "photo" });
    setBusy(true);
    setMood("thinking");
    mokh.current?.lookAt(0.55, 1); // up at the photo
    const r = await sendPhoto(s.id, s.text, s.shot, (st) => { if (pendingId.current !== s.id) return; setStage(st); if (st.stage === "photo_thinking") mokh.current?.lookAt(0, 0); });
    mokh.current?.lookAt(0, 0);
    if (pendingId.current !== s.id) return;
    if (r.ok) {
      sentShot.current = null;
      return now.current.landed(r.data as Landed);
    }
    pendingId.current = null;
    chime("error");
    setReply({ type: "error", error: r.message, photo: r.retry });
    setBusy(false);
    now.current.endCall("error");
    setMood("idle");
    play("dontKnow");
  }
  async function pickPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      setShot(await shrink(file, 2000)); // small print has to stay readable
      setNotice("");
      setTyping(true);
      play("nod");
    } catch {
      setNotice("I couldn't open that image. Try another photo.");
    }
  }

  // Deletes the Talk conversation only (records stay), after the user confirms.
  async function clearChat() {
    if (!confirm("Clear the whole conversation with Mokh? Your records, reminders and memories stay.")) return;
    const res = await fetch(`${BASE}/api/chat`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return alert("Couldn't clear it right now. Try again in a moment.");
    setPast([]);
    setAsked(null);
    setReply(null);
    play("nod");
  }

  function dropRecorder() {
    const r = recorder.current;
    if (!r) return;
    clearTimeout(r.timer);
    r.stream.getTracks().forEach((t) => t.stop());
    recorder.current = null;
  }

  async function startRecording() {
    wantStop.current = false;
    hush();
    setListening(true);
    setMood("listening");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      setListening(false);
      setMood("idle");
      setReply({ type: "error", error: "El Mokh can't use the microphone. Allow it for this app in your phone's settings, or type instead." });
      return;
    }
    const type = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"].find((t) => MediaRecorder.isTypeSupported?.(t));
    const mr = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 64000 } : undefined);
    const chunks: Blob[] = [];
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    mr.onstop = () => {
      const took = Date.now() - (recorder.current?.started ?? Date.now());
      dropRecorder();
      setListening(false);
      const blob = new Blob(chunks, { type: mr.mimeType || type || "audio/webm" });
      if (took < 500 || !blob.size) {
        setMood("idle");
        setHint("hold the button while you talk");
        setTimeout(() => setHint(""), 1800);
        return;
      }
      void sendClip(blob);
    };
    recorder.current = { mr, stream, started: Date.now(), timer: setTimeout(() => mr.state === "recording" && mr.stop(), 55_000) };
    mr.start();
    if (wantStop.current) mr.stop(); // let go before the microphone was ready
  }

  async function sendClip(blob: Blob) {
    setMood("thinking");
    setHint("writing down what you said…");
    const form = new FormData();
    form.set("audio", blob, "voice");
    form.set("lang", lang);
    const res = await fetch(`${BASE}/api/voice`, { method: "POST", body: form }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { text?: string; error?: string } | null;
    setHint("");
    setMood("idle");
    if (!res?.ok || !j) return setReply({ type: "error", error: j?.error || "Couldn't reach El Mokh. Check your connection and try again." });
    if (!j.text) return setReply({ type: "error", error: "I didn't catch anything. Try again a bit closer to the phone." });
    void ask(j.text, true);
  }

  // ---------- The call: tap once, then just talk. Listen -> think -> answer aloud -> listen again ----------
  // Handlers made when the screen opened run many turns later, so they reach today's functions through `now`.
  const call = useRef<{ turn: number; silent: number; bye: boolean; lock?: { release(): Promise<void> } } | null>(null);
  const [live, setLive] = useState(false);
  const [notice, setNotice] = useState("");

  const trace = (o: object) => void fetch(`${BASE}/api/voice/trace`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ iphone: mode === "iphone", turn: call.current?.turn ?? 0, ...o }) }).catch(() => {});

  /** Must run inside the tap: iPhone only lets a page speak and play sound after a finger woke it. */
  function startCall() {
    if (call.current || busy) return;
    if (micOpen.current) return flash("the mic is still closing, try again in a few seconds");
    unlockVoice();
    setNotice("");
    call.current = { turn: 0, silent: 0, bye: false };
    setLive(true);
    const mine = call.current;
    (navigator as unknown as { wakeLock?: { request(t: "screen"): Promise<{ release(): Promise<void> }> } }).wakeLock
      ?.request("screen").then((l) => { if (call.current === mine) mine.lock = l; else void l.release(); }).catch(() => {});
    // He spoke first and it hasn't been heard yet: that line opens the call instead of "Naam?".
    const line = unheard.current;
    unheard.current = null;
    if (!line || muted) return listenOnce(muted ? 0.2 : 1);
    const open = once(() => { if (call.current === mine) say(line.text, line.speak, (p) => now.current.nextTurn(p)); });
    speak(cue(), { end: open }, 0.15);
    setTimeout(open, 3000);
  }

  function endCall(why: string) {
    const c = call.current;
    if (!c) return;
    trace({ how: `end-${why}` });
    call.current = null;
    setLive(false);
    void c.lock?.release().catch(() => {});
    native.current?.discard();
    hush();
    setHint("");
    setMood("idle");
  }

  /** Mokh has finished his answer: his turn is over, the user's begins. */
  function nextTurn(phoneSpokeLast = false) {
    const c = call.current;
    if (!c) return;
    if (c.bye) return endCall("bye");
    if (micOpen.current) return void setTimeout(() => { if (call.current === c) now.current.nextTurn(); }, 500); // a dropped listen is still closing
    now.current.listenOnce(phoneSpokeLast ? 0 : muted ? 0.2 : 0.15);
  }

  const cue = (): Speak => (lang === "ar-TN" && !canSpeak("ar") ? { lang: "fr", text: "Naam ?" } : line(CUE, lang));
  const flash = (t: string) => { setHint(t); setTimeout(() => setHint((h) => (h === t ? "" : h)), 2500); };

  /**
   * One listen. iPhone (iOS 27, WebKit bug 321436): once a listen is cut with stop() or abort(), every later
   * one is deaf until the app is closed. What works: the phone's own voice speaks, the listen starts right
   * after it ends, continuous = false, and the phone ends the listen itself when the user goes quiet.
   * cueVolume 0 means the phone's voice has only just finished, so no cue is needed.
   */
  function listenOnce(cueVolume: number, words: Speak = cue()) {
    const c = call.current;
    if (!c) return;
    const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
    const R = (w.SpeechRecognition || w.webkitSpeechRecognition)!;
    const from = Date.now();
    c.turn++;
    let started = 0;
    let over = false;
    let error = "";
    let quietFor: ReturnType<typeof setTimeout> | undefined;
    heard.current = "";
    guesses.current = [];

    const finish = (how: "ended" | "deaf" | "discard") => {
      if (over) return;
      over = true;
      if (how !== "discard") clearTimeout(quietFor); // a discarded listen keeps its time limit
      native.current = null;
      setListening(false);
      setText("");
      setHint("");
      if (how === "discard") return;
      const said = heard.current.trim();
      trace({ how, error, chars: said.length, ms: Date.now() - from, cueMs: started ? started - from : 0 });
      if (said) {
        c.silent = 0;
        c.bye = BYE.test(said) && said.length <= 30;
        return now.current.ask(said, true, guesses.current);
      }
      setMood("idle");
      const broken = ["not-allowed", "service-not-allowed", "language-not-supported", "network", "audio-capture", "start-failed"].includes(error);
      if (!broken && how !== "deaf" && ++c.silent < 3) {
        // Thinking is fine. The second time he asks out loud if they are still there.
        return c.silent === 2 ? now.current.listenOnce(muted ? 0.2 : 1, line(STILL, lang)) : now.current.listenOnce(muted ? 0.2 : 0.15);
      }
      endCall(broken ? "error" : how === "deaf" ? "deaf" : "silent");
      setNotice(
        error === "not-allowed" || error === "service-not-allowed" ? "El Mokh can't use the microphone. Allow it in your phone's settings, or type instead."
        : error === "language-not-supported" ? "This device can't listen in that language. Pick another one in Settings."
        : broken ? "This device's speech recognition isn't working right now. Type instead, or use the 🎤 on your keyboard."
        : how === "deaf" ? "I stopped hearing you. Tap the mic to go on. If I still can't hear you, close the app fully and reopen it (a known iPhone bug)."
        : "I'm still here. Tap the mic when you want to go on.",
      );
    };

    const listen = () => {
      if (started || over) return;
      started = Date.now();
      const r = new R();
      r.lang = lang;
      r.interimResults = true;
      r.continuous = false;
      r.maxAlternatives = 4;
      // Nothing at all for this long means a deaf listen, which never ends by itself: cutting it loses nothing.
      const deaf = (ms: number) => {
        clearTimeout(quietFor);
        quietFor = setTimeout(() => { r.onend = r.onerror = null; try { r.abort(); } catch { /* gone */ } micOpen.current = false; finish(heard.current.trim() ? "ended" : "deaf"); }, ms);
      };
      r.onresult = (e) => {
        let t = "";
        for (let k = 0; k < e.results.length; k++) t += e.results[k][0].transcript;
        if (over) return;
        heard.current = t;
        guesses.current = otherGuesses(e.results);
        setText(t);
        deaf(20_000);
      };
      r.onerror = (e) => { error = e.error; };
      r.onend = () => { clearTimeout(quietFor); micOpen.current = false; finish("ended"); };
      micOpen.current = true;
      setHint("listening, just talk");
      setMood("listening");
      setListening(true);
      deaf(20_000);
      restAudio();
      restVoice();
      try {
        r.start();
      } catch {
        error = "start-failed";
        r.onend?.();
      }
    };

    native.current = { discard: () => finish("discard") }; // the listen stays open, unheard, until the phone ends it
    if (!cueVolume || !("speechSynthesis" in window)) return listen();
    setHint("one second…");
    speak(words, { start: () => { if (cueVolume === 1) setMood("talking"); }, end: listen }, cueVolume);
    setTimeout(listen, 3000); // the voice queue can get stuck and never say it ended
  }
  const now = useRef({ ask, say, nextTurn, listenOnce, endCall, landed });
  now.current = { ask, say, nextTurn, listenOnce, endCall, landed };
  // Leaving the app or the screen hangs up.
  useEffect(() => {
    const away = () => { if (document.hidden) now.current.endCall("away"); };
    document.addEventListener("visibilitychange", away);
    return () => { document.removeEventListener("visibilitychange", away); now.current.endCall("away"); };
  }, []);

  // ---------- The mic button ----------
  // With a voice key the app records: hold to talk, or tap to start and tap again to send. Otherwise a tap starts a call.
  const downAt = useRef(0);
  const [latched, setLatched] = useState(false);
  const latchedRef = useRef(false);
  const setLatch = (v: boolean) => { latchedRef.current = v; setLatched(v); };
  useEffect(() => {
    if (!listening && latchedRef.current) { latchedRef.current = false; setLatched(false); setHint(""); }
  }, [listening]);
  function press() {
    began.current = true;
    if (hedi) unlockVoice();
    if (mode === "record") {
      if (latchedRef.current) {
        downAt.current = 0;
        setLatch(false);
        return stopRecording();
      }
      if (!busy && !listening) void startRecording();
    }
    downAt.current = Date.now(); // a call starts on the lift
  }
  // iPhone cancels the held touch the moment the microphone switches on; that is NOT the user letting go.
  function cancelled() {
    if (!downAt.current || mode !== "record") return;
    setLatch(true);
    setHint("listening… let go or tap the mic to send");
  }
  function release(e: { type: string; pointerType?: string }) {
    if (!downAt.current) return;
    if (mode !== "record") {
      if (mode === "iphone" && e.type !== "touchend" && e.pointerType !== "mouse") return; // the lift that counts as a tap on iPhone
      downAt.current = 0;
      return tapMic();
    }
    const held = Date.now() - downAt.current;
    downAt.current = 0;
    if (held < 400) {
      setLatch(true);
      setHint("listening… tap the mic again to send");
      return;
    }
    stopRecording();
  }
  function tapMic() {
    if (!canListen) return;
    if (!call.current) return startCall();
    if (listening) return flash("just talk, I answer when you go quiet");
    if (busy || !isTalking()) return;
    // Cutting in while he talks: he stops and listens.
    unlockVoice();
    said.current++;
    hush();
    call.current.bye = false;
    listenOnce(muted ? 0.2 : 0.6);
  }
  const stopRecording = () => {
    setHint("");
    wantStop.current = true;
    const mr = recorder.current?.mr;
    if (mr?.state === "recording") mr.stop();
  };

  function toggleMute() {
    const m = !muted;
    setMuted(m);
    quiet.current = m;
    localStorage.setItem("mokh-muted", m ? "1" : "0");
    if (m && !listening) {
      const talking = isTalking();
      said.current++;
      hush();
      setMood("idle");
      if (talking && !busy) nextTurn(); // in a call the talking goes on, silently on his side
    }
  }

  const inCall = listening ? "listening, just talk" : mood === "talking" ? "talking, tap the mic to cut in" : "in a call";
  const status = hint ? hint : listening && !live ? "listening…" : busy ? <>{stageText(stage.stage, stage.records).split(". ").at(-1)!.toLowerCase()}<Dots /></> : reply?.type === "waiting" ? "waiting to reach the AI" : live ? inCall : "answering from your data";

  return (
    <main
      style={{
        minHeight: "100dvh", position: "relative", paddingBottom: barH + 12,
        backgroundColor: "#111111",
        backgroundImage: "linear-gradient(rgba(255,255,255,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.04) 1px, transparent 1px)",
        backgroundSize: "24px 24px",
      }}
    >
      {/* Always on screen: the chat opens at its newest line, far below the top of the page. */}
      <div className="talktop">
        <header className="top">
          <Link href="/" className="round" aria-label="Back"><IBack /></Link>
          <div style={{ textAlign: "center" }}>
            <div style={{ fontFamily: "var(--head)", fontWeight: 600, fontSize: 17 }}>Mokh</div>
            <div style={{ fontSize: 12, color: "var(--lime)" }} aria-live="polite">{status}</div>
          </div>
          <button className="round" aria-label={typing ? "Hide keyboard" : "Type instead"} aria-pressed={typing} onClick={() => setTyping((t) => { localStorage.setItem("mokh-typing", t ? "0" : "1"); return !t; })}><IKeyboard /></button>
        </header>
      </div>
      <div style={{ maxWidth: 720, margin: "0 auto", padding: "0 12px" }}>

        {!connected && open && <p className="empty" style={{ marginTop: 6 }}>Mokh isn&apos;t available right now. Try again in a few minutes.</p>}
        {!connected && !open && (
          <p className="empty" style={{ marginTop: 6 }}>No AI connected yet. <Link href="/settings" style={{ color: "var(--lime)" }}>Connect one in Settings</Link> and I can answer from your data.</p>
        )}

        {(past.length > 0 || reply?.type === "answer" || (asked && reply)) && (
          <div style={{ display: "flex", justifyContent: "center", marginTop: 4 }}>
            <button type="button" onClick={clearChat} style={{ background: "none", border: 0, color: "var(--mute)", fontSize: 12, padding: "6px 10px", textDecoration: "underline" }}>Clear chat</button>
            <Link href="/memory" style={{ color: "var(--mute)", fontSize: 12, padding: "6px 10px", textDecoration: "underline" }}>What Mokh knows</Link>
          </div>
        )}

        {past.length > 0 && (
          <div aria-label="Earlier messages" style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 6 }}>
            {past.map((m, i) => {
              const day = fmtDay(m.at, p);
              const newDay = i === 0 || fmtDay(past[i - 1].at, p) !== day;
              return (
                <div key={m.id} style={{ display: "contents" }}>
                  {newDay && <div style={{ textAlign: "center", fontSize: 11, color: "var(--mute)", margin: "6px 0 2px" }}>{day}</div>}
                  <div
                    style={{
                      alignSelf: m.role === "user" ? "flex-end" : "flex-start",
                      maxWidth: "82%",
                      background: m.role === "user" ? "#262626" : "#1b1b1b",
                      border: m.role === "user" ? "0" : "1px solid #2c2c2c",
                      borderRadius: m.role === "user" ? "18px 18px 6px 18px" : "18px 18px 18px 6px",
                      padding: "9px 13px",
                      fontSize: 14,
                      lineHeight: 1.4,
                      overflowWrap: "anywhere",
                      color: m.role === "user" ? "var(--ink)" : "#d8d8d8",
                    }}
                  >
                    {m.role === "user" ? <Folded text={m.text} /> : <Past full={m.text} />}
                    <div style={{ fontSize: 10.5, color: "var(--mute)", marginTop: 3 }}>{m.role === "user" ? "You" : "Mokh"} · {fmtTime(m.at, p)}</div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {asked && (
          <div style={{ margin: "10px 4px 0 60px", background: "#262626", borderRadius: "20px 20px 6px 20px", padding: "12px 16px", fontSize: 15, lineHeight: 1.35, overflowWrap: "anywhere" }}>
            {asked.photo && <img src={asked.photo} alt="The photo you sent" onLoad={toBottom} style={{ display: "block", maxWidth: "100%", maxHeight: 210, borderRadius: 14, marginBottom: asked.text ? 9 : 2 }} />}
            <Folded text={asked.text} />
            <div style={{ fontSize: 11, color: "var(--mute)", marginTop: 4 }}>You · {asked.photo ? "photo, not kept" : asked.voice ? "voice" : "typed"}</div>
          </div>
        )}

        <div style={{ position: "relative", height: asked ? 200 : past.length ? 220 : 300, marginTop: 4, transition: "height .3s" }}>
          <div style={{ position: "absolute", left: "50%", top: "50%", width: 170, height: 170, transform: "translate(-50%,-40%)", borderRadius: "50%", background: "radial-gradient(closest-side, rgba(205,245,100,0.22), rgba(205,245,100,0))" }} />
          <MokhView state={listening || (text.trim() && !busy && mood === "idle") ? "listening" : busy ? "thinking" : mood} action={act} background="#111111" onReady={(m) => (mokh.current = m)} style={{ position: "absolute", inset: 0 }} label="Mokh. Tap him to say hi." />
        </div>

        {asked && (busy || reply?.type === "waiting") && (
          <div style={{ textAlign: "center", fontSize: 13, color: "var(--lime)", marginTop: 6, position: "relative" }} aria-hidden="true">
            {busy ? <>{stageText(stage.stage, stage.records)}<Dots /></> : "Waiting to reach the AI"}
          </div>
        )}

        {!asked && !past.length && !reply && (
          <p style={{ textAlign: "center", color: "var(--mute)", fontSize: 14, margin: "0 20px", lineHeight: 1.45 }}>
            {p.lang === "darija" ? "Ask “9adeh srafet 3al kahwa had chhar?”, or tell me something to file: “fakarni ghodwa 9 nkhallas internet”." : `Tell me something to keep: “${ex.coffee}”, “${ex.remind}”. Or ask: “${ex.ask}”`}
          </p>
        )}

        {notice && <p className="empty" role="status" style={{ margin: "0 0 10px" }}>{notice}</p>}
        {reply && <ReplyCard reply={reply} showAll={showAll} onShowAll={() => setShowAll(true)} onClear={clearChat} onAgain={() => void lookNow()} onSaved={(k) => { play(actionFor(k)); router.refresh(); }} />}
        <div ref={bottom} style={{ scrollMarginBottom: barH + 12 }} />
      </div>

      <div ref={bar} className="talkbar" style={{ position: "fixed", left: 0, right: 0, bottom: 0, padding: "12px 16px calc(18px + var(--sab, env(safe-area-inset-bottom)))", background: "linear-gradient(rgba(17,17,17,0), #111 30%)" }}>
        <div style={{ maxWidth: 696, margin: "0 auto", display: "flex", flexDirection: "column", gap: 12 }}>
          {shot && (
            <div style={{ display: "flex", alignItems: "center", gap: 12, background: "#1f1f1f", borderRadius: 18, padding: 8 }}>
              <img src={srcOf(shot)} alt="Photo to send" style={{ width: 56, height: 56, objectFit: "cover", borderRadius: 12, flex: "none" }} />
              <div style={{ fontSize: 13, lineHeight: 1.35, color: "var(--mute)", flex: 1 }}>Ask about it, or just send it.</div>
              <button type="button" className="round" aria-label="Remove the photo" onClick={() => setShot(null)}>✕</button>
            </div>
          )}
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={pickPhoto} />
          {typing && <TooLong text={text} />}
          {typing && (
            <form onSubmit={(e) => { e.preventDefault(); if (busy || tooLong(text)) return; const t = text; setText(""); void ask(t, false); }} className="capture" style={{ background: "#1f1f1f" }}>
              <label htmlFor="ask" className="sr">Ask Mokh</label>
              <GrowBox id="ask" value={text} onChange={setText} placeholder={shot ? "What do you want to know?" : "Ask or tell Mokh…"} />
              <button className="send" aria-label="Send" disabled={busy || (!text.trim() && !shot) || tooLong(text)}><IUp /></button>
            </form>
          )}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            {live || listening || mood === "talking" ? (
              <button className="pill" style={{ height: 48, borderRadius: 24, minWidth: 74, justifyContent: "center", ...(live ? { background: "#ff6b57", color: "#111" } : {}) }} onClick={() => { said.current++; endCall("button"); hush(); if (recorder.current) { recorder.current.mr.onstop = null; dropRecorder(); setListening(false); } setMood("idle"); }}>{live ? "End" : "Stop"}</button>
            ) : (
              <button type="button" className="pill" style={{ height: 48, borderRadius: 24, minWidth: 74, justifyContent: "center" }} disabled={busy || !connected} onClick={() => fileRef.current?.click()} aria-label="Show Mokh a photo"><ICamera size={20} />Photo</button>
            )}
            {canListen ? (
              <button
                ref={holdOnly}
                className="holdmic"
                aria-label={mode !== "record" ? (!live ? "Start talking with Mokh" : listening ? "Listening" : "Cut in") : listening ? (latched ? "Tap to send" : "Release to send") : "Hold to talk"}
                onPointerDown={(e) => { e.preventDefault(); window.getSelection()?.removeAllRanges(); press(); }}
                onPointerUp={release}
                onPointerCancel={cancelled}
                onTouchEnd={release}
                onContextMenu={(e) => e.preventDefault()}
                disabled={busy}
                style={{ width: 80, height: 80, borderRadius: "50%", border: 0, background: "var(--lime)", color: "var(--paper-ink)", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: `0 0 0 ${listening ? 14 : 8}px rgba(205,245,100,${listening ? 0.3 : 0.18})`, transition: "box-shadow .2s", touchAction: "none", userSelect: "none" }}
              >
                <IMic size={30} />
              </button>
            ) : (
              <span className="note" style={{ maxWidth: 170, textAlign: "center" }}>Tap 🎤 on your keyboard to dictate.{" "}<Link href="/settings#voice" style={{ color: "var(--lime)" }}>Turn on voice</Link></span>
            )}
            <button className="pill" style={{ height: 48, borderRadius: 24 }} aria-pressed={muted} onClick={toggleMute}><ISpeaker off={muted} />{muted ? "Muted" : "Mute"}</button>
          </div>
        </div>
      </div>
    </main>
  );
}

/** Mokh's words. Short lines are big; real conversation is easier to read smaller. */
function Words({ text: full }: { text: string }) {
  const at = full.search(/(^|\n\n)✓ /); // what he corrected, one line each, under his words
  if (at > 0) return <><Words text={full.slice(0, at)} /><Changed lines={full.slice(at).trim()} /></>;
  if (at === 0) return <Changed lines={full} />;
  const text = full, long = text.length > 90;
  return <Reveal className="h1" style={{ fontSize: long ? 17 : 21, lineHeight: long ? 1.35 : 1.15, letterSpacing: long ? "-0.01em" : "-0.02em", fontWeight: long ? 500 : undefined }} text={text} />;
}

const Changed = ({ lines }: { lines: string }) => <div style={{ whiteSpace: "pre-line", fontSize: 14, lineHeight: 1.5, marginTop: 6, fontWeight: 600, overflowWrap: "anywhere" }}>{lines}</div>;

/** What he just learned, always shown, so nothing is kept about you without you seeing it. */
function LearnedLine({ facts }: { facts?: Fact[] }) {
  if (!facts?.length) return null;
  return <Link href="/memory" style={{ textDecoration: "none", fontSize: 13, color: "var(--paper-mute)", padding: "4px 0", lineHeight: 1.4 }}>🧠 I&apos;ll remember: {facts.length > 4 ? `${facts.length} things about you, like: ${facts[0].text}` : facts.map((f) => f.text).join(" ")} <b style={{ color: "var(--paper-ink)" }}>See ›</b></Link>;
}

/** A pasted text takes a few lines until you open it. */
function Folded({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  if (text.length <= LONG_LINE) return <span style={{ whiteSpace: "pre-wrap" }}>{text}</span>;
  return (
    <>
      <span style={{ whiteSpace: "pre-wrap" }}>{open ? text : `${text.slice(0, 260).trim()}…`}</span>
      <button type="button" onClick={() => setOpen(!open)} style={{ display: "block", background: "none", border: 0, padding: "8px 0 4px", color: "var(--lime)", fontSize: 13, fontWeight: 600 }}>{open ? "Show less" : `Show all ${text.length.toLocaleString("en")} characters`}</button>
    </>
  );
}

/** An earlier line of Mokh's, with the pages he used under it. */
function Past({ full }: { full: string }) {
  const { text, links } = unpackLinks(full);
  return (
    <>
      <span style={{ whiteSpace: "pre-line" }}>{text}</span>
      {links.map((l) => <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" style={{ display: "block", color: "var(--lime)", fontSize: 13, padding: "6px 0 2px", textDecoration: "none" }}>{siteOf(l.url)} ↗</a>)}
    </>
  );
}

/** The yes to a feature Mokh just described. Saying "yes" does the same. */
function BuildOffer({ feature }: { feature: string }) {
  const [state, setState] = useState<"ask" | "sending" | "sent">("ask");
  const [err, setErr] = useState<string | null>(null);
  async function go() {
    setState("sending");
    setErr(null);
    const r = await fetch(`${BASE}/api/build`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ask: feature }) }).catch(() => null);
    if (r?.ok) return setState("sent");
    setErr(((await r?.json().catch(() => null)) as { error?: string } | null)?.error ?? "That didn't reach the server. Try again.");
    setState("ask");
  }
  if (state === "sent") return <Link href="/build" style={{ fontSize: 13, color: "var(--paper-mute)", textDecoration: "none" }}>Building it. A few minutes, in a separate copy. <b style={{ color: "var(--paper-ink)" }}>See ›</b></Link>;
  return (
    <>
      <button type="button" className="pill dark sm" style={{ alignSelf: "flex-start" }} disabled={state === "sending"} onClick={go}>{state === "sending" ? "…" : "Build it"}</button>
      {err && <div role="alert" style={{ fontSize: 13, color: "#a3271b" }}>{err}</div>}
    </>
  );
}

function ReplyCard({ reply, showAll, onShowAll, onClear, onAgain, onSaved }: { reply: Reply; showAll: boolean; onShowAll: () => void; onClear: () => void; onAgain: () => void; onSaved: (kind: Card["kind"]) => void }) {
  const p = usePlace();
  if (reply.type === "waiting") {
    const secs = Math.max(0, Math.ceil((reply.retryAt - Date.now()) / 1000));
    return (
      <section className="sheet" role="status" style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ fontWeight: 600 }}>{reply.message}{/for today/.test(reply.message) ? "" : ` Retrying ${secs ? `in ${secs}s` : "now"}…`}</div>
        <div className="note">Your message is safe on this phone and goes out on its own.</div>
        <button type="button" className="pill sm" style={{ alignSelf: "flex-start" }} onClick={retryNow}>Retry now</button>
      </section>
    );
  }
  if (reply.type === "error") {
    return (
      <section className="sheet" role="status" style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ fontWeight: 600 }}>{reply.error}</div>
        {reply.photo !== undefined ? (
          reply.photo && <button type="button" className="pill sm" style={{ alignSelf: "flex-start" }} onClick={onAgain}>Try again</button>
        ) : <div className="note">Your message is kept on this phone. <Link href="/settings" style={{ color: "var(--lime)" }}>Settings ›</Link></div>}
      </section>
    );
  }
  if (reply.type === "filed") {
    return (
      <section className="paper" style={{ padding: 18, marginTop: 8, display: "flex", flexDirection: "column", gap: 8 }}>
        <Words text={reply.filed.reply} />
        {reply.filed.items.map((i) => (
          <Link key={i.id} href={fixHref(i).replace("back=/", "back=/talk")} style={{ textDecoration: "none", fontSize: 13, color: "var(--paper-mute)", padding: "4px 0" }}>✓ {savedLine(i, p)} <b style={{ color: "var(--paper-ink)" }}>Edit ›</b></Link>
        ))}
        <LearnedLine facts={reply.filed.learned} />
      </section>
    );
  }
  const list = showAll ? reply.records : reply.records.slice(0, 3);
  return (
    <section className="paper" data-reply style={{ scrollMarginTop: 76, padding: "18px 18px 16px", marginTop: 8, display: "flex", flexDirection: "column", gap: 10 }} aria-live="polite">
      <Words text={reply.answer} />
      {!!reply.points?.length && <Points points={reply.points} />}
      {reply.unread && <div style={{ fontSize: 13, lineHeight: 1.4, color: "var(--paper-mute)" }}>Couldn&apos;t read: {reply.unread}</div>}
      {!!reply.cards?.length && <Offers cards={reply.cards} onSaved={onSaved} />}
      {reply.document && !!reply.points?.length && <div style={{ fontSize: 12, color: "var(--paper-mute)" }}>Mokh reads, he isn&apos;t a lawyer. The photo isn&apos;t kept.</div>}
      {!!reply.links?.length && (
        <>
          <div style={{ fontSize: 12, color: "var(--paper-mute)" }}>From the internet</div>
          <div className="stack" style={{ gap: 6 }}>
            {reply.links.map((l) => (
              <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="row" style={{ minHeight: 0, padding: "10px 12px", borderRadius: 14, fontSize: 13, textDecoration: "none" }}>
                <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.title || l.url}</span>
                <span style={{ color: "var(--paper-mute)", flexShrink: 0, maxWidth: "55%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{siteOf(l.url)} ↗</span>
              </a>
            ))}
          </div>
        </>
      )}
      <LearnedLine facts={reply.learned} />
      {reply.reading && <Link href="/memory" style={{ textDecoration: "none", fontSize: 13, color: "var(--paper-mute)", padding: "4px 0", lineHeight: 1.4 }}>🧠 Reading all of it, piece by piece. Every fact lands in Memory in a minute or two. <b style={{ color: "var(--paper-ink)" }}>See ›</b></Link>}
      {reply.records.length > 0 && (
        <>
          <div style={{ fontSize: 12, color: "var(--paper-mute)" }}>
            Records used: {reply.count}{reply.totalMillimes != null ? ` · ${amountText(reply.totalMillimes, p)} ${p.currency}` : ""}
          </div>
          <div className="stack" style={{ gap: 6 }}>
            {list.map((r) => (
              <Link key={r.id} href={r.kind === "reminder" ? "/reminders" : `/record/${r.id}?back=/talk`} className="row" style={{ minHeight: 0, padding: "10px 12px", borderRadius: 14, fontSize: 13 }}>
                <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {r.category ?? r.title} · {r.kind === "reminder" ? fmtTime(r.occurredAt, p, true) : fmtDay(r.occurredAt, p)}{r.raw && r.kind !== "reminder" ? ` · “${brief(r.raw)}”` : ""}
                </span>
                <span style={{ fontWeight: 600 }}>{r.amountMillimes != null ? amountText(r.amountMillimes, p) : r.hours != null ? `${r.hours} h` : ""}</span>
              </Link>
            ))}
            {!showAll && reply.records.length > 3 && (
              <button onClick={onShowAll} style={{ background: "none", border: 0, textAlign: "left", fontSize: 13, fontWeight: 600, padding: "6px 2px", color: "var(--paper-ink)" }}>See all {reply.records.length} entries ›</button>
            )}
          </div>
        </>
      )}
      {reply.memories.length > 0 && (
        <>
          <div style={{ fontSize: 12, color: "var(--paper-mute)" }}>From your memory</div>
          {reply.memories.map((m) => <div key={m.id} className="row" style={{ minHeight: 0, padding: "10px 12px", borderRadius: 14, fontSize: 13 }}>{m.text}</div>)}
        </>
      )}
      {!reply.known && <div style={{ fontSize: 12, color: "var(--paper-mute)" }}>Nothing in your data answers this yet.</div>}
      {reply.offer === "clear_chat" && <button type="button" className="pill dark sm" style={{ alignSelf: "flex-start" }} onClick={onClear}>Clear chat</button>}
      {reply.offer === "build" && reply.feature && <BuildOffer key={reply.feature} feature={reply.feature} />}
    </section>
  );
}
