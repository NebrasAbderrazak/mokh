import type { Place } from "@/lib/place";
import { fmtTime, amountText } from "@/lib/format";

export type FiledItem = { kind: string; id: string; title: string; amountMillimes: number | null; category: string | null; when: string | null; moduleId?: string };

/** The headline Mokh shows after filing, built from the saved items only. */
export function headline(items: FiledItem[], p: Place): string {
  if (!items.length) return "Nothing filed.";
  if (items.length > 1) return `Filed ${items.length} things.`;
  const i = items[0];
  const money = i.amountMillimes != null ? `${amountText(i.amountMillimes, p)} ${p.currency}` : "";
  switch (i.kind) {
    case "expense": return `Filed. ${i.category ?? i.title}${money ? `, ${money}` : ""}.`;
    case "income": return `Income. ${money ? `+${money}` : i.title}.`;
    case "debt": return `${i.title}${money ? `, ${money}` : ""}.`;
    case "sleep": return `Sleep logged.`;
    case "reminder": return `Reminder set for ${i.when ? fmtTime(i.when, p, true) : "later"}.`;
    case "memory": return "Remembered.";
    case "module_entry": return `${i.title}: ${i.category ?? "logged"}.`;
    case "module_create": return `New tracker: ${i.title}.`;
    case "subscription": return `Subscription: ${i.title}${money ? `, ${money}` : ""}.`;
    default: return "Saved as a note.";
  }
}

/** One saved item as a small line under what Mokh says: "Café, 2.80 EUR". */
export function savedLine(i: FiledItem, p: Place): string {
  if (i.kind === "expense") return `${i.title}${i.amountMillimes != null ? `, ${amountText(i.amountMillimes, p)} ${p.currency}` : ""}`;
  if (i.kind === "memory" || i.kind === "note") return i.kind === "note" ? "Saved as a note" : `Remembered: ${i.title}`;
  return headline([i], p).replace(/\.$/, "");
}

export function fixHref(i: FiledItem): string {
  if (i.kind === "reminder") return "/reminders";
  if (i.kind === "memory") return "/memory";
  if (i.kind === "subscription") return "/money?tab=subs";
  if (i.moduleId) return `/habits/${i.moduleId}`;
  return `/record/${i.id}?back=/`;
}
