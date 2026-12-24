"use server";
import { revalidatePath } from "next/cache";
import { isWeekKey, writeReport } from "@/lib/report";
import { goTo } from "@/lib/goto";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { undoCaptureFor } from "@/lib/undo";
import { removeRecords } from "@/lib/moves";
import { checkPassword, encrypt, encOrNull } from "@/lib/crypto";
import { eraseAll } from "@/lib/ownData";
import { toMillimes } from "@/lib/format";
import { checkBudgets, setBudget } from "@/lib/budgets";
import { isOpen } from "@/lib/open";
import { isOwner } from "@/lib/owner";
import { sendDaily } from "@/lib/brief";
import { pushToUser } from "@/lib/push";
import { createKey, revokeKey } from "@/lib/captureKeys";
import { fromLocal } from "@/lib/time";
import { aiConfig, testConnection, AiFailed } from "@/lib/ai/provider";
import { testVoiceKey, VoiceFailed } from "@/lib/voice";
import { cleanRegion, reserve, SpeechFailed, synthesize } from "@/lib/speech";
import { cleanValues, createModule, localDay, logEntry, moduleOf, TEMPLATES, type EntryData } from "@/lib/modules";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => {
  const v = Number(str(f, k).replace(",", "."));
  return Number.isFinite(v) ? v : null;
};
const refresh = () => ["/", "/money", "/reminders", "/memory", "/habits"].forEach((p) => revalidatePath(p));

/** Undo a whole capture: everything it filed goes away (soft delete for records). */
export async function undoCapture(captureId: string) {
  const u = await requireUser();
  await undoCaptureFor(u.id, captureId);
  refresh();
}

/** Fix a wrong filing: kind, title, category, amount, date, person. */
export async function saveRecord(form: FormData) {
  const u = await requireUser();
  const id = str(form, "id");
  const kind = str(form, "kind");
  if (!["expense", "income", "debt", "sleep", "note"].includes(kind)) return;
  const amount = num(form, "amount");
  const when = str(form, "when");
  const d = await db();
  await d.update(schema.records).set({
    kind,
    title: str(form, "title") || "Untitled",
    category: kind === "expense" || kind === "income" ? str(form, "category") || "Other" : null,
    amountMillimes: amount != null && kind !== "sleep" ? toMillimes(amount) : null,
    quantity: kind === "sleep" ? num(form, "hours") : null,
    unit: kind === "sleep" ? "h" : null,
    person: kind === "debt" ? str(form, "person") || null : null,
    direction: kind === "debt" ? (str(form, "direction") === "i_owe" ? "i_owe" : "owed_to_me") : null,
    noteEnc: encOrNull(str(form, "note") || null),
    ...(when ? { occurredAt: fromLocal(when, u.place) } : {}),
  }).where(and(eq(schema.records.id, id), eq(schema.records.userId, u.id)));
  await checkBudgets(u.id).catch(() => {});
  refresh();
  return goTo(str(form, "back") || "/");
}

export async function deleteRecord(form: FormData) {
  const u = await requireUser();
  await removeRecords(u.id, eq(schema.records.id, str(form, "id")));
  refresh();
  return goTo(str(form, "back") || "/");
}

export async function addManual(form: FormData) {
  const u = await requireUser();
  const kind = str(form, "kind") === "income" ? "income" : "expense";
  const amount = num(form, "amount");
  if (amount == null || amount <= 0) return goTo("/money/add?error=amount");
  const when = str(form, "when");
  const d = await db();
  await d.insert(schema.records).values({
    userId: u.id, currency: u.place.currency, kind, source: "manual",
    title: str(form, "title") || str(form, "category") || "Expense",
    category: str(form, "category") || "Other",
    amountMillimes: toMillimes(amount!),
    occurredAt: when ? fromLocal(when, u.place) : new Date(),
    noteEnc: encOrNull(str(form, "note") || null),
  });
  await checkBudgets(u.id).catch(() => {});
  refresh();
  return goTo("/money");
}

