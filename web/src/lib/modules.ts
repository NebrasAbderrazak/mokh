import "server-only";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { decrypt, encrypt, encOrNull } from "./crypto";
import type { Place } from "./place";
import { fromLocal, localText } from "./time";
import { placeOf } from "./where";

/**
 * Level-1 self-build. A module is data, not code: a definition (fields, chart,
 * goal, reminder) that the AI writes as JSON or that comes from a template.
 * This file validates definitions and entries, and computes streaks and charts
 * on the server, so the numbers shown are never made up by the model.
 */

export const FIELD_TYPES = ["number", "text", "choice", "yesno", "rating"] as const;
export const AGGS = ["sum", "avg", "max", "count"] as const;

const Field = z.object({
  key: z.string().max(40),
  label: z.string().min(1).max(40),
  type: z.enum(FIELD_TYPES),
  unit: z.string().max(12).nullable(),
  options: z.array(z.string().min(1).max(30)).max(8),
});
export const ModuleDefSchema = z.object({
  name: z.string().min(1).max(40),
  emoji: z.string().min(1).max(8),
  kind: z.enum(["habit", "tracker"]),
  fields: z.array(Field).max(8),
  chart: z.object({ field: z.string().max(40).nullable(), agg: z.enum(AGGS) }),
  goal: z.object({ per: z.enum(["day", "week"]), times: z.number().min(1).max(100000), field: z.string().max(40).nullable().default(null) }).nullable(),
  reminder: z.object({ time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), repeat: z.enum(["daily", "weekly"]) }).nullable(),
});
export type ModuleDef = z.infer<typeof ModuleDefSchema>;
export type ModuleField = ModuleDef["fields"][number];

const nullable = (t: object) => ({ anyOf: [t, { type: "null" }] });
/** The same shape as ModuleDefSchema, as JSON Schema for the AI's structured output. */
export const moduleDefJson = {
  type: "object",
  additionalProperties: false,
  required: ["name", "emoji", "kind", "fields", "chart", "goal", "reminder"],
  properties: {
    name: { type: "string", description: "Short name, e.g. 'Gym', 'Water', 'Mood'." },
    emoji: { type: "string", description: "One emoji." },
    kind: { type: "string", enum: ["habit", "tracker"], description: "habit = something to do regularly, with a goal and a streak. tracker = values to log and chart." },
    fields: {
      type: "array",
      description: "What each entry records (0 to 8 fields). A plain yes/no habit can have no fields.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["key", "label", "type", "unit", "options"],
        properties: {
          key: { type: "string", description: "snake_case id, e.g. 'weight'." },
          label: { type: "string" },
          type: { type: "string", enum: FIELD_TYPES, description: "rating = 1 to 5." },
          unit: nullable({ type: "string", description: "e.g. 'kg', 'min', 'glasses'." }),
          options: { type: "array", items: { type: "string" }, description: "Only for choice fields; otherwise empty." },
        },
      },
    },
    chart: {
      type: "object",
      additionalProperties: false,
      required: ["field", "agg"],
      properties: {
        field: nullable({ type: "string", description: "Key of a number or rating field to chart, or null to chart how many times it was logged." }),
        agg: { type: "string", enum: AGGS, description: "How to combine a day's entries." },
      },
    },
    goal: nullable({
      type: "object",
      additionalProperties: false,
      required: ["per", "times", "field"],
      properties: {
        per: { type: "string", enum: ["day", "week"] },
        times: { type: "number", description: "The target: how many days a week, how many times a day, or how much of the goal field (e.g. 8 glasses)." },
        field: nullable({ type: "string", description: "Key of the number field the goal adds up (e.g. 'glasses' for 8 glasses a day), or null to count days (weekly goals) or logs (daily goals)." }),
      },
    }),
    reminder: nullable({
      type: "object",
      additionalProperties: false,
      required: ["time", "repeat"],
      properties: { time: { type: "string", description: "Local 'HH:MM'." }, repeat: { type: "string", enum: ["daily", "weekly"] } },
    }),
  },
};

const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 24) || "field";

