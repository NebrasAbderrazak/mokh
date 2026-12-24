"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { toMillimes } from "@/lib/format";
import { setBalance } from "@/lib/balances";
import { ACCOUNTS } from "@/lib/place";

export async function saveBalances(form: FormData) {
  const u = await requireUser();
  for (const a of ACCOUNTS) {
    const raw = String(form.get(a.key) ?? "").trim();
    if (raw === "") continue;
    const v = Number(raw.replace(",", "."));
    if (!Number.isFinite(v) || v < 0) continue;
    await setBalance(u.id, a.key, toMillimes(v));
  }
  revalidatePath("/money");
}
