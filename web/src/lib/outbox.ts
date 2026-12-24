"use client";
import { BASE } from "./base";
import type { Shot } from "./shrink";

/**
 * Every line typed on Home or in Talk goes through here. It is saved on the device first, then sent
 * in order. If the network or the AI fails it stays saved and is retried on its own (3s, 8s, 20s...),
 * when the phone comes back online, and when the app is opened again. The server handles each
 * id once, so a retry never files the same line twice.
 */
export type Route = "capture" | "chat";
export type Item = { id: string; route: Route; text: string; at: number; tries: number; nextAt: number; blocked?: string; voice?: { alts: string[] } };
export type OutboxEvent =
  | { id: string; type: "stage"; stage: string; records?: number }
  | { id: string; type: "done"; data: unknown }
  | { id: string; type: "waiting"; message: string; retryAt: number }
  | { id: string; type: "blocked"; message: string };

const KEY = "mokh-outbox";
const BACKOFF_S = [3, 8, 20, 45, 90, 180];
const listeners = new Set<(e: OutboxEvent) => void>();
const queueListeners = new Set<() => void>();
let pumping = false;
let timer: ReturnType<typeof setTimeout> | undefined;

export function list(): Item[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]") as Item[];
  } catch {
    return [];
  }
}
function save(items: Item[]) {
  localStorage.setItem(KEY, JSON.stringify(items));
  queueListeners.forEach((l) => l());
}
const update = (id: string, f: (i: Item) => Item) => save(list().map((i) => (i.id === id ? f(i) : i)));
const emit = (e: OutboxEvent) => listeners.forEach((l) => l(e));

export function subscribe(fn: (e: OutboxEvent) => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
export function onQueueChange(fn: () => void) {
  queueListeners.add(fn);
  const storage = (e: StorageEvent) => e.key === KEY && fn();
  window.addEventListener("storage", storage); // other tabs
  return () => {
    queueListeners.delete(fn);
    window.removeEventListener("storage", storage);
  };
}

export function enqueue(route: Route, text: string, voice?: Item["voice"]): string {
  const id = crypto.randomUUID();
  save([...list(), { id, route, text, at: Date.now(), tries: 0, nextAt: 0, voice }]);
  kick();
  return id;
}
export function retryNow() {
  save(list().map((i) => ({ ...i, nextAt: 0, blocked: undefined })));
  kick();
}
export function drop(id: string) {
  save(list().filter((i) => i.id !== id));
}
/** Lines still waiting belong to whoever wrote them: if somebody else is signed in on this device now, they are dropped, never sent as them. */
export function claim(who: string) {
  try {
    const before = localStorage.getItem("mokh-who");
    if (before && before !== who) localStorage.removeItem(KEY);
    localStorage.setItem("mokh-who", who);
  } catch { /* storage is off: nothing waits either */ }
}
export const isBusy = () => pumping;

export function kick() {
  if (timer) clearTimeout(timer);
  timer = undefined;
  void pump();
}

async function pump() {
  if (pumping) return;
  pumping = true;
  try {
    for (;;) {
      const next = list().find((i) => !i.blocked);
      if (!next) break;
      const wait = next.nextAt - Date.now();
      if (wait > 0) {
        timer = setTimeout(kick, wait);
        break;
      }
      const r = await sendOnce(next, (s) => emit({ id: next.id, type: "stage", ...s }));
      if (r.ok) {
        drop(next.id);
        emit({ id: next.id, type: "done", data: r.data });
      } else if (r.retry) {
        const retryAt = Date.now() + BACKOFF_S[Math.min(next.tries, BACKOFF_S.length - 1)] * 1000;
        update(next.id, (i) => ({ ...i, tries: i.tries + 1, nextAt: retryAt }));
        emit({ id: next.id, type: "waiting", message: r.message, retryAt });
      } else {
        update(next.id, (i) => ({ ...i, blocked: r.message }));
        emit({ id: next.id, type: "blocked", message: r.message });
      }
    }
  } finally {
    pumping = false;
  }
}

type Sent = { ok: true; data: unknown } | { ok: false; retry: boolean; message: string };

/** A photo goes straight out: it is never written on the phone, so it can't wait there for later. */
export const sendPhoto = (id: string, text: string, image: Shot, onStage: (s: { stage: string; records?: number }) => void) => sendOnce({ id, route: "photo", text, image }, onStage);

async function sendOnce(item: Pick<Item, "id" | "text" | "voice"> & { route: Route | "photo"; image?: Shot }, onStage: (s: { stage: string; records?: number }) => void): Promise<Sent> {
  if (!navigator.onLine) return { ok: false, retry: true, message: "You're offline." };
  const ctrl = new AbortController();
  const kill = setTimeout(() => ctrl.abort(), item.image ? 280_000 : 150_000);
  try {
    const res = await fetch(`${BASE}/api/${item.route}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
      body: JSON.stringify({ text: item.text, id: item.id, voice: item.voice, image: item.image }),
      signal: ctrl.signal,
    });
    if (res.status === 401) return { ok: false, retry: false, message: "You were signed out. Sign in again and I'll send it." };
    if (!res.ok || !res.body) {
      const j = (await res.json().catch(() => null)) as { error?: string } | null;
      return res.status >= 500 || res.status === 429 ? { ok: false, retry: true, message: "Mokh's server didn't answer." } : { ok: false, retry: false, message: j?.error ?? "Mokh couldn't read that line." };
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (value) buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        const msg = JSON.parse(line) as { stage?: string; records?: number; done?: unknown; error?: { retry: boolean; message: string } };
        if (msg.stage) onStage({ stage: msg.stage, records: msg.records });
        else if ("done" in msg) return { ok: true, data: msg.done };
        else if (msg.error) return { ok: false, retry: msg.error.retry, message: msg.error.message };
      }
      if (done) return { ok: false, retry: true, message: "The connection dropped." };
    }
  } catch {
    return { ok: false, retry: true, message: navigator.onLine ? "Couldn't reach Mokh." : "You're offline." };
  } finally {
    clearTimeout(kill);
  }
}

/** Short words for what Mokh is doing. */
export function stageText(stage: string | undefined, records?: number) {
  switch (stage) {
    case "filing": return "Filing it";
    case "searching": return "Searching the internet";
    case "searching_more": return "Trying other words";
    case "looking": return "Looking through your records";
    case "writing": return records ? `Writing, from ${records} record${records === 1 ? "" : "s"}` : "Writing";
    case "photo": return "Looking at your photo";
    case "photo_thinking": return records ? `Read ${records} words. Checking what matters` : "Thinking about it";
    default: return "Reading";
  }
}
