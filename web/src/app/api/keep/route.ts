import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { apiUser } from "@/lib/auth";
import { fileCapture } from "@/lib/ai/capture";
import { checkBudgets } from "@/lib/budgets";
import { EXPENSE_CATEGORIES } from "@/lib/format";
import { once } from "@/lib/lineStream";
import { localText } from "@/lib/time";
import { aiError, bad } from "../_util";

/** The tap on something Mokh offered. The card's id makes a second tap harmless. */
const Body = z.object({
  id: z.uuid(),
  kind: z.enum(["reminder", "expense", "memory"]),
  title: z.string().trim().min(1).max(200),
  amount: z.number().positive().max(10_000_000).nullable(),
  category: z.enum(EXPENSE_CATEGORIES).nullable(),
  when: z.iso.datetime().nullable(),
}).refine((c) => (c.kind === "reminder" ? c.when : c.kind === "expense" ? c.amount : true));

export async function POST(req: Request) {
  const u = await apiUser();
  if (!u) return bad("Sign in first.", 401);
  const c = Body.safeParse(await req.json().catch(() => null)).data;
  if (!c) return bad("That can't be saved.");
  try {
    const filed = await once(u.id, c.id, () => fileCapture(u.id, c.title, {
      reply: "Saved.",
      items: [{ kind: c.kind, title: c.title.slice(0, 80), text: c.title, amount: c.kind === "expense" ? c.amount : null, category: c.kind === "expense" ? c.category : null, when_local: c.kind === "reminder" ? localText(c.when!, u.place) : null, repeat: "none", person: null, direction: null, hours: null, module_id: null, values: null, module: null }],
    }, []));
    if (c.kind === "expense") await checkBudgets(u.id).catch(() => {});
    ["/", "/money", "/reminders", "/memory"].forEach((p) => revalidatePath(p));
    return NextResponse.json({ item: filed.items[0] });
  } catch (e) {
    return aiError(e);
  }
}
