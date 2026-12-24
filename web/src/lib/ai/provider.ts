import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { eq, sql } from "drizzle-orm";
import type { z } from "zod";
import { db, schema } from "@/db";
import { decrypt } from "../crypto";
import { DAILY_CALLS, isOpen } from "../open";
import { keysFrom } from "../owner";
import { NOWHERE } from "../place";
import { localText } from "../time";
import { placeOf } from "../where";

/**
 * Bring-your-own-AI adapter. One call shape for both providers:
 *   askJson({ system, prompt, context, schema }) -> validated JSON.
 * - "sidecar": the owner's claude-sidecar (POST /v1/ask with a JSON Schema).
 * - "anthropic": the official API with a key, using structured outputs.
 * Keys are read from the encrypted settings row (or server env as a fallback)
 * and never sent to the browser. Prompts are never logged.
 */

export class AiNotConfigured extends Error {
  constructor() {
    super(isOpen() ? "Mokh isn't available right now." : "No AI is connected yet. Add one in Settings.");
  }
}
export class AiFailed extends Error {}
/** Trying again won't help, and the message is for the person: shown as it is. */
export class AiCant extends AiFailed {}
const noPhotos = (why: string) => { trouble(why); return new AiCant(isOpen() ? "Mokh can't look at photos right now." : why); };
/** Something the owner can fix. When the app is open to everyone, people see a plain line and the reason goes to the log. */
function trouble(why: string): AiFailed {
  if (!isOpen()) return new AiFailed(why);
  console.error("ai:", why);
  return new AiFailed("Mokh can't think right now. Try again in a minute.");
}
/** The day's AI calls are used up. The service starts again at midnight on the server, shown in the person's time. */
export class AiLimit extends AiFailed {
  constructor(tz: string) {
    const back = new Date();
    back.setHours(24, 0, 0, 0);
    super(`Mokh used all his AI calls for today. He's back at ${new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: tz }).format(back)}.`);
  }
}
/** Open to everyone: this person used their share of today. */
export class DayLimit extends AiFailed {
  constructor() {
    super("That's all for today with Mokh. He's back tomorrow. You can still see everything, and add money or reminders by hand.");
  }
}

/** userId, tz: who is asking, for their daily share and their clock. */
export type AiConfig = { userId: string; tz: string } & (
  | { provider: "sidecar"; url: string; key: string; model: string }
  | { provider: "anthropic"; key: string; model: string }
  | { provider: "mock" }
);

export async function aiConfig(userId: string): Promise<AiConfig | null> {
  const { tz } = await placeOf(userId);
  const who = { userId, tz };
  if (process.env.MOKH_AI === "mock" && process.env.NODE_ENV !== "production") return { ...who, provider: "mock" };
  const d = await db();
  // Open to everyone: only the server's own AI, whatever a settings row may say.
  const [s] = isOpen() ? [] : await d.select().from(schema.settings).where(eq(schema.settings.userId, await keysFrom(userId))).limit(1);
  const provider = s?.aiProvider && s.aiProvider !== "none" ? s.aiProvider : process.env.AI_PROVIDER;
  if (provider === "sidecar") {
    const url = s?.sidecarUrl || process.env.SIDECAR_URL;
    const key = s?.sidecarKeyEnc ? decrypt(s.sidecarKeyEnc) : process.env.SIDECAR_KEY;
    if (url && key) return { ...who, provider, url: url.replace(/\/+$/, ""), key, model: s?.aiModel || process.env.AI_MODEL || "sonnet" };
  }
  if (provider === "anthropic") {
    const key = s?.anthropicKeyEnc ? decrypt(s.anthropicKeyEnc) : process.env.ANTHROPIC_API_KEY;
    if (key) return { ...who, provider, key, model: s?.aiModel || process.env.AI_MODEL || "claude-opus-5-5" };
  }
  return null;
}

/** A photo sent with the prompt (base64, no data: prefix). */
export type AiImage = { media_type: "image/jpeg" | "image/png" | "image/webp"; data: string };

