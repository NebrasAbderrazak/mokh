import "server-only";
import crypto from "node:crypto";
import http from "node:http";
import { db, schema } from "@/db";
import { canBuild } from "./open";
import { pushToUser } from "./push";

/**
 * Talks to the builder on the server (builder/desk.mjs) over its private socket. The app can only make the few fixed
 * requests below; it never runs the builder itself. Where there is no builder, `builder()` returns null.
 */
const SOCKET = process.env.MOKH_DESK || "/run/elmokh-builder.sock";
export const PREVIEW_PORT = 8447;
export const ACTS = ["preview", "approve", "reject", "undo", "again"] as const;
export type Act = (typeof ACTS)[number];

export type Feature = { id: string; text: string; at: string | null; state: string; step?: string; title?: string; say?: string; note?: string; more?: string[]; old: boolean; undo: boolean; told?: boolean };
export type Builder = { jobs: Feature[]; preview: { id: string; until: string; ready: boolean } | null; busy: boolean };

function call<T>(method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> {
  if (!canBuild()) return Promise.reject(new Error("no builder")); // e.g. one shared app: nobody rebuilds it for everyone
  return new Promise((ok, no) => {
    const req = http.request({ socketPath: SOCKET, path, method, timeout: 15_000, headers: { "Content-Type": "application/json" } }, (res) => {
      let s = "";
      res.setEncoding("utf8");
      res.on("data", (d) => (s += d));
      res.on("end", () => { try { ok({ status: res.statusCode ?? 500, data: JSON.parse(s) as T }); } catch { no(new Error("bad answer")); } });
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", no);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

export async function builder(): Promise<Builder | null> {
  try {
    const r = await call<Builder>("GET", "/jobs");
    return r.status === 200 ? r.data : null;
  } catch {
    return null;
  }
}

/** Returns what went wrong, or null when it's on its way. */
export async function act(id: string, what: Act): Promise<string | null> {
  try {
    const r = await call<{ error?: string }>("POST", `/jobs/${encodeURIComponent(id)}/${what}`);
    if (r.status === 200 && (what === "again" || what === "approve")) g.__mokhBuilding = true;
    return r.status === 200 ? null : (r.data.error ?? "The builder had a problem.");
  } catch {
    return "I can't reach the builder right now. Try again in a moment.";
  }
}

const HOW: Record<string, string> = {
  queued: "in line, not started yet", waiting: "in line, waiting for the server to be less busy", writing: "being built right now", checking: "being built right now (testing)",
  ready: "ready: they can try it and approve it", approving: "going into the app right now", live: "in the app", failed: "it failed, not being built any more", declined: "it failed, not being built any more",
  refused: "it failed: refused by the safety check", broke: "it failed once live, so it was taken out", undoing: "being taken out", undone: "taken out by them",
};
/** What Mokh is told about the features he was asked for, so he never guesses how one is going. Null when the builder doesn't answer quickly. */
export async function buildNews(when: (iso: string) => string): Promise<{ asked: string; request: string; state: string; result?: string }[] | null> {
  const b = await Promise.race([builder(), new Promise<null>((r) => setTimeout(r, 2500, null))]);
  return b && b.jobs.filter((j) => HOW[j.state]).slice(0, 8).map((j) => ({ asked: j.at ? when(j.at) : "?", request: j.text, state: j.old ? "built, but the app changed since: it has to be built again before it can go in" : HOW[j.state], result: j.note || j.say || undefined }));
}

// A feature Mokh described in Talk and is waiting for a yes on. Kept in memory: after a restart he just asks again.
const g = globalThis as unknown as { __mokhProposed?: Map<string, { feature: string; at: number }>; __mokhBuilding?: boolean };
const waiting = (g.__mokhProposed ??= new Map());
export const propose = (userId: string, feature: string) => void waiting.set(userId, { feature, at: Date.now() });
export function proposed(userId: string): string | null {
  const p = waiting.get(userId);
  return p && Date.now() - p.at < 30 * 60e3 ? p.feature : null;
}

/** Hands a feature to the builder. Returns what went wrong, or null when it's in line. */
export async function askFeature(userId: string, text: string): Promise<string | null> {
  try {
    const r = await call<{ error?: string }>("POST", "/jobs", { text });
    if (r.status !== 200) return r.data.error ?? "The builder had a problem.";
    waiting.delete(userId);
    g.__mokhBuilding = true;
    return null;
  } catch {
    return "I can't reach the builder right now. Try again in a moment.";
  }
}

const NEWS: Record<string, string> = { ready: "is ready to try", failed: "didn't work out", refused: "was refused by the safety check", declined: "can't be done", broke: "didn't work once live, so the old version is back" };
/** Every 30 s while something is being built (and once after a start): tell the owner's devices how it ended, once. */
export async function featureTick(): Promise<void> {
  if (g.__mokhBuilding === false) return; // nothing going on: leave the builder asleep
  const b = await builder();
  if (!b) { g.__mokhBuilding = false; return; }
  for (const j of b.jobs) {
    if (!NEWS[j.state] || j.told) continue;
    const r = await call<unknown>("POST", `/jobs/${j.id}/told`); // noted first, so a hiccup can never repeat it
    if (r.status !== 200) continue;
    const d = await db();
    const [owner] = await d.select({ id: schema.users.id }).from(schema.users).orderBy(schema.users.createdAt).limit(1);
    if (owner) await pushToUser(owner.id, { title: "Your new feature", body: `${j.title || "What you asked for"} ${NEWS[j.state]}.`, url: "build", tag: `build-${j.id}` });
  }
  g.__mokhBuilding = b.busy || b.jobs.some((j) => ["queued", "waiting", "writing", "checking", "approving"].includes(j.state));
}

// A pass for the preview address. nginx checks it with the live app, so the feature being tried never sees a real sign-in.
const sign = (s: string) => crypto.createHmac("sha256", Buffer.from(process.env.ENCRYPTION_KEY ?? "", "base64")).update(`mokh-preview:${s}`).digest("base64url");
export function makePass(kind: "link" | "cookie", minutes: number): string {
  const s = `${kind}.${Date.now() + minutes * 60e3}`;
  return `${s}.${sign(s)}`;
}
export function goodPass(kind: "link" | "cookie", pass: string | null | undefined): boolean {
  const [k, until, mac, extra] = (pass ?? "").split(".");
  if (!process.env.ENCRYPTION_KEY || k !== kind || !mac || extra !== undefined || !(Number(until) > Date.now())) return false;
  const want = Buffer.from(sign(`${k}.${until}`)), got = Buffer.from(mac);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}