/** Make any definition safe to render: unique keys, sane chart, choice fields with options. */
export function normalizeDef(input: ModuleDef): ModuleDef {
  const seen = new Set<string>();
  const fields = input.fields.map((f) => {
    let key = slug(f.key || f.label);
    for (let i = 2; seen.has(key); i++) key = `${slug(f.key || f.label).slice(0, 21)}_${i}`;
    seen.add(key);
    const options = [...new Set(f.options.map((o) => o.trim()).filter(Boolean))];
    const type = f.type === "choice" && options.length < 2 ? "text" : f.type;
    return { key, label: f.label.trim(), type, unit: f.type === "number" ? f.unit?.trim() || null : null, options: type === "choice" ? options : [] };
  });
  const byOld = new Map(input.fields.map((f, i) => [f.key, fields[i].key]));
  const chartKey = input.chart.field ? byOld.get(input.chart.field) ?? null : null;
  const chartField = fields.find((f) => f.key === chartKey && (f.type === "number" || f.type === "rating"));
  return {
    name: input.name.trim(),
    emoji: [...input.emoji.trim()].slice(0, 2).join("") || "✨",
    kind: input.kind,
    fields,
    chart: chartField ? { field: chartField.key, agg: input.chart.agg === "count" ? "sum" : input.chart.agg } : { field: null, agg: "count" },
    goal: normalizeGoal(input, byOld, fields),
    reminder: input.reminder,
  };
}

function normalizeGoal(input: ModuleDef, byOld: Map<string, string>, fields: ModuleField[]): ModuleDef["goal"] {
  const g = input.goal ?? (input.kind === "habit" ? { per: "day" as const, times: 1, field: null } : null);
  if (!g) return null;
  const key = g.field ? byOld.get(g.field) ?? null : null;
  const field = fields.find((f) => f.key === key && f.type === "number")?.key ?? null;
  // Without a field the goal counts days (week) or logs (day), so keep it a small whole number.
  const times = field ? Math.max(0.1, Math.round(g.times * 100) / 100) : Math.min(g.per === "week" ? 7 : 14, Math.max(1, Math.round(g.times)));
  return { per: g.per, times, field };
}

export type EntryData = Record<string, number | string | boolean>;
export type RawValue = { key: string; number: number | null; text: string | null };

/** Keep only values that fit the module's fields; returns null if nothing usable and the module needs values. */
export function cleanValues(def: ModuleDef, values: RawValue[] | EntryData): EntryData {
  const list: RawValue[] = Array.isArray(values)
    ? values
    : Object.entries(values).map(([key, v]) => ({ key, number: typeof v === "number" ? v : null, text: typeof v === "number" ? null : String(v) }));
  const out: EntryData = {};
  for (const f of def.fields) {
    const v = list.find((x) => x.key === f.key);
    if (!v) continue;
    const n = v.number ?? (v.text != null && v.text.trim() !== "" && !Number.isNaN(Number(v.text.replace(",", "."))) ? Number(v.text.replace(",", ".")) : null);
    if (f.type === "number" && n != null && Number.isFinite(n) && Math.abs(n) < 1e9) out[f.key] = Math.round(n * 1000) / 1000;
    if (f.type === "rating" && n != null) out[f.key] = Math.min(5, Math.max(1, Math.round(n)));
    if (f.type === "text" && v.text?.trim()) out[f.key] = v.text.trim().slice(0, 300);
    if (f.type === "choice") {
      const t = (v.text ?? "").trim().toLowerCase();
      const hit = f.options.find((o) => o.toLowerCase() === t);
      if (hit) out[f.key] = hit;
    }
    if (f.type === "yesno") {
      const t = (v.text ?? String(v.number ?? "")).trim().toLowerCase();
      if (["yes", "true", "1", "y", "oui", "ey", "ih", "na3m"].includes(t)) out[f.key] = true;
      else if (["no", "false", "0", "n", "non", "le", "la"].includes(t)) out[f.key] = false;
    }
  }
  return out;
}

/** True when the unit already names the field ("Glasses" in glasses), so the label can be dropped. */
export function unitSaysIt(f: ModuleField): boolean {
  if (!f.unit) return false;
  const a = f.label.toLowerCase().replace(/s$/, ""), b = f.unit.toLowerCase().replace(/s$/, "");
  return a === b || a.includes(b) || b.includes(a);
}
export const fieldLabel = (f: ModuleField) => (f.unit && !unitSaysIt(f) ? `${f.label} (${f.unit})` : f.label);

export function formatEntry(def: ModuleDef, data: EntryData): string {
  const parts: string[] = [];
  for (const f of def.fields) {
    const v = data[f.key];
    if (v == null) continue;
    if (f.type === "number") parts.push(unitSaysIt(f) ? `${v} ${f.unit}` : `${f.label} ${v}${f.unit ? ` ${f.unit}` : ""}`);
    else if (f.type === "rating") parts.push(`${f.label} ${v}/5`);
    else if (f.type === "yesno") parts.push(`${f.label}: ${v ? "yes" : "no"}`);
    else parts.push(String(v));
  }
  return parts.join(" · ") || "Done";
}