type Ask<T> = {
  system: string;
  prompt: string;
  context?: string;
  /** JSON Schema sent to the model (objects need additionalProperties: false). */
  jsonSchema: Record<string, unknown>;
  /** Zod schema the answer must pass on our side, whatever the provider says. */
  validate: z.ZodType<T>;
  effort?: "low" | "medium" | "high";
  /** Photos read together with the prompt (receipts). */
  images?: AiImage[];
  /** Used by the mock provider in local tests only. */
  mock?: () => unknown;
};

/**
 * The same, but the AI may search the internet first. Also returns every page the searches really found, so a link
 * the AI made up can be dropped. It gets no tool besides search.
 */
export async function askWeb<T>(cfg: AiConfig, a: Ask<T>): Promise<{ answer: T; pages: { title: string; url: string }[] }> {
  if (!canWeb(cfg)) throw new NoWeb();
  const pages: { title: string; url: string }[] = [];
  const raw = await call(cfg, a, pages);
  const parsed = a.validate.safeParse(raw);
  if (!parsed.success) throw new AiFailed("The AI answered in a shape I can't use. Try again.");
  return { answer: parsed.data, pages };
}
/** Searching isn't possible on this copy: switched off, or the AI account doesn't allow it. */
export class NoWeb extends Error {}
/** It is possible, but every search failed this time. */
export class WebFailed extends Error {}
/** SIDECAR_BASIC=1: a sidecar that only takes text. It would ignore a photo or a search and the AI would answer from nothing. */
const basicSidecar = () => process.env.SIDECAR_BASIC === "1";
/** Can the AI behind this copy look at a photo? */
export const canSee = (cfg: AiConfig) => !(cfg.provider === "sidecar" && basicSidecar());
/** MOKH_WEB_SEARCH: 0 = nobody searches. With an Anthropic key it has to be 1, because Anthropic charges for every search. */
export const canWeb = (cfg: AiConfig) => {
  const set = process.env.MOKH_WEB_SEARCH;
  return cfg.provider === "anthropic" ? set === "1" : set !== "0" && !(cfg.provider === "sidecar" && basicSidecar());
};
/** Most searches in one request. A question that finds nothing gets a second request, so twice this at most. */
const MAX_SEARCHES = 3;

export async function askJson<T>(cfg: AiConfig, a: Ask<T>): Promise<T> {
  const raw = await call(cfg, a);
  const parsed = a.validate.safeParse(raw);
  if (!parsed.success) throw new AiFailed("The AI answered in a shape I can't use. Try again.");
  return parsed.data;
}

/** Counts one AI call for this person, today where they live. */
async function spend(cfg: AiConfig) {
  if (!isOpen()) return;
  const d = await db();
  const U = schema.aiUsage;
  const day = localText(new Date(), { ...NOWHERE, tz: cfg.tz }).slice(0, 10);
  const [r] = await d.insert(U).values({ userId: cfg.userId, day, calls: 1 }).onConflictDoUpdate({ target: [U.userId, U.day], set: { calls: sql`${U.calls} + 1` } }).returning({ calls: U.calls });
  if (r.calls > DAILY_CALLS()) throw new DayLimit();
}

