import "server-only";
import { and, desc, eq, gte, isNotNull, isNull, lt } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { decrypt, encrypt } from "../crypto";
import { entriesOf, localDay, modulesOf, statsOf } from "../modules";
import { speakFor, type Speak } from "../speak";
import { countryName, type Place } from "../place";
import { localText, startOfToday } from "../time";
import { placeOf } from "../where";
import { aboutUser, allMemories, openDebts, recentTurns, VOICE } from "./chat";
import { SPOKEN } from "./capture";
import { aiConfig, askJson } from "./provider";
import { homeLanguage, Lang, langJson, nowLine, tunisian } from "./words";

/**
 * Mokh starts the conversation. Every thing he may bring up is listed with an id; he must say which
 * ids his line is about, and a line without a listed id is dropped, so he can't make a topic up.
 * Topics are rested after he used them: a day if the user answered, a week if they didn't.
 * A line joins the Talk conversation only once it was really shown or delivered.
 */

const H = 3600e3, DAY = 24 * H;
const GAP = 3 * H; // after talking, or after a try, he waits this long before opening again
const UNANSWERED = 20 * H; // he doesn't ask something else on top of a question still waiting
const HELLO = "getting_to_know";
const O = schema.openers;

export type Opener = { id: string; text: string; speak: Speak };
type Way = "talk" | "push";

const openerJson = (p: Place) => ({
  type: "object",
  additionalProperties: false,
  required: ["about", "lang", "text", "spoken"],
  properties: {
    about: { type: "array", items: { type: "string" }, description: "Ids of the topics your line is about, copied exactly. Empty when you'd rather say nothing." },
    lang: langJson(p, "The language of your line."),
    text: { type: "string", description: "What you say. Empty when about is empty." },
    spoken: SPOKEN,
  },
});
const Draft = z.object({ about: z.array(z.string()).max(10), lang: Lang, text: z.string().max(600), spoken: z.string().max(1200).default("") });

const SYSTEM = (p: Place) => `You are Mokh, the brain inside El Mokh, a personal app for someone in ${countryName(p.country)}. This time you speak first: they haven't said anything yet.
Pick the ONE thing from topics a close friend would really bring up right now, and say it.
- Best: something of theirs that is happening soon or just happened (a meeting this morning: are they ready; yesterday's: how did it go), then a project or plan they told you about, then someone who hasn't paid them back, then a habit or yesterday's day.
- Look at the time. Something at 10:00 is "ready?" at 8:00 and "how did it go?" at 14:00. Say good morning only in the morning.
- Put the ids it is about in about. Only say what topics and about_user state. You don't know how things went, whether they were done, or how they feel: ask. Never connect two things they did not connect themselves (which project a meeting is about, who a person is).
- Never bring up again what is in already_said or what the recent conversation already settled, even in other words.
- Don't mention amounts of ordinary spending as if you were watching them, and never a health or painful subject out of nowhere.
- If the only topic is ${HELLO}, you barely know them: say a short hello and ask one easy question, one thing only (what do they do, or what are they working on these days).
- If nothing is worth a friend's message, leave about and text empty. Silence is better than filler.
- 1 or 2 short sentences, under 25 words in all, at most one question. Plain words, no slang you are unsure of. Write in the language they use in the conversation or typed lines; ${tunisian(p) ? "Darija" : homeLanguage(p)} if there is nothing to go by.

${VOICE(p)}`;

type Topic = { id: string; type: string; [k: string]: unknown };

async function topicsFor(userId: string, now: Date): Promise<{ topics: Topic[]; about: ReturnType<typeof aboutUser> }> {
  const d = await db();
  const Rm = schema.reminders, C = schema.captures, R = schema.records;
  const p = await placeOf(userId);
  const today = startOfToday(p);
  const [memories, debts, soon, before, lines, spent, mods] = await Promise.all([
    allMemories(userId),
    openDebts(userId),
    d.select().from(Rm).where(and(eq(Rm.userId, userId), isNull(Rm.doneAt), isNull(Rm.moduleId), gte(Rm.dueAt, now), lt(Rm.dueAt, new Date(now.getTime() + 2 * DAY)))).orderBy(Rm.dueAt).limit(8),
    d.select().from(Rm).where(and(eq(Rm.userId, userId), isNull(Rm.moduleId), eq(Rm.repeat, "none"), gte(Rm.dueAt, new Date(now.getTime() - 1.5 * DAY)), lt(Rm.dueAt, now))).orderBy(desc(Rm.dueAt)).limit(5),
    d.select().from(C).where(and(eq(C.userId, userId), eq(C.status, "filed"), gte(C.createdAt, new Date(now.getTime() - 3 * DAY)))).orderBy(desc(C.createdAt)).limit(12),
    d.select({ category: R.category, amount: R.amountMillimes }).from(R).where(and(eq(R.userId, userId), eq(R.kind, "expense"), isNull(R.deletedAt), gte(R.occurredAt, new Date(today.getTime() - DAY)), lt(R.occurredAt, today))),
    modulesOf(userId),
  ]);
  const topics: Topic[] = [
    ...soon.map((r) => ({ id: r.id, type: "coming_up", what: decrypt(r.textEnc), at: localText(r.dueAt, p), repeat: r.repeat })),
    ...before.map((r) => ({ id: r.id, type: "was_planned", what: decrypt(r.textEnc), at: localText(r.dueAt, p), marked_done: !!r.doneAt })),
    ...debts.map((x) => ({ type: "not_paid_yet", ...x })),
    ...lines.map((c) => ({ id: c.id, type: "they_typed", text: decrypt(c.textEnc), at: localText(c.createdAt, p) })),
  ];
  const about = aboutUser(memories);
  topics.push(...about.map((m) => ({ type: "you_know", ...m })));
  for (const m of mods) {
    if (!m.def.goal) continue;
    const st = statsOf(m.def, await entriesOf(userId, m.id), p, now);
    if (st.count) topics.push({ id: m.id, type: "habit", name: m.def.name, streak: `${st.streak} ${m.def.goal.per}s`, done_this_period: st.doneThisPeriod });
  }
  if (spent.length) topics.push({ id: `spent-${localDay(today, p)}`, type: "yesterday", currency: p.currency, total: spent.reduce((s, r) => s + (r.amount ?? 0), 0) / 1000, categories: [...new Set(spent.map((r) => r.category ?? "Other"))] });
  if (about.length < 3) topics.push({ id: HELLO, type: "you_know_little_about_them" });
  return { topics, about };
}

