import "server-only";
import { amountText, toMillimes } from "../format";
import { localText } from "../time";
import type { Place } from "../place";

/**
 * Local-test stand-in for the AI (MOKH_AI=mock, never in production).
 * It only understands a few fixed test phrases, so automated tests can run
 * the whole capture -> money -> chat path without an AI key.
 */

const n = (s: string) => Number(s.replace(",", "."));

export function mockCapture(text: string, p: Place) {
  const t = text.toLowerCase();
  let m;
  if ((m = t.match(/^(kahwa|9ahwa|café|cafe)\s+([\d.,]+)/))) return { items: [item({ kind: "expense", title: "Café", amount: n(m[2]), category: "Café" })], reply: `Sajjaltha: Café, ${amountText(toMillimes(n(m[2])), p)} ${p.currency}.`, lang: "darija", spoken: "سجلتها: قهوة، زوز دينارات و ثمنمية." };
  if ((m = t.match(/^taxi\s+([\d.,]+)/))) return { items: [item({ kind: "expense", title: "Taxi", amount: n(m[1]), category: "Transport" })], reply: `Taxi, ${amountText(toMillimes(n(m[1])), p)} ${p.currency}.` };
  if ((m = t.match(/^(\w+) owes me ([\d.,]+)/))) return { items: [item({ kind: "debt", title: `${cap(m[1])} owes me`, amount: n(m[2]), person: cap(m[1]), direction: "owed_to_me" })], reply: `${cap(m[1])} owes you ${n(m[2])} ${p.currency}.` };
  if ((m = t.match(/^slept ([\d.,]+)h/))) return { items: [item({ kind: "sleep", title: "Slept", hours: n(m[1]) })], reply: `${n(m[1])}h of sleep logged.` };
  if ((m = t.match(/^fakarni (.+)/))) return { items: [item({ kind: "reminder", title: cap(m[1]), text: m[1], when_local: tomorrow9() })], reply: "Nfakrek ghodwa 09:00." };
  if ((m = t.match(/^remember (.+)/))) return { items: [item({ kind: "memory", title: "Fact", text: m[1] })], reply: "Got it, I'll remember." };
  return { items: [item({ kind: "note", title: "Note", text })], reply: "Saved as a note." };
}

export function mockPlan(q: string) {
  const t = q.toLowerCase();
  const base = { undo_count: null, lang: "english", reply: "" };
  if (/^(hi|hello|aslema)/.test(t)) return { ...base, intent: "talk", queries: [], trackers: [], use_memories: false, reply: "Ahla! Tell me anything." };
  if (/^(clear chat|delete all chat)/.test(t)) return { ...base, intent: "clear_chat", queries: [], trackers: [], use_memories: false };
  if (/^(add a|zidli)/.test(t)) return { ...base, intent: "build", feature: q, build_now: false, queries: [], trackers: [], use_memories: false, reply: `I can build this: ${q}. Shall I start?` };
  if (/^(yes|ey)$/.test(t)) return { ...base, intent: "build", feature: null, build_now: true, queries: [], trackers: [], use_memories: false, reply: "I'm on it. It takes a few minutes." };
  if (/^search /.test(t)) return { ...base, intent: "search", search: q.slice(7), queries: [], trackers: [], use_memories: false };
  if (/^(undo|delete that)/.test(t)) return { ...base, intent: "undo", undo_count: 1, queries: [], trackers: [], use_memories: false };
  if (/^(kahwa|taxi|slept|fakarni|remember|\w+ owes me)\b/.test(t) && !t.endsWith("?")) return { ...base, intent: "capture", queries: [], trackers: [], use_memories: false };
  if (/kahwa|café|cafe|coffee/.test(t)) return { ...base, intent: "question", queries: [{ kinds: ["expense"], categories: ["Café"], person: null, from_local: null, to_local: null, text: null }], trackers: [], use_memories: false };
  if (/size|passport|where/.test(t)) return { ...base, intent: "question", queries: [], trackers: [], use_memories: true };
  return { ...base, intent: "question", queries: [{ kinds: ["expense"], categories: [], person: null, from_local: null, to_local: null, text: null }], trackers: [], use_memories: false };
}

export function mockAnswer(ctx: string) {
  const data = JSON.parse(ctx) as { results: { total: number; count: number; records: { id: string }[] }[]; memories: { id: string; text: string }[] };
  const r = data.results[0];
  if (r && r.count) return { known: true, answer: `${r.total} across ${r.count} entries.`, record_ids: r.records.map((x) => x.id), memory_ids: [] };
  if (data.memories.length) return { known: true, answer: data.memories[0].text, record_ids: [], memory_ids: [data.memories[0].id] };
  return { known: false, answer: "Ma n3arech. I don't have that in your data yet.", record_ids: [], memory_ids: [] };
}

function item(x: Record<string, unknown>) {
  return { kind: "note", title: "Note", amount: null, category: null, person: null, direction: null, hours: null, when_local: null, repeat: "none", text: null, module_id: null, values: null, module: null, ...x };
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
function tomorrow9() {
  const d = new Date(Date.now() + 864e5 + 3600e3);
  return `${d.toISOString().slice(0, 10)}T09:00`;
}