/** pages: given when the AI may search the internet; filled with what it found. */
async function call<T>(cfg: AiConfig, a: Ask<T>, pages?: { title: string; url: string }[]): Promise<unknown> {
  await spend(cfg);
  if (cfg.provider === "mock") {
    if (!a.mock) throw new AiFailed("No mock answer for this call.");
    pages?.push({ title: "Example page", url: "https://example.com/page" });
    return a.mock();
  }
  if (cfg.provider === "sidecar") {
    if (a.images?.length && basicSidecar()) throw noPhotos("Your sidecar can't read photos. Use an Anthropic API key in Settings for that.");
    const res = await fetch(`${cfg.url}/v1/ask`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ system: a.system, prompt: a.prompt, context: a.context, model: cfg.model, schema: a.jsonSchema, images: a.images, web: pages ? true : undefined }),
      signal: AbortSignal.timeout(pages ? 110_000 : 90_000),
    }).catch((e: unknown) => {
      throw trouble(`Can't reach the sidecar (${(e as Error).name}).`);
    });
    if (res.status === 401 || res.status === 403) throw trouble("The sidecar refused the key. Check it in Settings.");
    if (res.status === 429) {
      const why = ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "";
      throw /daily limit/i.test(why) ? new AiLimit(cfg.tz) : trouble("The sidecar is busy. Try again in a minute.");
    }
    if (res.status === 400 && a.images?.length) throw noPhotos("The sidecar can't read photos yet. Update it, or use an Anthropic key.");
    const body = (await res.json().catch(() => null)) as { ok?: boolean; data?: unknown; text?: string; error?: string; web?: { title: string; url: string }[] } | null;
    if (!res.ok || !body?.ok) throw trouble(`The sidecar answered with an error (${res.status}).`);
    pages?.push(...(Array.isArray(body.web) ? body.web : []));
    if (body.data !== undefined) return body.data;
    try {
      return JSON.parse(body.text ?? "");
    } catch {
      throw trouble("The sidecar didn't return JSON.");
    }
  }

  const client = new Anthropic({ apiKey: cfg.key, timeout: 90_000 });
  const content = (a.context ? `<data>\n${a.context}\n</data>\n\n` : "") + a.prompt;
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: a.images?.length ? [...a.images.map((i) => ({ type: "image" as const, source: { type: "base64" as const, media_type: i.media_type, data: i.data } })), { type: "text" as const, text: content }] : content }];
  const until = pages ? AbortSignal.timeout(110_000) : undefined;
  let msg, broken = false;
  try {
    for (let part = 0; ; part++) {
      msg = await client.beta.messages.create({
        model: cfg.model,
        max_tokens: 8000,
        system: a.system,
        messages,
        ...(pages ? { tools: [{ type: "web_search_20250305" as const, name: "web_search" as const, max_uses: MAX_SEARCHES }] } : {}),
        output_config: { effort: a.effort ?? "low", format: { type: "json_schema", schema: a.jsonSchema } },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      }, { signal: until });
      // What the searches really returned: a list of pages, or an error in its place.
      for (const b of msg.content) if (pages && b.type === "web_search_tool_result") {
        if (Array.isArray(b.content)) pages.push(...b.content.map((r) => ({ title: r.title, url: r.url })));
        else broken = true;
      }
      if (msg.stop_reason !== "pause_turn" || part >= 3) break;
      messages.push({ role: "assistant", content: msg.content as Anthropic.Beta.BetaContentBlockParam[] }); // a long search is handed back to be continued
    }
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw trouble("Anthropic refused the API key. Check it in Settings.");
    if (e instanceof Anthropic.RateLimitError) throw trouble("Anthropic rate limit hit. Try again in a minute.");
    if (pages && e instanceof Anthropic.BadRequestError && /web.?search/i.test(e.message)) {
      console.error("search: Anthropic refused it. Is web search on in the Claude Console, under Settings, Capabilities?");
      throw new NoWeb();
    }
    if (pages && e instanceof Anthropic.APIError) { console.error("search failed:", e.status ?? e.name); throw new WebFailed(); }
    if (e instanceof Anthropic.APIError) throw trouble(`Anthropic error (${e.status ?? "network"}).`);
    throw e;
  }
  if (msg.stop_reason === "refusal") throw new AiFailed("The AI declined this one.");
  if (msg.stop_reason === "max_tokens") throw new AiFailed("The answer was cut off. Try a shorter request.");
  if (pages && (msg.stop_reason === "pause_turn" || (broken && !pages.length))) throw new WebFailed();
  const texts = msg.content.flatMap((b) => (b.type === "text" ? [b.text] : []));
  const text = pages ? (texts.at(-1) ?? "") : texts.join(""); // around a search there can be other text: the answer is the last one
  try {
    return JSON.parse(text);
  } catch {
    throw new AiFailed("The AI didn't return JSON.");
  }
}

/** Quick check for the Settings page. Returns a short status line. */
export async function testConnection(cfg: AiConfig): Promise<string> {
  const { z } = await import("zod");
  const out = await askJson(cfg, {
    system: "You are a connection test. Reply with the JSON requested.",
    prompt: 'Reply with {"ok": true}.',
    jsonSchema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false },
    validate: z.object({ ok: z.boolean() }),
    mock: () => ({ ok: true }),
  });
  return out.ok ? "Connected." : "Connected, but the reply was odd.";
}