const running = new Map<string, Promise<Opener | null>>();

/** A line to start with, or null when he should stay quiet. Two screens asking at once get the same one. */
export function openerFor(userId: string, way: Way, now = new Date()): Promise<Opener | null> {
  const key = `${userId}:${way}`;
  const line = running.get(key) ?? compose(userId, way, now).finally(() => running.delete(key));
  running.set(key, line);
  return line;
}

async function compose(userId: string, way: Way, now: Date): Promise<Opener | null> {
  const [cfg, p] = await Promise.all([aiConfig(userId), placeOf(userId)]);
  if (!cfg) return null;
  const d = await db();
  const said = await d.select().from(O).where(and(eq(O.userId, userId), gte(O.createdAt, new Date(now.getTime() - 14 * DAY)))).orderBy(desc(O.createdAt)).limit(40);
  if (way === "talk") {
    const last = said[0];
    const ago = (t: Date | null) => (t ? now.getTime() - t.getTime() : Infinity);
    if (last && ago(last.createdAt) < GAP) return last.textEnc && !last.shownAt ? { id: last.id, ...unpack(last.textEnc) } : null; // made but never seen: use it
    const shown = said.find((o) => o.shownAt);
    if (shown && !shown.answeredAt && ago(shown.shownAt) < UNANSWERED) return null;
    const M = schema.chatMessages;
    const [msg] = await d.select({ at: M.createdAt }).from(M).where(eq(M.userId, userId)).orderBy(desc(M.createdAt)).limit(1);
    if (msg && ago(msg.at) < GAP) return null;
  }
  const resting = new Set<string>();
  for (const o of said) {
    if (!o.shownAt) continue;
    const rest = o.answeredAt ? DAY : 7 * DAY;
    if (now.getTime() - o.shownAt.getTime() < rest) for (const id of o.about ?? []) if (id !== HELLO || rest === DAY || now.getTime() - o.shownAt.getTime() < 2 * DAY) resting.add(id);
  }
  const all = await topicsFor(userId, now);
  const topics = all.topics.filter((t) => !resting.has(t.id));
  if (!topics.length) return null;

  const history = await recentTurns(userId, 12);
  const write = () => askJson(cfg, {
    system: SYSTEM(p),
    prompt: `${nowLine(p)}.\n${way === "push" ? "This goes to their phone as a notification: at most 140 characters, and it must make sense on its own." : "They just opened the chat with you."}\n\nRecent conversation (oldest first):\n${history || "(none)"}`,
    context: JSON.stringify({
      topics,
      about_user: all.about.map((m) => m.fact),
      already_said: said.filter((o) => o.shownAt && o.textEnc).slice(0, 12).map((o) => ({ text: unpack(o.textEnc!).text, at: localText(o.shownAt!, p), they_answered: !!o.answeredAt })),
    }),
    jsonSchema: openerJson(p),
    validate: Draft,
    effort: "low",
    mock: () => ({ about: [topics[0].id], lang: "english", text: `So, about ${String(topics[0].what ?? topics[0].text ?? topics[0].fact ?? "you")}: how is it going?`, spoken: "" }),
  });
  let draft = await write();
  if (mixed(draft)) draft = await write(); // an Arabic word inside Latin Darija: one more try, then stay quiet
  const about = draft.about.filter((id) => topics.some((t) => t.id === id));
  const text = draft.text.trim();
  const ok = about.length > 0 && !!text && !mixed(draft);
  const line = { text, speak: speakFor(draft.lang, text, draft.spoken) };
  // Kept even when quiet, so opening Talk again doesn't ask the AI each time.
  const [row] = await d.insert(O).values({ userId, about: ok ? about : [], textEnc: ok ? encrypt(JSON.stringify(line)) : null, createdAt: now }).returning({ id: O.id });
  return ok ? { id: row.id, ...line } : null;
}

const mixed = (x: { text: string; lang: string }) => x.lang === "darija" && /[\u0600-\u06FF]/.test(x.text) && /[a-z]{3}/i.test(x.text);
const unpack = (enc: string) => JSON.parse(decrypt(enc)) as { text: string; speak: Speak };

/** The user has it in front of them: from here on it is part of the conversation. Once only. */
export async function openerShown(userId: string, id: string): Promise<boolean> {
  const d = await db();
  const now = new Date();
  const [o] = await d.update(O).set({ shownAt: now }).where(and(eq(O.id, id), eq(O.userId, userId), isNull(O.shownAt), isNotNull(O.textEnc))).returning();
  if (!o?.textEnc) return false;
  await d.insert(schema.chatMessages).values({ userId, role: "mokh", textEnc: encrypt(unpack(o.textEnc).text), createdAt: now });
  return true;
}
