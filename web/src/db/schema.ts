import { sql } from "drizzle-orm";
import { bigint, boolean, index, integer, jsonb, pgTable, real, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

// Fields ending in `Enc` hold AES-256-GCM ciphertext (see lib/crypto.ts).
// Amounts, kinds, categories and dates stay plain so totals can be summed in SQL.

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const created = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const users = pgTable("users", {
  id: id(),
  name: text("name").notNull(),
  email: text("email").unique(), // lowercase. On your own copy: null for the owner, who signs in by name; the sign-in name of an extra account
  passwordHash: text("password_hash").notNull(),
  createdAt: created(),
});

export const sessions = pgTable("sessions", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: created(),
});

export const settings = pgTable("settings", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  aiProvider: text("ai_provider").notNull().default("none"), // none | sidecar | anthropic
  aiModel: text("ai_model"),
  sidecarUrl: text("sidecar_url"),
  sidecarKeyEnc: text("sidecar_key_enc"),
  anthropicKeyEnc: text("anthropic_key_enc"),
  voiceKeyEnc: text("voice_key_enc"), // Groq key for speech-to-text in Talk
  speechKeyEnc: text("speech_key_enc"), // Azure Speech key for the Darija voice; only used with a region
  speechRegion: text("speech_region"),
  speechMonth: text("speech_month"), // YYYY-MM (UTC) that speechChars counts
  speechChars: integer("speech_chars").notNull().default(0),
  // Where they live and how they talk: the setup questions (lib/place.ts). No setupAt = not asked yet.
  country: text("country"),
  currency: text("currency"),
  timezone: text("timezone").notNull().default("UTC"),
  language: text("language"),
  accounts: jsonb("accounts").$type<string[]>(),
  setupAt: timestamp("setup_at", { withTimezone: true }),
  briefHour: integer("brief_hour"), // morning brief push at this local hour (null = off)
  briefSentOn: text("brief_sent_on"), // YYYY-MM-DD (Tunis) of the last brief sent
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Everything the capture box files: money, debts, sleep, notes. */
export const records = pgTable(
  "records",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // expense | income | debt | sleep | note
    title: text("title").notNull(), // short label, e.g. "Café"
    category: text("category"),
    amountMillimes: bigint("amount_millimes", { mode: "number" }), // amount x 1000, in currency
    currency: text("currency").notNull(),
    person: text("person"),
    direction: text("direction"), // debts: owed_to_me | i_owe
    settled: boolean("settled").notNull().default(false),
    quantity: real("quantity"), // sleep hours
    unit: text("unit"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    rawEnc: text("raw_enc"), // what the user typed
    noteEnc: text("note_enc"),
    source: text("source").notNull().default("capture"), // capture | manual | chat
    moves: jsonb("moves").$type<Record<string, number>>(), // what it changed in the balances, in millimes, so deleting it can put that back
    captureId: uuid("capture_id"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: created(),
  },
  (t) => [index("records_user_time").on(t.userId, t.occurredAt), index("records_user_kind").on(t.userId, t.kind, t.category)],
);

export const subscriptions = pgTable("subscriptions", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  amountMillimes: bigint("amount_millimes", { mode: "number" }).notNull(),
  period: text("period").notNull().default("monthly"), // monthly | yearly
  nextDue: timestamp("next_due", { withTimezone: true }),
  active: boolean("active").notNull().default(true),
  createdAt: created(),
});

export const reminders = pgTable(
  "reminders",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    textEnc: text("text_enc").notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    repeat: text("repeat").notNull().default("none"), // none | daily | weekly | monthly | yearly
    lastSentAt: timestamp("last_sent_at", { withTimezone: true }),
    sendCount: integer("send_count").notNull().default(0),
    doneAt: timestamp("done_at", { withTimezone: true }),
    captureId: uuid("capture_id"),
    moduleId: uuid("module_id"), // set for a module's daily "log it" reminder
    createdAt: created(),
  },
  (t) => [index("reminders_due").on(t.dueAt)],
);

/** Facts about you: sizes, birthdays, where you put things. Hints, not passwords. */
export const memories = pgTable("memories", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  textEnc: text("text_enc").notNull(),
  topic: text("topic"), // short plain label, e.g. "sizes"
  source: text("source").notNull().default("told"), // told = asked to remember | learned = Mokh picked it up while talking
  captureId: uuid("capture_id"),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: created(),
});

export const pushSubscriptions = pgTable("push_subscriptions", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: created(),
});

/** One row per thing typed into the capture box or said to Mokh. */
export const captures = pgTable("captures", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  textEnc: text("text_enc").notNull(),
  replyEnc: text("reply_enc"),
  status: text("status").notNull().default("filed"), // filed | unfiled | undone
  createdAt: created(),
});

