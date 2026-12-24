"use client";
import { brief } from "@/lib/limits";
import { GrowBox, TooLong, tooLong } from "@/components/GrowBox";
import { BASE } from "@/lib/base";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import type { MokhAction, MokhState } from "mokh/Mokh";
import { undoCapture } from "@/app/(app)/actions";
import { examplesFor } from "@/lib/place";
import { usePlace } from "./PlaceProvider";
import { fmtTime } from "@/lib/format";
import { ICamera, IUp } from "./Icons";
import { Dots } from "./Reveal";
import { enqueue, list, retryNow, stageText, subscribe } from "@/lib/outbox";
import { chime, feel, wakeAudio } from "@/lib/feel";
import { MokhView, actionFor } from "./MokhView";
import { fixHref, headline, type FiledItem } from "./summary";

type Last = { id: string; text: string; reply: string; createdAt: string; items: FiledItem[] } | null;
type Pending = { id: string; text: string; stage?: string; records?: number; waiting?: { message: string; retryAt: number }; blocked?: string; photo?: boolean; failed?: string };

/** A phone photo, made small enough to send: longest side 1600 px, JPEG. */
async function shrink(file: File): Promise<{ media_type: "image/jpeg"; data: string }> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const url = c.toDataURL("image/jpeg", 0.82);
  return { media_type: "image/jpeg", data: url.slice(url.indexOf(",") + 1) };
}
type Captured = { captureId: string; reply: string; items: FiledItem[]; unfiled: boolean };

