import "server-only";
import { z } from "zod";
import { decimalsOf, EXPENSE_CATEGORIES } from "../format";
import { countryName, tzName, type Place } from "../place";
import { placeOf } from "../where";
import { homeLanguage, tunisian } from "./words";
import { localText } from "../time";

const todayLocal = (p: Place) => localText(new Date(), p).slice(0, 10); // YYYY-MM-DD
import { aiConfig, askJson, AiCant, AiNotConfigured, type AiImage } from "./provider";
import { fileCapture, type CaptureItem, type Filed } from "./capture";

/**
 * Receipt photo -> one expense. The photo is read once and never stored:
 * only the shop, total, date, category and the item list (encrypted, as the note) are kept.
 */
const nullable = (t: object) => ({ anyOf: [t, { type: "null" }] });
const receiptJson = (p: Place) => ({
  type: "object",
  additionalProperties: false,
  required: ["is_receipt", "shop", "date", "total", "category", "items", "reply"],
  properties: {
    is_receipt: { type: "boolean", description: "false if the photo is not a receipt or bill." },
    shop: nullable({ type: "string", description: "Shop or business name as printed, short." }),
    date: nullable({ type: "string", description: "Purchase date as YYYY-MM-DD, if printed." }),
    total: nullable({ type: "number", description: p.currency === "TND" ? "The total paid, in Tunisian dinars (26.250 means 26.25). Not the cash given or change." : `The total paid, in ${p.currency}. Not the cash given or change. null if the receipt is in another currency.` }),
    category: { type: "string", enum: [...EXPENSE_CATEGORIES] },
    items: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "amount"], properties: { name: { type: "string" }, amount: nullable({ type: "number" }) } } },
    reply: { type: "string", description: `One short line from Mokh confirming what was saved, in ${tunisian(p) ? "English with a light Tunisian touch" : homeLanguage(p)}.` },
  },
});
const Receipt = z.object({
  is_receipt: z.boolean(),
  shop: z.string().max(80).nullable(),
  date: z.string().max(20).nullable(),
  total: z.number().nonnegative().max(1_000_000).nullable(),
  category: z.string().max(40),
  items: z.array(z.object({ name: z.string().max(120), amount: z.number().nullable() })).max(80),
  reply: z.string().max(300),
});

const SYSTEM = (p: Place) => `You are Mokh, the brain inside El Mokh, a personal money and life app for someone in ${countryName(p.country)}.
You read one photo of a receipt or bill and report exactly what is printed. Never guess numbers that aren't visible.
${p.currency === "TND" ? `Amounts are in Tunisian dinars with 3 decimals (millimes): "26,250" or "26.250" is 26.25 TND.` : `Amounts are in ${p.currency}.`}
Pick the category that fits the shop best.`;

/** Only a date printed on the receipt that is in the last 90 days and not in the future is used; otherwise now. */
function whenOf(date: string | null, p: Place): string | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const today = todayLocal(p);
  if (date > today) return null;
  if (Date.parse(today) - Date.parse(date) > 90 * 864e5) return null;
  return date === today ? null : `${date}T12:00`;
}

export async function readReceipt(userId: string, image: AiImage): Promise<Filed> {
  const [cfg, p] = await Promise.all([aiConfig(userId), placeOf(userId)]);
  if (!cfg) throw new AiNotConfigured();
  const r = await askJson(cfg, {
    system: SYSTEM(p),
    prompt: `Today (${tzName(p.tz).replace(/ time$/, "")}): ${todayLocal(p)}. Read this receipt.`,
    images: [image],
    jsonSchema: receiptJson(p),
    validate: Receipt,
    effort: "low",
    mock: () => ({ is_receipt: true, shop: "Epicerie (mock)", date: null, total: 26.25, category: "Groceries", items: [{ name: "Lait", amount: 3.1 }], reply: `Saved your receipt: 26.25 ${p.currency}.` }),
  });
  if (!r.is_receipt) throw new AiCant("That doesn't look like a receipt. Try a photo of the whole ticket. For any other photo, use the camera in Talk.");
  if (r.total == null || r.total <= 0) throw new AiCant("I couldn't read the total. Try a sharper photo, flat and in good light.");

  const lines = r.items.map((i) => `${i.name}${i.amount != null ? ` ${i.amount.toFixed(decimalsOf(p.currency))}` : ""}`).join("\n");
  const title = (r.shop?.trim() || "Receipt").slice(0, 80);
  const item: CaptureItem = {
    kind: "expense",
    title,
    amount: r.total,
    category: (EXPENSE_CATEGORIES as readonly string[]).includes(r.category) ? r.category : "Other",
    person: null,
    direction: null,
    hours: null,
    when_local: whenOf(r.date, p),
    repeat: "none",
    text: null,
    module_id: null,
    values: null,
    module: null,
  };
  // The "line" kept with the capture is the readable receipt, so Edit and search show what was on it.
  const raw = `Receipt photo · ${title}${r.date ? ` · ${r.date}` : ""}\n${lines}\nTotal ${r.total.toFixed(decimalsOf(p.currency))} ${p.currency}`;
  return fileCapture(userId, raw.slice(0, 2000), { items: [item], reply: r.reply }, []);
}
