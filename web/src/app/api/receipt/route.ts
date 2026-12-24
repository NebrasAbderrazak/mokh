import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { apiUser } from "@/lib/auth";
import { readReceipt } from "@/lib/ai/receipt";
import { checkBudgets } from "@/lib/budgets";
import { aiError, bad } from "../_util";

/** Receipt photo from the Home box: { media_type, data (base64) }. The photo itself is not stored. */
export const dynamic = "force-dynamic";
const TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function POST(req: Request) {
  const u = await apiUser();
  if (!u) return bad("Sign in first.", 401);
  const body = (await req.json().catch(() => null)) as { media_type?: unknown; data?: unknown } | null;
  const media_type = typeof body?.media_type === "string" ? body.media_type : "";
  const data = typeof body?.data === "string" ? body.data : "";
  if (!TYPES.has(media_type) || !data || !/^[A-Za-z0-9+/]+=*$/.test(data)) return bad("Send a photo (JPEG, PNG or WebP).");
  if (data.length > 5 * 1024 * 1024) return bad("That photo is too big. Try again, it will be made smaller.", 413);
  try {
    const filed = await readReceipt(u.id, { media_type: media_type as "image/jpeg", data });
    await checkBudgets(u.id).catch(() => {});
    ["/", "/money"].forEach((p) => revalidatePath(p));
    return NextResponse.json(filed);
  } catch (e) {
    return aiError(e);
  }
}
