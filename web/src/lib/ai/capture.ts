import "server-only";
import { speakFor, type Speak } from "../speak";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { encrypt, encOrNull } from "../crypto";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, toMillimes } from "../format";
import { fromLocal } from "../time";
import { countryName, type Place } from "../place";
import { placeOf } from "../where";
import { isOpen } from "../open";
import { aiConfig, askJson } from "./provider";
import { Lang, langJson, nowLine, pick, tunisian } from "./words";
import { mockCapture } from "./mock";
import { cleanValues, createModule, describeModules, formatEntry, logEntry, moduleDefJson, ModuleDefSchema, modulesOf, type ModuleRow } from "../modules";

/**
 * Quick capture: one line in the person's own words -> filed items.
 * The AI only proposes items in a fixed shape; this file validates them and
 * does the writing itself (the "add a record" / "create a reminder" tools).
 */

const KINDS = ["expense", "income", "debt", "sleep", "reminder", "memory", "subscription", "note", "module_entry", "module_create"] as const;
const REPEATS = ["none", "daily", "weekly", "monthly", "yearly"] as const;
const nullable = (t: object) => ({ anyOf: [t, { type: "null" }] });

export const itemJson = (p: Place) => ({
  type: "object",
  additionalProperties: false,
  required: ["kind", "title", "amount", "category", "person", "direction", "hours", "when_local", "repeat", "text", "module_id", "values", "module"],
  properties: {
    kind: { type: "string", enum: KINDS },
    title: { type: "string", description: pick(p)("Short English label, e.g. 'Café', 'Taxi', 'Pay internet', 'Ahmed owes me'.", "Short label in the user's language, e.g. 'Coffee', 'Taxi', 'Pay internet', 'Ahmed owes me'.") },
    amount: nullable({ type: "number", description: p.currency === "TND" ? "Amount in Tunisian dinars. 2.5 means 2.500 TND. 'alf' or '1000' for a coffee means 1 TND (millimes)." : `Amount in ${p.currency}.` }),
    category: nullable({ type: "string", enum: [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES] }),
    person: nullable({ type: "string" }),
    direction: nullable({ type: "string", enum: ["owed_to_me", "i_owe"] }),
    hours: nullable({ type: "number" }),
    when_local: nullable({ type: "string", description: "Their local time 'YYYY-MM-DDTHH:MM'. For reminders: when to remind. For other items: when it happened, if said." }),
    repeat: { type: "string", enum: REPEATS },
    text: nullable({ type: "string", description: pick(p)("For reminders: the task as a short clear title in English, e.g. 'Wake up', 'Drink water', 'Pay internet' (never just 'remind me' / 'fakarni' / 'fay9ni'). For memory: the fact as one clear sentence. For notes: the note.", "For reminders: the task as a short clear title in the user's language, e.g. 'Wake up', 'Drink water', 'Pay internet' (never just 'remind me'). For memory: the fact as one clear sentence. For notes: the note.") }),
    module_id: nullable({ type: "string", description: "module_entry only: the id of one of the user's trackers." }),
    values: nullable({
      type: "array",
      description: "module_entry only: one value per field that was said.",
      items: { type: "object", additionalProperties: false, required: ["key", "number", "text"], properties: { key: { type: "string" }, number: nullable({ type: "number" }), text: nullable({ type: "string" }) } },
    }),
    module: nullable({ ...moduleDefJson, description: "module_create only: the new tracker's definition." }),
  },
});

/** Darija is shown in Latin letters; the voice reads this Arabic spelling of it. */
export const SPOKEN = { type: "string", description: "Only when the reply is in Darija: the same reply for a voice to read, written in Arabic script the way a Tunisian says it, with numbers and money as words (2.500 TND -> زوز دينارات و خمسمية). Same meaning, nothing added. Empty string for any other language." };

const captureJson = (p: Place) => ({
  type: "object",
  additionalProperties: false,
  required: ["items", "lang", "reply", "spoken"],
  properties: {
    items: { type: "array", items: itemJson(p) },
    reply: { type: "string", description: `One short line from Mokh confirming what was filed, in the user's language${pick(p)(" (Darija in Latin letters if they wrote Darija)", "")}.` },
    lang: langJson(p, "The language of your reply."),
    spoken: SPOKEN,
  },
});