export const chatMessages = pgTable("chat_messages", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: text("role").notNull(), // user | mokh
  textEnc: text("text_enc").notNull(),
  recordIds: jsonb("record_ids").$type<string[]>(),
  learnFrom: integer("learn_from"), // a long text about them: how far he has read it for facts, null when there is nothing to read
  createdAt: created(),
});

/** Lines Mokh wrote to start a conversation. textEnc is null when he chose to stay quiet. */
export const openers = pgTable(
  "openers",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    textEnc: text("text_enc"), // { text, speak }
    about: jsonb("about").$type<string[]>(), // ids of what it was about, so he doesn't repeat himself
    shownAt: timestamp("shown_at", { withTimezone: true }),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    createdAt: created(),
  },
  (t) => [index("openers_user_time").on(t.userId, t.createdAt)],
);

/**
 * Level-1 self-build: a module is a JSON definition (fields, chart, goal, reminder)
 * written by the AI or picked from a template. The app renders every module the
 * same generic way; no code is generated. Definitions and entries are encrypted.
 */
export const modules = pgTable("modules", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  defEnc: text("def_enc").notNull(), // ModuleDef JSON (lib/modules.ts)
  position: integer("position").notNull().default(0),
  captureId: uuid("capture_id"),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdAt: created(),
});

export const moduleEntries = pgTable(
  "module_entries",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    moduleId: uuid("module_id").notNull().references(() => modules.id, { onDelete: "cascade" }),
    dataEnc: text("data_enc").notNull(), // { [fieldKey]: number | string | boolean }
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    rawEnc: text("raw_enc"),
    captureId: uuid("capture_id"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: created(),
  },
  (t) => [index("module_entries_module_time").on(t.moduleId, t.occurredAt)],
);

/** One weekly report per user and week (Monday, Tunis). Facts are computed by the server; text is the AI's read of them. */
export const reports = pgTable(
  "reports",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    weekStart: text("week_start").notNull(), // YYYY-MM-DD, a Monday in Tunis
    factsEnc: text("facts_enc").notNull(), // WeekFacts JSON at the time of writing (lib/report.ts)
    textEnc: text("text_enc"), // { headline, lines[{ text, fact_ids }] } or null if no AI
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: created(),
  },
  (t) => [uniqueIndex("reports_user_week").on(t.userId, t.weekStart)],
);

export type RecordRow = typeof records.$inferSelect;
export type ReminderRow = typeof reminders.$inferSelect;

/**
 * One row per line sent from a device (Home or Talk), keyed by an id the device made.
 * A retried line returns the stored result instead of being filed twice.
 */
export const clientRequests = pgTable(
  "client_requests",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    clientId: text("client_id").notNull(),
    resultEnc: text("result_enc"), // JSON result, encrypted; null while it is still running
    createdAt: created(),
  },
  (t) => [uniqueIndex("client_requests_user_client").on(t.userId, t.clientId)],
);

/** A monthly spending limit for one expense category. Amounts stay plain, like records, so totals sum in SQL. */
export const budgets = pgTable(
  "budgets",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    category: text("category").notNull(),
    limitMillimes: bigint("limit_millimes", { mode: "number" }).notNull(),
    createdAt: created(),
  },
  (t) => [uniqueIndex("budgets_user_category").on(t.userId, t.category)],
);

/** What you hold in each place (cash, d17, flouci, usdt), in TND x 1000. One row per account, updated in place. */
export const balances = pgTable(
  "balances",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    account: text("account").notNull(), // cash | d17 | flouci | usdt
    amountMillimes: bigint("amount_millimes", { mode: "number" }).notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("balances_user_account").on(t.userId, t.account)],
);

/** Which budget pushes went out, so each level (80, 100) is sent once per category and month. */
export const budgetAlerts = pgTable(
  "budget_alerts",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    category: text("category").notNull(),
    month: text("month").notNull(), // YYYY-MM, Tunis
    level: integer("level").notNull(), // 80 | 100
    createdAt: created(),
  },
  (t) => [uniqueIndex("budget_alerts_once").on(t.userId, t.category, t.month, t.level)],
);

/** AI calls per person and day (their own day), for the daily limit when the app is open to everyone. */
export const aiUsage = pgTable(
  "ai_usage",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    day: text("day").notNull(), // YYYY-MM-DD where they live
    calls: integer("calls").notNull().default(0),
  },
  (t) => [uniqueIndex("ai_usage_user_day").on(t.userId, t.day)],
);

/** Keys for the iPhone Shortcut: they can only send a line, like the Home box. Only the hash is kept. */
export const captureKeys = pgTable("capture_keys", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  keyHash: text("key_hash").notNull().unique(),
  label: text("label").notNull(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: created(),
});