export function HomeHero({ last, connected, open }: { last: Last; connected: boolean; open: boolean }) {
  const p = usePlace();
  const ex = examplesFor(p);
  const router = useRouter();
  const [cur, setCur] = useState<Last>(last);
  // After Delete (or any refresh) the server sends the new latest capture: show it.
  useEffect(() => setCur(last), [last?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [fresh, setFresh] = useState(false);
  const [text, setText] = useState("");
  // The line being handled right now: shown at once, then replaced by Mokh's result.
  const [pending, setPending] = useState<Pending | null>(null);
  const pendingId = useRef<string | null>(null);
  const pendingRefText = useRef("");
  const [, tick] = useState(0);
  const busy = !!pending && !pending.waiting && !pending.blocked;
  const [mood, setMood] = useState<MokhState>("idle");
  const [act, setAct] = useState<{ name: MokhAction; n: number } | null>(null);
  const [, startTransition] = useTransition();
  const play = (name: MokhAction) => setAct((a) => ({ name, n: (a?.n ?? 0) + 1 }));

  useEffect(() => {
    // A line still waiting from an earlier visit shows here again.
    const left = list().filter((i) => i.route === "capture").at(-1);
    if (left) {
      pendingId.current = left.id;
      pendingRefText.current = left.text;
      setPending({ id: left.id, text: left.text, blocked: left.blocked, waiting: left.tries ? { message: "Couldn't reach Mokh.", retryAt: left.nextAt } : undefined });
      setMood("thinking");
    }
    // An example tapped on an empty screen arrives as ?say=… and waits in the box.
    const say = new URLSearchParams(location.search).get("say");
    if (say) {
      setText(say);
      history.replaceState(null, "", location.pathname);
      setTimeout(() => document.getElementById("cap")?.focus(), 50);
    }
    // Mokh waves the first time you open the app each day.
    const today = new Date().toDateString();
    let hi: ReturnType<typeof setTimeout> | undefined;
    if (!left && localStorage.getItem("mokh-hello") !== today) {
      localStorage.setItem("mokh-hello", today);
      hi = setTimeout(() => play("hello"), 700);
    }
    const clock = setInterval(() => tick((n) => n + 1), 1000);
    const off = subscribe((e) => {
      if (e.id !== pendingId.current) return;
      if (e.type === "done") return landed(e.data as Captured);
      if (e.type === "stage") setPending((p) => (p ? { ...p, stage: e.stage, records: e.records, waiting: undefined } : p));
      else if (e.type === "waiting") {
        setPending((p) => { if (p && !p.waiting) chime("error"); return p ? { ...p, waiting: { message: e.message, retryAt: e.retryAt } } : p; });
        setMood("sad");
        setTimeout(() => setMood("idle"), 2000);
      } else if (e.type === "blocked") {
        setPending((p) => (p ? { ...p, blocked: e.message } : p));
        setMood("idle");
        play("dontKnow");
      }
    });
    return () => {
      clearTimeout(hi);
      clearInterval(clock);
      off();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Mokh's result for the line (or photo) being handled. */
  function landed(data: Captured) {
    const today = new Date().toDateString();
    setCur({ id: data.captureId || `said-${Date.now()}`, text: pendingRefText.current, reply: data.reply, createdAt: new Date().toISOString(), items: data.items });
    setPending(null);
    pendingId.current = null;
    setFresh(true);
    setMood("idle");
    // The first thing filed each day gets a little celebration.
    const first = !data.unfiled && data.items.length > 0 && localStorage.getItem("mokh-first-filed") !== today;
    if (first) localStorage.setItem("mokh-first-filed", today);
    chime(data.unfiled ? "tap" : first ? "celebrate" : "filed");
    play(data.unfiled ? "dontKnow" : first ? "celebrate" : data.items.length ? actionFor(data.items[0]?.kind) : "nod");
    startTransition(() => router.refresh());
  }

  // Receipt photo: read on the server, never stored. Kept in memory here so "Try again" can resend it.
  const photoRef = useRef<{ media_type: "image/jpeg"; data: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  async function sendPhoto() {
    const img = photoRef.current;
    if (!img) return;
    const id = `photo-${Date.now()}`;
    pendingId.current = id;
    pendingRefText.current = "a receipt photo";
    setPending({ id, text: "Receipt photo", photo: true });
    setMood("thinking");
    try {
      const res = await fetch(`${BASE}/api/receipt`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(img) });
      const body = await res.json().catch(() => null);
      if (pendingId.current !== id) return;
      if (!res.ok) throw new Error(body?.error || "Something broke on the server.");
      photoRef.current = null;
      landed(body as Captured);
    } catch (e) {
      if (pendingId.current !== id) return;
      chime("error");
      setMood("idle");
      play("dontKnow");
      setPending((p) => (p ? { ...p, failed: e instanceof TypeError ? "Couldn't reach Mokh." : (e as Error).message } : p));
    }
  }
  async function pickPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    wakeAudio();
    feel("sent");
    try {
      photoRef.current = await shrink(file);
    } catch {
      setPending({ id: "photo-bad", text: "Receipt photo", photo: true, failed: "I couldn't open that image. Try another photo." });
      return;
    }
    void sendPhoto();
  }
  function dropPhoto() {
    photoRef.current = null;
    pendingId.current = null;
    setPending(null);
    setMood("idle");
  }

  function send(e: React.FormEvent) {
    e.preventDefault();
    const line = text.trim();
    if (!line) return;
    // Saved on the phone and on screen at once; the outbox sends it (and retries if it must).
    wakeAudio();
    feel("sent");
    const id = enqueue("capture", line);
    pendingId.current = id;
    pendingRefText.current = line;
    setPending({ id, text: line });
    setText("");
    setMood("thinking");
  }

  function undo() {
    if (!cur) return;
    const id = cur.id;
    setCur(null);
    play("no");
    startTransition(async () => {
      await undoCapture(id);
      router.refresh();
    });
  }

  return (
    <>
      <section className="paper" style={{ minHeight: 236, marginTop: 6 }}>
        <div style={{ position: "absolute", right: -6, bottom: -8, width: 170, height: 190, borderRadius: "50%", background: "radial-gradient(closest-side, #eefbc4, rgba(238,251,196,0))" }} />
        <MokhView state={busy ? "thinking" : text.trim() && !pending ? "listening" : mood} action={act} background="#ffffff" style={{ position: "absolute", right: 0, bottom: 0, width: 150, height: 210, borderRadius: 30 }} />
        <div style={{ position: "relative", padding: 20, width: "calc(100% - 140px)", minWidth: 170, display: "flex", flexDirection: "column", gap: 8 }} aria-live="polite">
          {pending ? (
            <>
              <div style={{ fontSize: 12, color: "#6b6b6b" }}>
                Mokh · {pending.failed ? "couldn't read it" : pending.waiting || pending.blocked ? "waiting" : pending.photo ? <>Reading the receipt<Dots /></> : <>{stageText(pending.stage, pending.records)}<Dots /></>}
              </div>
              <div className="h1" style={{ fontSize: 26, lineHeight: 1.04, letterSpacing: "-0.03em", overflowWrap: "anywhere" }}>{pending.photo ? "📷 Receipt" : `“${brief(pending.text)}”`}</div>
              {pending.photo ? (
                pending.failed ? (
                  <div style={{ fontSize: 13, color: "#4a4a4a", display: "flex", flexDirection: "column", gap: 8 }}>
                    <span>{pending.failed}</span>
                    <span style={{ display: "flex", gap: 8 }}>
                      {photoRef.current && <button type="button" className="pill dark sm" onClick={() => void sendPhoto()}>Try again</button>}
                      <button type="button" className="pill ghost sm" onClick={dropPhoto}>{photoRef.current ? "Cancel" : "OK"}</button>
                    </span>
                  </div>
                ) : (
                  <div style={{ fontSize: 13, color: "#4a4a4a" }}>Finding the shop, the date and the total. The photo isn't kept.</div>
                )
              ) : pending.blocked ? (
                <div style={{ fontSize: 13, color: "#4a4a4a" }}>
                  {pending.blocked} Your line is kept on this phone. {!open && <Link href="/settings">Settings ›</Link>}
                </div>
              ) : pending.waiting ? (
                <div style={{ fontSize: 13, color: "#4a4a4a" }}>
                  {pending.waiting.message} Your line is safe on this phone; I'll retry{" "}
                  {Math.max(0, Math.ceil((pending.waiting.retryAt - Date.now()) / 1000)) > 0 ? `in ${Math.ceil((pending.waiting.retryAt - Date.now()) / 1000)}s` : "now"}.{" "}
                  <button type="button" className="retry-btn" onClick={retryNow}>Retry now</button>
                </div>
              ) : (
                <div style={{ fontSize: 13, color: "#4a4a4a" }}>Got it. Keep typing if you like, I'll file them in order.</div>
              )}
            </>
          ) : cur ? (
            <>
              <div style={{ fontSize: 12, color: "#6b6b6b" }}>
                {cur.items.length > 0 && <span style={{ color: "var(--lime-ink)", fontWeight: 600 }}>✓ Saved · </span>}
                Mokh · {fresh ? "just now" : fmtTime(cur.createdAt, p)}
              </div>
              {cur.items.length ? (
                <>
                  <div className="h1" style={{ fontSize: 26, lineHeight: 1.04, letterSpacing: "-0.03em" }}>{headline(cur.items, p)}</div>
                  <div style={{ fontSize: 13, color: "#4a4a4a" }}>{cur.text.startsWith("Receipt photo") || cur.text === "a receipt photo" ? "From a receipt photo." : <>From “{brief(cur.text)}”.</>}</div>
                </>
              ) : (
                <>
                  <div style={{ fontSize: 15, lineHeight: 1.38, fontWeight: 500, display: "-webkit-box", WebkitLineClamp: 9, WebkitBoxOrient: "vertical", overflow: "hidden", whiteSpace: "pre-line" }}>{cur.reply}</div>
                  <Link href="/talk" style={{ fontSize: 13, fontWeight: 600 }}>Open in Talk ›</Link>
                </>
              )}
              {cur.items.length > 1 && (
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: "#4a4a4a" }}>
                  {cur.items.map((i) => <li key={i.id}><Link href={fixHref(i)}>{i.title}</Link></li>)}
                </ul>
              )}
              {cur.items.length > 0 && (
                <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
                  <Link href={fixHref(cur.items[0])} className="pill dark sm">Edit</Link>
                  <button type="button" onClick={undo} className="pill ghost sm" aria-label={cur.items.length > 1 ? `Delete all ${cur.items.length} things saved from this line` : "Delete what was saved"}>Delete</button>
                </div>
              )}
            </>
          ) : (
            <>
              <div style={{ fontSize: 12, color: "#6b6b6b" }}>Mokh</div>
              <div className="h1" style={{ fontSize: 26, lineHeight: 1.04, letterSpacing: "-0.03em" }}>{p.lang === "darija" ? "Ahla! Tell me anything." : "Tell me anything."}</div>
              <div style={{ fontSize: 13, color: "#4a4a4a" }}>
                {connected ? p.lang === "darija" ? "Money, sleep, reminders, things to remember. Darija, French or English." : "Money, sleep, reminders, things to remember. In your own words." : open ? "Mokh isn't available right now." : <>No AI connected yet. <Link href="/settings">Connect one</Link> so I can file things.</>}
              </div>
            </>
          )}
        </div>
      </section>

      <form onSubmit={send} style={{ marginTop: 14 }}>
        <label htmlFor="cap" className="sr">Quick capture</label>
        <div className="capture">
          <GrowBox id="cap" value={text} onChange={setText} placeholder={`${ex.coffee}, ${ex.slept}, ${ex.owes}…`} />
          {!text.trim() && connected && (
            <button type="button" className="send cam" aria-label="Scan a receipt" disabled={busy} onClick={() => fileRef.current?.click()}><ICamera /></button>
          )}
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={pickPhoto} />
          <button className="send" aria-label="File it" disabled={!text.trim() || tooLong(text)}><IUp /></button>
        </div>
        <TooLong text={text} />
      </form>
    </>
  );
}