/** Too long is shortened, not refused: one long field must never lose the whole message. */
export const cut = (n: number) => z.string().transform((s) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s));

export const Item = z.object({
  kind: z.enum(KINDS),
  title: z.string().min(1).pipe(cut(80)),
  amount: z.number().nonnegative().max(10_000_000).nullable(),
  category: z.string().max(40).nullable(),
  person: z.string().max(60).nullable(),
  direction: z.enum(["owed_to_me", "i_owe"]).nullable(),
  hours: z.number().min(0).max(24).nullable(),
  when_local: z.string().max(25).nullable(),
  repeat: z.enum(REPEATS),
  text: cut(500).nullable(),
  module_id: z.string().max(40).nullable(),
  values: z.array(z.object({ key: z.string().max(40), number: z.number().nullable(), text: z.string().max(300).nullable() })).max(12).nullable(),
  module: ModuleDefSchema.nullable(),
});
const Capture = z.object({ items: z.array(Item).max(40), reply: cut(1200), lang: Lang.optional(), spoken: cut(4000).default("") });
export type CaptureItem = z.infer<typeof Item>;

export function FILING(p: Place): string {
  const t = pick(p);
  return `You are Mokh, the brain inside El Mokh, a personal second-brain app for someone in ${countryName(p.country)}.
You file quick notes typed in ${t(`Tunisian Darija (Latin letters and numbers like 3, 7, 9), French or English`, `whatever language they use`)}.
Split the line into items and give each the right kind:
- expense: money spent ${t(`("kahwa 2.5", "taxi 7", "9dhit 35 dinar")`, `("coffee 2.5", "taxi 7", "groceries 35")`)}. Pick the closest category.
- income: money received ${t(`("khlast 1200", "salary 2000")`, `("got paid 1200", "salary 2000")`)}.
- debt: someone owes the user ${t(`("Ahmed owes me 50", "nsal Ahmed 50", "nsalou 50" -> owed_to_me)`, `("Ahmed owes me 50", "lent Ana 20" -> owed_to_me)`)} or the user owes someone ${t(`("I owe Sami 20", "Sami ysalni 20", "omi tselni 200" -> i_owe). Careful, in Tunisian the one who "ysal" is the one waiting for the money: "nsal X" = X owes me, "X ysalni / yselni / yetsalni / tselni" = I owe X. Don't ask which way it goes. Put the name in person ("omi" = Mum, "baba" = Dad), and no amount in the title.`, `("I owe Sami 20", "borrowed 20 from Sami" -> i_owe). Put the name in person, and no amount in the title.`)}
- sleep: hours slept ${t(`("slept 5h", "r9adt 6 sway3")`, `("slept 5h", "6 hours of sleep")`)}.
- reminder: something to be reminded of at a time ${t(`("fakarni ghodwa 9 nkhallas internet")`, `("remind me tomorrow at 9 to pay the internet")`)}. Give when_local; if no time is said, use 09:00. ${t(`"ba3d 5 min" / "fi 5 d9aye9" means 5 minutes from now.`, `"in 5 min" means 5 minutes from now.`)}
  ${t(`The title and text say WHAT to do, in English: "fay9ni ba3d 5 min" -> "Wake up" (fay9ni = wake me up), "fakarni nechreb ma" -> "Drink water", "fakarni nkhallas internet" -> "Pay internet". Never use the words "fakarni", "fay9ni" or "remind me" as the title. Set repeat for "kol chhar" (monthly), "kol nhar" (daily), "kol jom3a" (weekly).`, `The title and text say WHAT to do, in the user's language: "wake me up in 5 min" -> "Wake up", "remind me to drink water" -> "Drink water". Never use the words "remind me" as the title. Set repeat for "every day", "every week", "every month", "every year".`)}
- subscription: a recurring payment to track ${t(`("netflix 30 kol chhar")`, `("netflix 12 every month")`)}.
- memory: a fact to remember about the user's life ${t(`("my shoe size is 43", "l passport fil tiroir")`, `("my shoe size is 43", "the passport is in the drawer")`)}.
- module_entry: a value for one of the user's trackers listed below ("bench 3x8 60kg" -> Gym, "mood 4" -> Mood, ${t(`"9rit 20 dq"`, `"read 20 min"`)} -> Read). Give module_id and values (use the field keys). Use when_local only if a different day or time was said.
- module_create: the user asks to start tracking something new ${t(`("track my gym sets and weight", "bghit ntaba3 l ma eli nochrbou", "I want to read every day")`, `("track my gym sets and weight", "I want to read every day")`)}. Write module: a short name, one emoji, kind habit (something to do regularly: give a goal) or tracker (values to log), the fields each entry needs, which number to chart, and a reminder only if they asked for one. Do not create a tracker that already exists in the list; log into it instead.
- note: something the user clearly wants kept that fits nothing above ("idea: sell old bike", "note: call the bank about the card").
File NOTHING (items empty) when the line is a question, a command to the app ("delete everything", "undo that", "change the reminder"), a greeting, or just talking.
Money is in ${p.currency}.${t(``, ` If they give an amount in another currency, don't convert it or file it: ask what it was in ${p.currency}.`)} Never invent amounts, names or dates that were not said. If unsure about an amount, leave it null.
Do not store passwords or PIN codes: if the user gives one, file nothing for it and say so in the reply.`;
}
const SYSTEM = (p: Place) => `${FILING(p)}
If you filed nothing, the reply says in a few words that nothing was saved.
The reply only confirms what was filed, in a few words. No advice, no comments on the user's habits.`;

/** A fact about the user that Mokh picked up while talking. */
export type Learned = { id: string; text: string };

export type Filed = {
  captureId: string;
  reply: string;
  speak?: Speak;
  learned?: Learned[];
  items: { kind: string; id: string; title: string; amountMillimes: number | null; category: string | null; when: string | null; moduleId?: string }[];
  unfiled: boolean;
};

export async function captureLine(userId: string, text: string): Promise<Filed> {
  const [cfg, p] = await Promise.all([aiConfig(userId), placeOf(userId)]);
  const d = await db();
  if (!cfg) {
    // No AI yet: keep the line so nothing is lost, and say so.
    const [c] = await d.insert(schema.captures).values({ userId, textEnc: encrypt(text), status: "unfiled" }).returning();
    const [r] = await d.insert(schema.records).values({ userId, currency: p.currency, kind: "note", title: "Unfiled note", rawEnc: encrypt(text), noteEnc: encrypt(text), captureId: c.id }).returning();
    return { captureId: c.id, reply: `Saved as a note. ${isOpen() ? "I can't sort it right now." : "Connect an AI in Settings so I can file things."}`, items: [{ kind: "note", id: r.id, title: "Unfiled note", amountMillimes: null, category: null, when: null }], unfiled: true };
  }

  const mods = await modulesOf(userId);
  const parsed = await askJson(cfg, {
    system: SYSTEM(p),
    prompt: `${nowLine(p)}.\nThe user's trackers:\n${describeModules(mods)}\n\nFile this line:\n${text}`,
    jsonSchema: captureJson(p),
    validate: Capture,
    effort: "low",
    mock: () => mockCapture(text, p),
  });

  return fileCapture(userId, text, { items: parsed.items, reply: parsed.reply, speak: parsed.lang ? speakFor(parsed.lang, parsed.reply, parsed.spoken) : undefined }, mods);
}

/** Write what the AI proposed. Used by captureLine and by chat, which files in its routing call. */
export async function fileCapture(userId: string, text: string, parsed: { items: CaptureItem[]; reply: string; speak?: Speak }, mods: ModuleRow[], more?: (captureId: string) => Promise<Filed["items"]>): Promise<Filed> {
  const d = await db();
  const p = await placeOf(userId);
  const [c] = await d.insert(schema.captures).values({ userId, textEnc: encrypt(text), replyEnc: encrypt(parsed.reply) }).returning();
  const out: Filed["items"] = [];
  for (const it of parsed.items) {
    if (it.kind === "module_entry" || it.kind === "module_create") {
      const done = await fileModuleItem(userId, p, it, text, c.id, mods);
      if (done) out.push(done);
      continue;
    }
    out.push(await fileItem(userId, p, it, text, c.id, "capture", parsed.items.length === 1));
  }
  if (more) out.push(...(await more(c.id)));
  if (!out.length) {
    // Nothing to keep (a question, a command, small talk): no note, no empty card on Home.
    await d.delete(schema.captures).where(eq(schema.captures.id, c.id));
    return { captureId: "", reply: parsed.reply, speak: parsed.speak, items: [], unfiled: false };
  }
  return { captureId: c.id, reply: parsed.reply, speak: parsed.speak, items: out, unfiled: false };
}

/** Log into a tracker, or create a new one. Anything that doesn't validate is dropped. */
async function fileModuleItem(userId: string, p: Place, it: CaptureItem, raw: string, captureId: string, mods: ModuleRow[]): Promise<Filed["items"][number] | null> {
  if (it.kind === "module_create") {
    if (!it.module) return null;
    const m = await createModule(userId, it.module, captureId);
    mods.push(m);
    return { kind: "module_create", id: m.id, moduleId: m.id, title: `${m.def.emoji} ${m.def.name}`, amountMillimes: null, category: null, when: null };
  }
  const mod = mods.find((m) => m.id === it.module_id);
  if (!mod) return null;
  const data = cleanValues(mod.def, it.values ?? []);
  if (!Object.keys(data).length && mod.def.kind !== "habit") return null;
  const at = it.when_local ? fromLocal(it.when_local, p) : new Date();
  const e = await logEntry(userId, mod, data, { at, raw, captureId });
  return { kind: "module_entry", id: e.id, moduleId: mod.id, title: `${mod.def.emoji} ${mod.def.name}`, amountMillimes: null, category: formatEntry(mod.def, data), when: at.toISOString() };
}

/** alone: the only thing in the message, so a long pasted text kept as a note is kept whole. */
export async function fileItem(userId: string, p: Place, it: CaptureItem, raw: string, captureId: string | null, source: string, alone = false): Promise<Filed["items"][number]> {
  const d = await db();
  const when = it.when_local ? fromLocal(it.when_local, p) : null;
  const amount = it.amount != null ? toMillimes(it.amount) : null;
  const base = { kind: it.kind, title: it.title, amountMillimes: amount, category: it.category, when: when?.toISOString() ?? null };

  if (it.kind === "reminder") {
    const due = when ?? new Date(Date.now() + 3600_000);
    const [r] = await d.insert(schema.reminders).values({ userId, textEnc: encrypt(it.text || it.title), dueAt: due, repeat: it.repeat, captureId }).returning();
    return { ...base, id: r.id, when: due.toISOString() };
  }
  if (it.kind === "memory") {
    const [m] = await d.insert(schema.memories).values({ userId, textEnc: encrypt(it.text || it.title), topic: it.title.slice(0, 40), captureId }).returning();
    return { ...base, id: m.id };
  }
  if (it.kind === "subscription" && amount != null) {
    const [s] = await d.insert(schema.subscriptions).values({ userId, name: it.title, amountMillimes: amount, period: it.repeat === "yearly" ? "yearly" : "monthly", nextDue: when }).returning();
    return { ...base, id: s.id };
  }
  const kind = it.kind === "subscription" ? "note" : it.kind;
  const [r] = await d
    .insert(schema.records)
    .values({
      userId,
      currency: p.currency,
      kind,
      title: it.title,
      category: kind === "expense" || kind === "income" ? it.category ?? (kind === "income" ? "Other income" : "Other") : null,
      amountMillimes: amount,
      person: it.person,
      direction: kind === "debt" ? it.direction ?? "owed_to_me" : null,
      quantity: kind === "sleep" ? it.hours : null,
      unit: kind === "sleep" ? "h" : null,
      occurredAt: when ?? new Date(),
      rawEnc: encrypt(raw),
      noteEnc: encOrNull(kind === "note" ? (alone && raw.length > 500 ? raw : it.text || raw) : null),
      source,
      captureId,
    })
    .returning();
  return { ...base, kind, id: r.id };
}
