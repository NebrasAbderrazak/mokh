import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { apiUser } from "@/lib/auth";
import { readReceipt } from "@/lib/ai/receipt";
import { checkBudgets } from "@/lib/budgets";
import { aiError, bad, readPhoto } from "../_util";

/** Receipt photo from the Home box: { media_type, data (base64) }. The photo itself is not stored. */
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const u = await apiUser();
  if (!u) return bad("Sign in first.", 401);
  const image = readPhoto(await req.json().catch(() => null));
  if (image instanceof Response) return image;
  try {
    const filed = await readReceipt(u.id, image);
    await checkBudgets(u.id).catch(() => {});
    ["/", "/money"].forEach((p) => revalidatePath(p));
    return NextResponse.json(filed);
  } catch (e) {
    return aiError(e);
  }
}