/** A new capture key for the iPhone Shortcut. Returned once, never stored readable. */
export async function newCaptureKey(): Promise<{ key?: string; error?: string }> {
  const u = await requireUser();
  if (isOpen()) return { error: "Not available here." };
  try {
    const key = await createKey(u.id, "iPhone Shortcut");
    revalidatePath("/settings");
    return { key };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function removeCaptureKey(id: string) {
  const u = await requireUser();
  await revokeKey(u.id, id);
  revalidatePath("/settings");
}

/** Hour of Mokh's daily message (6–22, their time), or off. */
export async function saveBrief(form: FormData) {
  const u = await requireUser();
  const h = Number(str(form, "hour"));
  const briefHour = str(form, "hour") && Number.isInteger(h) && h >= 6 && h <= 22 ? h : null;
  const d = await db();
  await d.insert(schema.settings).values({ userId: u.id, briefHour }).onConflictDoUpdate({ target: schema.settings.userId, set: { briefHour } });
  revalidatePath("/settings");
}

/** Send Mokh's daily message now, to see what it looks like. */
export async function sendBriefNow(): Promise<string> {
  const u = await requireUser();
  const b = await sendDaily(u.id, "brief-test");
  if (!b) return "Mokh has nothing new to say right now, so he would stay quiet.";
  return b.sent ? `Sent: “${b.body}”` : `No device gets notifications yet (turn them on in Reminders). It would say: “${b.body}”`;
}

const tries = new Map<string, { n: number; since: number }>();

/** Erases everything the user saved. Asks for the password again, so an unlocked phone is not enough. */
export async function eraseMyData(form: FormData): Promise<{ error?: string }> {
  const u = await requireUser();
  if (str(form, "word").toUpperCase() !== "DELETE") return { error: "Type DELETE to confirm." };
  const t = tries.get(u.id);
  const wrong = t && Date.now() - t.since < 10 * 60_000 ? t : { n: 0, since: Date.now() };
  if (wrong.n >= 5) return { error: "Too many wrong passwords. Wait ten minutes." };
  const d = await db();
  const [row] = await d.select({ hash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.id, u.id)).limit(1);
  if (!row || !checkPassword(String(form.get("password") ?? ""), row.hash)) {
    tries.set(u.id, { ...wrong, n: wrong.n + 1 });
    return { error: "Wrong password. Nothing was deleted." };
  }
  tries.delete(u.id);
  try {
    await eraseAll(u.id);
  } catch (e) {
    console.error("erase failed", (e as Error).name);
    return { error: "Something went wrong. Nothing was deleted." };
  }
  refresh();
  revalidatePath("/talk");
  return {};
}

/** Set or remove (empty / 0) the monthly budget of one category. */
export async function saveBudget(form: FormData) {
  const u = await requireUser();
  const category = str(form, "category").slice(0, 60);
  if (!category) return;
  const amount = num(form, "limit");
  await setBudget(u.id, category, amount && amount > 0 ? toMillimes(amount) : null);
  await checkBudgets(u.id).catch(() => {});
  revalidatePath("/money");
}

export async function settleDebt(form: FormData) {
  const u = await requireUser();
  const d = await db();
  await d.update(schema.records).set({ settled: true }).where(and(eq(schema.records.id, str(form, "id")), eq(schema.records.userId, u.id)));
  refresh();
}

export async function addSubscription(form: FormData) {
  const u = await requireUser();
  const amount = num(form, "amount");
  const name = str(form, "name");
  if (!name || amount == null || amount <= 0) return;
  const d = await db();
  await d.insert(schema.subscriptions).values({ userId: u.id, name, amountMillimes: toMillimes(amount), period: str(form, "period") === "yearly" ? "yearly" : "monthly" });
  refresh();
}

export async function stopSubscription(form: FormData) {
  const u = await requireUser();
  const d = await db();
  await d.update(schema.subscriptions).set({ active: false }).where(and(eq(schema.subscriptions.id, str(form, "id")), eq(schema.subscriptions.userId, u.id)));
  refresh();
}

export async function addReminder(form: FormData) {
  const u = await requireUser();
  const text = str(form, "text");
  const when = str(form, "when");
  if (!text || !when) return;
  const repeat = ["none", "daily", "weekly", "monthly", "yearly"].includes(str(form, "repeat")) ? str(form, "repeat") : "none";
  const d = await db();
  await d.insert(schema.reminders).values({ userId: u.id, textEnc: encrypt(text), dueAt: fromLocal(when, u.place), repeat });
  refresh();
}

export async function finishReminder(form: FormData) {
  const u = await requireUser();
  const d = await db();
  await d.update(schema.reminders).set({ doneAt: new Date() }).where(and(eq(schema.reminders.id, str(form, "id")), eq(schema.reminders.userId, u.id)));
  refresh();
}

export async function deleteReminder(form: FormData) {
  const u = await requireUser();
  const d = await db();
  await d.delete(schema.reminders).where(and(eq(schema.reminders.id, str(form, "id")), eq(schema.reminders.userId, u.id)));
  refresh();
}

export async function addMemory(form: FormData) {
  const u = await requireUser();
  const text = str(form, "text");
  if (!text) return;
  const d = await db();
  await d.insert(schema.memories).values({ userId: u.id, textEnc: encrypt(text), topic: str(form, "topic") || null });
  refresh();
}

export async function deleteMemory(form: FormData) {
  const u = await requireUser();
  const d = await db();
  await d.update(schema.memories).set({ deletedAt: new Date() }).where(and(eq(schema.memories.id, str(form, "id")), eq(schema.memories.userId, u.id)));
  refresh();
}

export type SettingsState = { ok?: string; error?: string };
const NO_KEYS: SettingsState = { error: "There is nothing to set up here." }; // only the owner of a copy sets keys

/** Keys are write-only: an empty key field keeps the saved one. */
export async function saveSettings(_: SettingsState, form: FormData): Promise<SettingsState> {
  const u = await requireUser();
  if (!(await isOwner(u.id))) return NO_KEYS;
  const provider = ["none", "sidecar", "anthropic"].includes(str(form, "provider")) ? str(form, "provider") : "none";
  const url = str(form, "sidecarUrl");
  if (provider === "sidecar" && url && !/^https?:\/\//.test(url)) return { error: "The sidecar URL must start with http:// or https://" };
  const d = await db();
  const patch: Partial<typeof schema.settings.$inferInsert> = { aiProvider: provider, aiModel: str(form, "model") || null, sidecarUrl: url || null, updatedAt: new Date() };
  if (str(form, "sidecarKey")) patch.sidecarKeyEnc = encrypt(str(form, "sidecarKey"));
  if (str(form, "anthropicKey")) patch.anthropicKeyEnc = encrypt(str(form, "anthropicKey"));
  if (form.get("forgetKeys") === "on") Object.assign(patch, { sidecarKeyEnc: null, anthropicKeyEnc: null });
  await d.insert(schema.settings).values({ userId: u.id, ...patch }).onConflictDoUpdate({ target: schema.settings.userId, set: patch });
  revalidatePath("/settings");
  if (provider === "none") return { ok: "Saved. No AI connected." };
  const cfg = await aiConfig(u.id);
  if (!cfg) return { error: "Saved, but something is missing (URL or key)." };
  try {
    return { ok: `Saved. ${await testConnection(cfg)}` };
  } catch (e) {
    return { error: `Saved, but the test failed: ${e instanceof AiFailed ? e.message : "unexpected error"}` };
  }
}

/** Groq key for Talk's speech-to-text. Write-only, tested before it is kept. */
export async function saveVoiceKey(_: SettingsState, form: FormData): Promise<SettingsState> {
  const u = await requireUser();
  if (!(await isOwner(u.id))) return NO_KEYS;
  const d = await db();
  let patch: Partial<typeof schema.settings.$inferInsert>;
  if (form.get("forget") === "on") patch = { voiceKeyEnc: null, updatedAt: new Date() };
  else {
    const key = str(form, "voiceKey");
    if (!key) return { error: "Paste your Groq key first." };
    try {
      await testVoiceKey(key);
    } catch (e) {
      if (e instanceof VoiceFailed && /refused/.test(e.message)) return { error: "Groq refused that key. Copy it again from console.groq.com/keys." };
      return { error: e instanceof VoiceFailed ? e.message : "Couldn't test that key." };
    }
    patch = { voiceKeyEnc: encrypt(key), updatedAt: new Date() };
  }
  await d.insert(schema.settings).values({ userId: u.id, ...patch }).onConflictDoUpdate({ target: schema.settings.userId, set: patch });
  revalidatePath("/settings");
  revalidatePath("/talk");
  return { ok: patch.voiceKeyEnc ? "Saved and working. Reopen Talk to use it." : "Groq key deleted. Talk uses this phone's own speech recognition." };
}

/** Azure Speech key and region for Mokh's Darija voice. Write-only, tested with one word before it is kept. */
export async function saveSpeechKey(_: SettingsState, form: FormData): Promise<SettingsState> {
  const u = await requireUser();
  if (!(await isOwner(u.id))) return NO_KEYS;
  const d = await db();
  let patch: Partial<typeof schema.settings.$inferInsert> = { speechKeyEnc: null, speechRegion: null, updatedAt: new Date() };
  const forget = form.get("forget") === "on";
  if (!forget) {
    const key = str(form, "speechKey");
    const region = cleanRegion(str(form, "speechRegion"));
    if (!key) return { error: "Paste your Azure Speech key first." };
    if (!/^[\x21-\x7e]+$/.test(key)) return { error: "That doesn't look like a key. Copy KEY 1 again." };
    if (!region) return { error: "Type the region shown next to the key, for example francecentral." };
    try {
      await synthesize({ key, region }, "أهلا");
    } catch (e) {
      return { error: e instanceof SpeechFailed ? e.message : "Couldn't test that key." };
    }
    patch = { speechKeyEnc: encrypt(key), speechRegion: region, updatedAt: new Date() };
  }
  await d.insert(schema.settings).values({ userId: u.id, ...patch }).onConflictDoUpdate({ target: schema.settings.userId, set: patch });
  if (!forget) await reserve(u.id, 4); // the test word counts too
  revalidatePath("/settings");
  revalidatePath("/talk");
  return { ok: forget ? "Key deleted. Darija is back on the phone's Arabic voice." : "Saved and working. Hedi reads Mokh's Darija answers now." };
}

// ---------- Habits & modules ----------

/** One-tap starter trackers (Mood, Gym, Read). */
export async function addTemplate(key: string) {
  const u = await requireUser();
  const t = TEMPLATES[key];
  if (!t) return;
  const m = await createModule(u.id, t, null);
  refresh();
  return goTo(`/habits/${m.id}`);
}

/** Log an entry from a module's generic form. Field inputs are named f_<key>. */
export async function logModuleEntry(form: FormData) {
  const u = await requireUser();
  const mod = await moduleOf(u.id, str(form, "moduleId"));
  if (!mod) return;
  const raw: EntryData = {};
  for (const f of mod.def.fields) {
    const v = form.get(`f_${f.key}`);
    if (v != null && String(v).trim() !== "") raw[f.key] = String(v);
  }
  const data = cleanValues(mod.def, raw);
  if (!Object.keys(data).length && mod.def.kind !== "habit") return;
  const day = str(form, "day");
  // A past day is logged at noon that day; today (or anything odd) is logged now.
  const past = /^\d{4}-\d{2}-\d{2}$/.test(day) && day < localDay(new Date(), u.place);
  await logEntry(u.id, mod, data, { at: past ? fromLocal(`${day}T12:00`, u.place) : new Date() });
  refresh();
  revalidatePath(`/habits/${mod.id}`);
}

export async function deleteEntry(entryId: string, moduleId: string) {
  const u = await requireUser();
  const d = await db();
  await d.update(schema.moduleEntries).set({ deletedAt: new Date() }).where(and(eq(schema.moduleEntries.id, entryId), eq(schema.moduleEntries.userId, u.id)));
  refresh();
  revalidatePath(`/habits/${moduleId}`);
}

/** Remove a tracker: hidden with its entries kept (archived), and its reminder stopped. */
export async function removeModule(moduleId: string) {
  const u = await requireUser();
  const d = await db();
  await d.update(schema.modules).set({ archivedAt: new Date() }).where(and(eq(schema.modules.id, moduleId), eq(schema.modules.userId, u.id)));
  await d.delete(schema.reminders).where(and(eq(schema.reminders.moduleId, moduleId), eq(schema.reminders.userId, u.id)));
  refresh();
  return goTo("/habits");
}

/** Write (or rewrite) the weekly report for a week: server facts, then the AI's read. */
export async function writeWeek(form: FormData) {
  const u = await requireUser();
  const ws = str(form, "week");
  if (!isWeekKey(ws)) return;
  await writeReport(u.id, ws);
  revalidatePath("/report");
}