// ---------- time helpers (Tunis days, Monday weeks) ----------
export const localDay = (d: Date, p: Place) => localText(d, p).slice(0, 10); // YYYY-MM-DD
const dayNum = (key: string) => Math.round(Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10)) / 864e5);
const weekNum = (key: string) => Math.floor((dayNum(key) + 3) / 7); // weeks start on Monday (1970-01-01 was a Thursday)

export type Entry = { id: string; at: Date; data: EntryData; raw: string };

export type ModuleStats = {
  count: number;
  streak: number; // in goal periods (days or weeks), 0 if no goal
  doneThisPeriod: number; // entries today / this week, for the goal
  series: { day: string; value: number }[]; // last 14 days, oldest first
  fields: Record<string, { sum: number; avg: number; max: number; min: number; n: number }>;
  last: Entry | null;
};

function aggregate(values: number[], agg: ModuleDef["chart"]["agg"]): number {
  if (!values.length) return 0;
  if (agg === "sum") return values.reduce((a, b) => a + b, 0);
  if (agg === "max") return Math.max(...values);
  if (agg === "avg") return values.reduce((a, b) => a + b, 0) / values.length;
  return values.length;
}

export function statsOf(def: ModuleDef, entries: Entry[], p: Place, now = new Date()): ModuleStats {
  const today = localDay(now, p);
  const byDay = new Map<string, Entry[]>();
  for (const e of entries) {
    const k = localDay(e.at, p);
    byDay.set(k, [...(byDay.get(k) ?? []), e]);
  }

  const series: ModuleStats["series"] = [];
  for (let i = 13; i >= 0; i--) {
    const k = localDay(new Date(now.getTime() - i * 864e5), p);
    const list = byDay.get(k) ?? [];
    const f = def.chart.field;
    const vals = f ? list.map((e) => e.data[f]).filter((v): v is number => typeof v === "number") : list.map(() => 1);
    series.push({ day: k, value: Math.round(aggregate(vals, f ? def.chart.agg : "count") * 10) / 10 });
  }

  let streak = 0;
  let doneThisPeriod = 0;
  if (def.goal) {
    const { per, times } = def.goal;
    const periodOf = (k: string) => (per === "day" ? dayNum(k) : weekNum(k));
    // Progress per period: the goal field's sum, or days with a log (weekly), or logs (daily).
    const counts = new Map<number, number>();
    const gf = def.goal.field;
    for (const [k, list] of byDay) {
      const add = gf ? list.reduce((a, e) => a + (typeof e.data[gf] === "number" ? (e.data[gf] as number) : 0), 0) : per === "week" ? 1 : list.length;
      counts.set(periodOf(k), (counts.get(periodOf(k)) ?? 0) + add);
    }
    const cur = periodOf(today);
    doneThisPeriod = Math.round((counts.get(cur) ?? 0) * 100) / 100;
    // The current period counts once its goal is met; until then the streak runs to the last period.
    let p = doneThisPeriod >= times ? cur : cur - 1;
    while ((counts.get(p) ?? 0) >= times) {
      streak++;
      p--;
    }
  }

  const fields: ModuleStats["fields"] = {};
  for (const f of def.fields) {
    if (f.type !== "number" && f.type !== "rating") continue;
    const vals = entries.map((e) => e.data[f.key]).filter((v): v is number => typeof v === "number");
    if (!vals.length) continue;
    const sum = vals.reduce((a, b) => a + b, 0);
    fields[f.key] = { sum: Math.round(sum * 100) / 100, avg: Math.round((sum / vals.length) * 100) / 100, max: Math.max(...vals), min: Math.min(...vals), n: vals.length };
  }
  return { count: entries.length, streak, doneThisPeriod, series, fields, last: entries[0] ?? null };
}

// ---------- templates ----------
export const TEMPLATES: Record<string, ModuleDef> = {
  mood: {
    name: "Mood", emoji: "🙂", kind: "tracker",
    fields: [
      { key: "mood", label: "Mood", type: "rating", unit: null, options: [] },
      { key: "note", label: "Why", type: "text", unit: null, options: [] },
    ],
    chart: { field: "mood", agg: "avg" }, goal: null, reminder: { time: "21:30", repeat: "daily" },
  },
  gym: {
    name: "Gym", emoji: "🏋️", kind: "habit",
    fields: [
      { key: "exercise", label: "Exercise", type: "text", unit: null, options: [] },
      { key: "sets", label: "Sets", type: "number", unit: null, options: [] },
      { key: "reps", label: "Reps", type: "number", unit: null, options: [] },
      { key: "weight", label: "Weight", type: "number", unit: "kg", options: [] },
    ],
    chart: { field: "weight", agg: "max" }, goal: { per: "week", times: 3, field: null }, reminder: null,
  },
  read: {
    name: "Read", emoji: "📖", kind: "habit",
    fields: [{ key: "minutes", label: "Minutes", type: "number", unit: "min", options: [] }],
    chart: { field: "minutes", agg: "sum" }, goal: { per: "day", times: 1, field: null }, reminder: null,
  },
};

// ---------- storage ----------
export type ModuleRow = { id: string; def: ModuleDef; createdAt: Date; captureId: string | null };

export function readDefSafe(enc: string): ModuleDef | null {
  return readDef(enc);
}

function readDef(enc: string): ModuleDef | null {
  try {
    return ModuleDefSchema.parse(JSON.parse(decrypt(enc)));
  } catch {
    return null;
  }
}

export async function modulesOf(userId: string): Promise<ModuleRow[]> {
  const d = await db();
  const rows = await d.select().from(schema.modules).where(and(eq(schema.modules.userId, userId), isNull(schema.modules.archivedAt))).orderBy(asc(schema.modules.position), asc(schema.modules.createdAt));
  return rows.flatMap((r) => {
    const def = readDef(r.defEnc);
    return def ? [{ id: r.id, def, createdAt: r.createdAt, captureId: r.captureId }] : [];
  });
}

export async function moduleOf(userId: string, id: string): Promise<ModuleRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const d = await db();
  const [r] = await d.select().from(schema.modules).where(and(eq(schema.modules.id, id), eq(schema.modules.userId, userId), isNull(schema.modules.archivedAt))).limit(1);
  const def = r ? readDef(r.defEnc) : null;
  return r && def ? { id: r.id, def, createdAt: r.createdAt, captureId: r.captureId } : null;
}

export async function entriesOf(userId: string, moduleId: string, limit = 500): Promise<Entry[]> {
  const d = await db();
  const rows = await d
    .select()
    .from(schema.moduleEntries)
    .where(and(eq(schema.moduleEntries.moduleId, moduleId), eq(schema.moduleEntries.userId, userId), isNull(schema.moduleEntries.deletedAt)))
    .orderBy(desc(schema.moduleEntries.occurredAt))
    .limit(limit);
  return rows.map((r) => {
    let data: EntryData = {};
    try {
      data = JSON.parse(decrypt(r.dataEnc)) as EntryData;
    } catch {}
    return { id: r.id, at: r.occurredAt, data, raw: decrypt(r.rawEnc) };
  });
}

/** Next local HH:MM after now, as a Date. */
function nextAt(time: string, p: Place, now = new Date()): Date {
  for (let i = 0; i < 3; i++) {
    const day = localDay(new Date(now.getTime() + i * 864e5), p);
    const at = fromLocal(`${day}T${time}`, p);
    if (at > now) return at;
  }
  return new Date(now.getTime() + 864e5);
}

export async function createModule(userId: string, def: ModuleDef, captureId: string | null): Promise<ModuleRow> {
  const d = await db();
  const clean = normalizeDef(def);
  const existing = await modulesOf(userId);
  const [m] = await d.insert(schema.modules).values({ userId, defEnc: encrypt(JSON.stringify(clean)), position: existing.length, captureId }).returning();
  if (clean.reminder) {
    await d.insert(schema.reminders).values({ userId, textEnc: encrypt(`${clean.emoji} Time to log ${clean.name}`), dueAt: nextAt(clean.reminder.time, await placeOf(userId)), repeat: clean.reminder.repeat, moduleId: m.id, captureId });
  }
  return { id: m.id, def: clean, createdAt: m.createdAt, captureId };
}

export async function logEntry(userId: string, mod: ModuleRow, data: EntryData, opts: { at?: Date | null; raw?: string | null; captureId?: string | null } = {}) {
  const d = await db();
  const [e] = await d
    .insert(schema.moduleEntries)
    .values({ userId, moduleId: mod.id, dataEnc: encrypt(JSON.stringify(data)), occurredAt: opts.at ?? new Date(), rawEnc: encOrNull(opts.raw ?? null), captureId: opts.captureId ?? null })
    .returning();
  return e;
}

/** What the AI is told about the user's modules (names, ids, fields; no entries). */
export function describeModules(mods: ModuleRow[]): string {
  if (!mods.length) return "The user has no trackers yet.";
  return mods
    .map((m) => `- id ${m.id}: ${m.def.emoji} ${m.def.name} (${m.def.kind}) fields: ${m.def.fields.map((f) => `${f.key} [${f.type}${f.unit ? `, ${f.unit}` : ""}${f.options.length ? `: ${f.options.join("/")}` : ""}]`).join(", ") || "none (just 'done')"}`)
    .join("\n");
}
